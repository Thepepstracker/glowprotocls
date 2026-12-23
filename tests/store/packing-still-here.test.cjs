'use strict';
// Still here (Jonah, 18 Dec 2026, after Sylvia A.'s complaint): every labelled box UPS doesn't have yet, on top of To check.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
const grab=n=>{const i=html.indexOf('function '+n+'(');assert.ok(i>0,n);let d=0;for(let k=html.indexOf('{',i);k<html.length;k++){if(html[k]==='{')d++;else if(html[k]==='}'&&!--d)return html.slice(i,k+1)}};
test('a box with a label from before today that UPS has not scanned counts as still here; today\'s do not',()=>{
 const ctx=vm.createContext({day:{drop:{not_dropped:[{id:'GLP-F28E89491E',days:4,name:'Sylvia A.'},{id:'GLP-NEWTODAY01',days:0}]}}});vm.runInContext(grab('stillLate'),ctx);
 assert.deepEqual(Object.keys(vm.runInContext('stillLate()',ctx)),['GLP-F28E89491E']);
 ctx.day=null;assert.equal(vm.runInContext('JSON.stringify(stillLate())',ctx),'{}');
});
test('late boxes lead the list and stay on it until UPS has them; the two big boards are gone (22 Dec 2026)',()=>{
 assert.ok(html.includes('return lt(a)-lt(b)||gf(a)-gf(b)'),'late boxes first in To check');
 assert.ok(html.includes("return !!stillLate()[o.id]}catch(e){return false}})())return true;"),'an older label stays on the list');
 for(const x of ['id="still"','id="noscan"','Labels not moving ·','Still here ·'])assert.ok(!html.includes(x),x);
});
test('waiting on stock is folded apart: held orders, UPS waiting list, and pre-order-only boxes sent by hand or as a replacement',()=>{
 const ctx=vm.createContext({isDone:o=>!!o.d,heldAll:o=>!!o.h,isBlocked:()=>false,day:{drop:{waiting:[{id:'W'}]}},byId:{1:{preorder:true},2:{}}});vm.runInContext(grab('waitsStock'),ctx);const w=o=>vm.runInContext('waitsStock('+JSON.stringify(o)+')',ctx);
 assert.equal(w({id:'A',h:1}),true);assert.equal(w({id:'W'}),true);assert.equal(w({id:'S',manual:{},items:[{id:1}]}),true);assert.equal(w({id:'S',replacement:'x',items:[{id:1},{id:2}]}),false);assert.equal(w({id:'B',items:[{id:1}]}),false,'a normal order follows its hold, not the product');assert.equal(w({id:'W',d:1}),false)});
test('a box marked out the door leaves the packing list',()=>{assert.ok(grab('needsPacking').includes("o.status==='shipped'&&!o.out&&hasLabel(o)"));assert.ok(grab('manualCards').includes('!m.out'));assert.ok(grab('replacementCards').includes('||r.out||'))});
test('a card shows only what changes the packing: no order-number badges, no ready badge',()=>{const c=grab('essCard');for(const x of ['custTag','FIRST ORDER','READY TO PACK','goFirstTag','LABEL READY','FREE SHIRT'])assert.ok(!c.includes(x),x);for(const x of ['shirtLine(o)','relabLine(o)','boxFill(o)','prizeBanner(o)','NEEDS LABEL','PRINT LABEL'])assert.ok(c.includes(x),x)});
