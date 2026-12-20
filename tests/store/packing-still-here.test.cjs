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
test('the board is always on top, the late boxes lead the list and stay on it until UPS has them',()=>{
 assert.ok(html.indexOf('id="still"')<html.indexOf('id="needs"'),'board sits above everything');
 assert.ok(!/body\.clean[^{]*#still/.test(html),'the clean view never hides it');
 assert.ok(html.includes('return lt(a)-lt(b)||gf(a)-gf(b)'),'late boxes first in To check');
 assert.ok(html.includes("return !!stillLate()[o.id]}catch(e){return false}})())return true;"),'an older label stays on the list');
 const row=grab('stillRow');for(const s of ['Not packed','put it in the UPS pile','Missing:','data-findorder','data-dl'])assert.ok(row.includes(s),s);
 assert.ok(grab('stillBox').includes('never printed'),'labels never printed are listed with a print button');
});
