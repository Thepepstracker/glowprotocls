'use strict';
// Pre-order products (Jonah, 14 Dec 2026, AICAR): the flag saves, stays on a normal edit, and rides on the order line.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-preorder-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'preorder-fixture-password',STORE_SESSION_SECRET:'preorder-fixture-session-secret-longer-than-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {handle}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs');
const call=(p,body,headers={})=>handle({path:p,method:body===undefined?'GET':'POST',headers:{'x-store-request':'1',...headers},body:body||{}});let cookie;
const admin=(p,b)=>call(p,b,{cookie});
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:true,shipping_cents:1500,free_shipping_cents:25000,payment_links:{},tax_mode:'none',checkout_enabled:true});
 await s.put('products',24,{id:24,name:'AICAR · 50 mg',sku:'aicar-50-mg',brand:'glow',price:3600,regular_price:3600,stock:3,active:0,stock_pool:'shared-aicar-50-mg'})});
 cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0]});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('turn on with stock 50 and pre-order; a later edit without the field keeps it; quote line says preorder',async()=>{
 await admin('/admin/product',{id:24,name:'AICAR · 50 mg',sku:'aicar-50-mg',price:3600,stock:50,expected_stock:3,active:1,brand:'glow',preorder:1});
 let p=await transaction(s=>s.get('products',24));assert.equal(p.preorder,true);assert.equal(p.stock,50);assert.equal(p.active,1);
 await admin('/admin/product',{id:24,name:'AICAR · 50 mg',sku:'aicar-50-mg',price:3600,stock:50,expected_stock:50,active:1,brand:'glow'});
 p=await transaction(s=>s.get('products',24));assert.equal(p.preorder,true,'kept');
 const q=(await call('/quote',{items:[{id:24,quantity:1}]})).body;assert.equal(q.items[0].preorder,true);
 const cat=(await call('/catalog')).body;assert.equal(cat.products.find(x=>x.id===24).preorder,true,'the shop sees the flag');
 await admin('/admin/product',{id:24,name:'AICAR · 50 mg',sku:'aicar-50-mg',price:3600,stock:50,expected_stock:50,active:1,brand:'glow',preorder:0});
 assert.equal((await transaction(s=>s.get('products',24))).preorder,undefined,'turned off')});
