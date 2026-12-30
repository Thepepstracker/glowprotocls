'use strict';
// An approved affiliate can always get themselves in (Jonah, 28 Dec 2026: "make sure the affiliates can login"). Their setup
// link ran out after 7 days and "Forgot your password?" did nothing for them, so 50 of 72 had no way in.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'partners-first-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-partners-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),partners=require('../../netlify/functions/lib/partners.cjs');
let ip=0;const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'127.0.0.1:8787','x-forwarded-for':'10.0.0.'+(++ip),...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const sent=[];global.fetch=async(url,opts)=>{sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'f'+sent.length})}};
const person=(id,name,email,status='approved')=>({id,name,first_name:name.split(' ')[0],email,status,created_at:'2026-08-01T12:00:00Z'});
const list=[person(1,'Expired Emma','emma@example.test'),person(2,'Never Nora','nora@example.test'),person(3,'Off Olive','olive@example.test'),person(4,'Pending Pia','pia@example.test','pending'),person(5,'Moved Mia','mia-new@example.test')];
partners._setFetch(async p=>{const q=new URLSearchParams(p.split('?')[1]||'');if(p.startsWith('/admin/affiliates')){const off=Number(q.get('offset')||0);return{affiliates:list.filter(a=>a.status===q.get('status')).slice(off,off+100)}}return p.startsWith('/admin/orders')?{orders:[]}:{traffic:[]}});
let owner;const linkIn=m=>(m.text.match(/#setup=([^\s"<]+)/)||[])[1];
before(async()=>{await transaction(seed);owner=cookieOf(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}));await call('/admin/partners/refresh',{},owner)});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('an expired invite: the page says so, a new link comes by email, and it works all the way in',async()=>{
 const old=(await call('/admin/partners/invite',{goaffpro_id:'1'},owner)).body.link.split('#setup=')[1];
 await transaction(async s=>{const a=await s.get('partner_accounts','1');a.setup.expires=1;await s.put('partner_accounts','1',a)});
 await assert.rejects(call('/partner/setup/check',{setup:old}),e=>e.status===403&&/get a new one below/.test(e.message));
 assert.equal((await call('/admin/partners',null,owner)).body.affiliates.find(a=>a.goaffpro_id==='1').app.expired,true);
 const n=sent.length;await call('/partner/reset',{email:' EMMA@example.test '});assert.equal(sent.length,n+1);assert.deepEqual(sent.at(-1).to,['emma@example.test']);
 const setup=linkIn(sent.at(-1));assert.notEqual(setup,old);const c=cookieOf(await call('/partner/setup',{setup,password:'emma long password'}));
 assert.equal((await call('/partner/me',null,c)).body.me.first_name,'Expired');assert.ok(cookieOf(await call('/partner/login',{email:'emma@example.test',password:'emma long password'})));
 await assert.rejects(call('/partner/setup',{setup,password:'emma long password'}),e=>e.status===403,'one use');
});
test('an approved affiliate who was never invited gets a link too, and only to the email on file',async()=>{
 const n=sent.length;await call('/partner/reset',{email:'nora@example.test'});assert.equal(sent.length,n+1);assert.deepEqual(sent.at(-1).to,['nora@example.test']);
 assert.ok(cookieOf(await call('/partner/setup',{setup:linkIn(sent.at(-1)),password:'nora long password'})));
});
test('turned off, not approved, unknown, or a login under another email: no email, and the same answer',async()=>{
 await call('/admin/partners/invite',{goaffpro_id:'3'},owner);await call('/admin/partners/revoke',{goaffpro_id:'3'},owner);
 await transaction(async s=>{await s.put('partner_accounts','5',{id:'5',email:'mia-old@example.test',name:'Moved Mia',verified:true,password:'x',auth_version:1,passkeys:[]})});
 const n=sent.length,said=new Set();for(const email of ['olive@example.test','pia@example.test','nobody@example.test','mia-new@example.test',''])said.add((await call('/partner/reset',{email})).body.message);
 assert.equal(sent.length,n);assert.equal(said.size,1);said.add((await call('/partner/reset',{email:'nora@example.test'})).body.message);assert.equal(said.size,1,'the page never tells who is an affiliate');
});
test('someone already set up still gets a reset, not a new account',async()=>{const n=sent.length;await call('/partner/reset',{email:'emma@example.test'});assert.equal(sent.length,n+1);assert.match(sent.at(-1).subject,/^Reset your/)});
test('one tap emails everyone who is not in yet: never the ones already in, turned off, without an email, or emailed today',async()=>{
 list.push(person(6,'Ready Rita','rita@example.test'),person(7,'Blank Bea',''));await call('/admin/partners/refresh',{},owner);
 await transaction(async s=>{await s.put('affiliates','blank-bea',{slug:'blank-bea',name:'Blank Bea',goaffpro_id:'7',commission_bps:1500,active:1})});
 await assert.rejects(call('/admin/partners/invite-all',{},owner),e=>e.status===400,'needs SEND');await assert.rejects(call('/admin/partners/invite-all',{confirm:'SEND'}),e=>e.status===401||e.status===403,'staff only');
 const r=(await call('/admin/partners/invite-all',{confirm:'SEND'},owner)).body;assert.deepEqual(r.names,['Ready Rita']);const why=Object.fromEntries(r.skipped.map(x=>[x.name,x.why]));assert.equal(why['Off Olive'],'login turned off');assert.equal(why['Blank Bea'],'no email');
 const again=(await call('/admin/partners/invite-all',{confirm:'SEND'},owner)).body;assert.equal(again.sent,0,'a second tap sends nothing');
 await assert.rejects(call('/admin/partners/email',{goaffpro_id:'7',email:'emma@example.test'},owner),e=>e.status===409,'someone else’s email');
 await call('/admin/partners/email',{goaffpro_id:'7',email:'Bea@example.test'},owner);assert.deepEqual((await call('/admin/partners/invite-all',{confirm:'SEND'},owner)).body.names,['Blank Bea']);
 const n=sent.length;await require('../../netlify/functions/lib/store-email.cjs').dispatchPending(10);assert.deepEqual(sent.slice(n).map(m=>m.to[0]).sort(),['bea@example.test','rita@example.test']);
 const setup=linkIn(sent.find(m=>m.to[0]==='bea@example.test'));assert.ok(cookieOf(await call('/partner/setup',{setup,password:'bea long password'})));
});
