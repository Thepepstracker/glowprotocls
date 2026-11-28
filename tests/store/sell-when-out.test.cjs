'use strict';
// Packing Check shared "packed" status: staff only, paid/shipped only, records who and how long, and can be undone.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-sellout-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'packed-test-admin-password',STORE_SESSION_SECRET:'packed-test-session-secret-long-enough-x',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');let cookie;
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}}),admin=(p,b)=>call(p,b,{cookie});
before(async()=>{await transaction(seed);cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none',payment_links:{zelle:'recipient@example.com'}})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('sell when out: off = sold out; on = orderable, marked ships_later, and the store count goes below 0',async()=>{
 await transaction(async s=>{const p=await s.get('products',1);p.stock=0;await s.put('products',1,p)});
 const cust={name:'Out Test',email:'out@example.com',phone:'2025550101',address:'1 Test St',city:'Test',state:'GA',zip:'30301'};
 await assert.rejects(call('/quote',{items:[{id:1,quantity:2}]}),e=>e.status===409&&/available/.test(e.message));
 assert.equal((await call('/catalog')).body.products.find(p=>p.id===1).in_stock,false);
 await assert.rejects(call('/admin/sell-when-out',{on:true}),e=>e.status===401);
 assert.equal((await admin('/admin/sell-when-out',{on:true})).body.sell_when_out,true);
 const c=(await call('/catalog')).body.products.find(p=>p.id===1);assert.equal(c.in_stock,true);assert.equal(c.ships_later,true);assert.ok(c.stock>0);
 const q=(await call('/quote',{items:[{id:1,quantity:2}]})).body;assert.equal(q.items[0].ships_later,true);
 const o=(await call('/orders',{items:[{id:1,quantity:2}],payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer:cust})).body.order;assert.ok(o.id);
 const stock=await transaction(s=>s.get('products',1));assert.ok(stock.stock<=-2,'store count shows what is owed');
 await transaction(async s=>{const p=await s.get('products',2);p.stock=5;await s.put('products',2,p)});
 assert.ok(!(await call('/quote',{items:[{id:2,quantity:1}]})).body.items[0].ships_later,'in-stock items are not marked');
 assert.equal((await admin('/admin/sell-when-out',{on:false})).body.sell_when_out,false);
 await assert.rejects(call('/quote',{items:[{id:1,quantity:1}]}),e=>e.status===409);
 await assert.rejects(admin('/admin/sell-when-out',{on:'yes'}),e=>e.status===400)});
