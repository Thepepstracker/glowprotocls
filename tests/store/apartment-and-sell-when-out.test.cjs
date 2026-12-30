'use strict';
// 29 Dec 2026, Kerianne Mellott: checkout had one address box, so autofill dropped her apartment; and the chat said a TRZ size
// was sold out while the shop was selling it.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-apt-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'fixture-management-password',STORE_SESSION_SECRET:'fixture-management-session-secret-at-least-32',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),core=require('../../netlify/functions/lib/store-core.cjs');
const call=(p,b,h={})=>core.handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',...h},body:b||{}});
const customer={name:'Fixture Customer',email:'customer@example.com',phone:'2025550101',address:'1900 E Test Blvd',city:'Example',state:'CA',zip:'90802'};
const prod=(id,stock,x={})=>({id,name:'P'+id,sku:'P'+id,price:2000,stock,active:1,brand:'glow',...x});
const setting=on=>transaction(async s=>s.put('settings','main',{demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:25000,payment_links:{zelle:'fixture@example.com'},sell_when_out:on}));
before(async()=>{await setting(true);await transaction(async s=>{await s.put('products',1,prod(1,5));await s.put('products',2,prod(2,-2));await s.put('products',3,prod(3,9,{sold_out:true}))})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const order=async c=>(await call('/orders',{items:[{id:1,quantity:1}],coupon:'',affiliate:'',payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer:{...customer,...c}})).body.order.id;
const saved=async id=>(await transaction(s=>s.get('orders',id))).customer.address;
test('the apartment typed in its own box is on the order',async()=>{
 assert.equal(await saved(await order({address2:'Apt 1018'})),'1900 E Test Blvd, Apt 1018');
 assert.equal(await saved(await order({address2:'1018'})),'1900 E Test Blvd, Apt 1018','a bare number becomes Apt');
 assert.equal(await saved(await order({address2:'#12B'})),'1900 E Test Blvd, Apt 12B');
 assert.equal(await saved(await order({address:'1900 E Test Blvd Apt 1018',address2:'Apt 1018'})),'1900 E Test Blvd Apt 1018','never twice');
 assert.equal(await saved(await order({address2:''})),'1900 E Test Blvd');assert.equal(await saved(await order({})),'1900 E Test Blvd')});
test('the label keeps the apartment, also when the street is long',()=>{const {lines:addressLines}=require('../../netlify/functions/lib/address-lines.cjs');
 assert.match(addressLines('1900 E Test Blvd, Apt 1018','').join(' | '),/Apt 1018/);assert.match(addressLines('12345 Very Long Fixture Boulevard North, Apt 1018','').join(' | '),/Apt 1018/)});
test('chat and email replies: at or below zero still sells; only "sold out on purpose" says sold out',async()=>{
 const list=()=>transaction(s=>require('../../netlify/functions/lib/chatbot.cjs').shopProducts(s)),of=(l,id)=>l.find(p=>p.id===id).in_stock;
 let l=await list();assert.equal(of(l,1),true);assert.equal(of(l,2),true);assert.equal(of(l,3),false);
 await setting(false);l=await list();assert.equal(of(l,2),false,'switch off: sold out at zero as before');await setting(true)});
test('checkout, subscribe and sign-up each have the apartment box, and phones are told which box is which',()=>{const a=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');
 assert.equal(a.split("['address2','Apartment, suite or unit (if you have one)'").length-1,2);assert.match(a,/address2:'address-line2'/);assert.match(a,/address:'address-line1'/);assert.match(a,/name="address2" autocomplete="address-line2" maxlength="60"/);assert.ok(!/'Street address, including apartment or unit'/.test(a))});
test('a subscription’s apartment goes onto every repeat box',()=>{
 assert.equal(core.checkoutCustomer({...customer,address2:'Apt 1018'}).address,'1900 E Test Blvd, Apt 1018');
 assert.equal(core.checkoutCustomer({...customer,address2:undefined}).address,'1900 E Test Blvd');assert.equal(core.checkoutCustomer({...customer,address2:null}).address,'1900 E Test Blvd')});
