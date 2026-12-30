'use strict';
// 4 PM label guarantee (Jonah, 3 Dec 2026: "100% guarantee that all labels are bought before 4pm every single day").
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-deadline-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'deadline-owner-password',STORE_SESSION_SECRET:'label-deadline-tests-session-secret-32ch',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),dl=require('../../netlify/functions/lib/label-deadline.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const at=(h,m=0)=>Math.floor(Date.UTC(2026,11,4,h+5,m)/1000); // Eastern = UTC-5 in December
const T=Math.floor(Date.now()/1000);
const order=(id,extra={})=>({id,is_test:false,brand:'glow',status:'paid',paid:T-3600,created:T-3700,customer:{name:'N '+id,email:id.toLowerCase()+'@x.test',address:'1 Main St',city:'Austin',state:'TX',zip:'75001'},items:[{id:1,quantity:1,name:'X'}],...extra});
// Fake Shippo: 2nd Day Air is over the price check for one order; everything else buys.
const PRICES={'GLP-MID0000001':{ups_second_day_air:1890,ups_ground:1750,usps_priority:1720},'GLP-HUGE000001':{ups_second_day_air:2600,ups_ground:2300,usps_priority:2150}};
const calls=[];const shippo={buy:async(id,{servicelevel,cap_cents=0})=>{calls.push(id+':'+servicelevel+(cap_cents?':cap'+cap_cents:''));const pr=PRICES[id]?.[servicelevel];if(pr&&pr>(cap_cents||1599))return{status:'price_check',cents:pr,service:servicelevel,limit_cents:cap_cents||1599};if(id==='GLP-PRICEY0001'&&servicelevel==='ups_second_day_air')return{status:'price_check',cents:1890,service:servicelevel,limit_cents:1599};if(id==='GLP-NORATE0001')return{status:'failed',message:'Shippo could not buy the label: no rate'};
 await transaction(async s=>{const o=await s.get('orders',id);o.status='shipped';o.tracking='1ZTEST'+id.slice(-4);o.shipment={tracking:o.tracking,service:servicelevel};await s.put('orders',id,o)});return{status:'synced',tracking:'1ZTEST'}}};
test('setup',async()=>{await transaction(async s=>{
 for(const o of [order('GLP-READY00001'),order('GLP-GEORGIA001',{customer:{...order('x').customer,state:'GA'}}),order('GLP-POBOX00001',{customer:{...order('x').customer,address:'PO Box 12'}}),order('GLP-PRICEY0001'),order('GLP-NORATE0001'),order('GLP-MID0000001'),order('GLP-HUGE000001'),
  order('GLP-HELD000001',{hold:{lines:[{id:1,quantity:1}]}}),order('GLP-OWES000001',{balance_due_cents:500}),order('GLP-DNS0000001',{staff_notes:[{text:'DO NOT SHIP. FOX-04 was $0 by mistake',created:1}]}),
  order('GLP-DNSOK00001',{staff_notes:[{text:'DO NOT SHIP until paid',created:1},{text:'PAID: OK TO SHIP FOX-04 + GLP-2T together.',created:2}]}),order('GLP-SHIPPED001',{status:'shipped',tracking:'1Zdone'}),order('GLP-UNPAID0001',{status:'awaiting_payment',paid:null}),order('GLP-TEST000001',{is_test:true})])await s.put('orders',o.id,o)})});

test('before 1 PM it waits; nothing is bought',async()=>{const r=await dl.run({at:at(12,59),shippo});assert.equal(r.status,'waiting');assert.equal(calls.length,0)});

test('1 PM: every paid order gets a label (out of stock too); the shipping rule picks the service; over $15.99 → Ground → USPS → cheapest under $20; only deliberate stops are skipped',async()=>{
 const r=await dl.run({at:at(13,0),shippo});assert.equal(r.status,'ok');
 assert.ok(calls.includes('GLP-READY00001:ups_second_day_air'));assert.ok(calls.includes('GLP-GEORGIA001:ups_ground'));assert.ok(calls.includes('GLP-POBOX00001:usps_priority'));
 assert.deepEqual(calls.filter(c=>c.startsWith('GLP-PRICEY0001')),['GLP-PRICEY0001:ups_second_day_air','GLP-PRICEY0001:ups_ground']);
 assert.ok(calls.includes('GLP-DNSOK00001:ups_second_day_air'),'a later OK TO SHIP note clears DO NOT SHIP');
 assert.ok(calls.includes('GLP-HELD000001:ups_second_day_air'),'out of stock / on hold no longer stops a label');
 assert.deepEqual(calls.filter(c=>c.startsWith('GLP-MID0000001')),['GLP-MID0000001:ups_second_day_air','GLP-MID0000001:ups_ground','GLP-MID0000001:usps_priority','GLP-MID0000001:usps_priority:cap1999'],'nothing under $15.99 → the cheapest, under $20');
 assert.ok(!calls.some(c=>c.startsWith('GLP-HUGE000001')&&c.includes(':cap')),'over $20 is never bought');
 for(const id of ['GLP-OWES000001','GLP-DNS0000001','GLP-SHIPPED001','GLP-UNPAID0001','GLP-TEST000001'])assert.ok(!calls.some(c=>c.startsWith(id)),id+' must not get a label');
 assert.equal(r.bought,7);assert.equal(r.left,2,'the one Shippo refused and the one over $20');
 const x=await transaction(s=>s.get('integrations','label_deadline'));assert.match(x.left.find(r=>r.id==='GLP-NORATE0001').why,/no rate/);assert.match(x.left.find(r=>r.id==='GLP-HUGE000001').why,/USPS Priority \$21\.50, over \$20: needs you/);assert.deepEqual(x.told,['GLP-HUGE000001'],'sent to Jonah right away');
 assert.deepEqual(x.stopped.map(r=>r.id).sort(),['GLP-DNS0000001','GLP-OWES000001']);assert.match(x.stopped.find(r=>r.id==='GLP-DNS0000001').why,/DO NOT SHIP/)});

test('runs again every 5 minutes, not more often; new paid orders get picked up',async()=>{
 const n=calls.length;assert.equal((await dl.run({at:at(13,2),shippo})).status,'recent');assert.equal(calls.length,n);
 await transaction(s=>s.put('orders','GLP-LATE000001',order('GLP-LATE000001')));
 const r=await dl.run({at:at(13,5),shippo});assert.equal(r.bought,1);assert.ok(calls.includes('GLP-LATE000001:ups_second_day_air'))});

test('3:00 PM: the team is told once about anything still without a label; after 4 PM it stops buying',async()=>{
 await dl.run({at:at(15,0),shippo});let x=await transaction(s=>s.get('integrations','label_deadline'));assert.deepEqual(x.alerts,[900]);
 await dl.run({at:at(15,5),shippo});x=await transaction(s=>s.get('integrations','label_deadline'));assert.deepEqual(x.alerts,[900],'not twice');
 await dl.run({at:at(15,45),shippo});x=await transaction(s=>s.get('integrations','label_deadline'));assert.deepEqual(x.alerts,[900,945]);
 await transaction(s=>s.put('orders','GLP-AFTER40001',order('GLP-AFTER40001')));const n=calls.length;assert.equal((await dl.run({at:at(16,0),shippo})).status,'waiting');assert.equal(calls.length,n)});

test('DO NOT SHIP rule',()=>{assert.equal(dl.doNotShip({staff_notes:[{text:"Don't ship yet",created:1}]}),true);assert.equal(dl.doNotShip({staff_notes:[{text:'do not ship',created:1},{text:'Cleared to ship',created:2}]}),false);assert.equal(dl.doNotShip({staff_notes:[{text:'Ship with the pouch',created:1}]}),false)});
test('a Shippo billing refusal is tried again by the next run (no label was made), and is reported plainly while it lasts',async()=>{
 await transaction(s=>s.put('orders','GLP-BILL000001',order('GLP-BILL000001',{shippo_needs_review:true,shippo_status:'needs_review',shippo_message:'Shippo could not buy the label: Your request has failed due to a billing issue.'})));
 let billing=true;const tried=[];const sh={retry:async(id,o)=>{tried.push('retry:'+id);return billing?{status:'needs_review',message:'Shippo could not buy the label: Your request has failed due to a billing issue.'}:sh.buy(id,o)},buy:async(id,{servicelevel})=>{tried.push('buy:'+id);await transaction(async s=>{const o=await s.get('orders',id);o.status='shipped';o.tracking='1ZBILL';o.shippo_needs_review=false;await s.put('orders',id,o)});return{status:'synced'}}};
 const day=Math.floor(Date.UTC(2026,11,5,18,0)/1000);let r=await dl.run({at:day,shippo:sh,force:true});
 assert.deepEqual(tried.filter(x=>x.includes('BILL')),['retry:GLP-BILL000001']);let x=await transaction(s=>s.get('integrations','label_deadline'));assert.match(x.left.find(r=>r.id==='GLP-BILL000001').why,/billing issue/);
 billing=false;r=await dl.run({at:day+300,shippo:sh,force:true});assert.equal((await transaction(s=>s.get('orders','GLP-BILL000001'))).status,'shipped')});
test('a declined card stops the run at the first order, tells Jonah once, tries one order every 30 minutes, and clears itself',async()=>{
 await transaction(async s=>{for(const o of await s.list('orders'))if(o.status==='paid'){o.status='shipped';await s.put('orders',o.id,o)}for(const n of [1,2,3])await s.put('orders','GLP-CARD00000'+n,order('GLP-CARD00000'+n,{paid:T-5000+n}))});
 let declined=true;const tried=[];const no={status:'needs_review',message:'Shippo could not buy the label: Your payment method was declined. Please update your payment method.'};
 const hit=async id=>{tried.push(id);if(declined){await transaction(async s=>{const o=await s.get('orders',id);o.shippo_needs_review=true;o.shippo_status='needs_review';o.shippo_message=no.message;await s.put('orders',id,o)});return no}await transaction(async s=>{const o=await s.get('orders',id);o.status='shipped';o.tracking='1Z'+id;await s.put('orders',id,o)});return{status:'synced'}};
 const sh={buy:hit,retry:hit},base=Math.floor(Date.UTC(2026,11,7,18,0)/1000),state=()=>transaction(s=>s.get('integrations','label_deadline'));
 await dl.run({at:base,shippo:sh});assert.deepEqual(tried,['GLP-CARD000001'],'one try, one service, not three orders');
 let x=await state();assert.deepEqual(x.left.map(r=>r.id),['GLP-CARD000001','GLP-CARD000002','GLP-CARD000003']);assert.ok(x.left.every(r=>/declined/.test(r.why)));assert.deepEqual(x.told,['billing']);
 for(let m=5;m<30;m+=5)await dl.run({at:base+m*60,shippo:sh});assert.equal(tried.length,1,'it rests for 30 minutes');
 await dl.run({at:base+1800,shippo:sh});assert.equal(tried.length,2,'one probe');assert.deepEqual((await state()).told,['billing'],'not told twice');
 declined=false;await dl.run({at:base+1860,shippo:sh,force:true});assert.equal(tried.length,5,'Buy them now buys all three at once');x=await state();assert.equal(x.left.length,0);assert.equal(x.billing,null)});
