'use strict';
// Scratch-off cards work on sale prices (Jonah, 11 Dec 2026: "should only work with the scratch off"). 327 of 334 products
// were at an intro (sale) price, so GC26-CMDP98HS ($15 off $65+) took $0 off a $77 BPC + KPV cart. A coupon marked
// "works on sale prices" now counts sale items; every other coupon still skips them; a no-codes product stays out for all.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-coupon-sale-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'coupon-sale-fixture-password',STORE_SESSION_SECRET:'coupon-sale-fixture-session-secret-longer-than-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {handle}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs');
const call=(p,body,headers={})=>handle({path:p,method:body===undefined?'GET':'POST',headers:{'x-store-request':'1',...headers},body:body||{}});let cookie;
const quote=(items,coupons)=>call('/quote',{items,coupons}).then(r=>r.body);
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
before(async()=>{await transaction(async s=>{
 await s.put('settings','main',{demo:true,shipping_cents:1500,free_shipping_cents:25000,payment_links:{},tax_mode:'none',checkout_enabled:true});
 await s.put('products',1,{id:1,name:'BPC-157 · 10 mg',sku:'bpc-157-10mg',brand:'glow',price:4500,regular_price:6500,intro_active:true,stock:50,active:1});
 await s.put('products',2,{id:2,name:'KPV · 10 mg',sku:'kpv-10mg',brand:'glow',price:3200,regular_price:4500,intro_active:true,stock:50,active:1});
 await s.put('products',3,{id:3,name:'GLP-3R · 30 mg',sku:'glp-3r-30mg',brand:'glow',price:8900,stock:50,active:1});
 await s.put('products',4,{id:4,name:'Gift card',sku:'gift-card-50',brand:'glow',price:5000,regular_price:6000,intro_active:true,promo_excluded:true,stock:50,active:1});
 await s.put('products',6,{id:6,name:'Special price item',sku:'special-50',brand:'glow',price:5000,promo_excluded:true,stock:50,active:1}); // gift cards now check out alone (14 Dec 2026)
 await s.put('products',5,{id:5,name:'BAC Water · 3 mL',sku:'bac-3',brand:'glow',price:300,stock:50,active:1});
});cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 await call('/admin/coupon',{code:'GC26-CMDP98HS',brand:'glow',kind:'fixed',value:1500,minimum:6500,max_uses:1,expires:0,active:1,allow_stacking:false,sale_ok:true},{cookie});
 await call('/admin/coupon',{code:'SAVE15',brand:'glow',kind:'fixed',value:1500,minimum:6500,max_uses:10,expires:0,active:1},{cookie});
 await call('/admin/coupon',{code:'PCT10',brand:'glow',kind:'percent',value:10,minimum:0,max_uses:10,expires:0,active:1,sale_ok:true},{cookie})});
test('the scratch-off card takes $15 off a cart of sale items ($77 BPC + KPV); an ordinary $15 code still takes nothing off sale items',async()=>{
 const items=[{id:1,quantity:1},{id:2,quantity:1}];const q=await quote(items,['GC26-CMDP98HS']);assert.equal(q.subtotal,7700);assert.equal(q.coupon_discount,1500);assert.equal(q.coupon_discounts[0].on_sale_items,1500);
 const n=await quote(items,['SAVE15']);assert.equal(n.coupon_discount,0,'a normal code keeps the no-doubling-up rule');
 assert.equal((await quote(items,['gc26-cmdp98hs'])).coupon_discount,1500,'lowercase works')});
test('it still needs the $65 minimum, never goes past the cart, and a no-codes product (gift card) stays out even for it',async()=>{
 await assert.rejects(quote([{id:2,quantity:1}],['GC26-CMDP98HS']),/minimum/);
 const g=await quote([{id:4,quantity:2}],['GC26-CMDP98HS']);assert.equal(g.coupon_discount,0,'gift cards are never discounted');
 const mix=await quote([{id:3,quantity:1}],['GC26-CMDP98HS']);assert.equal(mix.coupon_discount,1500,'full-price items work as before');
 const p=await quote([{id:1,quantity:1},{id:3,quantity:1},{id:6,quantity:1}],['PCT10']);assert.equal(p.coupon_discount,Math.floor((4500+8900)*10/100),'percent counts sale + full price, never a no-codes item')});
test('the switch is saved, shown and kept: a later save without it keeps it; turning it off goes back to normal',async()=>{
 let c=await transaction(s=>s.get('coupons','GC26-CMDP98HS'));assert.equal(c.sale_ok,true);assert.equal((await transaction(s=>s.get('coupons','SAVE15'))).sale_ok,false);
 await call('/admin/coupon',{code:'GC26-CMDP98HS',brand:'glow',kind:'fixed',value:1500,minimum:6500,max_uses:1,expires:0,active:1},{cookie});c=await transaction(s=>s.get('coupons','GC26-CMDP98HS'));assert.equal(c.sale_ok,true);
 await assert.rejects(call('/admin/coupon',{code:'GC26-CMDP98HS',brand:'glow',kind:'fixed',value:1500,sale_ok:'yes'},{cookie}),/sale prices/);
 const app=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');assert.match(app,/<select name="sale_ok">/);assert.match(app,/Works on sale prices/)});
