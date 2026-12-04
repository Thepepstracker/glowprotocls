'use strict';
// One supplier order, several boxes (Jonah, 4 Dec 2026: "that was a massive order from erp … separated between 3 warehouses,
// and we got both western and eastern today"). Each box is checked in on its own; the rest stays open until the last box.
const {test}=require('node:test'),assert=require('node:assert/strict');
const inv=require('../../netlify/functions/lib/inventory.cjs'),inc=require('../../netlify/functions/lib/incoming.cjs');
function memory(data={}){const r=new Map(Object.entries(data).map(([k,rows])=>[k,new Map(rows.map((x,i)=>[String(x.id??i),structuredClone(x)]))]));
 return{get:async(k,id)=>structuredClone(r.get(k)?.get(String(id))||null),
  put:async(k,id,v)=>{if(!r.has(k))r.set(k,new Map());r.get(k).set(String(id),structuredClone(v))},
  list:async k=>[...(r.get(k)||new Map()).values()].map(x=>structuredClone(x))}}
async function setStock(s,p,stock){const x=await s.get('products',p.id);x.stock=stock;await s.put('products',x.id,x)}
const products=[{id:1,name:'KLOW · 80 mg',stock:-9,active:true},{id:2,name:'Tirz · 40 mg',stock:0,active:true},{id:3,name:'MOTS-C · 10 mg',stock:0,active:true}];
const ORDER={ref:'2026120295602',supplier:'ERP',status:'out_for_delivery',ordered_on:'2026-12-02',carrier:'FedEx',tracking:'386018550725, 386016864109, 386036500292',
 lines:[{name:'KLOW - 80mg*10vials',qty:300,product_id:1},{name:'Tirz - 40mg*10vials',qty:200,product_id:2},{name:'MOTS-C - 10mg*10vials',qty:400,product_id:3},{name:'Tirz - 40mg*10vials',qty:100,product_id:2}]};
const save=s=>inc.route(s,'/admin/incoming',{source:'ERP',shipments:[ORDER]},'POST','owner');
const receive=(s,body)=>inv.run({path:'/admin/inventory/receive'},()=>inv.route(s,'/admin/inventory/receive',body,'POST','owner',setStock));
const view=s=>inc.route(s,'/admin/incoming',{},'GET','owner');
const stock=async(s,id)=>(await s.get('products',id)).stock;

test('Western and Eastern boxes check in separately; the China box is still to come',async()=>{
 const s=memory({products});await save(s);
 let r=await receive(s,{ref:ORDER.ref,box:{name:'Western',tracking:'386018550725'},counted:[{line:0,got:100},{line:1,got:200},{line:2,got:0},{line:3,got:0}]});
 assert.equal(r.closed,false);assert.equal(r.box.name,'Western');assert.equal(r.box.n,1);
 assert.equal(await stock(s,1),91);assert.equal(await stock(s,2),200);
 let v=(await view(s)).shipments[0];assert.equal(v.status,'out_for_delivery');assert.deepEqual(v.lines.map(l=>l.qty),[200,0,400,100],'only what is still to come');
 assert.equal(v.boxes.length,1);assert.equal(v.boxes[0].vials,300);
 // The supplier check every 2 hours replaces the list: the box stays checked in.
 await save(s);v=(await view(s)).shipments[0];assert.deepEqual(v.lines.map(l=>l.qty),[200,0,400,100]);
 r=await receive(s,{ref:ORDER.ref,box:{name:'Eastern',tracking:'386016864109'},counted:[{line:0,got:100},{line:1,got:0},{line:2,got:400},{line:3,got:0}],extra:[{product_id:3,qty:10}]});
 assert.equal(r.box.n,2);assert.equal(r.closed,false);assert.deepEqual(r.left.map(x=>x.qty),[100,100]);
 assert.equal(await stock(s,3),410,'extra vials in a box are added too');
 await assert.rejects(receive(s,{ref:ORDER.ref}),/Check in the next box, or close the order/,'no whole-order check-in on top of boxes');
 r=await receive(s,{ref:ORDER.ref,box:{name:'China'},counted:[{line:0,got:100},{line:1,got:0},{line:2,got:0},{line:3,got:100}]});
 assert.equal(r.closed,true,'everything is in: the order closes by itself');
 v=(await view(s)).shipments[0];assert.equal(v.status,'received');
 const done=(await s.get('integrations','incoming_received')).refs;assert.equal(done[ORDER.ref].summary,true);assert.deepEqual(done[ORDER.ref].short,[]);
 // Where-we-buy counts each box once, not the close-out again.
 const src=(await inv.route(s,'/admin/inventory/sources',{},'GET','owner')).products.find(p=>p.product_id===1);assert.equal(src.total,300)});

test('close the order early: what never came is marked missing; "last box" does the same',async()=>{
 const s=memory({products});await save(s);
 await receive(s,{ref:ORDER.ref,box:{name:'Western'},counted:[{line:0,got:300},{line:1,got:200},{line:2,got:0},{line:3,got:0}]});
 const r=await receive(s,{ref:ORDER.ref,close:true});assert.equal(r.closed,true);
 assert.deepEqual(r.short.map(x=>x.name+':'+x.missing),['MOTS-C - 10mg*10vials:400','Tirz - 40mg*10vials:100']);
 const s2=memory({products});await save(s2);
 const r2=await receive(s2,{ref:ORDER.ref,box:{name:'Only box'},last:true,counted:[{line:0,got:300},{line:1,got:0},{line:2,got:0},{line:3,got:0}]});
 assert.equal(r2.closed,true);assert.equal(r2.short.length,3);
 await assert.rejects(receive(s2,{ref:ORDER.ref,box:{name:'Late'},counted:[{line:0,got:1},{line:1,got:0},{line:2,got:0},{line:3,got:0}]}),/already added to stock/)});

test('a whole order still checks in in one go, like before',async()=>{const s=memory({products});await save(s);
 const r=await receive(s,{ref:ORDER.ref});assert.equal(r.ok,true);assert.equal(await stock(s,3),400);assert.equal((await view(s)).shipments[0].status,'received')});
