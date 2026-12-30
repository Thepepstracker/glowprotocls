'use strict';
// Nothing the customer typed may be cut off a label (Tinus Coetzer, 28 Dec 2026).
const {test}=require('node:test'),assert=require('node:assert/strict');
const {lines,MAX}=require('../../netlify/functions/lib/address-lines.cjs'),shippo=require('../../netlify/functions/lib/shippo.cjs');
test('his address: the building and apartment get their own line',()=>{
 assert.deepEqual(lines('9944 Walnut Street, Building 2 Apartment 1020'),['9944 Walnut Street','Building 2 Apartment 1020']);
 const to=shippo.shipmentBody({id:'GLP-X',customer:{name:'T',address:'9944 Walnut Street, Building 2 Apartment 1020',city:'Dallas',state:'TX',zip:'75243'}},shippo.settings({})).address_to;
 assert.equal(to.street1,'9944 Walnut Street');assert.equal(to.street2,'Building 2 Apartment 1020')});
test('addresses that fit are left exactly as they are',()=>{
 assert.deepEqual(lines('1 Main St'),['1 Main St']);assert.deepEqual(lines('1 Main St Apt 4','Gate 5'),['1 Main St Apt 4','Gate 5']);assert.deepEqual(lines('1 Main St',''),['1 Main St'])});
test('long ones: every line fits and every number and word survives',()=>{
 for(const [a,b] of [['12345 Northwest Old Hickory Boulevard Extension','Apt 12'],['4400 Martin Luther King Junior Parkway #210B',''],['100 Building Road Northwest Industrial Park, Suite 1200','Attn Receiving'],['77 A Very Long Country Road Name That Never Ends Anywhere',''],['1 Main St','Building 14 Apartment 2207 Gate Code 4471 Back Door']]){
  const out=lines(a,b);assert.ok(out.every(l=>l.length&&l.length<=MAX),JSON.stringify(out));
  for(const n of (a+' '+b).match(/\d+\w*/g))assert.ok(out.join(' ').includes(n),n+' lost from '+JSON.stringify(out));
  const words=s=>s.toLowerCase().replace(/apartment/g,'apt').replace(/building/g,'bldg').replace(/suite/g,'ste').match(/[a-z0-9#]+/g).sort().join(' ');assert.equal(words(out.join(' ')),words(a+' '+b))}});
test('one that cannot fit three lines stops with a reason instead of being cut',()=>{
 assert.throws(()=>shippo.shipmentBody({id:'GLP-Y',customer:{name:'T',address:'100 Northwest Longest Street Name Imaginable Parkway Extension',address2:'Building 14 Apartment 2207 Gate Code 4471 Behind The Blue Leasing Office Door',city:'D',state:'TX',zip:'75243'}},shippo.settings({})),/too long for a label/)});
