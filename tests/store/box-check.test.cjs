'use strict';
// Packing Check shared "packed" status: staff only, paid/shipped only, records who and how long, and can be undone.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-boxcheck-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'packed-test-admin-password',STORE_SESSION_SECRET:'packed-test-session-secret-long-enough-x',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');let cookie;
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}}),admin=(p,b)=>call(p,b,{cookie});
before(async()=>{await transaction(seed);cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none',payment_links:{zelle:'recipient@example.com'}})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('box check: staff only, saved on the order, cleared by packing, and its vials are not counted as still on the shelf',async()=>{
 const o=(await call('/orders',{items:[{id:1,quantity:3}],payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer:{name:'Box Check',email:'box@example.com',phone:'2025550101',address:'1 Test St',city:'Test',state:'GA',zip:'30301'}})).body.order;
 await transaction(async s=>{const x=await s.get('orders',o.id);x.status='paid';x.paid=Math.floor(Date.now()/1000);await s.put('orders',o.id,x)});
 const fp='1:3';const pool=async()=>{const p=(await admin('/admin/data')).body.products.find(x=>x.id===1);const k=p.stock_pool||('p'+p.id);return (await admin('/admin/inventory')).body.pools.find(x=>x.key===k)};
 const before=await pool();
 await assert.rejects(call('/admin/order/box-check',{id:o.id,fp,have:{A:1}}),e=>e.status===401);
 const r=(await admin('/admin/order/box-check',{id:o.id,fp,have:{'Vial A':2,'<bad>':0,'x':-3},missing:{'Vial A':1},have_ids:{'1':2,'abc':4}})).body.box_check;
 assert.deepEqual(r.have,{'Vial A':2});assert.deepEqual(r.missing,{'Vial A':1});assert.deepEqual(r.have_ids,{'1':2});assert.equal(r.by,'Owner');
 const seen=(await admin('/admin/data')).body.orders.find(x=>x.id===o.id);assert.deepEqual(seen.box_check.missing,{'Vial A':1});
 const after=await pool();assert.equal(after.waiting,before.waiting-2,'2 vials already in the box are not waiting on the shelf');
 await transaction(async s=>{const x=await s.get('orders',o.id);x.box_check.fp='1:9';await s.put('orders',o.id,x)});
 assert.equal((await pool()).waiting,before.waiting,'a check from an older version of the order is ignored');
 await admin('/admin/order/box-check',{id:o.id,fp,have:{'Vial A':1},missing:{'Vial A':2},have_ids:{'1':1}});
 await admin('/admin/order/packed',{id:o.id,packed:true,fp});assert.equal((await admin('/admin/data')).body.orders.find(x=>x.id===o.id).box_check,undefined,'packing clears the check');
 await admin('/admin/order/box-check',{id:o.id,fp,have:{'Vial A':1},have_ids:{'1':1}});await admin('/admin/order/box-check',{id:o.id,clear:true});
 assert.equal((await admin('/admin/data')).body.orders.find(x=>x.id===o.id).box_check,undefined);
 await assert.rejects(admin('/admin/order/box-check',{id:'GLP-NOPE',fp}),e=>e.status===404)});
test('shelf count below what open boxes need: store count goes negative (sold out) and the gap is reported',async()=>{
 const o=(await call('/orders',{items:[{id:2,quantity:3}],payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer:{name:'Short Box',email:'short@example.com',phone:'2025550101',address:'1 Test St',city:'Test',state:'GA',zip:'30301'}})).body.order;
 await transaction(async s=>{const x=await s.get('orders',o.id);x.status='paid';x.paid=Math.floor(Date.now()/1000);await s.put('orders',o.id,x)});
 const r=(await admin('/admin/inventory/count',{counts:[{product_id:2,shelf:1}],note:'test'})).body;const row=r.counted[0];
 assert.ok(row.waiting>=3);assert.equal(row.after,1-row.waiting);assert.equal(row.short,row.waiting-1);assert.equal(r.short.length,1);
 const p=(await call('/catalog')).body.products.find(x=>x.id===2);if(p)assert.equal(p.in_stock,false,'sold out on the site')});
