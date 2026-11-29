'use strict';
// Pay with Zelle: 5% off the products, never shipping (Jonah, 29 Nov 2026: "5% off for Zelle payments").
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),sharp=require('sharp');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-zelle-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'zelle-test-admin-password',STORE_SESSION_SECRET:'zelle-test-session-secret-long-enough-xx'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),pd=require('../../netlify/functions/lib/pay-discount.cjs');
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}});
const Z={zelle_discount_pct:5},cust={name:'Zelle Test',email:'zelle@example.com',phone:'2025550101',address:'1 Test St',city:'Test',state:'GA',zip:'30301'};
before(async()=>{await transaction(seed);await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:0,zelle_discount_pct:5,payment_links:{zelle:'recipient@example.com',venmo:'https://www.venmo.com/u/glowglps'}});const p=await s.get('products',1);await s.put('products',1,{...p,price:10000,stock:50,intro_active:false,promo_excluded:false,active:1})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('quote: Zelle takes 5% off the products, not shipping; other methods pay full price',async()=>{
 const full=(await call('/quote',{items:[{id:1,quantity:2}],payment_method:'venmo'})).body,z=(await call('/quote',{items:[{id:1,quantity:2}],payment_method:'zelle'})).body,none=(await call('/quote',{items:[{id:1,quantity:2}]})).body;
 assert.equal(full.payment_discount,0);assert.equal(none.total,full.total);
 assert.equal(z.payment_discount,1000);assert.equal(z.payment_discount_pct,5);assert.equal(z.shipping,full.shipping);
 assert.equal(z.total,full.total-1000);assert.equal(z.total,z.subtotal-z.discount+z.shipping)});
test('order: Zelle price is saved; paying another way on the payment screen puts the full price back, and the reverse',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer:cust})).body,o=r.order;
 assert.equal(o.payment_discount,500);assert.equal(o.total,10000-500+1500);assert.equal(pd.amountFor(o,'venmo',Z),11500);assert.equal(pd.amountFor(o,'zelle',Z),11000);
 const file=(await sharp({create:{width:400,height:800,channels:3,background:'#fff'}}).png().toBuffer()).toString('base64');
 const v=(await call('/orders/'+o.id+'/receipt',{payment_method:'venmo',reference:'x',mime:'image/png',file},{'x-order-token':r.token})).body;
 assert.equal(v.payment_method,'venmo');assert.equal(v.payment_discount,0);assert.equal(v.total,11500);assert.equal(v.total,v.subtotal-v.discount+v.shipping);
 const r2=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'venmo',idempotency_key:crypto.randomUUID(),customer:cust})).body;assert.equal(r2.order.total,11500);
 const z=(await call('/orders/'+r2.order.id+'/receipt',{payment_method:'zelle',reference:'x',mime:'image/png',file},{'x-order-token':r2.token})).body;assert.equal(z.payment_discount,500);assert.equal(z.total,11000)});
test('reprice keeps points and commission in step with the new amount',()=>{
 const o={subtotal:20000,discount:1000,payment_discount:1000,payment_discount_pct:5,total:20500,shipping:1500,points_to_earn:190,commission:1900,commission_bps:1000};
 assert.ok(pd.reprice(o,'venmo',Z));assert.deepEqual([o.discount,o.total,o.payment_discount,o.points_to_earn,o.commission],[0,21500,0,200,2000]);
 assert.ok(pd.reprice(o,'zelle',Z));assert.deepEqual([o.discount,o.total,o.payment_discount],[1000,20500,1000]);assert.equal(pd.reprice(o,'zelle',Z),false)});
test('owner switch: off by default, 0 turns it off, bad numbers refused, staff login required',async()=>{
 const cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0],admin=b=>call('/admin/zelle-discount',b,{cookie});
 assert.equal(pd.pctFor({},'zelle'),0);assert.equal(pd.pctFor(Z,'venmo'),0);
 await assert.rejects(call('/admin/zelle-discount',{pct:5}),e=>e.status===401);
 for(const bad of [21,-1,2.5,'5'])await assert.rejects(admin({pct:bad}),e=>e.status===400);
 assert.equal((await admin({pct:0})).body.zelle_discount_pct,0);assert.equal((await call('/quote',{items:[{id:1,quantity:1}],payment_method:'zelle'})).body.payment_discount,0);
 assert.equal((await admin({pct:5})).body.zelle_discount_pct,5);assert.equal((await call('/catalog')).body.settings.zelle_discount_pct,5)});
