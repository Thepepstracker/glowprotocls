'use strict';
// Affiliate payouts + wake up the quiet ones (Jonah, 6 Dec 2026). Under $150 → Glow Points; $150+ → the affiliate picks
// points (25% more) or cash by Zelle/Venmo/Cash App; monthly on the 1st; only paid + delivered orders count; cash is sent by
// Jonah and GoAffPro is told only when he marks it sent; nothing is ever paid twice.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aff-pay-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-aff-payouts-session-secret-long',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs');
const P=require('../../netlify/functions/lib/affiliate-payouts.cjs'),N=require('../../netlify/functions/lib/affiliate-nudge.cjs');
const mails=[];const oldFetch=global.fetch;global.fetch=async(url,opts)=>{if(String(url).includes('resend.com')){mails.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'m'+mails.length})}}throw new Error('unexpected fetch '+url)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const H={'x-store-request':'1',host:'127.0.0.1:8787'},call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const T=Math.floor(Date.now()/1000),D=86400;
// GoAffPro, faked: affiliates, their orders, and the unpaid commission lines.
const AFF=[{id:'11',name:'Carla Peace',email:'carla@example.test',status:'approved',coupon:'CARLA',ref_code:'carla'},{id:'22',name:'Tiffany Blount',email:'tiff@example.test',status:'approved'},
 {id:'33',name:'Nora New',first_name:'Nora',email:'nora@example.test',status:'approved',coupon:'NORA15'},{id:'44',name:'Quinn Quiet',email:'quinn@example.test',status:'approved'}];
const GO=[{id:'901',affiliate_id:'11',number:'GLP-DELIVERED1',commission:9000,created:T-10*D,status:'approved'},{id:'902',affiliate_id:'11',number:'GLP-ONTHEWAY01',commission:2000,created:T-2*D,status:'approved'},
 {id:'903',affiliate_id:'22',number:'GLP-BIGORDER01',commission:20000,created:T-9*D,status:'approved'},{id:'904',affiliate_id:'22',number:'1450',commission:1000,created:T-60*D,status:'approved'},{id:'905',affiliate_id:'11',number:'GLP-CANCELED01',commission:500,created:T-9*D,status:'approved'}];
let TX=[{tx_id:1,affiliate_id:11,amount:90,event_type:'order',entity_type:'order',entity_id:901,created_at:new Date((T-10*D)*1000).toISOString()},
 {tx_id:2,affiliate_id:11,amount:20,event_type:'order',entity_type:'order',entity_id:902,created_at:new Date((T-2*D)*1000).toISOString()},
 {tx_id:3,affiliate_id:22,amount:200,event_type:'order',entity_type:'order',entity_id:903,created_at:new Date((T-9*D)*1000).toISOString()},
 {tx_id:4,affiliate_id:22,amount:10,event_type:'order',entity_type:'order',entity_id:904,created_at:new Date((T-60*D)*1000).toISOString()},
 {tx_id:5,affiliate_id:11,amount:5,event_type:'order',entity_type:'order',entity_id:905,created_at:new Date((T-9*D)*1000).toISOString()}];
const gaCalls=[];let gaFail=false;
P._setGa(async(p,body,method)=>{gaCalls.push([method||'GET',p.split('?')[0],body]);if(p.startsWith('/admin/payments/transactions/unpaid'))return{transactions:TX};
 if(p==='/admin/payments'&&method==='POST'){if(gaFail)throw new Error('GoAffPro down');const ids=new Set(body.payments[0].tx_ids);TX=TX.filter(x=>!ids.has(x.tx_id));return{payments:[{id:77}]}}throw new Error('unexpected GoAffPro '+p)});
const order=(id,x)=>({id,is_test:false,brand:'glow',created:T-12*D,paid:T-12*D,status:'shipped',total:30000,customer:{name:'B',email:'b@x.test'},items:[{id:1,name:'KPV · 10 mg',quantity:2}],...x});
test('setup',async()=>{await transaction(async s=>{await require('../../tools/store/seed-data.cjs').seed(s);
 await s.put('integrations','goaffpro_partners',{id:'goaffpro_partners',at:T+3600,affiliates:AFF,orders:GO,traffic:{},errors:{}});
 for(const o of [order('GLP-DELIVERED1',{delivery:{delivered:true}}),order('GLP-ONTHEWAY01',{shipment:{label_created_at:T-2*D},delivery:{state:'in_transit'}}),order('GLP-BIGORDER01',{delivery:{state:'delivered'}}),order('GLP-CANCELED01',{status:'canceled'})])await s.put('orders',o.id,o);
 await s.put('affiliates','carla',{slug:'carla-peace',name:'Carla Peace',goaffpro_id:'11',active:true,brand:'glow'});await s.put('affiliates','nora',{slug:'nora-new',name:'Nora New',goaffpro_id:'33',active:true,brand:'glow'})})});

test('only paid + delivered commission pays now; the rest waits with a reason',async()=>{
 const x=await transaction(async s=>({orders:await s.list('orders')}));const tx=TX.map(t=>({tx_id:t.tx_id,gid:String(t.affiliate_id),cents:Math.round(t.amount*100),event:t.event_type,entity:t.entity_type,entity_id:String(t.entity_id),number:'',created:Math.floor(Date.parse(t.created_at)/1000)}));
 const plan=P.plan({tx,cache:{affiliates:AFF,orders:GO},orders:x.orders,prefs:{}});const carla=plan.find(r=>r.gid==='11'),tiff=plan.find(r=>r.gid==='22');
 assert.equal(carla.due_cents,9000,'delivered only');assert.equal(carla.waiting_cents,2500,'on its way + canceled wait');assert.equal(carla.cash_ok,false);assert.equal(carla.method,'points');assert.equal(carla.points,2250,'$90 × 25');assert.equal(carla.points_value_cents,11250,'$112.50 to spend');
 assert.equal(tiff.due_cents,21000,'delivered + the old WooCommerce-era sale');assert.equal(tiff.cash_ok,true);assert.equal(tiff.method,'points','points unless they pick cash');
 assert.equal(P.pointsFor(15000),3750);assert.equal(P.pointsValue(3750),18750,'$150 → $187.50')});

test('cash details are checked; $150+ with cash chosen goes to Send these',async()=>{
 assert.equal(P.handleOk('zelle','(404) 555-0123'),'404-555-0123');assert.equal(P.handleOk('zelle','me@x.co'),'me@x.co');assert.equal(P.handleOk('venmo','tiff-b'),'@tiff-b');assert.equal(P.handleOk('cashapp','$Tiff'),'$Tiff');assert.equal(P.handleOk('venmo','a b'),null);
 await assert.rejects(transaction(s=>P.choose(s,{id:'22'},{method:'cash',via:'venmo',handle:'x'})),/Venmo @username/);
 const r=await transaction(s=>P.choose(s,{id:'22'},{method:'cash',via:'venmo',handle:'tiff-b'}));assert.deepEqual(r.choice,{method:'cash',via:'venmo',handle:'@tiff-b'});
 const v=await P.partnerView({id:'22'});assert.equal(v.due_cents,21000);assert.equal(v.cash_ok,true);assert.equal(v.choice.method,'cash');assert.equal(v.points,5250);assert.equal(v.bonus_pct,25);assert.match(v.next.text,/1$/)});

test('payout day: points go onto the Glow account and GoAffPro is told; cash waits for Mark sent; a rerun pays nothing twice',async()=>{
 const jan1=Math.floor(Date.parse('2027-01-01T10:00:00-05:00')/1000),dec31=Math.floor(Date.parse('2026-12-31T10:00:00-05:00')/1000),early=Math.floor(Date.parse('2027-01-01T08:00:00-05:00')/1000);
 assert.equal((await P.run({t:dec31})).status,'waiting');assert.equal((await P.run({t:early})).status,'waiting','not before 9 AM');
 gaCalls.length=0;mails.length=0;const r=await P.run({t:jan1});assert.equal(r.status,'ok');assert.equal(r.paid_points,1);assert.equal(r.to_send,1);
 const w=await transaction(s=>s.get('rewards_wallets',accounts.hash('carla@example.test')));assert.equal(w.balance,2750,'Carla on Jan 1: $90 delivered + $20 shipped 3+ weeks ago = $110 → 2,750 points; the canceled one never');
 assert.equal((await transaction(s=>s.get('customers',accounts.hash('carla@example.test')))).verified,false,'an account waits for her to set a password');
 const posted=gaCalls.filter(c=>c[1]==='/admin/payments');assert.equal(posted.length,1,'GoAffPro told only about the points');assert.deepEqual(posted[0][2].payments[0].tx_ids,[1,2]);assert.equal(posted[0][2].payments[0].payment_method,'Glow Points');assert.equal(posted[0][2].payments[0].amount,110);
 const view=await P.adminView(jan1);assert.equal(view.to_send.length,1);assert.equal(view.to_send[0].handle,'@tiff-b');assert.equal(view.to_send[0].cents,21000);
 assert.ok(mails.some(m=>m.to.includes('carla@example.test')&&/2,750 Glow Points/.test(m.subject)));assert.ok(mails.some(m=>m.to.includes('tiff@example.test')&&/\$210\.00 by Venmo/.test(m.subject)));
 assert.equal((await P.run({t:jan1+600})).status,'done','once a month');
 const again=await P.run({t:jan1+700,force:true});assert.equal(again.paid_points+again.to_send,0,'Tiffany’s cash on the list is not counted again before it is sent');
 // Mark sent → now GoAffPro is told.
 gaCalls.length=0;const m=await P.markSent(view.to_send[0].id,'Jonah');assert.equal(m.goaffpro,true);assert.equal(gaCalls[0][2].payments[0].payment_method,'Venmo');assert.deepEqual(gaCalls[0][2].payments[0].tx_ids.sort(),[3,4]);
 await assert.rejects(P.markSent('nope','Jonah'),e=>e.status===404)});

test('GoAffPro down: the points stay added once, GoAffPro is told later',async()=>{
 TX.push({tx_id:9,affiliate_id:11,amount:40,event_type:'order',entity_type:'order',entity_id:901,created_at:new Date((T-10*D)*1000).toISOString()});gaFail=true;
 const feb1=Math.floor(Date.parse('2027-02-01T10:00:00-05:00')/1000);const r=await P.run({t:feb1});assert.equal(r.paid_points,1);
 const w=await transaction(s=>s.get('rewards_wallets',accounts.hash('carla@example.test')));assert.equal(w.balance,2750+1000);
 assert.equal((await P.run({t:feb1+60,force:true})).paid_points,0,'not paid twice while GoAffPro is down');
 gaFail=false;await transaction(async s=>{for(const x of await s.list('aff_payouts'))if(x.goaffpro_error){x.goaffpro_tried=0;await s.put('aff_payouts',x.id,x)}});assert.equal(await P.retryGoAffPro(),1);
 assert.ok((await transaction(s=>s.get('aff_payouts','2027-02:11'))).goaffpro_at)});

test('routes: owner sees payouts; the Affiliate Manager cannot, but can wake up the quiet ones (once per 14 days)',async()=>{
 const owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}));const v=(await call('/admin/partners/payouts',null,owner)).body;assert.ok(v.next.date);
 await assert.rejects(call('/admin/partners/payouts/run',{confirm:'nope'},owner),/Type PAY/);
 const pw=await accounts.passwordHash('holly long passphrase 1');await transaction(s=>s.put('staff',accounts.hash('holly@example.test'),{id:accounts.hash('holly@example.test'),name:'Holly',email:'holly@example.test',active:true,verified:true,auth_version:1,password:pw,role:'affiliate_manager'}));
 const holly=cookieOf(await call('/admin/login',{email:'holly@example.test',password:'holly long passphrase 1'}));
 await assert.rejects(call('/admin/partners/payouts',null,holly),e=>e.status===403);await assert.rejects(call('/admin/partners/payouts/sent',{id:'x'},holly),e=>e.status===403);
 mails.length=0;const r=(await call('/admin/partners/nudge',{ids:['33','44','99'],kind:'starter'},holly)).body;assert.equal(r.sent,2);assert.equal(r.skipped.length,1);
 const nora=mails.find(m=>m.to.includes('nora@example.test'));assert.match(nora.subject,/Your Glow Lab link is ready, Nora/);assert.match(nora.html,/store-next\/nora-new/);assert.match(nora.html,/NORA15/);
 const again=(await call('/admin/partners/nudge',{ids:['33'],kind:'quiet'},owner)).body;assert.equal(again.sent,0);assert.match(again.skipped[0].why,/nudged 0 days ago/);
 const q=N.content('quiet',{name:'Quinn Quiet'},'https://glowglps.com/store-next/quinn','Q10',['KLOW','GLP-2T']);assert.match(q.subject,/We miss you, Quinn/);assert.ok(q.lines.join(' ').includes('KLOW, GLP-2T'));
 for(const l of [...q.lines,...N.content('starter',{name:'A'},'L','',[]).lines])assert.doesNotMatch(l,/\b(cure|treat|weight loss|heal|dose|inject)/i,'no health claims')});

// 9 Dec 2026: the live Payouts tab showed nothing coming up for Jan 1 while GoAffPro showed commission earned in the last 30 days.
test('an empty unpaid list never passes quietly when GoAffPro shows commission earned in the last 30 days',async()=>{
 const keep=TX;
 await transaction(async s=>{const c=await s.get('integrations','goaffpro_partners');c.affiliates=c.affiliates.map((a,i)=>({...a,commission_30_cents:i?0:39556}));await s.put('integrations','goaffpro_partners',c)});
 TX=[];await P.unpaid({force:true});let v=await P.adminView();assert.equal(v.lines,0);assert.match(v.warn,/lists no unpaid commission right now, but it shows \$395\.56 earned in the last 30 days/);assert.doesNotMatch(v.warn,/no list of lines/);
 // GoAffPro answering in another shape (no "transactions" list) is named, not read as "nothing owed".
 P._setGa(async p=>{if(p.startsWith('/admin/payments/transactions/unpaid'))return{result:[],total:0};throw new Error('unexpected '+p)});
 await P.unpaid({force:true});v=await P.adminView();assert.match(v.warn,/its answer had no list of lines: result, total/);
 // With lines to pay there is no warning.
 P._setGa(async p=>{if(p.startsWith('/admin/payments/transactions/unpaid'))return{transactions:keep.length?keep:[{tx_id:99,affiliate_id:11,amount:5,event_type:'order',entity_type:'order',entity_id:901,created_at:new Date().toISOString()}]};throw new Error('unexpected '+p)});
 await P.unpaid({force:true});v=await P.adminView();assert.equal(v.warn,'');assert.ok(v.lines>0);
});
