'use strict';
// Management Glow ⇄ Zader switch (28 Nov 2026): X-Admin-Brand is honoured only for a full-access admin sign-in on /admin/*.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'admin-brand-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-admin-brand-session-secret-long-x',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs');
const call=(p,b,cookie,headers={})=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'glowglps.com',...(cookie?{cookie}:{}),...headers},body:b||{}}),cookie=r=>r.headers['Set-Cookie'].split(';')[0];
let owner,manager;const sent=[];global.fetch=async(url,opts)=>{sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'fixture-'+sent.length})}};
before(async()=>{await transaction(seed);owner=cookie(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}));
 await call('/admin/staff/invite',{name:'Fixture Manager',email:'manager@example.com',role:'affiliate_manager'},owner);const m=sent.at(-1).text.match(/#staff=([a-f0-9]{64})\.([A-Za-z0-9_-]{43})/);manager=cookie(await call('/staff/setup',{id:m[1],token:m[2],password:'fixture manager passphrase for tests'}))});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('owner sees Zader with the switch, Glow without it; products and orders stay brand-scoped',async()=>{
 const glow=(await call('/admin/data',null,owner)).body;assert.equal(glow.brand.id,'glow');
 const zader=(await call('/admin/data',null,owner,{'x-admin-brand':'zader'})).body;assert.equal(zader.brand.id,'zader');
 assert.ok(zader.products.some(p=>p.brand==='zader'),'Zader catalog exists once Zader is opened');assert.ok('native_affiliates' in zader,'Zader affiliate program data is included');
 assert.equal((await call('/admin/data',null,owner,{'x-admin-brand':'glow'})).body.brand.id,'glow');
 assert.equal((await call('/admin/data',null,owner,{'x-admin-brand':'peppuppy'})).body.brand.id,'glow','unknown or other brands are ignored');
});
test('the header does nothing without a sign-in, for the affiliate manager, or outside /admin',async()=>{
 await assert.rejects(call('/admin/data',null,null,{'x-admin-brand':'zader'}),e=>e.status===401);
 const m=(await call('/admin/data',null,manager,{'x-admin-brand':'zader'})).body;assert.equal(m.role,'affiliate_manager');assert.equal(m.brand.id,'glow');
 const cat=(await call('/catalog',null,owner,{'x-admin-brand':'zader'})).body;assert.ok(cat.products.every(p=>(p.brand||'glow')==='glow'),'the public catalog follows the domain only');
});
test('Management shows the switch to full admins only',()=>{const src=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');
 assert.ok(src.includes("state.admin.role!=='affiliate_manager'&&!/zaderhealth\\.com$/.test(location.hostname)?brandSwitch():''"));assert.ok(src.includes("opts.headers['X-Admin-Brand']=adminBrand()"))});
