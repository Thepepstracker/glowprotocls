'use strict';
// Packing Check "Never scanned" chip (Jonah, 30 Nov 2026: "a lot of the packing stuff missing in terms of orders
// not being on there"). A shipped box the carrier never scanned used to vanish 7 days after the label was bought.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
const grab=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>0,name+' not found');
 let d=0,j=html.indexOf('{',i);for(let k=j;k<html.length;k++){const c=html[k];if(c==='{')d++;else if(c==='}'){d--;if(!d)return html.slice(i,k+1)}}throw new Error('unbalanced '+name)};
const DAY=86400,now=Math.floor(Date.now()/1000);
const ctx=vm.createContext({});
vm.runInContext(['function nowS(){return '+now+'}',grab('hasLabel'),grab('carrierName'),grab('needsPacking'),grab('isStuck')].join('\n'),ctx);
const run=(fn,o)=>vm.runInContext('('+fn+')('+JSON.stringify(o)+')',ctx);
const ship=(days,extra={})=>({id:'GLP-X',is_test:false,status:'shipped',shipment:{label_url:'u','label_created_at':now-days*DAY,carrier_name:'UPS'},...extra});

test('a box the carrier never scanned is stuck once the label is over 7 days old, and never in both lists',()=>{
 const fresh=ship(2),old=ship(9);
 assert.equal(run('needsPacking',fresh),true,'a fresh label is still on the main list');
 assert.equal(run('isStuck',fresh),false,'a fresh label is not stuck');
 assert.equal(run('needsPacking',old),false,'an old label falls off the main list');
 assert.equal(run('isStuck',old),true,'an old label is stuck instead of vanishing');
});

test('a scan, a delivery or a test order clears it; no label at all is stuck straight away',()=>{
 assert.equal(run('isStuck',ship(9,{track:{first_scan_at:now-DAY}})),false);
 assert.equal(run('isStuck',ship(9,{track:{state:'in_transit'}})),false);
 assert.equal(run('isStuck',ship(9,{track:{state:'delivered'}})),false);
 assert.equal(run('isStuck',ship(9,{delivery:{delivered:true}})),false);
 assert.equal(run('isStuck',ship(9,{is_test:true})),false);
 assert.equal(run('isStuck',{id:'GLP-N',is_test:false,status:'shipped',shipment:{}}),true,'shipped with no label is stuck');
 assert.equal(run('isStuck',{id:'GLP-P',is_test:false,status:'paid'}),false,'a paid order belongs on the main list');
});

test('a packed box that was never handed over still shows, and replacements and manual cards do not',()=>{
 assert.equal(run('isStuck',ship(30,{packed:{at:now-29*DAY}})),true);
 assert.equal(run('isStuck',ship(30,{replacement:'x'})),false);
 assert.equal(run('isStuck',ship(30,{manual:{}})),false);
});

test('the page wires the chip up',()=>{
 assert.match(html,/data-chip="stuck"/);
 assert.match(html,/if\(chip==='stuck'\)return stuckList\.filter\(matches\)/);
 assert.match(html,/stuckList=all\.filter\(isStuck\)/);
 assert.match(html,/Never scanned/);
});
