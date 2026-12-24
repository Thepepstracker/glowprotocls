'use strict';
// Jonah, 24 Dec 2026: people who agreed to "$X today, then $X every month" never pay more than $X for the same items.
const test=require('node:test'),{after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'agreed-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'t.sqlite')});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),S=require('../../netlify/functions/lib/subscriptions.cjs'),core=require('../../netlify/functions/lib/store-core.cjs');
const P=[[26,4500,6499,'pct'],[18,2700,3799,'pct'],[142,6900,9799,'pct'],[146,3400,4799,'pct'],[4,300,300,'fixed']].map(([id,price,regular_price,black_friday])=>({id,name:'P'+id,sku:'p'+id,brand:'glow',active:true,stock:50,price,regular_price,intro_price:price,intro_active:true,black_friday}));
const settings={demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:25000,black_friday:{on:true},payment_links:{}};
const items=[[26,1],[18,1],[142,1],[146,1],[4,5]].map(([id,quantity])=>({id,quantity,name:'P'+id}));
const ship={name:'Pat Doe',email:'pat@example.test',phone:'7705550100',address:'12 Peach St',address2:'',city:'Ball Ground',state:'GA',zip:'30107'};
const mk=(id,o={})=>({id,brand:'glow',status:'active',pay:'autopay',every:'1m',customer:ship,items:items.map(i=>({...i})),first_order:'GLP-1',source_order:'GLP-1',orders:['GLP-1'],deliveries:1,t5_run:1,created:1,consent:{amount_cents:16436,first_charge_cents:15936,every:'1m'},...o});
const first={id:'GLP-1',items:[...items.map(i=>({...i,price:100})),{id:99,quantity:1,price:0,name:'Free gift'}]};
const load=()=>transaction(async s=>{const l=await s.list('subscriptions');return Object.fromEntries(l.map(x=>[x.id,x]))});
test('the agreed price is written once, only for the old agreement',async()=>{
 await transaction(async s=>{await s.put('settings','main',settings);for(const p of P)await s.put('products',p.id,p);await s.put('orders','GLP-1',first);
  await s.put('subscriptions','SUB-OLD',mk('SUB-OLD'));await s.put('subscriptions','SUB-CHG',mk('SUB-CHG',{items:[{id:26,quantity:2},{id:142,quantity:1}]}));
  await s.put('subscriptions','SUB-NEW',mk('SUB-NEW',{consent:{amount_cents:16436,next_charge_cents:19000}}));await s.put('subscriptions','SUB-NONE',mk('SUB-NONE',{consent:undefined}));await s.put('subscriptions','SUB-X',mk('SUB-X',{status:'canceled'}))});
 assert.equal(await S.lockAgreed(),2);assert.equal(await S.lockAgreed(),0,'once');
 const x=await load();assert.equal(S.agreedFor(x['SUB-OLD']),16436,'the free gift in the first box does not matter');assert.equal(S.agreedFor(x['SUB-CHG']),0,'changed items: today’s prices');assert.equal(S.agreedFor(x['SUB-NEW']),0,'they saw both prices');assert.equal(S.agreedFor(x['SUB-NONE']),0);assert.equal(x['SUB-X'].agreed,undefined);
});
test('the account page and the real repeat order both use it',async()=>{
 const x=await load(),m=new Map(P.map(p=>[p.id,p]));
 assert.equal(S.pricingOf(x['SUB-OLD'],m,settings).total_cents,16436);assert.equal(S.pricingOf(x['SUB-NEW'],m,settings).total_cents,19000);
 const o=(await transaction(s=>core.subscriptionOrder(s,x['SUB-OLD'],'2026-12-27'))).order;assert.equal(o.total,16436);assert.equal(o.subtotal-o.discount+o.shipping,o.total);assert.equal(o.subscription_discount,2564);assert.equal(o.agreed_price_cents,16436);
 const n=(await transaction(s=>core.subscriptionOrder(s,x['SUB-NEW'],'2026-12-27'))).order;assert.equal(n.total,19000);assert.equal(n.agreed_price_cents,undefined);
});
test('when today’s price is lower they pay the lower one; the cap never raises a price',()=>{
 const r=S.priceFor([{id:26,quantity:2}],P,null,2,{settings,agreed_cents:16436});assert.equal(r.total_cents,10500);assert.equal(r.agreed_off_cents,0);
});
test('a declined box made at the higher price comes down before the card is tried again',async()=>{
 const x=(await load())['SUB-OLD'],o={subtotal:19000,discount:0,subscription_discount:0,shipping:0,total:19000,points_to_earn:760,subscription_points_multiplier:4};
 assert.equal(S.capOrder(o,x),2564);assert.equal(o.total,16436);assert.equal(o.subscription_discount,2564);assert.equal(o.points_to_earn,656);assert.equal(S.capOrder(o,x),0,'only once');
});
