'use strict';
// Inventory (Jonah, 27 Nov 2026): shelf counts, in/out log, deliveries received once.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const inv=require('../../netlify/functions/lib/inventory.cjs'),inc=require('../../netlify/functions/lib/incoming.cjs');
function memory(data={}){const r=new Map(Object.entries(data).map(([k,rows])=>[k,new Map(rows.map((x,i)=>[String(x.id??i),structuredClone(x)]))]));return{get:async(k,id)=>structuredClone(r.get(k)?.get(String(id))||null),put:async(k,id,v)=>{if(!r.has(k))r.set(k,new Map());r.get(k).set(String(id),structuredClone(v))},list:async k=>structuredClone([...(r.get(k)?.values()||[])])}}
// Same as store-core's setStock: the pool shares one count, and the move is logged.
async function setStock(s,p,stock,{allowShort=false}={}){if(!Number.isSafeInteger(stock)||stock<(allowShort?-100000:0))throw new Error('Enter a valid whole number.');const before=Number(p.stock)||0;if(before!==stock)await inv.logMove(s,p,before,stock);const all=await s.list('products');for(const x of all.filter(x=>p.stock_pool?x.stock_pool===p.stock_pool:x.id===p.id)){x.stock=stock;await s.put('products',x.id,x)}}
const t=Math.floor(Date.now()/1000);
const products=[{id:1,name:'GHK-Cu · 50 mg',stock:6,stock_pool:'ghk50',active:true},{id:2,name:'GHK-Cu · 50 mg · Kit of 10',units:10,stock:6,stock_pool:'ghk50',active:true},{id:3,name:'KLOW · 80 mg',stock:-2,active:true}];
const orders=[{id:'GLP-A',is_test:false,status:'paid',created:t,items:[{id:1,quantity:3}]},{id:'GLP-B',is_test:false,status:'shipped',created:t,shipment:{label_created_at:t-3600},items:[{id:3,quantity:2}]},
 {id:'GLP-C',is_test:false,status:'shipped',created:t,shipment:{label_created_at:t-3600},packed:{at:t},items:[{id:1,quantity:5}]},{id:'GLP-D',is_test:false,status:'canceled',created:t,items:[{id:1,quantity:9}]}];
test('overview: should-be-on-shelf = store count + what waiting boxes still need (packed and canceled orders do not count)',async()=>{const s=memory({products,orders});const o=await inv.overview(s);const g=o.pools.find(p=>p.key==='ghk50'),k=o.pools.find(p=>p.name==='KLOW · 80 mg');
 assert.deepEqual([g.store,g.waiting,g.shelf,g.product_id],[6,3,9,1]);assert.deepEqual([k.store,k.waiting,k.shelf],[-2,2,0])});
test('shelf count sets store = shelf − waiting for the whole pool and logs before/after with the note',async()=>{const s=memory({products,orders});
 const r=await inv.run({path:'/admin/inventory/count'},()=>inv.route(s,'/admin/inventory/count',{note:'Friday count',counts:[{product_id:1,shelf:12},{product_id:3,shelf:2}]},'POST','owner',setStock));
 assert.equal(r.changed,2);assert.equal((await s.get('products',1)).stock,9);assert.equal((await s.get('products',2)).stock,9);assert.equal((await s.get('products',3)).stock,0);
 const log=(await inv.route(s,'/admin/inventory/log',{},'GET','owner')).log;assert.equal(log.length,2);const g=log.find(x=>x.product_id===1);assert.deepEqual([g.from,g.to,g.delta,g.reason,g.note,g.by],[6,9,3,'Shelf count','Friday count','owner'])});
test('bad counts are refused and nothing changes',async()=>{const s=memory({products,orders});
 await assert.rejects(inv.route(s,'/admin/inventory/count',{counts:[{product_id:1,shelf:-1}]},'POST','owner',setStock),/whole numbers/);
 await assert.rejects(inv.route(s,'/admin/inventory/count',{counts:[{product_id:1,shelf:5},{product_id:2,shelf:5}]},'POST','owner',setStock),/twice/);
 assert.equal((await s.get('products',1)).stock,6)});
test('a delivery is added once, marked received, and stays received when the ERP check saves again',async()=>{const s=memory({products,orders});
 await inc.route(s,'/admin/incoming',{source:'ERP',shipments:[{ref:'SO-9',status:'delivered',lines:[{name:'GHK-CU 50mg',qty:20,product_id:1},{name:'?',qty:10}]}]},'POST','owner');
 const r=await inv.run({path:'/admin/inventory/receive'},()=>inv.route(s,'/admin/inventory/receive',{ref:'SO-9'},'POST','owner',setStock));assert.deepEqual(r.added,[{name:'GHK-Cu · 50 mg',qty:20}]);assert.deepEqual(r.unmatched,['? ×10']);
 assert.equal((await s.get('products',1)).stock,26);await assert.rejects(inv.route(s,'/admin/inventory/receive',{ref:'SO-9'},'POST','owner',setStock),/already added/);
 await inc.route(s,'/admin/incoming',{source:'ERP',shipments:[{ref:'SO-9',status:'delivered',lines:[{name:'GHK-CU 50mg',qty:20,product_id:1}]}]},'POST','owner');
 assert.equal((await s.get('integrations','incoming')).shipments[0].status,'received');const log=(await inv.route(s,'/admin/inventory/log',{},'GET','owner')).log;assert.equal(log[0].reason,'Delivery received');assert.equal(log[0].ref,'SO-9')});
test('the log names the request that moved stock',()=>{assert.equal(inv.reasonOf('/orders'),'Order placed');assert.equal(inv.reasonOf('/admin/manual-shipment'),'Free / replacement box');assert.equal(inv.reasonOf('/admin/product'),'Product edited');assert.equal(inv.reasonOf(''),'Automatic (store)')});
test('wired in: every setStock logs, routes exist, Packing Check has the tab',()=>{const core=fs.readFileSync(__dirname+'/../../netlify/functions/lib/store-core.cjs','utf8'),pk=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
 assert.match(core,/async function setStock\(s,p,stock,\{allowShort=false\}=\{\}\)\{if\(allowShort\)\{[^}]*\}else int\(stock\);\{const before=Number\(p\.stock\)\|\|0;if\(before!==stock\)await inventory\.logMove/);assert.match(core,/path\.startsWith\('\/admin\/inventory'\)/);assert.match(core,/inventory\.run\(\{path:args/);
 assert.match(pk,/data-view="count"/);assert.match(pk,/\/api\/admin\/inventory\/count/);assert.match(pk,/data-receive/)});
// Receiving Check (28 Nov 2026): add what was actually counted, kit by kit.
test('Receiving Check adds only what was counted, records short and extra, maps an unmatched line, and keeps warehouse, order date and tracking',async()=>{const s=memory({products,orders});
 await inc.route(s,'/admin/incoming',{source:'ERP',shipments:[{ref:'SO-10',supplier:'JKL',ordered_on:'2026-11-20',carrier:'FedEx',tracking:'385168553346',status:'delivered',lines:[{name:'GHK-CU 50mg',qty:30,product_id:1},{name:'Klow 80',qty:10},{name:'?',qty:10}]}]},'POST','owner');
 const sh=(await s.get('integrations','incoming')).shipments[0];assert.deepEqual([sh.supplier,sh.ordered_on,sh.carrier,sh.tracking],['JKL','2026-11-20','FedEx','385168553346']);
 await assert.rejects(inv.route(s,'/admin/inventory/receive',{ref:'SO-10',counted:[{line:0,got:20}]},'POST','owner',setStock),/every item/);
 await assert.rejects(inv.route(s,'/admin/inventory/receive',{ref:'SO-10',counted:[{line:0,got:20},{line:0,got:1},{line:2,got:0}]},'POST','owner',setStock),/changed/);
 const r=await inv.run({path:'/admin/inventory/receive'},()=>inv.route(s,'/admin/inventory/receive',{ref:'SO-10',counted:[{line:0,got:20},{line:1,got:12,product_id:3},{line:2,got:10}],extra:[{product_id:1,qty:5}],note:'one kit crushed'},'POST','owner',setStock));
 assert.equal((await s.get('products',1)).stock,6+20+5);assert.equal((await s.get('products',3)).stock,-2+12);assert.deepEqual(r.short,[{name:'GHK-Cu · 50 mg',missing:10}]);assert.deepEqual(r.over,[{name:'KLOW · 80 mg',extra:2}]);assert.deepEqual(r.not_added,['? ×10']);
 const rec=(await inv.route(s,'/admin/inventory/received',{},'GET','owner')).records;assert.equal(rec.length,1);assert.equal(rec[0].note,'one kit crushed');assert.equal(rec[0].by_name,'Owner');assert.equal(rec[0].lines[1].product,'KLOW · 80 mg');
 assert.equal((await s.get('integrations','incoming')).shipments[0].status,'received');await assert.rejects(inv.route(s,'/admin/inventory/receive',{ref:'SO-10',counted:[]},'POST','owner',setStock),/already added/);
 const log=(await inv.route(s,'/admin/inventory/log',{},'GET','owner')).log;assert.ok(log.every(x=>x.reason==='Delivery received'&&x.note==='one kit crushed'));
});
test('a box that is not on the list can be checked in by hand',async()=>{const s=memory({products,orders});
 await assert.rejects(inv.route(s,'/admin/inventory/receive',{manual:true,extra:[]},'POST','owner',setStock),/at least one/);await assert.rejects(inv.route(s,'/admin/inventory/receive',{manual:true,extra:[{product_id:99,qty:5}]},'POST','owner',setStock),/product list/);
 const r=await inv.route(s,'/admin/inventory/receive',{manual:true,extra:[{product_id:3,qty:10}],note:'JKL #555:'},'POST','owner',setStock);assert.match(r.ref,/^box-/);assert.equal((await s.get('products',3)).stock,8);
});
test('Receiving Check page and Packing Check link',()=>{const pg=fs.readFileSync(__dirname+'/../../store-next/receiving.html','utf8'),pk=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
 assert.match(pg,/\/admin\/inventory\/receive/);assert.match(pg,/counted:/);assert.match(pg,/Warehouse/);assert.match(pg,/Order number/);assert.match(pg,/Tracking/);assert.match(pk,/receiving\.html\?ref=/)});

test('a delivery still adds when the store owes more than came in (count stays below 0)',async()=>{const s=memory({products:[{id:3,name:'KLOW · 80 mg',stock:-25,active:true},{id:4,name:'NAD+ · 1000 mg',stock:4,active:true}],orders:[]});
 await inc.route(s,'/admin/incoming',{source:'ERP',shipments:[{ref:'SO-11',status:'delivered',lines:[{name:'NAD+',qty:10,product_id:4},{name:'KLOW',qty:10,product_id:3}]}]},'POST','owner');
 const r=await inv.run({path:'/admin/inventory/receive'},()=>inv.route(s,'/admin/inventory/receive',{ref:'SO-11',counted:[{line:0,got:10},{line:1,got:10}]},'POST','owner',setStock));
 assert.equal(r.ok,true);assert.equal((await s.get('products',3)).stock,-15);assert.equal((await s.get('products',4)).stock,14)});
