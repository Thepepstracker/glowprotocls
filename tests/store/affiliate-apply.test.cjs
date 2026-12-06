'use strict';
// Affiliate applications on our own site (3 Dec 2026): the form on affiliate.html, Sign-ups in our Affiliates dashboard,
// approve → GoAffPro (behind the scenes) + shop link + Glow Partners app email. No page links to GoAffPro's sign-up.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'apply-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-apply-session-secret-long-enough!!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only',STORE_ORDER_ALERT_TO:'jonah@example.com'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs');
const partners=require('../../netlify/functions/lib/partners.cjs'),apply=require('../../netlify/functions/lib/affiliate-apply.cjs');
const root=path.resolve(__dirname,'../..');
let ip=1;const call=(p,b,cookie,host='glowglps.com')=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host,'x-forwarded-for':'10.9.0.'+(ip++),...(cookie?{cookie}:{})},body:b||{}}).catch(e=>({status:e.status||500,headers:{},body:{error:e.message}})),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const sent=[];global.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'fixture-'+sent.length})}};
const GA={affiliates:[{id:111,name:'Carla Peace',email:'carla@example.test',status:'approved',created_at:'2026-08-01T12:00:00Z'}]},created=[];
partners._setFetch(async(p)=>{const q=new URLSearchParams(p.split('?')[1]||'');if(p.startsWith('/admin/affiliates')){const off=Number(q.get('offset')||0);return{affiliates:GA.affiliates.filter(a=>a.status===q.get('status')).slice(off,off+100)}}if(p.startsWith('/admin/orders'))return{orders:[]};if(p.startsWith('/admin/traffic'))return{traffic:[]};throw new Error('unexpected '+p)});
let gaFail=false;apply._setGa(async(p,body,method)=>{assert.equal(p,'/admin/affiliates');assert.equal(method,'POST');if(gaFail)throw Object.assign(new Error('GoAffPro returned an error.'),{kind:'response'});created.push(body);const id=900+created.length;GA.affiliates.push({id,name:body.name,email:body.email,status:body.status,created_at:new Date().toISOString()});return{affiliate_id:id}});
const good={name:'Jamie Rivers',email:'Jamie@Example.test',phone:'555-123-4567',instagram:'@jamierivers',audience:'Instagram',about:'I coach 40 women and they always ask where I buy.',agree:true};
let owner;
before(async()=>{await transaction(seed);owner=cookieOf(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}))});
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

test('if GoAffPro refuses, nothing else changes and Approve can be tried again',async()=>{
 gaFail=true;const id=(await transaction(s=>s.list('partner_applications')))[0].id;const r=await call('/admin/partners/application',{id,decision:'approve'},owner);assert.equal(r.status,502);gaFail=false;
 const a=await transaction(s=>s.get('partner_applications',id));assert.equal(a.status,'error');assert.equal((await transaction(s=>s.list('affiliates'))).some(x=>x.slug==='jamie-rivers'),false)});

test('approve: added to GoAffPro already approved, shop link made, Glow Partners app emailed',async()=>{
 const id=(await transaction(s=>s.list('partner_applications')))[0].id,before=sent.length;
 const r=await call('/admin/partners/application',{id,decision:'approve'},owner);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(created.length,1);assert.equal(created[0].email,'jamie@example.test');assert.equal(created[0].status,'approved');assert.equal(created[0].first_name,'Jamie');assert.equal(created[0].instagram,'@jamierivers');
 assert.equal(r.body.storefront,'jamie-rivers');const shop=await transaction(s=>s.get('affiliates','jamie-rivers'));assert.equal(shop.goaffpro_id,String(r.body.goaffpro_id));assert.equal(shop.commission_bps,1500);assert.equal(shop.active,1);
 assert.equal(r.body.invited,true);assert.ok(sent.slice(before).some(m=>m.to[0]==='jamie@example.test'&&/Glow Influencers app is ready/.test(m.subject)));
 const a=await transaction(s=>s.get('partner_applications',id));assert.equal(a.status,'approved');
 const again=await call('/admin/partners/application',{id,decision:'approve'},owner);assert.equal(again.status,409,'never twice');assert.equal(created.length,1)});

test('decline: one kind email, nothing added anywhere',async()=>{
 await call('/partner/apply',{...good,name:'Pat Doe',email:'pat@example.test'});const id=(await transaction(s=>s.list('partner_applications'))).find(a=>a.email==='pat@example.test').id,before=sent.length,n=created.length;
 const r=await call('/admin/partners/application',{id,decision:'decline'},owner);assert.equal(r.status,200);assert.equal(created.length,n);
 const m=sent.slice(before);assert.equal(m.length,1);assert.match(m[0].subject,/Your Glow Lab affiliate application/);assert.match(m[0].text,/not able to add you to the program right now/);
 const d=(await call('/admin/partners',null,owner)).body;assert.equal(d.applications.pending.length,0);assert.ok(d.applications.recent.some(a=>a.status==='declined'))});
