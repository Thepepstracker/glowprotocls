'use strict';
// Back in stock on check-in (Jonah, 18 Dec 2026: "when they do get added to inventory the out of stock areas get in stock").
const {test}=require('node:test'),assert=require('node:assert/strict');
const inv=require('../../netlify/functions/lib/inventory.cjs'),inc=require('../../netlify/functions/lib/incoming.cjs');
function memory(data={}){const r=new Map(Object.entries(data).map(([k,rows])=>[k,new Map(rows.map((x,i)=>[String(x.id??i),structuredClone(x)]))]));
 return{get:async(k,id)=>structuredClone(r.get(k)?.get(String(id))||null),put:async(k,id,v)=>{if(!r.has(k))r.set(k,new Map());r.get(k).set(String(id),structuredClone(v))},
  list:async k=>[...(r.get(k)||new Map()).values()].map(x=>structuredClone(x))}}
async function setStock(s,p,stock){const all=await s.list('products');for(const x of all.filter(x=>p.stock_pool?x.stock_pool===p.stock_pool:x.id===p.id)){x.stock=stock;await s.put('products',x.id,x)}}
const products=[
 {id:141,name:'MOTS-C · 20 mg',stock:0,sold_out:true,active:true,stock_pool:'mots20'},{id:206,name:'MOTS-C · 20 mg · Kit of 10',stock:0,sold_out:true,active:true,stock_pool:'mots20'},
 {id:19,name:'Glutathione · 1500 mg',stock:49,preorder:true,active:true,stock_pool:'g1500'},{id:241,name:'Glutathione · 1500 mg · Kit of 10',stock:49,preorder:true,active:true,stock_pool:'g1500'},
 {id:28,name:'Mito-31 · 10 mg',stock:-1,active:true},
 {id:18,name:'Glutathione · 750 mg',stock:48,preorder:true,active:true,stock_pool:'g750'}];
const orders=[{id:'GLP-STEPH',is_test:false,status:'shipped',items:[{id:19,quantity:1}],hold:{lines:[{id:19,quantity:1,waiting_id:'W1'}]}},
 {id:'GLP-KIT',is_test:false,status:'paid',items:[{id:241,quantity:1,draws:[{id:241,qty:10}]}],hold:{lines:[{id:241,quantity:1,waiting_id:'W2'}]}},
 {id:'GLP-GONE',is_test:false,status:'canceled',items:[{id:19,quantity:3}],hold:{lines:[{id:19,quantity:3,waiting_id:'W1'}]}}];
const SH={ref:'2026121441316',supplier:'ERP',status:'delivered',lines:[{name:'MOTS-C - 20mg*10vials',qty:20,product_id:141},{name:'Glutathione - 1500mg*10vials',qty:20,product_id:19},{name:'SS-31 - 10mg*10vials',qty:20,product_id:28}]};
test('sold out comes off, a pre-order becomes real stock (arrived minus owed), others untouched',async()=>{
 const s=memory({products,orders});await inc.route(s,'/admin/incoming',{source:'ERP',shipments:[SH]},'POST','owner');
 const r=await inv.run({path:'/admin/inventory/receive'},()=>inv.route(s,'/admin/inventory/receive',{ref:SH.ref},'POST','owner',setStock));
 const g=async id=>s.get('products',id);
 for(const id of [141,206]){const p=await g(id);assert.equal(p.sold_out,undefined,'MOTS-C sold out is off: '+id);assert.equal(p.stock,20)}
 for(const id of [19,241]){const p=await g(id);assert.equal(p.preorder,undefined,'pre-order off: '+id);assert.equal(p.stock,20-1-10,'20 arrived, 1 vial + a kit of 10 owed (canceled order not counted)')}
 assert.equal((await g(28)).stock,19,'a normal product just adds');assert.equal((await g(18)).preorder,true,'a pre-order that did not arrive stays');
 assert.deepEqual(r.back.map(x=>[x.name,x.was,x.stock,x.owed]),[['MOTS-C · 20 mg','sold out',20,0],['Glutathione · 1500 mg','pre-order',9,11]]);
 const log=(await s.list('stock_log')).find(x=>x.reason==='Pre-order arrived');assert.ok(log&&log.from===69&&log.to===9,'logged as a pre-order arrival');
});
test('the step can be run again for a delivery checked in earlier, and repeating it changes nothing',async()=>{
 const s=memory({products,orders});await inc.route(s,'/admin/incoming',{source:'ERP',shipments:[SH]},'POST','owner');
 await s.put('integrations','incoming_received',{refs:{[SH.ref]:{at:1,lines:[{product_id:141,got:20},{product_id:19,got:20},{product_id:28,got:20}],extra:[]}}});
 const run=()=>inv.run({path:'/admin/inventory/back-in-stock'},()=>inv.route(s,'/admin/inventory/back-in-stock',{ref:SH.ref},'POST','owner',setStock));
 const a=await run();assert.equal(a.back.length,2);assert.equal((await s.get('products',19)).stock,9,'pre-order count replaced by arrived minus owed');
 const b=await run();assert.equal(b.back.length,0,'second run: nothing to do');assert.equal((await s.get('products',19)).stock,9);
});
