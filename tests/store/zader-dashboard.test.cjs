'use strict';
// Zader's dashboard is 100% Zader's (Jonah, 10 Dec 2026: "making sure the dashboard is 100% off of glows"). Both stores
// are seeded with orders, a subscription, a customer, emails, a held order and a goal; then every Management screen is
// asked for as Zader and must not carry one Glow order number, customer, dollar or email.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'zader-dash-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-zader-dash-session-secret-long-x',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),scope=require('../../netlify/functions/lib/brand-scope.cjs');
const call=(p,b,cookie,headers={})=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'glowglps.com',...(cookie?{cookie}:{}),...headers},body:b||{}});
const Z={'x-admin-brand':'zader'},now=Math.floor(Date.now()/1000),day=new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),month=day.slice(0,7);
let owner,glowP,zaderP;
const order=(id,brand,email,name,x={})=>({id,brand,created:now-600,status:'paid',paid:now-300,is_test:false,total:12300,subtotal:11500,discount:0,shipping:800,tax:0,verified_payment_cents:12300,payment_method:'zelle',customer:{name,email,address1:'1 Main St',city:'Austin',state:'TX',zip:'78701'},items:[{id:(brand==='zader'?zaderP:glowP).id,name:(brand==='zader'?zaderP:glowP).name,quantity:1,price:11500}],...x});
before(async()=>{await transaction(seed);owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 const first=(await call('/admin/data',null,owner,Z)).body; // opening Zader once creates its catalog
 glowP=first.products.find(p=>(p.brand||'glow')==='glow'&&p.active);zaderP=first.products.find(p=>p.brand==='zader'&&p.active);
 await transaction(async s=>{
  await s.put('customers','cust-glow',{id:'cust-glow',name:'Gloria Glowbuyer',email:'gloria@glow-only.test',verified:true,created:now-9000});
  await s.put('customers','cust-zader',{id:'cust-zader',name:'Zed Zaderbuyer',email:'zed@zader-only.test',verified:true,created:now-9000});
  await s.put('orders','GLP-AAAA000001',order('GLP-AAAA000001','glow','gloria@glow-only.test','Gloria Glowbuyer',{customer_id:'cust-glow'}));
  await s.put('orders','GLP-AAAA000002',order('GLP-AAAA000002','glow','gary@glow-only.test','Gary Glowbuyer',{status:'awaiting_payment',paid:0,hold:{lines:[{id:glowP.id,quantity:1,waiting_id:'w1'}]}}));
  await s.put('orders','ZDR-BBBB000001',order('ZDR-BBBB000001','zader','zed@zader-only.test','Zed Zaderbuyer',{customer_id:'cust-zader',total:20000,verified_payment_cents:20000,hold:{lines:[{id:zaderP.id,quantity:1,waiting_id:'w1'}]}}));
  await s.put('rewards_ledger','cust-zader:a',{id:'cust-zader:a',customer_id:'cust-zader',kind:'earned',points:50,order_id:'GLP-AAAA000009',note:'x',created:now});
  await s.put('rewards_ledger','cust-zader:b',{id:'cust-zader:b',customer_id:'cust-zader',kind:'earned',points:200,order_id:'ZDR-BBBB000001',note:'x',created:now});
  await s.put('rewards_ledger','cust-glow:a',{id:'cust-glow:a',customer_id:'cust-glow',kind:'earned',points:115,order_id:'GLP-AAAA000001',note:'x',created:now});
  await s.put('subscriptions','SUB-GLOW0001',{id:'SUB-GLOW0001',status:'active',every:'1m',next_date:day,created:1,customer:{name:'Gloria Glowbuyer',email:'gloria@glow-only.test'},items:[{id:glowP.id,quantity:1}]});
  await s.put('coupons','GLOWTEN',{code:'GLOWTEN',active:1,value:10,kind:'percent',max_uses:5});await s.put('coupons','ZADERTEN',{brand:'zader',code:'ZADERTEN',active:1,value:10,kind:'percent',max_uses:5});
  await s.put('manual_shipments','SHIP-GLOW000001',{id:'SHIP-GLOW000001',status:'open',created:now,order_id:'GLP-AAAA000001',to:{name:'Gloria Glowbuyer'}});
  await s.put('manual_shipments','SHIP-ZADR000001',{id:'SHIP-ZADR000001',status:'open',created:now,order_id:'ZDR-BBBB000001',to:{name:'Zed Zaderbuyer'}});
  await s.put('email_outbox','job-glow',{id:'job-glow',kind:'order',brand:'glow',to:'gloria@glow-only.test',subject:'Glow order GLP-AAAA000001',status:'accepted',created:now,related_id:'GLP-AAAA000001'});
  await s.put('email_outbox','job-zader',{id:'job-zader',kind:'order',brand:'zader',to:'zed@zader-only.test',subject:'Zader order ZDR-BBBB000001',status:'accepted',created:now,related_id:'ZDR-BBBB000001'});
  await s.put('waiting_on','w1',{id:'w1',product_id:glowP.id,name:glowP.name,status:'waiting',created:now});
  await s.put('reviews','GLP-AAAA000001',{id:'GLP-AAAA000001',order_id:'GLP-AAAA000001',rating:5,text:'x',status:'pending',created:now});
  await s.put('inbox_replies','r1',{id:'r1',to:'gloria@glow-only.test',name:'Gloria Glowbuyer',at:now,day,status:'sent',needs_jonah:true,reason:'Check GLP-AAAA000001',orders:['GLP-AAAA000001']});
  await s.put('analytics','day-'+day,{id:'day-'+day,day,s:{direct:{visit:40,bag:6,checkout:2},'zader:direct':{visit:3,bag:1,checkout:0}}});
  await s.put('integrations','goals',{id:'goals',months:{[month]:15000000}});
  const log=await s.get('audit','log')||[];log.push({created:now,action:'paid',order_id:'GLP-AAAA000001'},{created:now,action:'paid',order_id:'ZDR-BBBB000001'});await s.put('audit','log',log)})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const GLOW=/GLP-AAAA|gloria@|gary@|Glowbuyer|SUB-GLOW|GLOWTEN|SHIP-GLOW|job-glow/;
test('Zader Management data: only Zader orders, coupons, boxes, emails and history leave the server',async()=>{
 const z=(await call('/admin/data',null,owner,Z)).body;assert.equal(z.brand.id,'zader');
 assert.deepEqual(z.orders.map(o=>o.id),['ZDR-BBBB000001']);assert.deepEqual(z.coupons.map(c=>c.code),['ZADERTEN']);assert.deepEqual(z.manual_shipments.map(m=>m.id),['SHIP-ZADR000001']);
 assert.deepEqual(z.email.jobs.map(j=>j.to),['zed@zader-only.test']);assert.ok(z.audit.length>=1&&z.audit.every(a=>String(a.order_id).startsWith('ZDR-')));assert.deepEqual(z.goaffpro,{});
 assert.ok(z.products.some(p=>(p.brand||'glow')==='glow')&&z.products.some(p=>p.brand==='zader'),'the shared shelf stays whole (same vials)');
 const rest={...z,products:[],settings:{}};assert.doesNotMatch(JSON.stringify(rest),GLOW)});
test('Glow Management is unchanged: it still gets every box (Packing needs both stores)',async()=>{
 const g=(await call('/admin/data',null,owner)).body;assert.equal(g.brand.id,'glow');assert.ok(g.orders.some(o=>o.id==='GLP-AAAA000001')&&g.orders.some(o=>o.id==='ZDR-BBBB000001'));
 assert.equal(g.coupons.length>=2,true);assert.ok(g.email.jobs.some(j=>j.to==='gloria@glow-only.test'))});
test('Today on Zader: its own goal, visits, subscriptions and reviews; saving a Zader goal never touches Glow\'s',async()=>{
 let z=(await call('/admin/today',null,owner,Z)).body;assert.equal(z.goal_cents,0);assert.deepEqual(z.funnel,{visit:3,bag:1,checkout:0});assert.equal(z.subs.active,0);assert.equal(z.subs.mrr_cents,0);assert.equal(z.reviews_pending,0);assert.equal(z.app,null);
 const g=(await call('/admin/today',null,owner)).body;assert.equal(g.goal_cents,15000000);assert.deepEqual(g.funnel,{visit:40,bag:6,checkout:2});assert.equal(g.subs.active,1);assert.equal(g.reviews_pending,1);assert.ok(g.app);
 await call('/admin/goal',{cents:2500000},owner,Z);z=(await call('/admin/today',null,owner,Z)).body;assert.equal(z.goal_cents,2500000);
 assert.equal((await call('/admin/today',null,owner)).body.goal_cents,15000000,'Glow\'s goal is untouched')});
test('a visit on zaderhealth.com is counted for Zader, not Glow',async()=>{
 await handle({path:'/event',method:'POST',headers:{'x-store-request':'1',host:'zaderhealth.com','user-agent':'Mozilla/5.0 Safari'},body:{e:'visit',src:'direct'}});
 const z=(await call('/admin/today',null,owner,Z)).body,g=(await call('/admin/today',null,owner)).body;assert.equal(g.funnel.visit,40);assert.equal(z.funnel.visit,4)});
test('live numbers on Zader count Zader sales only',async()=>{
 const z=(await call('/admin/pulse',null,owner,Z)).body,g=(await call('/admin/pulse',null,owner)).body;
 assert.equal(z.sales_cents,20000);assert.equal(z.orders,1);assert.equal(z.unpaid,0);assert.equal(g.sales_cents,32300,'Glow\'s live card still counts every box, as before');assert.equal(g.unpaid,1)});
test('Subscriptions, Customers, Waiting on, the buyer inbox and the smart cards on Zader carry nothing of Glow\'s',async()=>{
 const subs=(await call('/admin/subscriptions',null,owner,Z)).body;assert.equal(subs.subscriptions.length,0);assert.equal(subs.stats.active,0);
 assert.equal((await call('/admin/subscriptions',null,owner)).body.subscriptions.length,1);
 const cu=(await call('/admin/customers',null,owner,Z)).body;assert.deepEqual(cu.customers.map(c=>c.email),['zed@zader-only.test']);
 assert.deepEqual(cu.ledger.map(e=>e.order_id).sort(),['ZDR-BBBB000001',null].sort(),'points from a Glow order show without its order number');assert.ok(cu.ledger.every(e=>e.customer_id==='cust-zader'));
 assert.equal((await call('/admin/customers',null,owner)).body.customers.length>=2,true);
 const w=(await call('/admin/waiting',null,owner,Z)).body;assert.deepEqual(w.rows[0].orders.map(o=>o.id),['ZDR-BBBB000001']);
 assert.deepEqual((await call('/admin/waiting',null,owner)).body.rows[0].orders.map(o=>o.id).sort(),['GLP-AAAA000002','ZDR-BBBB000001']);
 const inb=(await call('/admin/inbox',null,owner,Z)).body;assert.equal(inb.glow_only,true);assert.deepEqual(inb.waiting,[]);assert.deepEqual(inb.replies,[]);
 await assert.rejects(call('/admin/inbox/done',{to:'gloria@glow-only.test'},owner,Z),/Glow Lab inbox/);
 assert.equal((await call('/admin/inbox',null,owner)).body.waiting.length,1,'Glow\'s inbox is untouched');
 assert.ok((await call('/admin/smart',null,owner,Z)).body.error)});
test('sweep: no Management read on Zader carries a Glow order number, customer, coupon, box or email',async()=>{
 for(const p of ['/admin/data','/admin/today','/admin/pulse','/admin/subscriptions','/admin/customers','/admin/waiting','/admin/inbox','/admin/smart','/admin/end-of-day','/admin/profit','/admin/zader-partners']){
  const r=await call(p,null,owner,Z).catch(e=>({body:{error:e.message}}));const body=p==='/admin/data'?{...r.body,products:[],settings:{}}:r.body;
  assert.doesNotMatch(JSON.stringify(body),GLOW,p+' leaks Glow data on the Zader dashboard')}
 const rep=await call('/admin/reports',{start:month+'-01',end:day,brand:'zader'},owner,Z).catch(e=>({body:{error:e.message}}));assert.doesNotMatch(JSON.stringify(rep.body),GLOW,'reports')});
test('the page side: remembered live numbers are per store, and switching stores forgets what was loaded',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');
 assert.match(src,/function pulseKey\(\)\{return 'glp_pulse'\+\(BR\(\)\.id==='glow'\?'':'_'\+BR\(\)\.id\)\}/);
 assert.match(src,/for\(const k of \['today','smart','subs','customerAdmin','waiting','eod','profit'/);assert.match(src,/reportState\.filter=null;reportState\.data=null/);
 assert.equal(scope.adminData({orders:[{id:'GLP-1'}]},'glow').orders.length,1,'Glow is never cut down')});

// ---- Zader carries everything Glow sells except Glow's own goods (Jonah, 10 Dec 2026) ----
const brandsLib=require('../../netlify/functions/lib/brands.cjs');
test('catch-up: an active Glow product added after the first copy gets a Zader version; Glow-only goods and bundles do not',async()=>{
 const before=(await call('/admin/data',null,owner,Z)).body.products;
 await transaction(async s=>{const all=await s.list('products');let id=Math.max(...all.map(p=>p.id));
  await s.put('products',++id,{id,name:'GLP-2T Nasal Spray · 30 mg / 15 mL',sku:'glp-2t-nasal-spray-30-mg-15-ml',slug:'glp-2t-nasal-30',size:'30 mg / 15 mL',price:7900,stock:-2,active:1,image:'/x.jpg',brand:'glow'});
  await s.put('products',++id,{id,name:'Plump Protocol · 7 mL',sku:'cosmetic-plump-protocol-7-ml',price:1600,stock:5,active:1,brand:'glow'});
  await s.put('products',++id,{id,name:'The Little Bells · 3 minis',sku:'bf-the-little-bells',price:1000,stock:5,active:1,brand:'glow'});
  await s.put('products',++id,{id,name:'Duo',sku:'radiance-duo',price:5400,stock:0,active:1,brand:'glow',components:[{id:1,qty:1}]});
  await s.put('products',++id,{id,name:'Old thing · 5 mg',sku:'old-thing-5-mg',price:3000,stock:0,active:0,brand:'glow'});
  await s.remove('migrations','zader-catalog-v3')});
 const after=(await call('/admin/data',null,owner,Z)).body.products,added=after.filter(p=>p.brand==='zader'&&!before.some(b=>b.id===p.id));
 assert.deepEqual(added.map(p=>p.sku),['zdr-glp-2t-nasal-spray-30-mg-15-ml']);const t=added[0],g=after.find(p=>p.sku==='glp-2t-nasal-spray-30-mg-15-ml');
 assert.equal(t.price,13499,'1.71x, rounded to $x.99');assert.equal(t.twin_of,'glp-2t-nasal-spray-30-mg-15-ml');assert.equal(t.active,1);assert.ok(t.stock_pool&&t.stock_pool===g.stock_pool,'one shelf for both stores');
 assert.equal((await call('/admin/data',null,owner,Z)).body.products.length,after.length,'running again adds nothing');
 const cat=(await handle({path:'/catalog',method:'GET',headers:{'x-store-request':'1',host:'zaderhealth.com'},body:{}})).body;assert.ok(cat.products.some(p=>p.sku==='zdr-glp-2t-nasal-spray-30-mg-15-ml'),'it is on the Zader shelf');
 assert.ok(brandsLib.glowOnly({sku:'merch-tee-black-m',name:'Glow Tee'})&&brandsLib.glowOnly({sku:'x',name:'Protocol 02 · 15 mL'})&&!brandsLib.glowOnly({sku:'kpv-nasal-spray-10-mg',name:'KPV Nasal Spray · 10 mg'}))});
test('a new Glow product saved in Management gets its Zader version in the same save',async()=>{
 const r=await call('/admin/product',{name:'Testagen · 20 mg',sku:'testagen-20-mg',price:4000,stock:6,active:1,brand:'glow'},owner);assert.equal(r.body.ok,true);
 const ps=(await call('/admin/data',null,owner,Z)).body.products,t=ps.find(p=>p.sku==='zdr-testagen-20-mg'),g=ps.find(p=>p.sku==='testagen-20-mg');
 assert.ok(t,'twin made');assert.equal(t.price,6799);assert.equal(t.brand,'zader');assert.equal(t.stock_pool,g.stock_pool);assert.equal(t.stock,6);
 const m=await call('/admin/product',{name:'Glow Tee · Black · M',sku:'merch-tee-black-m-x',price:2500,stock:3,active:1,brand:'glow'},owner);assert.equal(m.body.ok,true);
 assert.ok(!(await call('/admin/data',null,owner,Z)).body.products.some(p=>p.sku==='zdr-merch-tee-black-m-x'),'clothing stays Glow-only')});
test('the Zader Emails screen shows the address Zader emails really use; a Zader reply address is used only when one is set',async()=>{
 let z=(await call('/admin/data',null,owner,Z)).body.email;assert.equal(z.sender_name,'Zader Health');assert.equal(z.own_address,false,'no Zader address set: the screen says so');
 assert.equal(brandsLib.emailReply(brandsLib.get('zader'),'support@glowglps.com'),'support@glowglps.com');
 process.env.STORE_EMAIL_FROM_ZADER='hello@zaderhealth.com';process.env.STORE_EMAIL_REPLY_TO_ZADER='help@zaderhealth.com';
 try{z=(await call('/admin/data',null,owner,Z)).body.email;assert.equal(z.from,'hello@zaderhealth.com');assert.equal(z.reply_to,'help@zaderhealth.com');assert.equal(z.own_address,true);
  assert.equal(brandsLib.emailReply(brandsLib.get('glow'),'support@glowglps.com'),'support@glowglps.com','Glow never changes');
  const g=(await call('/admin/data',null,owner)).body.email;assert.equal(g.sender_name,undefined)}finally{delete process.env.STORE_EMAIL_FROM_ZADER;delete process.env.STORE_EMAIL_REPLY_TO_ZADER}});
