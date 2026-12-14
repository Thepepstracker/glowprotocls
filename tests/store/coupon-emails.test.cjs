'use strict';
// FREESHIPPING only for the customers who ordered during the Dec 12 live (Jonah, 14 Dec 2026).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-coupon-emails-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'coupon-emails-fixture-password',STORE_SESSION_SECRET:'coupon-emails-fixture-session-secret-longer-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {handle}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs');
const call=(p,body,headers={})=>handle({path:p,method:body===undefined?'GET':'POST',headers:{'x-store-request':'1',...headers},body:body||{}});let cookie;
const admin=(p,b)=>call(p,b,{cookie});
const who=email=>({name:'Live Buyer',email,phone:'2025550101',address:'1 Example Street',city:'Example',state:'GA',zip:'30101'});
const quote=email=>call('/quote',{items:[{id:3,quantity:1}],coupon:'FREESHIPPING',...(email?{customer:who(email)}:{})});
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:true,shipping_cents:1500,free_shipping_cents:25000,payment_links:{},tax_mode:'none',checkout_enabled:true});
 await s.put('products',3,{id:3,name:'BAC Water · 10 mL',sku:'bac-water-10-ml',brand:'glow',price:2500,stock:100,active:1,promo_excluded:false})});
 cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 await admin('/admin/coupon',{code:'FREESHIPPING',brand:'glow',kind:'fixed',value:1500,minimum:0,max_uses:100,expires:0,active:1,allow_stacking:true,sale_ok:true,emails:['Live@Example.test','second@example.test','not-an-email'],emails_note:'FREESHIPPING is for customers from our Dec 12 live.'})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('the list is saved cleaned (lower case, real emails only)',async()=>{const c=await transaction(s=>s.get('coupons','FREESHIPPING'));assert.deepEqual(c.emails,['live@example.test','second@example.test'])});
test('a live customer gets it; anyone else gets the note; no email yet asks for one',async()=>{
 assert.equal((await quote('live@example.test')).body.coupon_discount,1500);
 await assert.rejects(quote('someone@else.test'),/for customers from our Dec 12 live/);
 await assert.rejects(quote(''),/for customers from our Dec 12 live/)});
test('a normal edit in Management keeps the list; [] opens it to everyone',async()=>{
 await admin('/admin/coupon',{code:'FREESHIPPING',brand:'glow',kind:'fixed',value:1500,minimum:0,max_uses:100,expires:0,active:1});
 assert.equal((await transaction(s=>s.get('coupons','FREESHIPPING'))).emails.length,2);
 await admin('/admin/coupon',{code:'FREESHIPPING',brand:'glow',kind:'fixed',value:1500,minimum:0,max_uses:100,expires:0,active:1,emails:[]});
 assert.equal((await quote('someone@else.test')).body.coupon_discount,1500)});
