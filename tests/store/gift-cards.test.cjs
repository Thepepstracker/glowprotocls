'use strict';
// Glow Gift Cards (Jonah, 14 Dec 2026): sold on the site, checkout alone, emailed code, redeemed as store credit.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-giftcards-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'giftcard-fixture-password',STORE_SESSION_SECRET:'giftcard-fixture-session-secret-longer-than-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {handle}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs'),gc=require('../../netlify/functions/lib/gift-cards.cjs');
const call=(p,body,headers={})=>handle({path:p,method:body===undefined?'GET':'POST',headers:{'x-store-request':'1',...headers},body:body||{}});let cookie;
const admin=(p,b)=>call(p,b,{cookie});const N=()=>Math.floor(Date.now()/1000);
const buyer={name:'Gail Giver',email:'gail@example.com',phone:'4045550100',address:'1 Main St',city:'Atlanta',state:'GA',zip:'30301'};
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:true,shipping_cents:1500,free_shipping_cents:25000,payment_links:{},tax_mode:'none',checkout_enabled:true,zelle_discount_pct:5});
 await s.put('products',5,{id:5,name:'BPC-157 · 10 mg',sku:'bpc-157-10-mg',brand:'glow',price:3500,stock:10,active:1})});
 cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 await admin('/admin/product',{name:'Glow Gift Card · $50',sku:'gift-card-50',price:5000,stock:9999,active:1,brand:'glow'})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const giftId=async()=>(await transaction(s=>s.list('products'))).find(p=>p.sku==='gift-card-50').id;

test('the SKU makes it a gift card; quote: no shipping, no points, no Zelle %, alone only; codes in the coupon box are pointed to the account',async()=>{
 const id=await giftId(),p=await transaction(s=>s.get('products',id));assert.equal(p.gift_card,true);assert.equal(p.promo_excluded,true);assert.equal(p.category,'gift');
 const q=(await call('/quote',{items:[{id,quantity:1}],payment_method:'zelle'})).body;
 assert.equal(q.gift_only,true);assert.equal(q.shipping,0);assert.equal(q.points_to_earn,0);assert.equal(q.payment_discount,0);assert.equal(q.total,5000);assert.equal(q.items[0].gift_card,true);assert.equal(q.points_max,0);
 await assert.rejects(call('/quote',{items:[{id,quantity:1},{id:5,quantity:1}]}),e=>e.status===409&&/by themselves/.test(e.message));
 await assert.rejects(call('/quote',{items:[{id:5,quantity:1}],coupon:'glow-abcd-efgh'}),e=>/gift card code/.test(e.message));
 assert.equal(gc.looksLike('glowabcdefgh'),true);assert.equal(gc.tidy('glow abcd efgh'),'GLOW-ABCD-EFGH')});

test('paid: one code per card, the order is done (sent by email), then redeemed once as store credit with no 35% cap',async()=>{
 const id=await giftId();
 const r=(await call('/orders',{items:[{id,quantity:2}],customer:buyer,payment_method:'zelle',idempotency_key:'gc-order-1',gift_card_to:{name:'Rita Receiver',email:'Rita@Example.com',message:'Merry Christmas!'}})).body;
 let o=await transaction(s=>s.get('orders',r.order.id));assert.deepEqual(o.gift_card_to,{email:'rita@example.com',name:'Rita Receiver',message:'Merry Christmas!',buyer_name:'Gail Giver'});
 await admin('/admin/status',{id:o.id,status:'paid',verified:true});
 o=await transaction(s=>s.get('orders',o.id));assert.equal(o.status,'shipped');assert.equal(o.digital,true);assert.equal(o.shipment.carrier,'email');assert.equal(o.delivery.delivered,true);assert.equal(o.gift_cards.length,2);assert.equal(o.shipstation_status,'not_applicable');
 const cards=await transaction(s=>s.list('gift_cards'));assert.equal(cards.length,2);assert.ok(cards.every(g=>gc.CODE.test(g.code)&&g.amount_cents===5000&&g.to_email==='rita@example.com'));
 // Rita signs in and adds one card.
 const token='gift-card-rita-token',cid='gift-card-rita';await transaction(async s=>{await s.put('customers',cid,{id:cid,email:'rita@example.com',name:'Rita Receiver',verified:true,auth_version:1,created:N()});await s.put('customer_sessions',accounts.hash(token),{customer_id:cid,auth_version:1,expires:N()+3600})});
 const rc='glow_next_customer='+token;
 await assert.rejects(call('/account/gift-card/redeem',{code:cards[0].code}),e=>e.status===401);
 const out=(await call('/account/gift-card/redeem',{code:cards[0].code.toLowerCase().replace(/-/g,' ')},{cookie:rc})).body;
 assert.equal(out.ok,true);assert.equal(out.points,1000);assert.equal(out.credit_left,1000);
 await assert.rejects(call('/account/gift-card/redeem',{code:cards[0].code},{cookie:rc}),e=>e.status===409&&/already added/.test(e.message));
 await assert.rejects(call('/account/gift-card/redeem',{code:'GLOW-ZZZZ-ZZZZ'},{cookie:rc}),e=>e.status===404);
 // $50 credit pays for a $35 product in full (the 35% cap does not apply to store credit).
 await transaction(async s=>{const st=await s.get('settings','main');st.demo=false;await s.put('settings','main',st)});
 const q=(await call('/quote',{items:[{id:5,quantity:1}],points_redeemed:700},{cookie:rc})).body;assert.equal(q.credit_points,700);assert.equal(q.total,3500-3500+1500);
 await transaction(async s=>{const st=await s.get('settings','main');st.demo=true;await s.put('settings','main',st)})});

test('a canceled gift card order stops its unused codes',async()=>{
 const g=(await transaction(s=>s.list('gift_cards'))).find(x=>!x.redeemed_by);
 await transaction(async s=>{const o=await s.get('orders',g.order_id);o.status='canceled';await s.put('orders',o.id,o)});
 const token='gift-card-sam-token',cid='gift-card-sam';await transaction(async s=>{await s.put('customers',cid,{id:cid,email:'sam@example.com',verified:true,auth_version:1,created:N()});await s.put('customer_sessions',accounts.hash(token),{customer_id:cid,auth_version:1,expires:N()+3600})});
 await assert.rejects(call('/account/gift-card/redeem',{code:g.code},{cookie:'glow_next_customer='+token}),e=>e.status===409&&/isn’t active/.test(e.message))});

test('gift card purchases earn no Glow Points',async()=>{assert.equal(accounts.earnFor.length>0,true);
 const o={subtotal:5000,discount:0,items:[{id:1,amount:5000,gift_card:true}]};const t=await transaction(async s=>{await s.put('customers','pts',{id:'pts',email:'p@example.com',verified:true,auth_version:1});return accounts.earnFor(s,'pts',o)});assert.equal(t.points,0)});
