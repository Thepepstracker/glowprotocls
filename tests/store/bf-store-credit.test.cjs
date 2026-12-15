'use strict';
// Store credit works on Black Friday catalog prices; ordinary Glow Points still don't (Jonah, 14 Dec 2026: Kellie Praul's
// $100 live-giveaway credit was refused on the sale). Never more than the products in the bag.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-bfcredit-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'bfcredit-fixture-password',STORE_SESSION_SECRET:'bfcredit-fixture-session-secret-longer-than-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {handle}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs');
const call=(p,body,headers={})=>handle({path:p,method:body===undefined?'GET':'POST',headers:{'x-store-request':'1',...headers},body:body||{}});
const N=()=>Math.floor(Date.now()/1000);const tok='bfcredit-token',cid='bfcredit-kellie',cookie='glow_next_customer='+tok;
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:false,shipping_cents:1500,free_shipping_cents:25000,payment_links:{},tax_mode:'none',checkout_enabled:true});
 await s.put('products',1,{id:1,name:'BPC-157 · 10 mg',sku:'bpc-157-10-mg',brand:'glow',price:4400,regular_price:6800,intro_active:true,black_friday:'fixed',promo_excluded:true,stock:50,active:1});
 await s.put('products',2,{id:2,name:'KPV · 10 mg',sku:'kpv-10-mg',brand:'glow',price:4000,stock:50,active:1});
 await s.put('customers',cid,{id:cid,email:'kellie@example.com',name:'Kellie P',verified:true,auth_version:1,created:N()});await s.put('customer_sessions',accounts.hash(tok),{customer_id:cid,auth_version:1,expires:N()+3600});
 await accounts.event(s,cid,'signup','signup_bonus',167,0,null,'points');await accounts.event(s,cid,'credit:x','store_credit',2000,0,null,'Live giveaway $100')})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const q=(items,points)=>call('/quote',{items,points_redeemed:points},{cookie}).then(r=>r.body);
test('Black Friday only bag: store credit pays it, ordinary points do not, never past the products',async()=>{
 const bag=[{id:1,quantity:1}];const z=await q(bag,0);assert.equal(z.points_max,880,'$44.00 of credit max, not more than the item');
 const ok=await q(bag,880);assert.equal(ok.credit_points,880);assert.equal(ok.total,1500,'only shipping left');
 await assert.rejects(q(bag,881),e=>e.status===409);
});
test('mixed bag: credit covers the sale item; ordinary points only on the rest',async()=>{
 const t2='bfcredit-2',c2='bfcredit-pat';await transaction(async s=>{await s.put('customers',c2,{id:c2,email:'pat@example.com',verified:true,auth_version:1,created:N()});await s.put('customer_sessions',accounts.hash(t2),{customer_id:c2,auth_version:1,expires:N()+3600});await accounts.event(s,c2,'b','signup_bonus',500,0,null,'p');await accounts.event(s,c2,'credit:y','store_credit',100,0,null,'credit $5')});
 const qq=(items,points)=>call('/quote',{items,points_redeemed:points},{cookie:'glow_next_customer='+t2}).then(r=>r.body);
 const bag=[{id:1,quantity:1},{id:2,quantity:1}];
 // 100 credit + regular points capped by the non-sale $40 (800 pts) and 35% of $84 (588 pts) -> 588 + 100
 assert.equal((await qq(bag,0)).points_max,688);
 await assert.rejects(qq([{id:1,quantity:1}],150),e=>/Black Friday catalog prices/.test(e.message)&&/store credit \(100 points\) does work/.test(e.message));
 assert.equal((await qq([{id:1,quantity:1}],100)).credit_points,100)});
test('a free-shipping code waives shipping even on a Black Friday only bag, and still checks its email list',async()=>{
 await transaction(async s=>{await s.put('coupons','FREESHIPPING',{code:'FREESHIPPING',kind:'fixed',value:1500,minimum:0,max_uses:100,used:0,expires:0,active:1,allow_stacking:true,sale_ok:true,products:[],bundles:[],brand:'glow',affiliate:null,free_shipping:true,emails:['kellie@example.com'],emails_note:'FREESHIPPING is for customers from our Dec 12 live.'})});
 const r=(await call('/quote',{items:[{id:1,quantity:1}],coupon:'FREESHIPPING',points_redeemed:880},{cookie})).body;
 assert.equal(r.shipping,0);assert.equal(r.coupon_shipping_waived,1500);assert.equal(r.coupon_discount,0);assert.equal(r.credit_points,880);assert.equal(r.total,0,'credit + free shipping = nothing to pay');
 await assert.rejects(call('/quote',{items:[{id:1,quantity:1}],coupon:'FREESHIPPING',customer:{email:'someone@example.com'}}),e=>/Dec 12 live/.test(e.message))});
test('nothing left to pay (credit + free shipping): the order is paid right away, points come off, no screenshot asked',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:1}],coupon:'FREESHIPPING',points_redeemed:880,customer:{name:'Kellie P',email:'kellie@example.com',phone:'4045550100',address:'1 Main St',city:'Atlanta',state:'GA',zip:'30301'},payment_method:'zelle',idempotency_key:'bfc-paid-1'},{cookie})).body;
 const o=await transaction(s=>s.get('orders',r.order.id));assert.equal(o.status,'paid');assert.equal(o.payment_method,'glow_points');assert.equal(o.proof_required,false);assert.equal(o.total,0);assert.equal(o.credit_points,880);
 const w=await transaction(s=>accounts.wallet(s,cid));assert.equal(w.balance,2167-880);assert.equal(w.reserved,0);
 assert.equal(await transaction(s=>accounts.creditLeft(s,cid)),2000-880);
});
test('odd cents: the last point covers them, so a $43.99 item can be paid in full (880 points)',async()=>{
 await transaction(async s=>{const p=await s.get('products',1);p.price=4399;await s.put('products',1,p)});
 const z=(await call('/quote',{items:[{id:1,quantity:1}],coupon:'FREESHIPPING'},{cookie})).body;assert.equal(z.points_max,880);
 const r=(await call('/quote',{items:[{id:1,quantity:1}],coupon:'FREESHIPPING',points_redeemed:880},{cookie})).body;assert.equal(r.total,0);assert.equal(r.rewards_discount,4399)});
