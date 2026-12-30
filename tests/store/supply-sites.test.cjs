'use strict';
// Supplier sites (6 Dec 2026): ERP + JKL catalog at +25%, Bitcoin via BTCPay, supplier drop-ships, daily supplier list.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'supply-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-supply-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only',SUPPLY_EMAIL_FROM_SHANGHAI:'orders@shanghaipeptides.store'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const C=require('../../netlify/functions/lib/supply-catalog.cjs'),S=require('../../netlify/functions/lib/supply-sites.cjs');
const mails=[],mailKeys=[];const oldFetch=global.fetch;global.fetch=async(url,opts)=>{if(String(url).includes('resend.com')){mailKeys.push(opts.headers.Authorization);mails.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'m'+mails.length})}}throw new Error('unexpected fetch '+url)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const H={'x-store-request':'1',host:'127.0.0.1:8787'},SH={'x-store-request':'1',host:'shanghai.localhost'};
const call=(p,b,cookie,h=H)=>handle({path:p,method:b?'POST':'GET',headers:{...h,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];

// Supplier pages as they look (read 6 Dec 2026), cut down.
const erp=(wh,cards)=>'<html><body>'+cards.map(([pid,name,opts])=>`<article class="catalog-card classic-product-card" data-product-warehouse="${wh}" data-product-id="${pid}"><img src="https://emmy.erppeptide.shop/x.png"><h3>${name}</h3><select data-card-spec="">${opts.map(([t,v,code,stock,price])=>`<option value="${v}" data-code="${code}" data-stock="${stock}" data-price="$${price} USD">${t}</option>`).join('')}</select></article>`).join('')+'</body></html>';
const jklList=links=>links.map(([u,n])=>`<div class="product-wrap jk-card"><a class="product-name jk-card__name" href="${u}">${n}</a><span class="price-new">$1</span></div>`).join('');
const jklProduct=(skus,vals)=>`<script>new Vue({data:{ source: { skus: ${JSON.stringify(skus)}, variables: ${JSON.stringify([{name:'Specifications',values:vals.map(n=>({name:n}))}])}, }}})</script>`;
const PAGES={
 'https://emmy.erppeptide.shop/warehouses/2':erp(2,[['267','Tirz',[['5mg*10vials','2924','EMMY-CN-TR5',994,39],['10mg*10vials','2925','EMMY-CN-TR10',913,59],['40mg*10vials · Promo','2929','EMMY-CN-TR40',0,110]]],['82','PT141',[['111: 10mg*10vials · Promo','1334','EMMY-PT10',927,50]]]].concat(Array.from({length:20},(_,i)=>[String(900+i),'Filler '+i,[['5mg*10vials',String(5000+i),'F'+i,10,20+i]]]))),
 'https://emmy.erppeptide.shop/warehouses/3':erp(3,[['111','Tirz',[['5mg*10vials','3001','EMMY-US-TR5',5,52]]]]),
 'https://emmy.erppeptide.shop/warehouses/4':erp(4,[]),'https://emmy.erppeptide.shop/warehouses/5':erp(5,[]),
 'https://mia.jklchemtech.com/warehouses/2':jklList([['https://mia.jklchemtech.com/products/p-12e6af93','Tirz']]),
 'https://mia.jklchemtech.com/warehouses/3':jklList([['https://mia.jklchemtech.com/products/112','Tirz']]),
 'https://mia.jklchemtech.com/warehouses/4':jklList([]),'https://mia.jklchemtech.com/warehouses/5':jklList([]),
 'https://mia.jklchemtech.com/products/p-12e6af93':jklProduct([{id:4020,sku:'JK-TR5',price:43,has_stock:true,is_sold_out:false,variants:['0']},{id:4021,sku:'JK-TR10',price:55,has_stock:true,is_sold_out:false,variants:['1']},{id:4022,sku:'JK-TR40',price:100,has_stock:true,is_sold_out:false,variants:['2']}],['5mg*10vials','10mg*vials','40mg*10vials']),
 'https://mia.jklchemtech.com/products/112':jklProduct([{id:5001,sku:'JK-US-TR5',price:48,has_stock:true,is_sold_out:false,variants:['0']}],['5mg*10vials'])};
C._setFetch(async url=>PAGES[url]!==undefined?{ok:true,status:200,text:async()=>PAGES[url]}:{ok:false,status:404,text:async()=>''});

// A fake BTCPay Server.
const B={invoices:{},calls:[],key:'K'.repeat(40),hooks:[]};
S._setFetch(async(url,opt)=>{const u=new URL(url),auth=opt.headers&&opt.headers.Authorization;B.calls.push([opt.method,u.pathname]);if(auth!=='token '+B.key)return{ok:false,status:401,text:async()=>'{"message":"bad key"}'};
 const j=v=>({ok:true,status:200,text:async()=>JSON.stringify(v)});
 if(u.pathname==='/api/v1/stores'&&opt.method==='GET')return j([{id:'STORE1',name:'Peptide Sites'}]);
 if(u.pathname==='/api/v1/stores/STORE1/webhooks'&&opt.method==='POST'){const b=JSON.parse(opt.body);B.hooks.push(b);return j({id:'WH1',secret:b.secret})}
 if(u.pathname==='/api/v1/stores/STORE1/invoices'&&opt.method==='POST'){const b=JSON.parse(opt.body);const id='INV'+(Object.keys(B.invoices).length+1);B.invoices[id]={id,status:'New',additionalStatus:'None',amount:b.amount,metadata:b.metadata,checkoutLink:'https://btcpay.test/i/'+id,redirect:b.checkout.redirectURL};return j(B.invoices[id])}
 const m=u.pathname.match(/^\/api\/v1\/stores\/STORE1\/invoices\/(INV\d+)$/);if(m)return j(B.invoices[m[1]]);return{ok:false,status:404,text:async()=>'{}'}});

let owner;
test('setup',async()=>{await transaction(async s=>require('../../tools/store/seed-data.cjs').seed(s))});
test('the catalog: ERP only (22 Dec 2026), kits grouped by peptide/strength/region, price ×1.25',async()=>{
 assert.deepEqual(C.parseSpec('111: 10mg*10vials · Promo'),{label:'10 mg',count:10,promo:true,key:'10mg'});assert.equal(C.parseSpec('10mg*vials').count,10);assert.equal(C.niceName('Tirz'),'Tirzepatide');assert.equal(C.niceName('PT141'),'PT-141');
 const r=await C.sync({force:true});assert.equal(r.status,'ok');const cat=await C.current();const it=k=>cat.items.find(i=>i.key===k);
 const t5=it('tirzepatide-5mg-10-cn');assert.equal(t5.best.supplier,'ERP');assert.equal(t5.price_cents,4875,'$39 × 1.25');assert.equal(t5.offers,1,'JKL is not read any more');
 const t10=it('tirzepatide-10mg-10-cn');assert.equal(t10.best.supplier,'ERP');assert.equal(t10.price_cents,7375,'ERP $59, not JKL $55');
 const t40=it('tirzepatide-40mg-10-cn');assert.equal(t40.best.supplier,'ERP');assert.equal(t40.in_stock,false,'ERP is out of stock and JKL no longer fills in');
 assert.ok(!JSON.stringify(cat.items).includes('JKL'),'no kit anywhere comes from JKL');
 const us=it('tirzepatide-5mg-10-usw');assert.equal(us.best.supplier,'ERP');assert.equal(us.best.warehouse_name,'USA (Portland)');assert.equal(us.price_cents,6500);assert.equal(us.region,'USW');assert.deepEqual(us.alts.map(a=>a.supplier),['ERP']);assert.ok(!it('tirzepatide-5mg-10-us'),'no merged U.S. area any more');assert.equal(cat.v,C.V);
 assert.ok(it('pt141-10mg-10-cn'));C._setFetch(async()=>({ok:false,status:503,text:async()=>''}));const bad=await C.sync({force:true});assert.equal(bad.status,'error');assert.equal((await C.current()).items.length,cat.items.length,'a failed refresh keeps the last catalog');
 C._setFetch(async url=>PAGES[url]!==undefined?{ok:true,status:200,text:async()=>PAGES[url]}:{ok:false,status:404,text:async()=>''})});

test('closed until BTCPay is connected and shipping is set; the site shows its own name by domain',async()=>{
 const v=(await call('/supply/site',null,null,SH)).body;assert.equal(v.site.name,'Shanghai Peptides');assert.equal(v.open,false);assert.ok(v.items.length>10);assert.ok(!JSON.stringify(v).match(/ERP|JKL|cost_cents|supplier/),'buyers never see suppliers or costs');
 await assert.rejects(call('/supply/order',{items:[]},null,SH),e=>e.status===503);
 assert.equal((await call('/supply/site',null,null,{...SH,host:'b2b.localhost'})).body.site.b2b,true);
 await assert.rejects(call('/supply/site',null,null,H),e=>e.status===404,'not on glowglps.com');
 owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}));
 await assert.rejects(call('/admin/supply/settings',{open:true},owner),e=>e.status===409&&/BTCPay/.test(e.message))});

test('connecting BTCPay: approve on BTCPay, the key comes back by itself, the store finds its store and adds a signed webhook',async()=>{
 const r=(await call('/admin/supply/connect',{url:'https://btcpay.test'},owner)).body;const u=new URL(r.authorize);assert.equal(u.origin+u.pathname,'https://btcpay.test/api-keys/authorize');assert.ok(u.searchParams.getAll('permissions').includes('btcpay.store.cancreateinvoice'));
 const state=new URL(u.searchParams.get('redirect')).searchParams.get('state');assert.equal((await S.authorized('wrong',{apiKey:B.key})).ok,false);
 const ok=await S.authorized(state,{apiKey:B.key});assert.equal(ok.ok,true,ok.message);assert.equal(B.hooks[0].url,'http://127.0.0.1:8787/api/btcpay-webhook');assert.ok(B.hooks[0].authorizedEvents.specificEvents.includes('InvoiceSettled'));
 assert.equal((await S.authorized(state,{apiKey:B.key})).ok,false,'the approval link works once');
 const st=await transaction(s=>s.get('settings','supply_settings'));assert.ok(!JSON.stringify(st).includes(B.key),'key sealed at rest');
 await call('/admin/supply/settings',{shipping:{CN:25,USW:15}},owner);await call('/admin/supply/settings',{open:true},owner);
 const v=(await call('/supply/site',null,null,SH)).body;assert.equal(v.open,true);assert.deepEqual(v.regions.map(r=>r.id),['CN','USW']);assert.ok(v.items.every(i=>['CN','USW'].includes(i.region)),'only kits from open warehouse areas are listed');assert.equal(v.regions[1].name,'USA West')});

let orderId,token;
test('order: checks address, region, 21+ and research use; makes a BTCPay invoice for the total; buyer goes to BTCPay',async()=>{
 const base={name:'Ana Buyer',email:'ana@example.test',phone:'555',address:{line1:'1 Main St',city:'Austin',state:'TX',zip:'78701',country:'US'},region:'USW',items:[{key:'tirzepatide-5mg-10-usw',qty:3}],adult:true,research:true};
 await assert.rejects(call('/supply/order',{...base,adult:false},null,SH),e=>/21/.test(e.message));await assert.rejects(call('/supply/order',{...base,research:false},null,SH),e=>/research use/.test(e.message));
 await assert.rejects(call('/supply/order',{...base,address:{...base.address,country:'GB'}},null,SH),e=>/U.S. addresses only/.test(e.message));
 await assert.rejects(call('/supply/order',{...base,items:[{key:'tirzepatide-5mg-10-cn',qty:1}]},null,SH),e=>/does not ship from/.test(e.message));
 const r=(await call('/supply/order',base,null,SH)).body;assert.match(r.id,/^SHP-[A-F0-9]{10}$/);assert.match(r.checkout,/^https:\/\/btcpay\.test\/i\/INV1$/);orderId=r.id;token=r.token;
 assert.equal(B.invoices.INV1.amount,'210.00','3 × $65 + $15 shipping');assert.equal(B.invoices.INV1.metadata.orderId,r.id);
 const st=(await call('/supply/status',{id:r.id,token},null,SH)).body;assert.equal(st.status,'awaiting_payment');await assert.rejects(call('/supply/status',{id:r.id,token:'x'},null,SH),e=>e.status===404)});

test('payment: only a correctly signed webhook counts, and BTCPay’s own invoice is checked; the buyer gets an email in the site’s name',async()=>{
 const raw=Buffer.from(JSON.stringify({type:'InvoiceSettled',invoiceId:'INV1'}));assert.equal((await S.webhook(raw,{'btcpay-sig':'sha256=00'})).status,400);
 const st=await transaction(s=>s.get('settings','supply_settings')),secret=S.unseal(st.btcpay.webhook_secret),sig='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal((await S.webhook(raw,{'btcpay-sig':sig})).status,200);assert.equal((await transaction(s=>s.get('supply_orders',orderId))).status,'awaiting_payment','a webhook alone is not proof: BTCPay still says New');
 B.invoices.INV1.status='Settled';await S.webhook(raw,{'btcpay-sig':sig});const o=await transaction(s=>s.get('supply_orders',orderId));assert.equal(o.status,'paid');
 const m=mails.find(x=>x.subject.includes(orderId));assert.match(m.from,/^Shanghai Peptides <orders@shanghaipeptides\.store>$/);assert.ok(!/Glow/i.test(m.html+m.text),'no Glow name anywhere');
 await S.webhook(raw,{'btcpay-sig':sig});assert.equal(mails.filter(x=>x.subject.includes(orderId)).length,1,'once')});

test('the daily supplier list, placed & paid, tracking email; buyers never see suppliers',async()=>{
 const v=(await call('/admin/supply',null,owner)).body;assert.equal(v.batch.length,1);const g=v.batch[0];assert.equal(g.supplier,'ERP');assert.equal(g.kits,3);assert.equal(g.cost_cents,15600);assert.equal(g.orders[0].lines[0].supplier_code,'EMMY-US-TR5');assert.equal(g.orders[0].address.city,'Austin');
 await call('/admin/supply/placed',{id:orderId,supplier:'ERP',supplier_order:'2026120700001'},owner);assert.equal((await call('/admin/supply',null,owner)).body.batch.length,0);
 await assert.rejects(call('/admin/supply/tracking',{id:orderId,number:'x'},owner),e=>e.status===400);await call('/admin/supply/tracking',{id:orderId,number:'1Z999AA10123456784',carrier:'UPS'},owner);
 const m=mails.find(x=>/shipped/.test(x.subject));assert.match(m.text,/1Z999AA10123456784/);const st=(await call('/supply/status',{id:orderId,token},null,SH)).body;assert.equal(st.status,'shipped');assert.ok(!JSON.stringify(st).match(/JKL|ERP|2026120700001/))});

test('an order with kits from both suppliers: each is bought and tracked on its own, nothing drops off the list, the buyer gets one email per package',async()=>{
 const id='SHP-ABCDEF0123',{transaction:T}=require('../../netlify/functions/lib/store-db.cjs'),src=await T(s=>s.get('supply_orders',orderId)),get=()=>T(s=>s.get('supply_orders',id)),l=src.lines[0];
 // an older order from the days when JKL was still used:
 const fresh={...src,id,email:'two@example.test',status:'paid',lines:[{...l,supplier:'JKL'},{...l,name:'Other',supplier:'ERP'}]};for(const k of ['placed','shipped','supplier_orders','tracking','trackings'])delete fresh[k];await T(s=>s.put('supply_orders',id,fresh));
 const list=async()=>(await call('/admin/supply',null,owner)).body.batch.filter(g=>g.orders.some(o=>o.id===id)).map(g=>g.supplier).sort();assert.deepEqual(await list(),['ERP','JKL']);
 await call('/admin/supply/placed',{id,supplier:'JKL',supplier_order:'77'},owner);assert.equal((await get()).status,'paid');assert.deepEqual(await list(),['ERP'],'the other supplier stays on the list');
 await call('/admin/supply/placed',{id,supplier:'JKL',undo:true},owner);assert.deepEqual(await list(),['ERP','JKL'],'a wrong tap can be put back');await call('/admin/supply/placed',{id,supplier:'JKL',supplier_order:'77'},owner);
 await call('/admin/supply/tracking',{id,supplier:'JKL',number:'1Z999AA10123450001',carrier:'UPS'},owner);assert.equal((await get()).status,'paid','ERP is still to buy');assert.deepEqual(await list(),['ERP']);
 await assert.rejects(call('/admin/supply/placed',{id,supplier:'JKL',undo:true},owner),e=>e.status===409);
 await call('/admin/supply/placed',{id,supplier:'ERP'},owner);assert.equal((await get()).status,'placed');assert.deepEqual(await list(),[]);
 await call('/admin/supply/tracking',{id,supplier:'ERP',number:'1Z999AA10123450002',carrier:'UPS'},owner);assert.equal((await get()).status,'shipped');
 const m=mails.filter(x=>/shipped/.test(x.subject)&&x.subject.includes(id));assert.equal(m.length,2);assert.match(m[0].text,/comes in 2 packages/);assert.match(m[0].text,/0001/);assert.ok(!m[0].text.includes('Other'));assert.match(m[1].text,/0002/);assert.ok(!/JKL|ERP/.test(JSON.stringify(m)),'the buyer never sees suppliers');
 const st=(await call('/supply/status',{id,token},null,SH)).body;assert.equal(st.packages.length,2);assert.ok(!/JKL|ERP/.test(JSON.stringify(st)));
 // Jonah, 22 Dec 2026: "we went with erp for everything": one supplier, one package, one normal shipped email
 const one='SHP-ABCDEF0124';await T(s=>s.put('supply_orders',one,{...JSON.parse(JSON.stringify(fresh)),id:one}));await call('/admin/supply/placed',{id:one,supplier:'ERP',everything:true,supplier_order:'88',paid:'$100.50'},owner);await assert.rejects(call('/admin/supply/placed',{id:one,supplier:'ERP',paid:'abc'},owner),e=>e.status===400);
 const dv=(await call('/admin/supply/dashboard',null,owner)).body.orders.find(q=>q.id===one);assert.equal(dv.cost_cents,10050,'what was really paid is the cost');assert.equal(dv.cost_real,true);assert.equal(typeof dv.lines[0].supplier_sku,'string');assert.ok(dv.lines[0].swap&&typeof dv.lines[0].swap==='object','the other supplier’s number for the same kit comes along');assert.equal(dv.profit_cents,dv.total_cents-10050);
 let x=await T(s=>s.get('supply_orders',one));assert.equal(x.status,'placed');assert.deepEqual(x.supplier_orders,{ERP:'88'});assert.ok(x.lines.every(l=>l.supplier==='ERP'));
 await call('/admin/supply/tracking',{id:one,supplier:'ERP',number:'1Z999AA10123450003',carrier:'UPS'},owner);x=await T(s=>s.get('supply_orders',one));assert.equal(x.status,'shipped');const om=mails.filter(q=>/shipped/.test(q.subject)&&q.subject.includes(one));assert.equal(om.length,1);assert.ok(!/packages/.test(om[0].text));
 await T(s=>s.put('supply_orders',one,{...x,status:'canceled'}));await T(s=>s.put('supply_orders',id,{...fresh,status:'canceled'}))});

test('backup poll: an invoice settled without a webhook is still picked up; expired invoices close',async()=>{
 const r=(await call('/supply/order',{name:'Bo',email:'bo@example.test',address:{line1:'2 St',city:'Leeds',zip:'LS1',country:'GB'},region:'CN',items:[{key:'tirzepatide-10mg-10-cn',qty:1}],adult:true,research:true},null,SH)).body;
 B.invoices.INV2.status='Expired';await S.tick();assert.equal((await transaction(s=>s.get('supply_orders',r.id))).status,'expired')});
test('phones: every box and menu on the supplier sites is 16px, so an iPhone never zooms the page in on a tap',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../../store-next/supply.html'),'utf8');assert.match(html,/@media\(max-width:740px\)\{input,select,textarea\{font-size:16px!important\}\}/)});
test('each site sends from its own address, and replies go to the reply inbox when one is set (a sending-only domain would bounce them)',()=>{
 const bj=S.SITES.beijing,keep={...process.env};
 try{delete process.env.SUPPLY_EMAIL_FROM;delete process.env.SUPPLY_EMAIL_FROM_BEIJING;delete process.env.SUPPLY_EMAIL_REPLY_TO;delete process.env.SUPPLY_EMAIL_REPLY_TO_BEIJING;
  assert.deepEqual(S._sender(bj),{name:'Beijing Peptides'},'nothing set: the shared store address, as before');
  process.env.SUPPLY_EMAIL_FROM_BEIJING='orders@beijingpeptides.com';assert.deepEqual(S._sender(bj),{name:'Beijing Peptides',email:'orders@beijingpeptides.com',reply:'orders@beijingpeptides.com'});
  process.env.SUPPLY_EMAIL_REPLY_TO_BEIJING='help@example.com';assert.deepEqual(S._sender(bj),{name:'Beijing Peptides',email:'orders@beijingpeptides.com',reply:'help@example.com'});
  assert.equal(S._sender(S.SITES.shanghai).reply,'orders@shanghaipeptides.store','another site keeps its own');
  delete process.env.SUPPLY_EMAIL_REPLY_TO_BEIJING;process.env.SUPPLY_EMAIL_REPLY_TO='all@example.com';assert.equal(S._sender(bj).reply,'all@example.com')}
 finally{for(const k of ['SUPPLY_EMAIL_FROM','SUPPLY_EMAIL_FROM_BEIJING','SUPPLY_EMAIL_REPLY_TO','SUPPLY_EMAIL_REPLY_TO_BEIJING']){if(keep[k]===undefined)delete process.env[k];else process.env[k]=keep[k]}}});

// ---- Three warehouse areas and the live check at checkout (Jonah, 10 Dec 2026: "a eastern and a western and a china warehouse
// area, that copies the inventory of JKL and ERP … almost fully autonomous and nearly exactly like dropshipping") ----
const setJklWest=on=>{PAGES['https://mia.jklchemtech.com/products/112']=jklProduct([{id:5001,sku:'JK-US-TR5',price:48,has_stock:on,is_sold_out:!on,variants:['0']}],['5mg*10vials'])};
const buyer={name:'Wes Buyer',email:'wes@example.test',phone:'555',address:{line1:'9 Oak St',city:'Reno',state:'NV',zip:'89501',country:'US'},adult:true,research:true};
test('a site with no address of its own never sends from Glow Lab: the email is held, then goes out once the address is set',async()=>{
 const id='BJP-AAAAAA0001',keep=process.env.SUPPLY_EMAIL_FROM_BEIJING;delete process.env.SUPPLY_EMAIL_FROM_BEIJING;delete process.env.SUPPLY_EMAIL_FROM;
 const o={id,site:'beijing',status:'paid',created:1,paid:2,name:'Fixture Buyer',email:'buyer@example.com',region:'CN',lines:[{name:'Tirz',spec:'5 mg',count:10,qty:1,supplier:'ERP'}],total_cents:1000,shipping_cents:100};
 const read=()=>transaction(s=>s.get('supply_orders',id)),sent=()=>mails.filter(x=>x.subject.includes(id));
 try{await transaction(s=>s.put('supply_orders',id,o));await S._tell(o,'paid');await S._tell(o,'paid');await S.sendHeld();
  assert.equal(sent().length,0,'nothing leaves without the site’s own address');assert.equal((await read()).mail_held.length,1,'held once');
  process.env.SUPPLY_EMAIL_FROM_BEIJING='orders@beijingpeptides.com';await S.sendHeld();await S.sendHeld();
  assert.equal(sent().length,1);assert.equal(sent()[0].from,'Beijing Peptides <orders@beijingpeptides.com>');assert.equal(String(sent()[0].reply_to),'orders@beijingpeptides.com');assert.equal((await read()).mail_held,undefined);
  assert.ok(!mails.some(x=>/Beijing|Shanghai|B2B/.test(x.from)&&/team@example/.test(x.from+x.reply_to)),'no supplier-site email ever used the store’s own address');
 }finally{if(keep===undefined)delete process.env.SUPPLY_EMAIL_FROM_BEIJING;else process.env.SUPPLY_EMAIL_FROM_BEIJING=keep;await transaction(s=>s.delete?s.delete('supply_orders',id):s.put('supply_orders',id,{...o,status:'canceled',paid:0}))}});
test('a site with its own email key uses it for its own mail only; the key itself is never saved',async()=>{
 const id='BJP-AAAAAA0002',o={id,site:'beijing',status:'paid',created:1,paid:2,name:'Fixture Buyer',email:'buyer@example.com',region:'CN',lines:[{name:'Tirz',spec:'5 mg',count:10,qty:1,supplier:'ERP'}],total_cents:1000,shipping_cents:100};
 process.env.SUPPLY_EMAIL_FROM_BEIJING='orders@beijingpeptides.com';process.env.SUPPLY_RESEND_KEY_BEIJING='fixture-beijing-key';
 try{await transaction(s=>s.put('supply_orders',id,o));await S._tell(o,'paid');assert.equal(mailKeys.at(-1),'Bearer fixture-beijing-key');
  const job=await transaction(s=>s.get('email_outbox','supply-paid-'+id));assert.equal(job.status,'accepted');assert.ok(!JSON.stringify(job).includes('fixture-beijing-key'));
  await S._tell({...o,id:'SHP-AAAAAA0002',site:'shanghai'},'paid');assert.equal(mailKeys.at(-1),'Bearer fixture-only','a site without a key uses the store’s');
 }finally{delete process.env.SUPPLY_EMAIL_FROM_BEIJING;delete process.env.SUPPLY_RESEND_KEY_BEIJING;await transaction(s=>s.put('supply_orders',id,{...o,status:'canceled',paid:0}))}});
test('three areas on every site: China, USA West and USA East, each a copy of what both suppliers hold in that warehouse',async()=>{
 PAGES['https://emmy.erppeptide.shop/warehouses/4']=erp(4,[['411','Reta',[['10mg*10vials','4001','EMMY-DE-RT10',12,70]]]]);
 PAGES['https://mia.jklchemtech.com/warehouses/4']=jklList([['https://mia.jklchemtech.com/products/e-7','Reta']]);PAGES['https://mia.jklchemtech.com/products/e-7']=jklProduct([{id:7001,sku:'JK-E-RT10',price:66,has_stock:true,is_sold_out:false,variants:['0']}],['10mg*10vials']);
 assert.equal((await C.sync({force:true})).status,'ok');
 await call('/admin/supply/settings',{shipping:{CN:65,USW:55,USE:55}},owner);
 for(const host of ['shanghai.localhost','beijing.localhost','b2b.localhost']){const v=(await call('/supply/site',null,null,{...SH,host})).body;
  assert.deepEqual(v.regions.map(r=>[r.id,r.name,r.shipping_cents]),[['CN','China',6500],['USW','USA West',5500],['USE','USA East',5500]],host);
  const east=v.items.filter(i=>i.region==='USE'),west=v.items.filter(i=>i.region==='USW');assert.deepEqual(east.map(i=>i.name+' '+i.spec),['Retatrutide 10 mg']);assert.equal(east[0].price_cents,8750,'ERP Delaware $70 × 1.25; JKL East $66 is not used any more');
  assert.ok(west.some(i=>i.name==='Tirzepatide')&&!west.some(i=>i.name==='Retatrutide'),'West lists only what the West warehouses hold')}
 const cat=await C.current(),e=cat.items.find(i=>i.key==='retatrutide-10mg-10-use');assert.equal(e.best.warehouse_name,'USA (Delaware)');assert.deepEqual(e.alts.map(a=>a.supplier+' '+a.warehouse_name),['ERP USA (Delaware)']);
 await assert.rejects(call('/supply/order',{...buyer,region:'USE',address:{...buyer.address,country:'CA'},items:[{key:'retatrutide-10mg-10-use',qty:1}]},null,SH),/U\.S\. addresses only/);
 await assert.rejects(call('/supply/order',{...buyer,region:'USE',items:[{key:'tirzepatide-5mg-10-usw',qty:1}]},null,SH),/does not ship from USA East/);
 await assert.rejects(call('/supply/order',{...buyer,region:'US',items:[{key:'tirzepatide-5mg-10-usw',qty:1}]},null,SH),/Choose where it ships from/)});
test('a shipping price saved for "US" before the split covers both U.S. areas until each has its own',async()=>{
 const keep=await transaction(s=>s.get('settings','supply_settings'));
 await transaction(async s=>{const st=await s.get('settings','supply_settings');st.shipping={CN:6500,US:5500};await s.put('settings','supply_settings',st)});
 const v=(await call('/supply/site',null,null,SH)).body;assert.deepEqual(v.regions.map(r=>[r.id,r.shipping_cents]),[['CN',6500],['USW',5500],['USE',5500]]);
 assert.deepEqual((await call('/admin/supply',null,owner)).body.settings.shipping,{CN:6500,USW:5500,USE:5500});
 await transaction(s=>s.put('settings','supply_settings',keep))});
test('live check at checkout: ERP’s price changed since the last copy, so the buyer keeps the price they were shown and the catalog takes the new one',async()=>{
 PAGES['https://emmy.erppeptide.shop/warehouses/3']=erp(3,[['111','Tirz',[['5mg*10vials','3001','EMMY-US-TR5',5,56]]]]); // ERP Portland went from $52 to $56
 const before=Object.keys(B.invoices).length,r=(await call('/supply/order',{...buyer,region:'USW',items:[{key:'tirzepatide-5mg-10-usw',qty:2}]},null,SH)).body;
 const o=await transaction(s=>s.get('supply_orders',r.id));assert.equal(o.lines[0].supplier,'ERP');assert.equal(o.lines[0].warehouse_name,'USA (Portland)');assert.equal(o.lines[0].supplier_code,'EMMY-US-TR5');assert.equal(o.lines[0].cost_cents,5600);
 assert.equal(o.lines[0].unit_cents,6500,'the buyer keeps the price they were shown');assert.equal(o.total_cents,2*6500+5500);assert.deepEqual(o.stock_check.switched,[],'there is nobody to switch to any more');assert.equal(o.stock_check.live,true);
 assert.equal(Object.keys(B.invoices).length,before+1);const it=(await C.current()).items.find(i=>i.key==='tirzepatide-5mg-10-usw');assert.equal(it.best.supplier,'ERP');assert.equal(it.price_cents,7000,'the saved catalog takes the new price for the next visitor');
 const rec=(await call('/admin/supply',null,owner)).body.recent.find(x=>x.id===r.id);assert.equal(rec.switched,'');assert.equal(rec.checked_live,true)});
test('live check: nobody has it any more, so the buyer is told before paying and the saved catalog shows it sold out',async()=>{
 PAGES['https://emmy.erppeptide.shop/warehouses/3']=erp(3,[['111','Tirz',[['5mg*10vials','3001','EMMY-US-TR5',0,52]]]]);const before=Object.keys(B.invoices).length;
 await assert.rejects(call('/supply/order',{...buyer,region:'USW',items:[{key:'tirzepatide-5mg-10-usw',qty:1}]},null,SH),e=>e.status===409&&/just sold out at the warehouse/.test(e.message));
 assert.equal(Object.keys(B.invoices).length,before,'no invoice was made');assert.equal((await C.current()).items.find(i=>i.key==='tirzepatide-5mg-10-usw').in_stock,false);
 assert.equal((await call('/supply/site',null,null,SH)).body.items.find(i=>i.key==='tirzepatide-5mg-10-usw').in_stock,false)});
test('live check: a supplier site that does not answer never stops a sale; the order is marked not checked live',async()=>{
 const key='retatrutide-10mg-10-use';C._setFetch(async()=>{throw new Error('timeout')});
 try{const r=(await call('/supply/order',{...buyer,region:'USE',items:[{key,qty:1}]},null,SH)).body,o=await transaction(s=>s.get('supply_orders',r.id));
  assert.equal(o.status,'awaiting_payment');assert.equal(o.lines[0].supplier,'ERP');assert.equal(o.stock_check.live,false);assert.equal(o.total_cents,8750+5500);
  assert.equal((await call('/admin/supply',null,owner)).body.recent.find(x=>x.id===r.id).checked_live,false)}
 finally{C._setFetch(async url=>PAGES[url]!==undefined?{ok:true,status:200,text:async()=>PAGES[url]}:{ok:false,status:404,text:async()=>''})}});
test('a catalog saved before the split is rebuilt on the next tick, and the pages know the three areas',async()=>{
 await transaction(async s=>{const c=await s.get('integrations',C.KEY);delete c.v;c.at=Math.floor(Date.now()/1000);await s.put('integrations',C.KEY,c)});
 assert.equal((await C.sync()).status,'ok','an old-shape catalog is not treated as fresh');assert.equal((await C.current()).v,C.V);assert.equal((await C.sync()).status,'fresh');
 const js=fs.readFileSync(path.join(__dirname,'../../store-next/supply.js'),'utf8'),adm=fs.readFileSync(path.join(__dirname,'../../store-next/supply-admin.html'),'utf8');
 assert.match(js,/USW:\{flag:'🇺🇸',name:'USA West Hub'[^}]*slug:'usa-west'\},USE:\{flag:'🇺🇸',name:'USA East Hub'[^}]*slug:'usa-east'\}/);assert.match(js,/\\\/warehouse\\\/\(\[a-z-\]\+\)/);
 assert.match(adm,/\['USW','USA West'\],\['USE','USA East'\]/)});
// Beijing marathon, 10 Dec 2026: live sizes like "60mg*6vials (CFDA certification)" printed the raw supplier text and said "kit of 10".
test('a note in brackets after the size keeps the right vial count and a clean label',()=>{
 assert.deepEqual(C.parseSpec('60mg*6vials (CFDA certification)'),{label:'60 mg (CFDA certification)',count:6,promo:false,key:'60mg(cfdacertification)'});
 assert.deepEqual(C.parseSpec('10mg*10vials (lyophilized powder)'),{label:'10 mg (lyophilized powder)',count:10,promo:false,key:'10mg(lyophilizedpowder)'});
 assert.equal(C.parseSpec('1200 mg*10vials (CFDA certification)').label,'1200 mg (CFDA certification)');
 assert.deepEqual(C.parseSpec('5mg*10vials'),{label:'5 mg',count:10,promo:false,key:'5mg'});assert.equal(C.parseSpec('20mg*5vials').count,5);assert.equal(C.parseSpec('111: 10mg*10vials · Promo').promo,true);
});
test('other supplier size text seen live: Chinese tags, stray marks, repeated sizes and per-mL strengths read cleanly',()=>{
 assert.deepEqual([C.parseSpec('60mg*6vials 国标').label,C.parseSpec('60mg*6vials 国标').count],['60 mg',6]);
 assert.equal(C.parseSpec('1200mg*10vials国标').label,'1200 mg');assert.equal(C.parseSpec('10mg*10vials: 10 mg').label,'10 mg');assert.equal(C.parseSpec('10mg*10vials?').label,'10 mg');
 assert.equal(C.parseSpec('10 ml*150.3 mg/ml/vial').label,'10 ml (150.3 mg/ml)');assert.equal(C.parseSpec('10 ml*865 mg/vial').label,'10 ml (865 mg)');assert.equal(C.parseSpec('10 ml*1 mg/ml').label,'10 ml (1 mg/ml)');
 assert.equal(C.niceName('BPC157 Double Chamber Cartridge'),'BPC-157 Double Chamber Cartridge');
});
test('a per-mL strength with a vial count after it reads cleanly too',()=>{
 assert.deepEqual([C.parseSpec('10ml*150.3mg/ml/vial*10vials').label,C.parseSpec('10ml*150.3mg/ml/vial*10vials').count],['10 ml (150.3 mg/ml)',10]);
 assert.equal(C.parseSpec('10ml*865mg/vial*10vials').label,'10 ml (865 mg)');assert.equal(C.parseSpec('5mg+5mg*10vials').label,'5 mg + 5 mg');
});

test('dashboard: page views and carts are counted per site without keeping an IP, a cart that checks out is marked, and the owner sees sales, profit, orders, kits and visitors',async()=>{
 const D=require('../../netlify/functions/lib/supply-dashboard.cjs'),ev=(b,ip='203.0.113.7',ua='Mozilla/5.0 (iPhone)')=>call('/supply/event',b,null,{...SH,'cf-connecting-ip':ip,'user-agent':ua});
 await ev({kind:'view',page:'home',vid:'visitorAAAA1',ref:'https://www.google.com/search'});await ev({kind:'view',page:'warehouse',vid:'visitorAAAA1'});await ev({kind:'view',page:'home',vid:'visitorBBBB2',ref:'https://shanghaipeptides.store/x'},'198.51.100.9');
 await ev({kind:'view',page:'home',vid:'botbotbot1'},'192.0.2.1','Googlebot/2.1');await ev({kind:'view',page:'home',vid:'x'.repeat(10)},'192.0.2.2');
 const cat=await C.current(),st=await transaction(s=>s.get('settings','supply_settings')),it=cat.items.find(i=>i.in_stock&&i.region==='USW')||cat.items.find(i=>i.in_stock);
 await ev({kind:'cart',vid:'visitorAAAA1',cid:'cartcartcart1',items:[{key:it.key,qty:2},{key:'not-a-kit',qty:1}]});
 await ev({kind:'cart',vid:'visitorBBBB2',cid:'cartcartcart2',items:[{key:it.key,qty:1}]},'198.51.100.9');
 const day=D.etDay(Math.floor(Date.now()/1000)),raw=JSON.stringify(await transaction(s=>s.list('supply_stats')))+JSON.stringify(await transaction(s=>s.list('supply_carts')));
 assert.ok(!/203\.0\.113\.7|198\.51\.100\.9|visitorAAAA1|cartcartcart1|iPhone/.test(raw),'no IP, user agent or raw id is stored');
 await assert.rejects(call('/admin/supply/dashboard'),e=>e.status===401||e.status===403);
 let v=(await call('/admin/supply/dashboard',null,owner)).body;const f=v.funnel.shanghai.today;
 assert.equal(f.visitors,3,'two people + one more browser; the bot is left out');assert.equal(f.views,4);assert.equal(f.cart_visitors,2);assert.deepEqual(f.refs,[['google.com',1]],'its own domain is not a source');assert.equal(f.pages.warehouse,1);
 assert.equal(v.funnel.beijing.today.visitors,0,'each site counts its own');assert.equal(v.funnel.all.today.visitors,3);
 const c1=v.carts.find(c=>c.items[0].qty===2);assert.equal(c1.items.length,1,'unknown kits are dropped');assert.equal(c1.value_cents,it.price_cents*2);assert.equal(c1.order,'');
 const sh=v.orders.find(o=>o.id===orderId);assert.equal(sh.status,'shipped');assert.equal(sh.cost_cents,15600);assert.equal(sh.profit_cents,21000-15600);assert.equal(sh.lines[0].supplier,'ERP');assert.equal(sh.address.city,'Austin');
 const row=v.daily.find(x=>x.site==='shanghai'&&x.day===D.etDay(sh.paid));assert.ok(row.sales_cents>=21000&&row.cost_cents>=15600&&row.paid>=1);
 assert.deepEqual(v.sites.map(s=>s.id),['shanghai','beijing','b2b']);assert.deepEqual(v.periods.map(p=>p.id),['today','d7','d30','d90','all']);assert.equal(v.periods[0].from,day);
 // the buyer checks out from that cart: it shows as checked out, and later cart changes under that id don't reopen it
 assert.ok(st.open,'checkout is open in this test');{const r=(await call('/supply/order',{name:'Cart Buyer',email:'cart@example.test',address:{line1:'2 Main St',city:'Austin',state:'TX',zip:'78701',country:it.region==='CN'?'GB':it.region==='CA'?'CA':'US'},region:it.region,items:[{key:it.key,qty:2}],adult:true,research:true,cid:'cartcartcart1'},null,SH)).body;
  v=(await call('/admin/supply/dashboard',null,owner)).body;assert.equal(v.carts.find(c=>c.order===r.id).value_cents,it.price_cents*2);assert.equal(v.funnel.shanghai.today.checkouts>=1,true);
  await ev({kind:'cart',vid:'visitorAAAA1',cid:'cartcartcart1',items:[]});assert.ok((await call('/admin/supply/dashboard',null,owner)).body.carts.some(c=>c.order===r.id))}
 // one address cannot flood the counts
 for(let i=0;i<30;i++)await ev({kind:'cart',vid:'floodflood'+i,cid:'floodcart'+String(i).padStart(3,'0'),items:[{key:it.key,qty:1}]},'192.0.2.50');
 assert.ok((await call('/admin/supply/dashboard',null,owner)).body.carts.length<=2+1+25)});

test('Glow sales totals: a paid supplier-site order counts on the day its payment settled; unpaid and canceled ones never, Zader never, and no buyer comes along',async()=>{
 const sup=await transaction(s=>S.salesRows(s)),d=(await call('/admin/data',null,owner)).body;assert.ok(sup.length>=1&&sup.some(x=>x.id===orderId));assert.deepEqual(d.supply_sales,sup);
 assert.ok(sup.every(x=>x.status==='paid'&&x.supply&&x.created>0&&!x.customer&&!x.email&&!x.name));const all=await transaction(s=>s.list('supply_orders'));assert.equal(sup.length,all.filter(o=>['paid','placed','shipped'].includes(o.status)&&o.paid).length);
 assert.deepEqual((await handle({path:'/admin/data',method:'GET',headers:{...H,cookie:owner,'x-admin-brand':'zader'},body:{}})).body.supply_sales,[]);
 const P=require('../../netlify/functions/lib/pulse.cjs').pulse,t=1766430000,glow=[{id:'GLP-1',created:t-60,status:'paid',is_test:false,total:1000}];
 const p=P({orders:glow,supply:[{created:t-30,total:43125,supply:true},{created:t-86400-30,total:500,supply:true}],t});assert.equal(p.sales_cents,44125);assert.equal(p.orders,2);assert.equal(p.yday_cents,500);assert.equal(p.to_pack,1,'nothing extra to pack');assert.equal(P({orders:glow,t}).sales_cents,1000)});

test('dashboard front end: the supplier sites send page views and carts, the order carries its cart id, Management has the view',()=>{
 const js=fs.readFileSync(path.join(__dirname,'../../store-next/supply.js'),'utf8'),app=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');
 assert.match(js,/\/api\/supply\/event/);assert.match(js,/kind:'view'/);assert.match(js,/kind:'cart'/);assert.match(js,/cid:cid\(\)\}\)/);assert.ok(!/userAgent|navigator\.language/.test(js),'nothing about the device is sent');
 assert.match(app,/view'\)==='supplier-sites'/);assert.match(app,/view=supplier-sites">Supplier orders/);assert.match(app,/packing\.html">Packing Check<\/a>\$\{BR\(\)\.id==='glow'\?`<a class="button" href="\/store-next\/admin\?view=supplier-sites">Supplier orders/,'one tap from the top of Management, next to Packing Check');assert.match(app,/data-so-open=/);assert.ok(!/#glow=[^`]*(name|address|email)/.test(app.match(/#glow='\+[^`]{0,120}/)[0].replace('l.sku','')),'the link never carries the buyer');for(const t of ['Sales &amp; profit','Every order','Top kits &amp; buyers','Visitors &amp; carts'].map(x=>x.replace(/&amp;/g,'&')))assert.ok(app.includes("'"+t+"'"),t)});
