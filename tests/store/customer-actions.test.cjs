'use strict';
// Fix it + tell them (Jonah, 4 Dec 2026): replacement boxes and add-ons done by the email replier and the chat.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-ca-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'ca-owner-password',STORE_SESSION_SECRET:'customer-actions-tests-session-secret-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs');
const act=require('../../netlify/functions/lib/customer-actions.cjs'),shippo=require('../../netlify/functions/lib/shippo.cjs'),inv=require('../../netlify/functions/lib/auto-invoice.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const T=Math.floor(Date.now()/1000);act._cutoff(false);
// Fake Shippo replacement: stores the label on the order like the real one.
const bought=[];let priceCheck=0;
shippo.replacement=async(id,{note,key,override})=>{bought.push({id,note,key,override:!!override});
 if(priceCheck&&!override){const e=Object.assign(new Error('Price check: over the limit'),{price_check:true,cents:priceCheck});throw e}
 return transaction(async s=>{const o=await s.get('orders',id);const n=(o.replacements||[]).length+1;const r={order_id:id,n,note,tracking:'1ZREPL'+String(n).padStart(10,'0'),label_url:'https://x/label.pdf',label_cost_cents:1582,service:'UPS 2nd Day Air',created:Math.floor(Date.now()/1000)};o.replacements=[...(o.replacements||[]),r];await s.put('orders',id,o);return{...r,status:'label_bought'}})};
// Fake Stripe for the add-on payment page.
const sessions={};let stripeCalls=[];
inv.stripe=async(p,{method='GET',body=null}={})=>{stripeCalls.push(method+' '+p);
 if(p==='/checkout/sessions'&&method==='POST'){const id='cs_'+Object.keys(sessions).length;sessions[id]={id,url:'https://checkout.stripe.com/c/'+id,status:'open',payment_status:'unpaid',amount_total:body.line_items[0].price_data.unit_amount,expires_at:body.expires_at,meta:body.metadata};return sessions[id]}
 const m=p.match(/^\/checkout\/sessions\/([^/]+)(\/expire)?$/);if(m){const x=sessions[decodeURIComponent(m[1])];if(m[2]&&x.status==='open')x.status='expired';return x}
 throw new Error('unexpected stripe '+p)};

const P=(id,name,stock,price,x={})=>({id,name,stock,price,active:true,brand:'glow',...x});
const base=(id,x={})=>({id,is_test:false,brand:'glow',created:T-10*86400,revision:0,customer:{name:'Denise Ray',email:'denise@example.org',address:'1 Main',city:'Austin',state:'TX',zip:'78701'},
 items:[{id:1,name:'GHK-Cu · 50 mg',quantity:2,price:4500,amount:9000},{id:2,name:'BPC-157 · 10 mg',quantity:1,price:5000,amount:5000}],subtotal:14000,discount:0,coupon_discount:0,shipping:1500,tax:0,total:15500,...x});
const shipped=x=>({status:'shipped',paid:T-9*86400,tracking:'1ZSHIP',shipment:{tracking:'1ZSHIP',label_created_at:T-8*86400},delivery:{delivered:true,delivered_at:T-6*86400},...x});
test('setup',async()=>{await transaction(async s=>{
 await s.put('settings','main',{demo:false});
 for(const p of [P(1,'GHK-Cu · 50 mg',10,4500),P(2,'BPC-157 · 10 mg',0,5000),P(3,'KPV · 10 mg',5,3800),P(4,'Bac water',20,900)])await s.put('products',p.id,p);
 for(const o of [base('GLP-DEN0000001',shipped()),base('GLP-DEN0000002',shipped({delivery:{},shipment:{tracking:'1ZNEW',label_created_at:T-3600},tracking:'1ZNEW'})),base('GLP-DEN0000003',{status:'paid',paid:T-3600}),
  base('GLP-DEN0000004',{status:'awaiting_payment',payment_method:'venmo'}),base('GLP-OTH0000001',shipped({customer:{name:'Other',email:'other@example.org'}}))])await s.put('orders',o.id,o)})});

test('a broken vial: the replacement label is bought, the vial comes off stock, and it says when it ships',async()=>{
 const r=await act.shipReplacement({email:'Denise@Example.org',order_id:'glp-den0000001',items:[{product_id:1,quantity:1}],why:'1 GHK-Cu vial arrived cracked',source:'email'});
 assert.equal(r.ok,true);assert.match(r.tracking,/^1ZREPL/);assert.match(r.tracking_link,/ups\.com/);assert.deepEqual(r.items,['1 × GHK-Cu · 50 mg']);assert.ok(['today','tomorrow','Monday'].includes(r.ships));
 const o=await transaction(s=>s.get('orders','GLP-DEN0000001'));const rep=o.replacements[0];assert.equal(rep.auto.source,'email');assert.equal(rep.stock_taken,true);assert.equal(rep.items[0].quantity,1);
 assert.equal((await transaction(s=>s.get('products',1))).stock,9,'one vial taken from stock');
 assert.match(bought[0].note,/cracked/);
 // Asked again (the customer writes twice, or the chat replays): same answer, nothing new bought.
 const again=await act.shipReplacement({email:'denise@example.org',order_id:'GLP-DEN0000001',items:[{product_id:1,quantity:1}],why:'again'});
 assert.equal(again.ok,true);assert.equal(again.already_sent,true);assert.equal(again.tracking,r.tracking);assert.equal(bought.length,1)});

test('what it will not do by itself: someone else\'s order, not shipped yet, taken off sale, not on the order, too many',async()=>{
 const no=async(x,re)=>{const r=await act.shipReplacement({email:'denise@example.org',why:'missing',...x});assert.equal(r.ok,false);assert.equal(r.needs_jonah,true);assert.match(r.why,re)};
 await no({order_id:'GLP-OTH0000001',items:[{product_id:1,quantity:1}]},/not on this customer/);
 await no({order_id:'GLP-DEN0000003',items:[{product_id:1,quantity:1}]},/has not shipped/);
 await no({order_id:'GLP-DEN0000002',items:[{product_id:1,quantity:1}]},/does not show delivered/);
 await transaction(async s=>{await s.put('orders','GLP-DEN0000005',base('GLP-DEN0000005',shipped()))});
 await transaction(async s=>{const p=await s.get('products',2);await s.put('products',2,{...p,active:0})});
 await no({order_id:'GLP-DEN0000005',items:[{product_id:2,quantity:1}]},/BPC-157.*not for sale/);
 await transaction(async s=>{const p=await s.get('products',2);await s.put('products',2,{...p,active:true})});
 await no({order_id:'GLP-DEN0000005',items:[{product_id:3,quantity:1}]},/not on order/);
 await no({order_id:'GLP-DEN0000005',items:[{product_id:1,quantity:3}]},/more than order/);
 assert.equal(bought.length,1,'nothing was bought for any of them');
 const day=await act.today();assert.ok(day.filter(a=>a.kind==='replacement'&&!a.ok).length>=5,'each one is in the day\'s list for Jonah')});

test('a label a little over the price check (up to $19.99) is still bought; over that it asks',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-DEN0000006',base('GLP-DEN0000006',shipped({customer:{name:'Ann',email:'ann@example.org'}}))),await s.put('orders','GLP-DEN0000007',base('GLP-DEN0000007',shipped({customer:{name:'Bea',email:'bea@example.org'}})))});
 priceCheck=1850;let r=await act.shipReplacement({email:'ann@example.org',order_id:'GLP-DEN0000006',items:[{product_id:1,quantity:1}],why:'missing'});assert.equal(r.ok,true);assert.equal(bought.at(-1).override,true);
 priceCheck=2300;r=await act.shipReplacement({email:'bea@example.org',order_id:'GLP-DEN0000007',items:[{product_id:1,quantity:1}],why:'missing'});assert.equal(r.ok,false);assert.match(r.why,/could not be bought/);priceCheck=0});

test('preview (dry) only checks: nothing is bought',async()=>{await transaction(async s=>{await s.put('orders','GLP-DEN0000008',base('GLP-DEN0000008',shipped({customer:{name:'Cy',email:'cy@example.org'}})))});
 const n=bought.length,r=await act.shipReplacement({email:'cy@example.org',order_id:'GLP-DEN0000008',items:[{product_id:1,quantity:1}],why:'x',dry:true});assert.equal(r.ok,true);assert.equal(r.preview,true);assert.equal(bought.length,n)});

test('add-on to an unpaid order: the order changes and the new total comes back',async()=>{
 const r=await act.addToOrder({email:'denise@example.org',order_id:'GLP-DEN0000004',items:[{product_id:3,quantity:1}],source:'email'});
 assert.equal(r.ok,true);assert.equal(r.new_total,'$193.00');assert.deepEqual(r.added,['1 × KPV · 10 mg']);
 const o=await transaction(s=>s.get('orders','GLP-DEN0000004'));assert.equal(o.items.length,3);assert.equal(o.revision,1);
 assert.equal((await transaction(s=>s.get('products',3))).stock,4)});

test('add-on to a paid order: a 1-hour payment link for the difference; paid → recorded and free to ship',async()=>{
 const r=await act.addToOrder({email:'denise@example.org',order_id:'GLP-DEN0000003',items:[{product_id:4,quantity:2}]});
 assert.equal(r.ok,true);assert.equal(r.amount_to_pay,'$18.00');assert.match(r.pay_link,/checkout\.stripe\.com/);
 let o=await transaction(s=>s.get('orders','GLP-DEN0000003'));assert.equal(o.balance_due_cents,1800,'held from the label run until paid');assert.ok(o.addon_pending);
 const again=await act.addToOrder({email:'denise@example.org',order_id:'GLP-DEN0000003',items:[{product_id:4,quantity:2}]});assert.equal(again.already_waiting,true);assert.equal(again.pay_link,r.pay_link);
 await act.sweep();o=await transaction(s=>s.get('orders','GLP-DEN0000003'));assert.equal(o.balance_due_cents,1800,'not paid yet: still waiting');
 const sess=Object.values(sessions).at(-1);Object.assign(sess,{status:'complete',payment_status:'paid',payment_intent:'pi_1'});
 await act.sweep();o=await transaction(s=>s.get('orders','GLP-DEN0000003'));assert.equal(o.balance_due_cents,0);assert.equal(o.addon_pending,undefined);assert.equal(o.total,17300);
 assert.ok(o.payment_adjustments.some(p=>p.payment_cents===1800))});

test('add-on not paid within the hour: it comes back off and the order ships as it was',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-DEN0000009',base('GLP-DEN0000009',{status:'paid',paid:T-3600}))});
 const r=await act.addToOrder({email:'denise@example.org',order_id:'GLP-DEN0000009',items:[{product_id:3,quantity:1}]});assert.equal(r.ok,true);
 const stockMid=(await transaction(s=>s.get('products',3))).stock;
 await transaction(async s=>{const a=(await s.list('order_addons')).find(x=>x.order_id==='GLP-DEN0000009');a.until=T-600;await s.put('order_addons',a.id,a)});
 await act.sweep();const o=await transaction(s=>s.get('orders','GLP-DEN0000009'));
 assert.equal(o.items.length,2);assert.equal(o.total,15500);assert.equal(o.balance_due_cents,0);assert.equal(o.addon_pending,undefined);
 assert.equal((await transaction(s=>s.get('products',3))).stock,stockMid+1,'the KPV went back on the shelf');
 assert.ok(stripeCalls.some(c=>/expire/.test(c)),'the payment page was closed first')});

test('add-on refused once the order has its label, or for a sold-out product',async()=>{
 let r=await act.addToOrder({email:'denise@example.org',order_id:'GLP-DEN0000001',items:[{product_id:3,quantity:1}]});assert.equal(r.ok,false);assert.match(r.why,/shipped/);
 await transaction(async s=>{await s.put('orders','GLP-DEN0000010',base('GLP-DEN0000010',{status:'awaiting_payment',payment_method:'venmo'}))});
 r=await act.addToOrder({email:'denise@example.org',order_id:'GLP-DEN0000010',items:[{product_id:2,quantity:1}]});assert.equal(r.ok,false);assert.match(r.why,/sold out/)});

test('points and level by email',async()=>{await transaction(async s=>{await s.put('customers','c1',{id:'c1',email:'denise@example.org',name:'Denise Ray',verified:true});await s.put('rewards_wallets','c1',{customer_id:'c1',balance:340,reserved:40})});
 const f=await transaction(s=>act.accountFacts(s,'Denise@example.org'));assert.equal(f.has_account,true);assert.equal(f.points_available,300);assert.equal(f.points_worth,'$15.00');
 const none=await transaction(s=>act.accountFacts(s,'nobody@example.org'));assert.equal(none.has_account,false)});

// The label goes straight to the printer through the Mac helper (print feed), printed once, then shows as printed.
test('print feed: the replacement label waits for the Mac helper, prints once, and shows as printed',async()=>{
 const feed=require('../../netlify/functions/lib/print-feed.cjs');const {handle}=require('../../netlify/functions/lib/store-core.cjs');
 feed._setFetch(async u=>{assert.match(String(u),/^https:\/\/x\.goshippo\.com\//);return{ok:true,arrayBuffer:async()=>Buffer.from('%PDF-1.4 label')}});
 await transaction(async s=>{const o=await s.get('orders','GLP-DEN0000001');o.replacements[0].label_url='https://x.goshippo.com/label.pdf';await s.put('orders',o.id,o);await s.remove('print_feed','GLP-DEN0000001-R1').catch(()=>{});
  await feed.add(s,{card:'GLP-DEN0000001-R1',order_id:'GLP-DEN0000001',label_url:'https://x.goshippo.com/label.pdf',source:'email',why:'cracked'})});
 let j=await feed.jobs();assert.equal(j.length,1);assert.equal(j[0].id,'GLP-DEN0000001-R1');assert.equal(Buffer.from(j[0].pdf,'base64').toString().slice(0,5),'%PDF-');
 assert.equal((await feed.jobs()).length,0,'not sent twice while the helper is printing it');
 await feed.done('GLP-DEN0000001-R1',true,'request id is YXWL_CTP800BD-1700');
 const pl=await transaction(s=>s.get('print_log','GLP-DEN0000001-R1'));assert.equal(pl.label.via,'printer');
 assert.equal((await transaction(s=>s.get('print_feed','GLP-DEN0000001-R1'))).status,'printed');
 // A label already printed from Packing Check is never sent to the helper.
 await transaction(async s=>{await feed.add(s,{card:'GLP-DEN0000006-R1',order_id:'GLP-DEN0000006',label_url:'https://x.goshippo.com/b.pdf'});await s.put('print_log','GLP-DEN0000006-R1',{id:'GLP-DEN0000006-R1',label:{at:T},updated:T})});
 assert.equal((await feed.jobs()).length,0);
 // The feed only answers the Order Bell key.
 await assert.rejects(handle({path:'/print-feed',method:'POST',headers:{'x-store-request':'1'},body:{k:'ob1_wrong'}}),e=>e.status===404)});

test('new replacements are queued for the printer by themselves',async()=>{
 const em=require('../../netlify/functions/lib/store-email.cjs'),old=em.queueManualTracking,mails=[];em.queueManualTracking=async(s,m)=>{mails.push(m);return null};try{
 await transaction(async s=>{await s.put('orders','GLP-DEN0000011',base('GLP-DEN0000011',shipped({customer:{name:'Dot',email:'dot@example.org'}})))});
 const r=await act.shipReplacement({email:'dot@example.org',order_id:'GLP-DEN0000011',items:[{product_id:1,quantity:1}],why:'cap came off',source:'chat'});assert.equal(r.ok,true);
 const f=await transaction(s=>s.get('print_feed','GLP-DEN0000011-R1'));assert.equal(f.status,'waiting');assert.equal(f.source,'chat');assert.match(f.label_url,/label\.pdf/);
 assert.equal(mails.length,1,'the chat customer is emailed the tracking');assert.equal(mails[0].to.email,'dot@example.org');assert.equal(mails[0].tracking,r.tracking);assert.equal(mails[0].reason,'damaged')}
 finally{em.queueManualTracking=old}});

// Dana Bayless (7 Dec 2026): UPS had delivered the box, the store's record was a day behind, so "not delivered yet" kept it off Packing.
test('"not delivered yet" asks the carrier first: delivered there means the replacement goes out',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-DEN0000009',base('GLP-DEN0000009',shipped({customer:{name:'Dana',email:'dana@example.org',address:'2 Main',city:'Yukon',state:'OK',zip:'73099'},delivery:{},tracking:'1ZDANA',shipment:{tracking:'1ZDANA',label_created_at:T-3600}})))});
 const oldTrack=shippo.track,asked=[];shippo.track=async(c,n)=>{asked.push(c+' '+n);return{state:'delivered',status:'DELIVERED',delivered_at:T-600}};
 try{const n=bought.length,r=await act.shipReplacement({email:'dana@example.org',order_id:'GLP-DEN0000009',items:[{product_id:1,quantity:1}],why:'got the vial instead of the nasal spray'});
  assert.deepEqual(asked,['ups 1ZDANA']);assert.equal(r.ok,true);assert.equal(bought.length,n+1);
  assert.equal((await transaction(s=>s.get('orders','GLP-DEN0000009'))).track.state,'delivered','the carrier answer is saved')}
 finally{shippo.track=oldTrack}});
test('"not delivered yet" stays a no when the carrier also says it is still on the way',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-DEN0000010',base('GLP-DEN0000010',shipped({customer:{name:'Eve',email:'eve@example.org'},delivery:{},tracking:'1ZEVE',shipment:{tracking:'1ZEVE',label_created_at:T-3600}})))});
 const oldTrack=shippo.track;shippo.track=async()=>({state:'in_transit',status:'TRANSIT'});
 try{const n=bought.length,r=await act.shipReplacement({email:'eve@example.org',order_id:'GLP-DEN0000010',items:[{product_id:1,quantity:1}],why:'missing'});
  assert.equal(r.ok,false);assert.match(r.why,/does not show delivered/);assert.equal(bought.length,n)}
 finally{shippo.track=oldTrack}});
