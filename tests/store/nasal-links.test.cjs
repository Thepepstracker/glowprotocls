'use strict';
// Jonah, 29 Dec 2026: the nasal spray and its vial are one count; up for one is up for both, and the same going down.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-nasal-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'fixture-management-password',STORE_SESSION_SECRET:'fixture-management-session-secret-at-least-32',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),L=require('../../netlify/functions/lib/nasal-links.cjs');
let owner;const call=(p,b,c)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',...(c?{cookie:c}:{})},body:b||{}});
const customer={name:'Fixture Customer',email:'customer@example.com',phone:'2025550101',address:'1 Test Street',city:'Example',state:'GA',zip:'00000'};
const P=(id,name,stock,x={})=>({id,name,sku:x.sku||'sku-'+id,price:2000,stock,active:1,brand:'glow',...x});
const stocks=(...ids)=>transaction(async s=>{const o=[];for(const i of ids)o.push((await s.get('products',i)).stock);return o});
const sync=()=>transaction(s=>L.sync(s));
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:25000,payment_links:{zelle:'fixture@example.com'},sell_when_out:true});
 for(const p of [P(1,'KPV · 10 mg',63,{stock_pool:'shared-kpv-10-mg'}),P(2,'KPV · 10 mg · Kit of 10',63,{stock_pool:'shared-kpv-10-mg',units:10}),P(3,'KPV · 5 mg',9),
  P(4,'KPV Nasal Spray · 10 mg',-11,{stock_pool:'shared-kpv-nasal-spray-10-mg'}),P(5,'KPV Nasal Spray · 10 mg',-11,{brand:'zader',stock_pool:'shared-kpv-nasal-spray-10-mg'}),
  P(6,'PT-141 · 10 mg',-1,{stock_pool:'shared-pt-141-10-mg'}),P(7,'PT-141 Nasal Spray · 10 mg',2),P(8,'Lonely Nasal Spray · 10 mg',4),
  P(9,'Selank · 10 mg',15,{sold_out:true}),P(10,'Selank Nasal Spray · 10 mg',0)])await s.put('products',p.id,p)});
 owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0]});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('every nasal spray in the shop finds its own vial and no other',()=>{
 const names=['5-Amino-1MQ · 10 mg','AICAR · 50 mg','ARA-290 · 10 mg','BPC-157 · 10 mg','BPC-157 · 5 mg','BPC-157 + TB-500 · 10 mg + 10 mg','BPC-157 + TB-500 · 5 mg + 5 mg','DSIP · 10 mg','KPV · 10 mg','MOTS-C · 10 mg','MOTS-C · 20 mg','NAD+ · 500 mg','NAD+ · 1000 mg','Oxytocin Acetate · 5 mg','Oxytocin Acetate · 10 mg','PT-141 · 10 mg','Selank · 10 mg','Semax · 10 mg','Adamax · 10 mg','Glutathione · 1500 mg','GLP-2T · 30 mg','GLP-2T · 5 mg','GLP-3R · 30 mg','Tesamorelin · 10 mg'];
 const vials=names.map((n,i)=>P(i+1,n,1));vials.push(P(90,'Glow Fuel',60,{sku:'GLOW-FUEL-120MG'}),P(91,'KPV · 10 mg · Kit of 10',1,{units:10}));
 const want={'5-Amino-1MQ Nasal Spray · 10 mg':'5-Amino-1MQ · 10 mg','AICAR Nasal Spray · 50 mg':'AICAR · 50 mg','ARA-290 Nasal Spray · 10 mg':'ARA-290 · 10 mg','BPC-157 Nasal Spray · 10 mg':'BPC-157 · 10 mg','Wolverine Nasal Spray (BPC-157 + TB-500) · 10 mg + 10 mg':'BPC-157 + TB-500 · 10 mg + 10 mg','DSIP Nasal Spray · 10 mg':'DSIP · 10 mg','KPV Nasal Spray · 10 mg':'KPV · 10 mg','MOTS-C Nasal Spray · 10 mg':'MOTS-C · 10 mg','NAD+ Nasal Spray · 500 mg':'NAD+ · 500 mg','Oxytocin Nasal Spray · 10 mg':'Oxytocin Acetate · 10 mg','PT-141 Nasal Spray · 10 mg':'PT-141 · 10 mg','Selank Nasal Spray · 10 mg':'Selank · 10 mg','Semax Nasal Spray · 10 mg':'Semax · 10 mg','Adamax Nasal Spray · 10 mg':'Adamax · 10 mg','Glutathione Nasal Spray · 1500 mg':'Glutathione · 1500 mg','GLP-2T Nasal Spray · 30 mg / 15 mL':'GLP-2T · 30 mg','GLP-3R Nasal Spray · 30 mg / 15 mL':'GLP-3R · 30 mg','Tesamorelin Nasal Spray · 10 mg':'Tesamorelin · 10 mg','Glow Fuel Nasal Spray · 120 mg':'Glow Fuel'};
 for(const [n,v] of Object.entries(want))assert.equal(L.vialFor(P(500,n,0),vials)?.name,v,n)});
test('linking takes the vial’s count, never the other way round; sold out follows the vial; no match is left alone',async()=>{
 const r=await sync();assert.deepEqual(r.linked.sort(),['KPV Nasal Spray · 10 mg','PT-141 Nasal Spray · 10 mg','Selank Nasal Spray · 10 mg']);
 assert.deepEqual(await stocks(1,2,4,5),[63,63,63,63]);assert.deepEqual(await stocks(6,7),[-1,-1]);assert.deepEqual(await stocks(3,8),[9,4]);
 assert.equal((await transaction(s=>s.get('products',10))).sold_out,true);assert.deepEqual((await sync()).linked,[],'nothing left to do')});
test('a nasal sale lowers the vial, a vial sale lowers the nasal, and new stock raises both',async()=>{
 const buy=id=>call('/orders',{items:[{id,quantity:1}],coupon:'',affiliate:'',payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer});
 await buy(4);assert.deepEqual(await stocks(1,4,5),[62,62,62]);await buy(1);assert.deepEqual(await stocks(1,4,5),[61,61,61]);
 await call('/admin/product',{id:1,name:'KPV · 10 mg',sku:'sku-1',price:2000,stock:80,expected_stock:61},owner);assert.deepEqual(await stocks(1,2,4,5),[80,80,80,80])});
test('a nasal spray in an unpaid order waits, then links by itself',async()=>{
 await transaction(async s=>{await s.put('products',20,P(20,'Semax · 10 mg',13));await s.put('products',21,P(21,'Semax Nasal Spray · 10 mg',5))});
 const o=(await call('/orders',{items:[{id:21,quantity:1}],coupon:'',affiliate:'',payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer})).body.order;
 assert.deepEqual((await sync()).later,['Semax Nasal Spray · 10 mg']);assert.deepEqual(await stocks(20,21),[13,4]);
 await call('/admin/status',{id:o.id,status:'canceled'},owner);assert.deepEqual((await sync()).linked,['Semax Nasal Spray · 10 mg']);assert.deepEqual(await stocks(20,21),[13,13])});
test('joining a stock group by hand takes the group’s count too, and a product below zero can be saved',async()=>{
 await transaction(async s=>s.put('products',30,P(30,'Thing',-3)));
 await call('/admin/product',{id:30,name:'Thing renamed',sku:'sku-30',price:2000,stock:-3,expected_stock:-3},owner);assert.equal((await transaction(s=>s.get('products',30))).name,'Thing renamed');
 await call('/admin/product',{id:30,name:'Thing',sku:'sku-30',price:2000,stock:-3,expected_stock:-3,stock_pool:'shared-pt-141-10-mg'},owner);assert.deepEqual(await stocks(6,7,30),[-1,-1,-1])});
