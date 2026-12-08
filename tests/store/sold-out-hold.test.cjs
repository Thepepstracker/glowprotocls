'use strict';
// Sold out on purpose (Jonah, 8 Dec 2026: "take glutathione and mots c 20mg out of stock"): even with sell-when-out on and units
// still counted, a held product and its whole stock group show Sold out and can't be ordered; bundles holding it too.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-held-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'held-test-admin-password',STORE_SESSION_SECRET:'held-test-session-secret-long-enough-xxx',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');let cookie;
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}}),admin=(p,b)=>call(p,b,{cookie});
const cat=async id=>(await call('/catalog')).body.products.find(p=>p.id===id);
before(async()=>{await transaction(seed);cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none',sell_when_out:true,payment_links:{zelle:'recipient@example.com'}});
  for(const id of [1,2])await s.put('products',id,{...await s.get('products',id),stock:6,stock_pool:'shared-test',active:1});const b=await s.get('products',3);await s.put('products',3,{...b,stock:0,stock_pool:'',active:1,components:[{id:1,qty:1},{id:4,qty:1}]});await s.put('products',4,{...await s.get('products',4),stock:9,active:1})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('held: the product, its stock group and bundles holding it read Sold out and refuse new orders; off puts them back',async()=>{
 assert.equal((await cat(1)).in_stock,true);assert.equal((await cat(3)).in_stock,true);
 await assert.rejects(call('/admin/product/sold-out',{id:1,on:true}),e=>e.status===401);
 const r=(await admin('/admin/product/sold-out',{id:1,on:true})).body;assert.deepEqual(r.ids.sort(),[1,2]);
 for(const id of [1,2,3]){const c=await cat(id);assert.equal(c.in_stock,false,'id '+id);assert.equal(c.stock,0);assert.ok(!c.ships_later)}
 assert.equal((await cat(4)).in_stock,true,'other products untouched');
 await assert.rejects(call('/quote',{items:[{id:2,quantity:1}]}),e=>e.status===409&&/sold out/.test(e.message));
 await assert.rejects(call('/quote',{items:[{id:3,quantity:1}]}),e=>e.status===409&&/sold out/.test(e.message));
 assert.equal((await transaction(s=>s.get('products',1))).stock,6,'the count is kept');
 await admin('/admin/product/sold-out',{id:2,on:false});
 for(const id of [1,2,3])assert.equal((await cat(id)).in_stock,true,'back on: '+id);
 assert.ok((await call('/quote',{items:[{id:1,quantity:1}]})).body.total>0)});

test('the Management product form sets it for the whole stock group and keeps it on later saves',async()=>{
 const p=await transaction(s=>s.get('products',2));await admin('/admin/product',{...p,promo_excluded:Number(!!p.promo_excluded),sold_out:1});
 for(const id of [1,2])assert.equal((await transaction(s=>s.get('products',id))).sold_out,true,'id '+id);
 const q=await transaction(s=>s.get('products',1));await admin('/admin/product',{...q,promo_excluded:Number(!!q.promo_excluded),name:q.name+' '});assert.equal((await transaction(s=>s.get('products',1))).sold_out,true,'kept');
 const z=await transaction(s=>s.get('products',1));await admin('/admin/product',{...z,promo_excluded:Number(!!z.promo_excluded),sold_out:0});
 for(const id of [1,2])assert.equal((await transaction(s=>s.get('products',id))).sold_out,undefined,'off: '+id)});
