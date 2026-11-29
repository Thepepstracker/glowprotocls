'use strict';
// Zader Partners (29 Nov 2026): the affiliate app for Zader's own (native) affiliates on zaderhealth.com.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'zpartners-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-zpartners-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),na=require('../../netlify/functions/lib/native-affiliates.cjs'),server=require('../../tools/sevalla/server.cjs');
const GLOW={'x-store-request':'1',host:'127.0.0.1:8787'},ZADER={'x-store-request':'1',host:'zader.localhost:8787'};
const call=(p,b,cookie,hh=GLOW)=>handle({path:p,method:b?'POST':'GET',headers:{...hh,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const sent=[];global.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'fixture-'+sent.length})}};
const now=Math.floor(Date.now()/1000),day=86400;let owner,manager,zcookie,setup;
before(async()=>{await transaction(seed);owner=cookieOf(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}));
 await call('/admin/staff/invite',{name:'Fixture Manager',email:'manager@example.com',role:'affiliate_manager'},owner);const m=sent.at(-1).text.match(/#staff=([a-f0-9]{64})\.([A-Za-z0-9_-]{43})/);manager=cookieOf(await call('/staff/setup',{id:m[1],token:m[2],password:'fixture manager passphrase for tests'}));
 await transaction(async s=>{await na.save(s,{slug:'zjane',name:'Jane Zee',email:'jane@example.test',status:'approved',commission_bps:1000},'test');await na.save(s,{slug:'zpending',name:'Pat Pending',email:'pat@example.test',status:'pending'},'test');
  await s.put('coupons','JANE10',{code:'JANE10',kind:'percent',value:10,active:1,affiliate:'zjane',brand:'zader',used:0,max_uses:100});
  const base={brand:'zader',is_test:false,affiliate:'zjane',commission_provider:'native',commission_bps:1000,shipping:1500,tax:0,discount:0,subtotal:20000,total:21500};
  await s.put('orders','ZDR-PAID000001',{...base,id:'ZDR-PAID000001',status:'shipped',paid:now-2*day,created:now-2*day,customer:{name:'Mia Buyer',email:'mia@example.test'},items:[{id:1,name:'NAD+ · 500 mg',quantity:2,amount:20000}]});
  await s.put('orders','ZDR-OPEN000001',{...base,id:'ZDR-OPEN000001',status:'awaiting_payment',paid:null,created:now-3600,customer:{name:'Ola Open',email:'ola@example.test'},items:[{id:1,name:'BAC Water',quantity:1,amount:20000}]});
  await s.put('orders','ZDR-OTHER00001',{...base,id:'ZDR-OTHER00001',affiliate:'someone-else',status:'paid',paid:now,created:now,customer:{name:'Secret',email:'secret@example.test'},items:[{id:1,name:'Hidden',quantity:1,amount:20000}]});
  await s.put('orders','GLP-GLOWONLY01',{...base,brand:'glow',id:'GLP-GLOWONLY01',status:'paid',paid:now,created:now,customer:{name:'Glow Only',email:'g@example.test'},items:[{id:1,name:'Glow thing',quantity:1,amount:20000}]})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('owner sends the app; the Affiliate Manager and signed-out callers cannot',async()=>{
 await assert.rejects(call('/admin/zader-partners/invite',{slug:'zjane'}),e=>e.status===401);
 await assert.rejects(call('/admin/zader-partners/invite',{slug:'zjane'},manager),e=>e.status===403);
 await assert.rejects(call('/admin/zader-partners/invite',{slug:'zpending'},owner),e=>e.status===409&&/Approve/.test(e.message));
 sent.length=0;const r=(await call('/admin/zader-partners/invite',{slug:'zjane',send_email:true},owner)).body;assert.equal(r.emailed,true);
 setup=r.link.match(/#setup=(z-zjane\.[A-Za-z0-9_-]{32})$/)[1];const mail=sent.at(-1);assert.match(mail.subject,/Zader Partners/);assert.match(mail.from,/Zader Health/);assert.ok(!/Glow/.test(mail.text),'no Glow wording');
 const list=(await call('/admin/zader-partners',null,owner)).body.affiliates;assert.equal(list.find(a=>a.slug==='zjane').app.state,'invited');
 const adm=(await call('/admin/data',null,owner,ZADER)).body.native_affiliates.affiliates.find(a=>a.slug==='zjane');assert.equal(adm.app.state,'invited')});
test('set up on zaderhealth.com; the dashboard shows only her Zader sales, codes and ledger',async()=>{
 await assert.rejects(call('/partner/setup',{setup,password:'zader partner passphrase'},null,GLOW),e=>e.status===403&&/zaderhealth\.com/.test(e.message),'a Zader link only works on zaderhealth.com');
 const ck=(await call('/partner/setup/check',{setup},null,ZADER)).body;assert.equal(ck.first_name,'Jane');
 zcookie=cookieOf(await call('/partner/setup',{setup,password:'zader partner passphrase'},null,ZADER));
 const d=(await call('/partner/me',null,zcookie,ZADER)).body;assert.equal(d.program,'zader');assert.equal(d.me.storefront_url,'https://zaderhealth.com/store-next/zjane');assert.equal(d.me.commission_rate,10);assert.deepEqual(d.me.codes.map(c=>c.code),['JANE10']);
 assert.deepEqual(d.sales.map(x=>x.number).sort(),['ZDR-OPEN000001','ZDR-PAID000001']);const paid=d.sales.find(x=>x.number==='ZDR-PAID000001');assert.equal(paid.commission,2000);assert.equal(paid.state,'counted');assert.equal(d.sales.find(x=>x.state==='unpaid').commission,0);
 assert.equal(d.money.earned,2000);assert.equal(d.money.waiting,2000);assert.equal(d.money.paid,0);assert.equal(d.money.all_sales,1);assert.ok(!JSON.stringify(d).includes('secret@example.test'));assert.ok(!JSON.stringify(d).includes('Glow thing'))});
test('a Zader login does not work on Glow, and sign-in by email is per site',async()=>{
 await assert.rejects(call('/partner/me',null,zcookie,GLOW),e=>e.status===401);
 await assert.rejects(call('/partner/login',{email:'jane@example.test',password:'zader partner passphrase'},null,GLOW),e=>e.status===401);
 const r=await call('/partner/login',{email:'jane@example.test',password:'zader partner passphrase'},null,ZADER);assert.ok(cookieOf(r).startsWith('glow_partner='));
 assert.equal((await call('/partner/status',null,cookieOf(r),ZADER)).body.program,'zader')});
test('notes go only to Zader partners; payouts update the balance; disabled affiliate is paused; turning off signs her out',async()=>{
 await call('/admin/zader-partners/message',{title:'Weekend code',body:'Use JANE10 all weekend.'},owner);
 const d=(await call('/partner/me',null,zcookie,ZADER)).body;assert.equal(d.messages[0].title,'Weekend code');assert.equal(d.messages[0].from,'Zader Health team');
 const glowMsgs=(await transaction(s=>s.list('partner_messages'))).filter(m=>(m.program||'glow')==='glow');assert.equal(glowMsgs.length,0,'not on the Glow app');
 await transaction(s=>na.recordPayout(s,{slug:'zjane',amount_cents:1500,idempotency_key:'k1',reference:'VEN-1',method:'Venmo',confirmed:true},'test'));
 const m=(await call('/partner/me',null,zcookie,ZADER)).body.money;assert.equal(m.paid,1500);assert.equal(m.waiting,500);
 await transaction(async s=>{const a=await s.get('affiliates','zjane');await na.save(s,{...a,status:'disabled',expected_revision:a.revision},'test')});
 await assert.rejects(call('/partner/me',null,zcookie,ZADER),e=>e.status===403&&/paused/.test(e.message));
 await transaction(async s=>{const a=await s.get('affiliates','zjane');await na.save(s,{...a,status:'approved',expected_revision:a.revision},'test')});
 await call('/admin/zader-partners/revoke',{slug:'zjane'},owner);await assert.rejects(call('/partner/me',null,zcookie,ZADER),e=>e.status===401)});
test('zaderhealth.com serves the app in Zader colors, name and icon',()=>{
 assert.deepEqual(server.zaderRoute('/store-next/partners.html'),{file:'store-next/partners.html',partners:true});
 const html=server.zaderPartners(fs.readFileSync(path.join(__dirname,'../../store-next/partners.html'),'utf8'));assert.ok(!/glow/i.test(html.replace(/glow_partner/g,'')),'no Glow wording');assert.match(html,/Zader Partners/);assert.match(html,/--gold:#03b9d5/);assert.match(html,/zader-app-180\.png/);
 const man=JSON.parse(server.zaderPartnersManifest());assert.equal(man.name,'Zader Partners');assert.match(man.icons[0].src,/zader/)});
