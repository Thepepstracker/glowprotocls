'use strict';
// One box, one slip (Jonah, 12 Dec 2026): the main box's packing slip lists every product from the orders in its box, the
// same product is added together, giveaway prizes are marked, and an order that goes in another box prints no slip.
const {test}=require('node:test'),assert=require('node:assert/strict');
const slip=require('../../netlify/functions/lib/slip-render.cjs');
const C={name:'Amy Jones',email:'amy@x.test',address:'12 Oak St',city:'Ball Ground',state:'GA',zip:'30107'};
const products=[{id:1,name:'BPC-157 · 10 mg'},{id:2,name:'GHK-Cu · 100 mg'},{id:3,name:'NAD+ Nasal Spray · 500 mg'}];
const main={id:'GLP-AAA111',brand:'glow',is_test:false,status:'paid',created:1797125400,customer:C,items:[{id:1,name:'BPC-157 · 10 mg',quantity:1,price:2500,amount:2500}],box_orders:['GLP-BBB222']};
const other={id:'GLP-BBB222',brand:'glow',is_test:false,status:'paid',created:1797125500,customer:C,box_into:'GLP-AAA111',
 items:[{id:1,name:'BPC-157 · 10 mg',quantity:2,price:2500,amount:5000},{id:2,name:'GHK-Cu · 100 mg',quantity:1,price:5500,amount:5500},{id:3,name:'NAD+ Nasal Spray · 500 mg',quantity:1,price:0,amount:0}],
 giveaway_prizes:[{id:3,name:'NAD+ Nasal Spray · 500 mg',quantity:1,win:'win-1'}]};
const text=h=>h.replace(/<style[\s\S]*?<\/style>/g,'').replace(/<script[\s\S]*?<\/script>/g,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');

test('main slip lists both orders, adds the same product together, marks the giveaway prize and says one box',()=>{
 const h=slip.render(main,{products,boxOrders:[other]}),t=text(h);
 assert.equal((h.match(/<section class="slip">/g)||[]).length,1);
 assert.match(t,/3× BPC-157/,'1 + 2 BPC-157 on one line');
 assert.match(t,/1× GHK-Cu/);assert.match(t,/1× NAD\+ Nasal Spray 🎁 GIVEAWAY WIN · FREE/);
 assert.match(t,/🎉 GIVEAWAY WINNER You won NAD\+ Nasal Spray\. It’s in this box, free/);
 assert.match(t,/📦 ONE BOX · 2 ORDERS Your orders GLP-AAA111 \+ GLP-BBB222 are packed together here, on one label/);
 assert.match(t,/IN THIS BOX 5 ITEMS/);
});

test('an order that goes in another box prints no slip of its own; a normal order is unchanged',()=>{
 assert.equal((slip.render(other,{products}).match(/<section class="slip">/g)||[]).length,0);
 const solo=slip.render({...main,box_orders:undefined},{products}),t=text(solo);
 assert.match(t,/1× BPC-157/);assert.doesNotMatch(t,/ONE BOX|GIVEAWAY/);
});

test('live giveaway prizes that are not on the order still print on the slip, as a free giveaway line (13 Dec 2026)',()=>{
 const lg=require('../../netlify/functions/lib/live-giveaway.cjs');
 const g={prizes:[{id:'p1',name:'GLP-2T 15 mg Kit'},{id:'p2',name:'$100 Glow store credit'},{id:'p3',name:'Epithalon set'},{id:'g',name:'GRAND PRIZE · $500 Glow store credit',grand:true}],
  draws:[{n:5,prize_id:'p1',decision:'keep',order_id:'GLP-B2',key:'win@ex.test'},{n:7,prize_id:'p2',decision:'keep',order_id:'GLP-B1',key:'win@ex.test'},{n:3,prize_id:'p3',decision:'up',order_id:'GLP-B1',key:'win@ex.test'},{n:9,prize_id:'p3',decision:'keep',order_id:'GLP-ZZ',key:'other@ex.test'}]};
 const wins=lg.boxPrizes(g,['GLP-B1','GLP-B2'],'win@ex.test');
 assert.deepEqual(wins.map(w=>[w.name,w.credit]),[['GLP-2T 15 mg Kit',false],['$100 Glow store credit',true]],'kept prizes for this box only; gave-up prize and other people left out');
 const o={id:'GLP-B1',brand:'glow',status:'paid',customer:{name:'Win Ner',email:'win@ex.test',address:'1 A St',city:'X',state:'GA',zip:'30107'},items:[{id:5,name:'BPC-157 · 10 mg',quantity:1,price:5000,amount:5000}],subtotal:5000,total:5000,created:1797000000,paid:1797000000};
 const html=require('../../netlify/functions/lib/slip-render.cjs').render(o,{products:[],livePrizes:wins});
 const t=html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
 assert.match(t,/GLP-2T 15 mg Kit 🎁 GIVEAWAY WIN · FREE/);assert.match(t,/GIVEAWAY WINNER/);assert.doesNotMatch(t,/\$100 Glow store credit 🎁/);
 assert.match(t,/IN THIS BOX 2 ITEMS/);
});
