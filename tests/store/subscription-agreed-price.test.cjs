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
// Jonah, 25 Dec 2026, "fix her price": signed up before the checkbox, so her price is set by hand.
test('the one price set by hand: $63.75 for the same 3 NAD+, nobody else touched',async()=>{
 const nad={id:7,name:'NAD+ 500 mg',sku:'p7',brand:'glow',active:true,stock:50,price:2500,regular_price:2500,black_friday:'fixed'},its=q=>[{id:7,quantity:q,name:'NAD+ 500 mg'}];
 await transaction(async s=>{await s.put('products',7,nad);
  await s.put('subscriptions','SUB-C36E6B0A',mk('SUB-C36E6B0A',{consent:undefined,items:its(3),deliveries:2,t5_run:0}));
  await s.put('subscriptions','SUB-SAME',mk('SUB-SAME',{consent:undefined,items:its(3),deliveries:2,t5_run:0}))});
 assert.equal(await S.lockAgreed(),1);assert.equal(await S.lockAgreed(),0,'once');
 const x=await load(),m=new Map([[7,nad]]),h=x['SUB-C36E6B0A'];
 assert.equal(S.pricingOf(h,m,settings).total_cents,6375);assert.equal(S.pricingOf(x['SUB-SAME'],m,settings).total_cents,7500);assert.equal(x['SUB-SAME'].agreed,undefined);
 const o=(await transaction(s=>core.subscriptionOrder(s,h,'2027-01-07'))).order;assert.equal(o.total,6375);assert.equal(o.subtotal,7500);assert.equal(o.shipping,0);assert.equal(o.agreed_price_cents,6375);
 assert.equal(S.agreedFor({...h,items:its(4)}),0,'changing the items ends it');
});
// Jonah, 25 Dec 2026: "sub it in for gluta 1500 so charge at the 600 price".
test('a product off the site is swapped by hand and the price stays $217.99',async()=>{
 const mkp=(id,name,price,regular_price,black_friday,active=true)=>({id,name,sku:'q'+id,brand:'glow',active,stock:50,price,regular_price,intro_price:price,intro_active:regular_price>price,black_friday});
 const Q=[mkp(4,'BAC',300,300,'fixed'),mkp(23,'KLOW',5200,8699,'fixed'),mkp(24,'AICAR',3600,5200,'pct'),mkp(132,'Glutathione 600',2300,3299,'pct',false),mkp(19,'Glutathione 1500',4100,5900,'pct'),mkp(106,'3R',5900,9799,'fixed'),mkp(103,'2T',5000,8399,'fixed')];
 const its=[[4,2],[23,1],[24,1],[132,1],[106,1],[103,1]].map(([id,quantity])=>({id,quantity,name:'Q'+id})),agreed={cents:21799,items:'103x1,106x1,132x1,23x1,24x1,4x2'};
 await transaction(async s=>{for(const p of Q)await s.put('products',p.id,p);
  await s.put('subscriptions','SUB-5FCE7C85',mk('SUB-5FCE7C85',{items:its,agreed}));await s.put('subscriptions','SUB-OTHER',mk('SUB-OTHER',{items:its,agreed}))});
 await assert.rejects(transaction(async s=>core.subscriptionOrder(s,await s.get('subscriptions','SUB-5FCE7C85'),'2026-12-28')),/unavailable/);
 await S.lockAgreed();await S.lockAgreed();
 const x=await load(),f=x['SUB-5FCE7C85'];assert.deepEqual(f.items.map(i=>i.id+'x'+i.quantity),['4x2','23x1','24x1','19x1','106x1','103x1']);assert.equal(f.items[3].name,'Glutathione 1500');
 assert.deepEqual(x['SUB-OTHER'].items,its,'nobody else is swapped');
 const o=(await transaction(s=>core.subscriptionOrder(s,f,'2026-12-27'))).order;assert.equal(o.total,21799);assert.equal(o.agreed_price_cents,21799);assert.ok(o.items.some(i=>i.id===19)&&!o.items.some(i=>i.id===132));
});
