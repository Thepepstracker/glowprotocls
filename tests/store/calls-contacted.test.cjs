'use strict';
// Check-in calls leave off people who already reached out (Jonah, 8 Dec 2026: "update the call list for people who haven't
// emailed about missing product or anything so i can call them today").
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-contacted-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'contacted-test-admin-password',STORE_SESSION_SECRET:'contacted-test-session-secret-long-enough-x'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}});let cookie;
const now=Math.floor(Date.now()/1000);
before(async()=>{await transaction(seed);cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 await transaction(async s=>{
  await s.put('inbox_replies','r1',{id:'r1',to:'Ann@Example.com',at:now-3*86400,subject:'Missing my KPV',orders:['GLP-AAAAAAAAAA']});
  await s.put('inbox_replies','r2',{id:'r2',to:'old@example.com',at:now-60*86400,subject:'Old question',orders:[]});
  await s.put('manual_shipments','SHIP-1',{id:'SHIP-1',status:'open',reason:'missing',order_id:'GLP-BBBBBBBBBB',to:{name:'Bea',email:'bea@example.com'},created:now-2*86400});
  await s.put('manual_shipments','SHIP-2',{id:'SHIP-2',status:'open',reason:'gift',order_id:'GLP-CCCCCCCCCC',to:{name:'Cy',email:'cy@example.com'},created:now-2*86400})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('contacted: buyer emails (any topic) and missing/damaged/wrong/re-sent boxes from the last 45 days; staff only',async()=>{
 await assert.rejects(call('/admin/calls/contacted'),e=>e.status===401);
 const d=(await call('/admin/calls/contacted',undefined,{cookie})).body;
 assert.ok(d.emails['ann@example.com'],'email matched without capitals');assert.match(d.emails['ann@example.com'].why,/Missing my KPV/);
 assert.ok(d.orders['GLP-AAAAAAAAAA']);assert.ok(d.orders['GLP-BBBBBBBBBB']);assert.ok(d.emails['bea@example.com']);
 assert.equal(d.emails['old@example.com'],undefined,'older than 45 days');assert.equal(d.orders['GLP-CCCCCCCCCC'],undefined,'a gift box is not a complaint')});
