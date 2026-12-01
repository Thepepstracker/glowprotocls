'use strict';
// Backup store (Jonah, 1 Dec 2026): when the real database is down, last night's Management backup can be loaded into a
// NEW, EMPTY database. It must refuse any database that already has products, so it can never overwrite the real store.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'backup-import-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-backup-import-session-secret-xx',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'glowglps.com',...(cookie?{cookie}:{})},body:b||{}}),cookie=r=>r.headers['Set-Cookie'].split(';')[0];
const settings={demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:25000,sell_when_out:true,payment_links:{zelle:'943-241-8176'},zelle_recipient_name:'Heather Zader'};
const MIGS=['zelle-recipient-20261007','nad-promo-excluded-20261014','zader-catalog-v1','zader-photos-v1','zader-catalog-v2','glow-shirts-20261014-v1','glow-shirts-opening-stock-10-20261014-v1','glow-merch-collection-20261111-v1','sevalla-recovery-catalog-v1'];
const backup={products:[{id:1,name:'KPV · 10 mg',sku:'kpv-10',price:3399,regular_price:3399,stock:5,active:1,brand:'glow'},{id:2,name:'NAD+ · 500 mg',sku:'nad-500',price:2500,stock:3,active:1,brand:'glow'}],
 orders:[{id:'GLP-AAA1',status:'paid',brand:'glow',created:1,items:[{product_id:1,qty:1}],customer:{name:'A',email:'a@example.test'},total:3399}],
 coupons:[{code:'GLOW10',kind:'percent',value:10,active:true}],affiliates:[{slug:'jo',name:'Jo',active:true}],manual_shipments:[],settings};
let owner;
// What is pasted into the new database first, so the store can start (it needs settings and the one-time markers).
before(async()=>{await transaction(async s=>{await s.put('settings','main',settings);for(const id of MIGS)await s.put('migrations',id,{applied:1})});owner=cookie(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}))});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('needs the owner sign-in',async()=>{await assert.rejects(call('/admin/backup-import',{backup}),e=>e.status===401)});
test('loads products, orders, coupons and affiliates into an empty database',async()=>{
 const r=(await call('/admin/backup-import',{backup},owner)).body;
 assert.equal(r.ok,true);assert.deepEqual([r.imported.products,r.imported.orders,r.imported.coupons,r.imported.affiliates,r.imported.settings],[2,1,1,1,1]);
 const data=(await call('/admin/data',null,owner)).body;
 assert.ok(data.products.some(p=>p.id===1&&p.stock===5));assert.ok(data.orders.some(o=>o.id==='GLP-AAA1'));
 const cat=(await call('/catalog')).body.products;assert.ok(cat.some(p=>p.id===1),'the shop shows the loaded products');
});
test('refuses a database that already has products, so the real store can never be overwritten',async()=>{
 await assert.rejects(call('/admin/backup-import',{backup:{...backup,products:[{id:1,name:'X',price:1,stock:0,active:1,brand:'glow'}]}},owner),e=>e.status===409);
 const p=(await call('/admin/data',null,owner)).body.products.find(x=>x.id===1);assert.equal(p.name,'KPV · 10 mg');
});
test('rejects something that is not a backup file',async()=>{await assert.rejects(call('/admin/backup-import',{backup:{hello:1}},owner),e=>e.status===400||e.status===409)});
