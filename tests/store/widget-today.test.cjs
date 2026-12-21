'use strict';
// iPhone widget feed: counts only, no sign-in (Jonah, 21 Dec 2026).
const {test}=require('node:test'),assert=require('node:assert/strict');
const wt=require('../../netlify/functions/lib/widget-today.cjs');
// 21 Dec 2026 15:30 ET = 20:30 UTC
const T=Date.UTC(2026,11,21,20,30)/1000;
const o=(id,status,created,extra={})=>({id,status,created,is_test:false,total:7777,customer:{name:'Ruth Kane',state:'GA'},...extra});
test('counts today\'s live orders by ET hour and boxes waiting, and carries no money or names',()=>{
 const orders=[
  o('A','paid',Date.UTC(2026,11,21,14,5)/1000), // 9 AM ET
  o('B','shipped',Date.UTC(2026,11,21,14,50)/1000), // 9 AM ET
  o('C','paid',Date.UTC(2026,11,21,19,0)/1000), // 2 PM ET
  o('D','paid',Date.UTC(2026,11,21,4,30)/1000), // 11:30 PM ET on the 20th: yesterday, but still waiting
  o('E','canceled',Date.UTC(2026,11,21,15,0)/1000),
  o('F','paid',Date.UTC(2026,11,21,16,0)/1000,{is_test:true}),
  o('G','order_received',Date.UTC(2026,11,21,16,0)/1000,{proof_required:true}), // Zelle never submitted
  o('H','paid',Date.UTC(2026,11,21,17,0)/1000,{box_into:'C'}), // goes in C's box
 ];
 const r=wt.summary(orders,T);
 assert.equal(r.day,'2026-12-21');assert.equal(r.orders,4,'A B C H');assert.equal(r.to_pack,3,'A C D, not the box_into one');
 assert.equal(r.hours.length,24);assert.equal(r.hours[9],2);assert.equal(r.hours[12],1);assert.equal(r.hours[14],1);assert.equal(r.now_hour,15);
 const text=JSON.stringify(r);assert.doesNotMatch(text,/Ruth|GA|7777|"A"|total/);
});
test('the route answers GET /widget/today only',async()=>{
 assert.equal(await wt.route('/widget/today',{},{},'POST'),null);assert.equal(await wt.route('/widget/other',{},{},'GET'),null);
});
