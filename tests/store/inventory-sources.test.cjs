'use strict';
// Where each peptide came from (Jonah, 1 Dec 2026: "i want us to keep track of where we get each individual peptide
// from so for coa testing we know where to buy from to keep it strict"). Receiving only, never customer facing.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const inv=require('../../netlify/functions/lib/inventory.cjs'),inc=require('../../netlify/functions/lib/incoming.cjs');
function memory(data={}){const r=new Map(Object.entries(data).map(([k,rows])=>[k,new Map(rows.map((x,i)=>[String(x.id??i),structuredClone(x)]))]));
 return{get:async(k,id)=>structuredClone(r.get(k)?.get(String(id))||null),
  put:async(k,id,v)=>{if(!r.has(k))r.set(k,new Map());r.get(k).set(String(id),structuredClone(v))},
  list:async k=>[...(r.get(k)||new Map()).values()].map(x=>structuredClone(x))}}
async function setStock(s,p,stock){const all=await s.list('products');for(const x of all.filter(x=>p.stock_pool?x.stock_pool===p.stock_pool:x.id===p.id)){x.stock=stock;await s.put('products',x.id,x)}}
const products=[{id:1,name:'KPV · 10 mg',stock:0,active:true},{id:2,name:'NAD+ · 500 mg',stock:0,active:true}];
const save=(s,shipments)=>inc.route(s,'/admin/incoming',{source:'ERP',shipments},'POST','owner');
const receive=(s,body)=>inv.run({path:'/admin/inventory/receive'},()=>inv.route(s,'/admin/inventory/receive',body,'POST','owner',setStock));
const sources=s=>inv.route(s,'/admin/inventory/sources',{},'GET','owner');

test('the warehouse is stamped on the receipt, so it survives the next supplier check',async()=>{
 const s=memory({products,orders:[]});
 await save(s,[{ref:'E-1',supplier:'ERP',status:'delivered',ordered_on:'2026-11-20',carrier:'FedEx',tracking:'3851',lines:[{name:'KPV',qty:20,product_id:1}]}]);
 await receive(s,{ref:'E-1'});
 const rec=(await s.get('integrations','incoming_received')).refs['E-1'];
 assert.equal(rec.supplier,'ERP');assert.equal(rec.lines[0].supplier,'ERP');
 assert.deepEqual([rec.ordered_on,rec.carrier,rec.tracking],['2026-11-20','FedEx','3851']);
 // the supplier check replaces the whole list; the receipt must still know where it came from
 await save(s,[{ref:'E-9',supplier:'JKL',status:'ordered',lines:[{name:'NAD+',qty:10,product_id:2}]}]);
 const r=(await sources(s)).products.find(x=>x.product_id===1);
 assert.deepEqual(r.by.map(b=>[b.supplier,b.qty]),[['ERP',20]]);assert.equal(r.last_supplier,'ERP');
});

test('a peptide bought from both warehouses shows both, newest first',async()=>{
 const s=memory({products,orders:[]});
 await save(s,[{ref:'E-2',supplier:'ERP',status:'delivered',lines:[{name:'KPV',qty:20,product_id:1}]},
               {ref:'J-2',supplier:'JKL',status:'delivered',lines:[{name:'KPV',qty:30,product_id:1}]}]);
 await receive(s,{ref:'E-2'});await new Promise(r=>setTimeout(r,1100));await receive(s,{ref:'J-2'});
 const r=(await sources(s)).products.find(x=>x.product_id===1);
 assert.equal(r.total,50);assert.equal(r.suppliers,2);
 assert.equal(r.last_supplier,'JKL','the most recent warehouse leads');
 assert.deepEqual(r.by.map(b=>b.supplier),['JKL','ERP']);
 assert.equal(r.by.find(b=>b.supplier==='ERP').qty,20);
});

test('a box checked in by hand carries the warehouse that was picked',async()=>{
 const s=memory({products,orders:[]});
 const out=await receive(s,{manual:true,supplier:'JKL',extra:[{product_id:2,qty:40}]});
 const r=(await sources(s)).products.find(x=>x.product_id===2);
 assert.match(out.ref,/^box-/);
 assert.deepEqual(r.by.map(b=>[b.supplier,b.qty]),[['JKL',40]]);
});

test('only what was counted counts, and a short delivery records the short number',async()=>{
 const s=memory({products,orders:[]});
 await save(s,[{ref:'E-3',supplier:'ERP',status:'delivered',lines:[{name:'KPV',qty:20,product_id:1},{name:'NAD+',qty:10,product_id:2}]}]);
 await receive(s,{ref:'E-3',counted:[{line:0,got:12},{line:1,got:0}]});
 const all=(await sources(s)).products;
 assert.equal(all.find(x=>x.product_id===1).by[0].qty,12,'12 arrived, not the 20 ordered');
 assert.equal(all.find(x=>x.product_id===2),undefined,'nothing arrived, so it has no source yet');
});

test('an older receipt with no stamp falls back to its box, and Unknown when the box is gone',async()=>{
 const s=memory({products,orders:[]});
 await save(s,[{ref:'OLD-1',supplier:'JKL',status:'delivered',lines:[{name:'KPV',qty:5,product_id:1}]}]);
 await s.put('integrations','incoming_received',{refs:{'OLD-1':{at:1,supplier_ref:'OLD-1',lines:[{name:'KPV',product_id:1,got:5}],extra:[]},
  'GONE-1':{at:2,supplier_ref:'GONE-1',lines:[{name:'NAD+',product_id:2,got:7}],extra:[]}}});
 const all=(await sources(s)).products;
 assert.equal(all.find(x=>x.product_id===1).by[0].supplier,'JKL','backfilled from the box still on the list');
 assert.equal(all.find(x=>x.product_id===2).by[0].supplier,'Unknown');
});

test('wired in: the page loads the sources and asks which warehouse by hand',()=>{
 const h=fs.readFileSync(__dirname+'/../../store-next/receiving.html','utf8');
 assert.match(h,/\/admin\/inventory\/sources/);
 assert.match(h,/const WAREHOUSES=\['ERP','JKL'\]/);
 assert.match(h,/data-msup=/);
 assert.match(h,/\{manual:true,supplier:st\.supplier\|\|'',extra,note\}/);
 assert.match(h,/Where we buy each peptide/);
});
