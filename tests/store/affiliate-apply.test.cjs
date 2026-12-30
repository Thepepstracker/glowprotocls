'use strict';
// Affiliate applications on our own site (3 Dec 2026): the form on affiliate.html, Sign-ups in our Affiliates dashboard,
// approve → our own affiliate (never GoAffPro, 23 Dec 2026) + shop link + Glow Partners app email. No page links to GoAffPro's sign-up.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'apply-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-apply-session-secret-long-enough!!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only',STORE_ORDER_ALERT_TO:'jonah@example.com'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs');
const partners=require('../../netlify/functions/lib/partners.cjs'),apply=require('../../netlify/functions/lib/affiliate-apply.cjs');
const root=path.resolve(__dirname,'../..');
let ip=1;const call=(p,b,cookie,host='glowglps.com')=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host,'x-forwarded-for':'10.9.0.'+(ip++),...(cookie?{cookie}:{})},body:b||{}}).catch(e=>({status:e.status||500,headers:{},body:{error:e.message}})),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const sent=[];global.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'fixture-'+sent.length})}};
const GA={affiliates:[{id:111,name:'Carla Peace',email:'carla@example.test',status:'approved',created_at:'2026-08-01T12:00:00Z'}]};let gaDown=false;
partners._setFetch(async(p,body,method)=>{assert.ok(!method||method==='GET','nothing is ever written to GoAffPro');if(gaDown)throw Object.assign(new Error('GoAffPro rejected this request.'),{kind:'authorization'});const q=new URLSearchParams(p.split('?')[1]||'');if(p.startsWith('/admin/affiliates')){const off=Number(q.get('offset')||0);return{affiliates:GA.affiliates.filter(a=>a.status===q.get('status')).slice(off,off+100)}}if(p.startsWith('/admin/orders'))return{orders:[]};if(p.startsWith('/admin/traffic'))return{traffic:[]};throw new Error('unexpected '+p)});
const good={name:'Jamie Rivers',email:'Jamie@Example.test',phone:'555-123-4567',instagram:'@jamierivers',audience:'Instagram',about:'I coach 40 women and they always ask where I buy.',agree:true};
let owner;
before(async()=>{await transaction(seed);owner=cookieOf(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}));const r=await call('/admin/team-emails',{on:true},owner);assert.equal(r.body.on,true)});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('no page on the site sends people to GoAffPro to sign up any more',()=>{
 const files=fs.readdirSync(root).filter(f=>f.endsWith('.html')).map(f=>path.join(root,f)).concat(fs.readdirSync(path.join(root,'store-next')).filter(f=>f.endsWith('.html')).map(f=>path.join(root,'store-next',f)));
 for(const f of files)assert.doesNotMatch(fs.readFileSync(f,'utf8'),/goaffpro\.com\/create-account/,f);
 const a=fs.readFileSync(path.join(root,'affiliate.html'),'utf8');assert.match(a,/id="apply-form"/);assert.match(a,/\/api\/partner\/apply/);assert.match(a,/name="company_website"/,'hidden bot field')});

test('the form checks the basics',async()=>{
 for(const [b,re] of [[{...good,name:''},/name/],[{...good,email:'nope'},/valid email/],[{...good,about:'hi'},/little about/],[{...good,agree:false},/research use/]]){const r=await call('/partner/apply',b);assert.equal(r.status,400);assert.match(r.body.error,re)}
 const z=await call('/partner/apply',good,null,'zaderhealth.com');assert.equal(z.status,404,'Zader has its own program')});

test('a real application is saved, the applicant gets a thank-you and Jonah gets an alert',async()=>{
 const before=sent.length;const r=await call('/partner/apply',good);assert.equal(r.status,200);assert.match(r.body.message,/application is in/);
 const all=await transaction(s=>s.list('partner_applications'));assert.equal(all.length,1);assert.equal(all[0].email,'jamie@example.test');assert.equal(all[0].status,'pending');assert.equal(all[0].instagram,'@jamierivers');
 const mails=sent.slice(before);assert.ok(mails.some(m=>m.to[0]==='jamie@example.test'&&/got your Glow Lab affiliate application/.test(m.subject)));assert.ok(mails.some(m=>m.to[0]==='jonah@example.com'&&/New affiliate application: Jamie Rivers/.test(m.subject)));
 assert.doesNotMatch(JSON.stringify(mails),/goaffpro/i,'no GoAffPro in what they see')});

test('the same person applying twice gets one application; a bot (hidden field) gets nothing saved',async()=>{
 const r=await call('/partner/apply',good);assert.match(r.body.message,/already have your application/);
 const b=await call('/partner/apply',{...good,email:'bot@example.test',company_website:'spam.example'});assert.equal(b.status,200);
 assert.equal((await transaction(s=>s.list('partner_applications'))).length,1)});

test('an existing partner is told so instead of applying again',async()=>{await partners.refresh(true);const r=await call('/partner/apply',{...good,email:'carla@example.test'});assert.match(r.body.message,/already a Glow Lab partner/);assert.equal((await transaction(s=>s.list('partner_applications'))).length,1)});

test('applications show in our Affiliates dashboard (owner and Affiliate Manager routes)',async()=>{
 const d=(await call('/admin/partners',null,owner)).body;assert.equal(d.applications.pending.length,1);assert.equal(d.applications.pending[0].name,'Jamie Rivers');assert.match(d.applications.pending[0].about,/coach 40 women/);
 assert.ok(partners.MANAGER_ROUTES.includes('POST /admin/partners/application'));
 const anon=await call('/admin/partners',null);assert.notEqual(anon.status,200)});

test('approve works with GoAffPro completely down: our own id, shop link, app emailed; never twice',async()=>{
 gaDown=true;const id=(await transaction(s=>s.list('partner_applications')))[0].id,before=sent.length;
 // It had failed on GoAffPro before: the same Approve button now just works.
 await transaction(async s=>{const a=await s.get('partner_applications',id);a.status='error';a.error='GoAffPro rejected this request.';await s.put('partner_applications',id,a)});
 assert.match((await call('/admin/partners',null,owner)).body.applications.recent[0].error,/not used any more: tap Approve again/);
 const r=await call('/admin/partners/application',{id,decision:'approve'},owner);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.match(r.body.goaffpro_id,/^9\d{9}$/);assert.equal(r.body.storefront,'jamie-rivers');const shop=await transaction(s=>s.get('affiliates','jamie-rivers'));assert.equal(shop.local,true);assert.equal(shop.email,'jamie@example.test');assert.equal(shop.commission_bps,1500);assert.equal(shop.active,1);
 assert.equal(r.body.invited,true,r.body.invite_error);assert.ok(sent.slice(before).some(m=>m.to[0]==='jamie@example.test'&&/Glow Influencers app is ready/.test(m.subject)));
 const d=(await call('/admin/partners/refresh',{},owner)).body;assert.ok(d.affiliates.some(a=>a.name==='Jamie Rivers'));assert.ok(d.affiliates.some(a=>a.name==='Carla Peace'),'GoAffPro people stay on the list');
 assert.equal((await call('/admin/partners/application',{id,decision:'approve'},owner)).status,409,'never twice');gaDown=false});

const put=(id,x)=>transaction(async s=>s.put('partner_applications',id,{id,created:1,status:'pending',name:'X',email:'x@example.test',about:'about me here',...x}));
test('approving also emails the storefront link and the private photo + saying page, by itself, once',async()=>{
 await require('../../netlify/functions/lib/store-email.cjs').dispatchPending(20);const m=sent.filter(x=>x.to[0]==='jamie@example.test'&&/photo and favorite saying/.test(x.subject));assert.equal(m.length,1);
 assert.match(m[0].text,/\/store-next\/jamie-rivers/);assert.match(m[0].text,/\/store-next\/profile\/jamie-rivers#[A-Za-z0-9_-]{43}/);
 assert.equal((await call('/admin/partners',null,owner)).body.applications.recent.find(x=>x.name==='Jamie Rivers').profile_sent,true)});

test('someone who already has an affiliate record keeps it instead of getting a second one',async()=>{
 await transaction(s=>s.put('affiliates','carla-peace',{slug:'carla-peace',name:'Carla Peace',goaffpro_id:'111',commission_bps:1500,active:1,brand:'glow'}));await partners.refresh(true);
 await put('APP-AAAAAAAAAA',{name:'Carla Peace',email:'carla@example.test'});let r=await call('/admin/partners/application',{id:'APP-AAAAAAAAAA',decision:'approve'},owner);assert.equal(r.body.goaffpro_id,'111');assert.equal(r.body.storefront,'carla-peace');
 await transaction(s=>s.put('affiliates','staci-hand',{slug:'staci-hand',name:'Staci Hand',commission_bps:1500,active:1}));
 await put('APP-BBBBBBBBBB',{name:'Staci Hand',email:'staci@example.test'});r=await call('/admin/partners/application',{id:'APP-BBBBBBBBBB',decision:'approve'},owner);assert.equal(r.body.storefront,'staci-hand');assert.equal((await transaction(s=>s.get('affiliates','staci-hand'))).local,true);
 // A name that is a reserved address never becomes one.
 await put('APP-CCCCCCCCCC',{name:'Shop',email:'shop@example.test'});r=await call('/admin/partners/application',{id:'APP-CCCCCCCCCC',decision:'approve'},owner);assert.equal(r.body.storefront,'shop-2')});

test('an approval that was cut off can be tried again after two minutes, not before',async()=>{
 const t=Math.floor(Date.now()/1000);await put('APP-DDDDDDDDDD',{name:'Cut Off',email:'cut@example.test',status:'approving',decided:t});
 assert.equal((await call('/admin/partners/application',{id:'APP-DDDDDDDDDD',decision:'approve'},owner)).status,409);
 await put('APP-DDDDDDDDDD',{name:'Cut Off',email:'cut@example.test',status:'approving',decided:t-300});
 assert.equal((await call('/admin/partners/application',{id:'APP-DDDDDDDDDD',decision:'approve'},owner)).status,200)});

test('their sales are counted, taken back and paid by us before the full switch; GoAffPro people are not',async()=>{
 const L=require('../../netlify/functions/lib/glow-ledger.cjs'),R=require('../../netlify/functions/lib/goaffpro-orders.cjs'),P=require('../../netlify/functions/lib/affiliate-payouts.cjs');
 const J=await transaction(s=>s.get('affiliates','jamie-rivers')),T=Math.floor(Date.now()/1000),gaWrites=[];P._setGa(async(p,b,m)=>{if(m==='POST')gaWrites.push(b);return{transactions:[{tx_id:7,affiliate_id:111,amount:40,event_type:'order',entity_type:'order',entity_id:1,metadata:{},created_at:'2026-08-01T00:00:00Z'}]}});
 const mk=(id,x)=>transaction(s=>s.put('orders',id,{id,brand:'glow',is_test:false,status:'shipped',paid:T,created:T,subtotal:20000,discount:2000,shipping:0,tax:0,total:18000,affiliate:'jamie-rivers',goaffpro_affiliate_id:J.goaffpro_id,goaffpro_status:'queued',delivery:{delivered:true},customer:{name:'Pat',email:'pat@x.test'},items:[{id:1,name:'KPV',quantity:1,amount:20000,price:20000}],...x}));
 await mk('GLP-N1');await mk('GLP-N2',{customer:{name:'J',email:'JAMIE@example.test'}});await mk('GLP-N3',{affiliate:'carla-peace',goaffpro_affiliate_id:'111',goaffpro_status:'synced'});
 assert.equal(await L.on(),false);assert.equal((await R.report('GLP-N1')).status,'ledger');await L.reconcile();await L.reconcile();
 let lines=await transaction(s=>s.list('glow_ledger'));assert.deepEqual(lines.map(l=>[l.order_id,l.cents]),[['GLP-N1',2700]]);
 let u=await P.unpaid({force:true});assert.deepEqual(u.tx.map(x=>[x.gid,x.cents]).sort(),[['111',4000],[J.goaffpro_id,2700]].sort());
 await transaction(async s=>{const o=await s.get('orders','GLP-N1');o.status='canceled';await s.put('orders','GLP-N1',o)});await L.reconcile();assert.equal((await L.owed()).get(J.goaffpro_id),0);
 await transaction(async s=>{const o=await s.get('orders','GLP-N1');o.status='shipped';await s.put('orders','GLP-N1',o)});await L.reconcile();assert.equal((await L.owed()).get(J.goaffpro_id),2700);
 const d=(await call('/admin/partners/refresh',{},owner)).body;const row=d.affiliates.find(a=>a.name==='Jamie Rivers');assert.equal(row.sales_30,1);assert.equal(row.commission_30_cents,2700);
 const run=await P.run({force:true});assert.equal(run.status,'ok');assert.equal(run.failed,0);
 assert.deepEqual(gaWrites.map(w=>String(w.payments[0].affiliate_id)),['111'],'GoAffPro is only told about its own people');
 assert.equal((await P.unpaid({force:true})).tx.some(x=>x.gid===J.goaffpro_id),true);const again=await P.run({force:true});assert.equal(again.paid_points,0,'nothing paid twice')});

test('the full switch later keeps their earlier commission and never reuses an id',async()=>{
 const L=require('../../netlify/functions/lib/glow-ledger.cjs'),t=Math.floor(Date.now()/1000),J=await transaction(s=>s.get('affiliates','jamie-rivers')),before=(await L.localId());
 const sum=async()=>(await transaction(s=>s.list('glow_ledger'))).filter(l=>l.gid===J.goaffpro_id).reduce((a,l)=>a+l.cents,0);
 await transaction(async s=>{const o=await s.get('orders','GLP-N1');o.paid=t-86400;await s.put('orders','GLP-N1',o);await s.put('integrations','goaffpro_archive',{id:'goaffpro_archive',finished_at:t,errors:{}})});
 await L.start('Owner');await L.reconcile();assert.equal(await sum(),2700);assert.ok(Number(await L.localId())>Number(before))});

test('an application that got stuck can be declined too: one kind email, no storefront',async()=>{
 await put('APP-EEEEEEEEEE',{name:'Not Now',email:'notnow@example.test',status:'error',error:'x'});const before=sent.length,n=(await transaction(s=>s.list('affiliates'))).length;
 const r=await call('/admin/partners/application',{id:'APP-EEEEEEEEEE',decision:'decline'},owner);assert.equal(r.status,200);assert.equal((await transaction(s=>s.get('partner_applications','APP-EEEEEEEEEE'))).status,'declined');
 assert.deepEqual(sent.slice(before).map(m=>m.to[0]),['notnow@example.test']);assert.equal((await transaction(s=>s.list('affiliates'))).length,n);assert.equal((await call('/admin/partners/application',{id:'APP-EEEEEEEEEE',decision:'approve'},owner)).status,409)});

test('decline: one kind email, nothing added anywhere',async()=>{
 await call('/partner/apply',{...good,name:'Pat Doe',email:'pat@example.test'});const id=(await transaction(s=>s.list('partner_applications'))).find(a=>a.email==='pat@example.test').id,before=sent.length,n=(await transaction(s=>s.list('affiliates'))).length;
 const r=await call('/admin/partners/application',{id,decision:'decline'},owner);assert.equal(r.status,200);assert.equal((await transaction(s=>s.list('affiliates'))).length,n);
 const m=sent.slice(before);assert.equal(m.length,1);assert.match(m[0].subject,/Your Glow Lab affiliate application/);assert.match(m[0].text,/not able to add you to the program right now/);
 const d=(await call('/admin/partners',null,owner)).body;assert.equal(d.applications.pending.length,0);assert.ok(d.applications.recent.some(a=>a.status==='declined'))});
