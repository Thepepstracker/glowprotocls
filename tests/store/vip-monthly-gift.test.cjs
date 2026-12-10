'use strict';
// Free VIP peptide every month (Jonah, 10 Dec 2026): once a month, by itself ($0 order, free shipping) or added to an order in
// her bag; a box that month counts as the month; no carry-over. Not for Premium or non-members.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-vipmonth-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'vipm-owner-test-password',STORE_SESSION_SECRET:'vip-month-tests-session-secret-32chars+',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs'),gift=require('../../netlify/functions/lib/vip-gift.cjs');
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'127.0.0.1:8787',...(cookie?{cookie}:{})},body:b||{}});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const DAY=86400,now=()=>Math.floor(Date.now()/1000);const people={};
const shipTo=(name,email)=>({name,email,phone:'4045550123',address:'12 Glow St',city:'Ball Ground',state:'GA',zip:'30107'});
test('setup',async()=>{await transaction(async s=>{await s.put('settings','main',{demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:25000,payment_links:{zelle:'x'},payment_methods:{zelle:true}});
 await s.put('products',40,{id:40,brand:'glow',sku:'ara-290-10-mg',name:'ARA-290 · 10 mg',price:4500,stock:10,active:1});await s.put('products',3,{id:3,brand:'glow',sku:'bac-water-10-ml',name:'BAC Water · 10 mL',price:999,stock:50,active:1});
 await s.put('integrations','members',{enabled:true,discount_pct:10,ship_min_vip:6000,ship_min_premium:8000,vip_call_url:'https://calendly.com/heather/vip'});
 const t=now();for(const [key,email,level] of [['vip','vip.m@example.test','vip'],['vip2','vip.two@example.test','vip'],['premium','prem.m@example.test','premium']]){const id=accounts.hash(email),token=crypto.randomBytes(32).toString('base64url');
  await s.put('customers',id,{id,email,name:key+' Tester',created:1,verified:true,auth_version:1,password:null,vip_gift_id:40});await s.put('customer_sessions',accounts.hash(token),{customer_id:id,auth_version:1,expires:t+DAY});
  await s.put('members',email,{email,name:'',level,source:'csv',since:t-DAY,confirmed_at:t,good_until:t+30*DAY,perks:[],perks_saved_at:null,added_by:'owner'});people[key]={id,email,cookie:'glow_next_customer='+token}}
 // her address on file from an earlier (last month) order
 await s.put('orders','GLP-OLD0000001',{id:'GLP-OLD0000001',brand:'glow',created:t-40*DAY,status:'shipped',is_test:false,customer:shipTo('Vip Tester',people.vip.email),items:[{id:3,quantity:1,price:999,amount:999}],total:2499})})});
test('ship it by itself: $0, paid, free shipping, takes one from stock, left out of sales; once a month',async()=>{
 const r=(await call('/account/vip-gift/ship',{},people.vip.cookie)).body;assert.equal(r.order.total,0);assert.match(r.ship_to,/12 Glow St/);
 const o=await transaction(s=>s.get('orders',r.order.id));assert.equal(o.status,'paid');assert.equal(o.shipping,0);assert.equal(o.items[0].gift,'vip');assert.equal(o.items[0].price,0);assert.ok(o.comped);
 assert.equal((await transaction(s=>s.get('products',40))).stock,9);assert.equal(r.gift.this_month.collected,true);
 await assert.rejects(call('/account/vip-gift/ship',{},people.vip.cookie),/already got this month/);
 await assert.rejects(call('/quote',{items:[{id:3,quantity:1}],vip_gift:true},people.vip.cookie),/already got this month/)});
test('no address on file: told to add it to an order instead',async()=>{await assert.rejects(call('/account/vip-gift/ship',{},people.vip2.cookie),/shipping address once/)});
test('added in her bag: a $0 line next to paid items; alone it ships free',async()=>{
 const q=(await call('/quote',{items:[{id:3,quantity:1}],vip_gift:true},people.vip2.cookie)).body;const g=q.items.find(i=>i.gift==='vip');assert.ok(g);assert.equal(g.amount,0);assert.equal(q.subtotal,999);
 const alone=(await call('/quote',{items:[],vip_gift:true},people.vip2.cookie)).body;assert.equal(alone.total,0);assert.equal(alone.shipping,0)});
test('Premium and signed-out shoppers cannot',async()=>{await assert.rejects(call('/quote',{items:[{id:3,quantity:1}],vip_gift:true},people.premium.cookie),/for Skool VIP members/);await assert.rejects(call('/quote',{items:[{id:3,quantity:1}],vip_gift:true}),/Sign in/)});
test('a box this month counts as the month',async()=>{const t=now();await transaction(s=>s.put('orders','GLP-BOX0000001',{id:'GLP-BOX0000001',brand:'glow',created:t,status:'paid',is_test:false,customer:shipTo('Vip Two',people.vip2.email),subscription_id:'sub1',items:[{id:40,quantity:1,price:0,amount:0,gift:'vip'}],total:5000}));
 const l=await transaction(s=>gift.line(s,people.vip2.email,async()=>({id:40,name:'ARA',price:4500,amount:4500})));assert.equal(l.line,null);assert.match(l.note,/already collected this month/);
 await assert.rejects(call('/account/vip-gift/ship',{},people.vip2.cookie),/already got this month/)});
test('account: VIP sees the 1-on-1 booking link, Premium does not',async()=>{const v=(await call('/account/member',null,people.vip.cookie)).body;assert.equal(v.call.url,'https://calendly.com/heather/vip');
 const p=(await call('/account/member',null,people.premium.cookie)).body;assert.equal(p.call,undefined);assert.ok(p.skool_url)});
