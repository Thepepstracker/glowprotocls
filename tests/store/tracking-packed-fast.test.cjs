'use strict';
// Packed boxes UPS hasn't scanned are asked about every 5 minutes (noon–9 PM ET), every 20 otherwise, and go first in
// the queue, so Packing Check clears them soon after UPS scans (Jonah, 15 Dec 2026: "UPS scan only, faster").
const {test}=require('node:test'),assert=require('node:assert/strict');
const t=require('../../netlify/functions/lib/order-tracking.cjs');
const N=()=>Math.floor(Date.now()/1000);
const h=Number(new Date().toLocaleString('en-US',{timeZone:'America/New_York',hour:'numeric',hour12:false}))%24,mins=h>=12&&h<21?5:20;
test('a packed box with no UPS scan yet is checked again within 5 (or 20) minutes',()=>{
 const o={packed:{at:N()-600},shipment:{label_created_at:N()-3600},delivery:{state:'label_created'}};
 assert.equal(t.waitingOnUps(o),true);const n=t.nextCheck(o,{state:'label_created'});assert.ok(Math.abs(n-(N()+mins*60))<=2,'next check '+(n-N()));
});
test('not packed, or already scanned, keeps the old timing',()=>{
 assert.equal(t.waitingOnUps({shipment:{},delivery:{}}),false);
 assert.equal(t.waitingOnUps({packed:{at:1},delivery:{first_scan_at:5}}),false);
 assert.equal(t.waitingOnUps({packed:{at:1},delivery:{},track:{first_scan_at:5}}),false);
 const n=t.nextCheck({shipment:{label_created_at:N()},delivery:{}},{state:'label_created'});assert.ok(n-N()>=19*60,'unpacked boxes wait the usual 20 minutes');
 assert.equal(t.nextCheck({packed:{at:1}},{state:'delivered'}),null);
});
