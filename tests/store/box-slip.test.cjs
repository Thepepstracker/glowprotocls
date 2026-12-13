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
