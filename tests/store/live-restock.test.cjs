'use strict';
// Live restock (Jonah, 1 Dec 2026): what sold during the live, against the shelf and what is on order, becomes the ERP / JKL
// cart that tops each product back up to 3 weeks of stock, in boxes of 10.
const {test}=require('node:test'),assert=require('node:assert/strict');
const R=require('../../netlify/functions/lib/live-restock.cjs');
const DAY=86400,now=1796180000,live={id:'LIVE-20261201-2000',started_at:now-2*3600,ended_at:null};
const products=[
 {id:1,name:'KPV · 5 mg',stock:4,stock_pool:'shared-kpv-5',brand:'glow'},
 {id:2,name:'KPV · 5 mg · Kit of 10',stock:4,stock_pool:'shared-kpv-5',units:10,brand:'glow'},
 {id:3,name:'KPV · 5 mg',stock:4,stock_pool:'shared-kpv-5',brand:'zader'},
 {id:4,name:'NAD+ · 500 mg',stock:-3,stock_pool:'shared-nad-500',brand:'glow'},
 {id:5,name:'Glow Duo',stock:0,components:[{id:1,qty:1},{id:4,qty:1}],brand:'glow'},
 {id:6,name:'Semax · 10 mg',stock:50,stock_pool:'shared-semax-10',brand:'glow'},
 {id:7,name:'Glow Bee Tee · White · XL',stock:9,merch_kind:'tee',brand:'glow'}];
const order=(id,t,items,extra={})=>({id,created:t,status:'paid',is_test:false,items,...extra});
const orders=[
 // tonight
 order('GLP-A',now-3600,[{id:1,quantity:3}]),
 order('GLP-B',now-1800,[{id:2,quantity:1,units:10}]),                 // a kit = 10 vials
 order('ZDR-C',now-1200,[{id:3,quantity:2}],{brand:'zader'}),          // the Zader twin shares the pile
 order('GLP-D',now-600,[{id:5,quantity:2,draws:[{id:1,qty:1},{id:4,qty:1}]}]), // a bundle draws from its parts
 order('GLP-E',now-500,[{id:7,quantity:1}]),                           // merch is not ordered from ERP/JKL
 order('GLP-T',now-400,[{id:6,quantity:5}],{is_test:true}),            // a test order is ignored
 order('GLP-X',now-300,[{id:6,quantity:5}],{status:'canceled'}),       // so is a canceled one
 // earlier in the 28 days (sets the normal rate)
 order('GLP-F',now-10*DAY,[{id:1,quantity:40}]),
 order('GLP-G',now-12*DAY,[{id:4,quantity:25}]),
 order('GLP-H',now-40*DAY,[{id:1,quantity:500}])];                     // older than 28 days: not in the rate
const incoming={shipments:[
 {ref:'ERP-1',supplier:'ERP',status:'shipped',lines:[{name:'NAD+',qty:10,product_id:4}]},
 {ref:'JKL-9',supplier:'JKL',status:'received',lines:[{name:'KPV',qty:20,product_id:1}]}]};
const received={refs:{'JKL-9':{at:now-20*DAY,supplier:'JKL',lines:[{product_id:1,got:20}]},'ERP-0':{at:now-30*DAY,supplier:'ERP',lines:[{product_id:1,got:10},{product_id:4,got:10}]}}};
const run=()=>R.plan({orders,products,incoming,received,live,now});

test('sold tonight is counted per pile: single vials, kits, the Zader twin and bundle parts',()=>{
 const r=run(),kpv=r.rows.find(x=>x.pile==='shared-kpv-5'),nad=r.rows.find(x=>x.pile==='shared-nad-500');
 assert.equal(kpv.sold_live,3+10+2+2);assert.equal(nad.sold_live,2);
 assert.equal(kpv.name,'KPV · 5 mg');assert.equal(kpv.product_id,1);
 assert.equal(r.rows.length,2,'merch, test and canceled orders add nothing');
});
test('each pile is topped up to 21 days at the 28-day rate, minus shelf and what is on order, in boxes of 10',()=>{
 const r=run(),kpv=r.rows.find(x=>x.pile==='shared-kpv-5'),nad=r.rows.find(x=>x.pile==='shared-nad-500');
 // KPV: 17 tonight + 40 = 57 in 28 days → target ceil(57/28*21)=43; shelf 4; nothing on order → need 39 → 4 boxes
 assert.deepEqual([kpv.target,kpv.stock,kpv.on_order,kpv.need,kpv.boxes],[43,4,0,39,4]);
 // NAD+: 2 + 25 = 27 → target ceil(27/28*21)=21; shelf -3 (owed); 10 on order → need 14 → 2 boxes
 assert.deepEqual([nad.target,nad.stock,nad.on_order,nad.need,nad.boxes],[21,-3,10,14,2]);
});
test('the cart goes to the warehouse it was last bought from',()=>{
 const r=run();
 assert.deepEqual(r.carts.JKL,[{product_id:1,name:'KPV · 5 mg',boxes:4}]);
 assert.deepEqual(r.carts.ERP,[{product_id:4,name:'NAD+ · 500 mg',boxes:2}]);
 assert.deepEqual(r.no_supplier,[]);
});
test('a pile never bought before is listed apart, not put in a cart',()=>{
 const r=R.plan({orders,products,incoming,received:{refs:{}},live,now});
 assert.equal(r.carts.JKL.length,0);assert.equal(r.carts.ERP.length,0);
 assert.deepEqual(r.no_supplier.map(x=>x.name).sort(),['KPV · 5 mg','NAD+ · 500 mg']);
});
test('a pile with enough stock needs no boxes',()=>{
 const rich=products.map(p=>p.stock_pool==='shared-kpv-5'?{...p,stock:500}:p);
 const r=R.plan({orders,products:rich,incoming,received,live,now});
 assert.equal(r.rows.find(x=>x.pile==='shared-kpv-5').boxes,0);assert.equal(r.carts.JKL.length,0);
});

function memory(data){const m=new Map(Object.entries(data).map(([k,rows])=>[k,new Map(rows.map(x=>[String(x.id),structuredClone(x)]))]));
 return{get:async(k,id)=>structuredClone(m.get(k)?.get(String(id))??null),put:async(k,id,v)=>{if(!m.has(k))m.set(k,new Map());m.get(k).set(String(id),structuredClone(v))},
  list:async k=>[...(m.get(k)||new Map()).values()].map(x=>structuredClone(x))}}
test('the routes: the plan for the live, and a cart top-up logged on it newest first',async()=>{
 const s=memory({products,orders,live_sessions:[live],integrations:[{id:'incoming',...incoming},{id:'incoming_received',...received}]});
 const active=async st=>st.get('live_sessions',live.id);
 const p=await R.route(s,'/admin/live/restock',{},'GET','owner',{active,now});
 assert.equal(p.live.id,live.id);assert.equal(p.live.running,true);assert.equal(p.carts.JKL[0].boxes,4);
 await assert.rejects(R.route(s,'/admin/live/restock/log',{supplier:'Amazon',items:[]},'POST','owner',{active,now}),/ERP or JKL/);
 await assert.rejects(R.route(s,'/admin/live/restock/log',{supplier:'JKL',items:[{product_id:999,boxes:1}]},'POST','owner',{active,now}),/not a store product/);
 await assert.rejects(R.route(s,'/admin/live/restock/log',{supplier:'JKL',items:[{product_id:1,boxes:1.5}]},'POST','owner',{active,now}),/whole number/);
 await R.route(s,'/admin/live/restock/log',{supplier:'jkl',items:[{product_id:1,boxes:4}],cart_total:'163.20'},'POST','owner',{active,now});
 await R.route(s,'/admin/live/restock/log',{supplier:'ERP',items:[{product_id:4,boxes:2}],note:'top-up'},'POST','owner',{active,now:now+1800});
 const log=(await R.route(s,'/admin/live/restock',{},'GET','owner',{active,now:now+1800})).log;
 assert.deepEqual(log.map(x=>[x.supplier,x.boxes]),[['ERP',2],['JKL',4]]);assert.equal(log[1].cart_total_cents,16320);assert.equal(log[1].items[0].name,'KPV · 5 mg');
});
test('with no live running, it uses the last live; with none at all it says so',async()=>{
 const ended={...live,ended_at:now-60};const s=memory({products,orders,live_sessions:[ended,{id:'LIVE-20261130-2000',started_at:now-DAY,ended_at:now-DAY+7200}],integrations:[]});
 const p=await R.route(s,'/admin/live/restock',{},'GET','owner',{active:async()=>null,now});assert.equal(p.live.id,live.id);assert.equal(p.live.running,false);
 const none=await R.route(memory({products,orders,live_sessions:[]}),'/admin/live/restock',{},'GET','owner',{active:async()=>null,now});assert.equal(none.live,null);
});
