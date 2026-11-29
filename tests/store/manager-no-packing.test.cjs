'use strict';
// Holly's Affiliate Manager sign-in (Jonah, 29 Nov 2026: "make sure holly can't see any packing or anything"): every route the
// Packing Check, Receiving, Live and Serum pages use is refused, and Management data has no orders, products or stock.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mgr-nopack-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-manager-nopack-session-secret-xx',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs');
const call=(p,b,cookie,headers={})=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'glowglps.com',...(cookie?{cookie}:{}),...headers},body:b||{}}),cookie=r=>r.headers['Set-Cookie'].split(';')[0];
let owner,manager;const sent=[];global.fetch=async(url,opts)=>{sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'f'+sent.length})}};
before(async()=>{await transaction(seed);owner=cookie(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}));
 await call('/admin/staff/invite',{name:'Holly Fixture',email:'holly@example.com',role:'affiliate_manager'},owner);const m=sent.at(-1).text.match(/#staff=([a-f0-9]{64})\.([A-Za-z0-9_-]{43})/);manager=cookie(await call('/staff/setup',{id:m[1],token:m[2],password:'fixture manager passphrase for tests'}))});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const pages=['packing.html','receiving.html','live.html','serumsbuild.html'].map(f=>fs.readFileSync(path.join(__dirname,'../../store-next',f),'utf8'));
const routes=[...new Set(pages.flatMap(s=>[...s.matchAll(/\/api(\/admin\/[a-zA-Z0-9/_-]+)/g)].map(m=>m[1].replace(/\/$/,''))))].filter(r=>r!=='/admin'&&r!=='/admin/data'&&r!=='/admin/shippo'&&r!=='/admin/whoami');
test('manager is refused on every packing / receiving / live / serum route, GET and POST',async()=>{
 assert.ok(routes.length>=12,'found the routes the pages use: '+routes.join(' '));
 for(const r of [...routes,'/admin/shippo/buy','/admin/shippo/check','/admin/today','/admin/waiting/add','/admin/sell-when-out','/admin/live','/admin/labels']){
  for(const b of [undefined,{id:'GLP-0000000001'}]){let status=0;try{await call(r,b,manager)}catch(e){status=e.status}assert.ok(status===403||status===404||status===405,r+' '+(b?'POST':'GET')+' answered '+status+' (must be refused)')}}
});
test('manager data has no orders, products, stock, customers or settings; the Zader switch does nothing',async()=>{
 const d=(await call('/admin/data',null,manager,{'x-admin-brand':'zader'})).body;assert.equal(d.role,'affiliate_manager');
 for(const k of ['orders','products','customers','settings','manual_shipments','shippo','coupons','staff'])assert.equal(d[k],undefined,k+' must not be sent');
});
test('whoami tells the staff pages who is signed in, and each staff page turns the Affiliate Manager away',async()=>{
 assert.equal((await call('/admin/whoami',null,manager)).body.role,'affiliate_manager');assert.equal((await call('/admin/whoami',null,owner)).body.role,'full');
 await assert.rejects(call('/admin/whoami',null,null),e=>e.status===401);
 for(const s of pages){assert.ok(s.indexOf('/api/admin/whoami')>-1&&s.indexOf('/api/admin/whoami')<s.indexOf('</head>'),'guard runs in the head');assert.match(s,/role==="affiliate_manager"/)}
});
