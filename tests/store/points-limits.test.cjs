'use strict';
// Limits on Glow Points (Jonah, 3 Dec 2026: "lets get a limit on points … they will not be smarter than us").
// A customer started and canceled 4 Subscribe & save plans in 2 weeks, keeping ×3–×4 points each time. Now:
//  - the first box of a subscription earns the customer's normal level points; the extra Subscribe & save points are held
//    and added when the 2nd box of that same subscription is paid. Cancel before that and the extra never lands.
//  - points can pay for up to 35% of the products on an order (tested in customer-accounts.test.cjs and here).
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-ptslimit-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'points-limits-tests-session-secret-32ch',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const email='judy.like@example.test',id=accounts.hash(email);
const order=(oid,sub,extra={})=>({id:oid,is_test:false,brand:'glow',status:'paid',paid:1,created:Math.floor(Date.now()/1000),customer_id:id,customer:{email,name:'Pat'},items:[{id:1,quantity:1,name:'X',amount:28100}],subtotal:28100,discount:0,subscription_id:sub,subscription_points_multiplier:4,subscription_tier:'T4',...extra});
const pay=oid=>transaction(async s=>{const o=await s.get('orders',oid);await accounts.paid(s,o);await s.put('orders',o.id,o);return o});
const bal=()=>transaction(s=>accounts.wallet(s,id)).then(w=>w.balance);

test('setup',async()=>{await transaction(async s=>{await s.put('settings','main',{demo:false});await s.put('customers',id,{id,email,name:'Pat',created:1,verified:true,auth_version:1,password:null})})});

test('first box: normal points now, the ×4 extra is held',async()=>{
 await transaction(s=>s.put('orders','GLP-FIRST1',order('GLP-FIRST1','SUB-A',{subscription_first:true,subscription_delivery:1})));
 const o=await pay('GLP-FIRST1');assert.equal(o.points_earned,281,'281 whole dollars × her normal 1×');assert.equal(o.points_held,281*4-281);assert.equal(o.points_multiplier,1);
 assert.equal(await bal(),281);
 const e=await transaction(s=>s.get('rewards_ledger',id+':earn:GLP-FIRST1'));assert.match(e.note,/843 Subscribe & save bonus points are added when your 2nd box is paid/)});

test('canceled before the 2nd box: the extra never lands, and a new subscription holds its extra again',async()=>{
 await transaction(s=>s.put('orders','GLP-FIRST2',order('GLP-FIRST2','SUB-B',{subscription_first:true,subscription_delivery:1,subtotal:22800})));
 const o=await pay('GLP-FIRST2');assert.equal(o.points_earned,228);assert.equal(o.points_held,684);assert.equal(await bal(),281+228);
 // A normal (non-subscription) order never releases anything.
 await transaction(s=>s.put('orders','GLP-PLAIN',order('GLP-PLAIN',undefined,{subscription_points_multiplier:undefined,subtotal:10000})));const pl=await pay('GLP-PLAIN');
 assert.ok(!pl.points_held);assert.equal(await bal(),281+228+pl.points_earned,'only its own level points (she may have levelled up by now)')});

test('2nd box of the same subscription is paid: the held extra is added once, and the 2nd box earns its own ×4',async()=>{
 // 24 Dec 2026: a tiny 2nd box (under half the first one) does not unlock the extra.
 await transaction(s=>s.put('orders','GLP-TINY1',order('GLP-TINY1','SUB-A',{subscription_delivery:2,subtotal:900})));await pay('GLP-TINY1');
 assert.equal((await transaction(s=>s.get('orders','GLP-FIRST1'))).points_held_released,undefined,'a $9 box releases nothing');
 const before=await bal();
 await transaction(s=>s.put('orders','GLP-SECOND1',order('GLP-SECOND1','SUB-A',{subscription_delivery:2,subtotal:20000})));
 const o2=await pay('GLP-SECOND1');assert.equal(o2.points_earned,800,'repeat boxes keep the full Subscribe & save multiplier');assert.ok(!o2.points_held);
 const f=await transaction(s=>s.get('orders','GLP-FIRST1'));assert.equal(f.points_earned,281+843,'the first order now shows everything it earned');assert.ok(f.points_held_released>0);
 assert.equal(await bal(),before+800+843);
 const rel=await transaction(s=>s.get('rewards_ledger',id+':sub-held:GLP-FIRST1'));assert.equal(rel.points,843);assert.match(rel.note,/2nd box \(GLP-SECOND1\) is paid/);
 // A 3rd box adds nothing more for the first box.
 await transaction(s=>s.put('orders','GLP-THIRD1',order('GLP-THIRD1','SUB-A',{subscription_delivery:3,subtotal:10000})));await pay('GLP-THIRD1');assert.equal(await bal(),before+800+843+400);
 // SUB-B was never continued: still held.
 assert.equal((await transaction(s=>s.get('orders','GLP-FIRST2'))).points_held_released,undefined)});

test('the 35% cap math',()=>{assert.equal(accounts.REDEEM_PCT,35);assert.equal(accounts.redeemCap(5900),413,'$59 Glutathione: up to 413 points = $20.65');assert.equal(accounts.redeemCap(0),0);assert.equal(accounts.redeemCap(-5),0);assert.equal(accounts.redeemCap(4399),307)});

test('giveaway store credit (14 Dec 2026): spendable past the 35% cap, used first, never counts toward a level',async()=>{
 const lv=require('../../netlify/functions/lib/glow-levels.cjs');const before=await transaction(s=>accounts.lifetimePoints(s,id));
 await transaction(s=>accounts.event(s,id,'gw-credit-test','store_credit',2000,0,null,'Live giveaway: $100 Glow store credit'));
 assert.equal(await transaction(s=>accounts.creditLeft(s,id)),2000);
 assert.equal(await transaction(s=>accounts.lifetimePoints(s,id)),before,'store credit is not earned, so the level does not move');
 assert.equal(lv.countsToLevel({kind:'store_credit',points:2000}),false);
 // An order that used 1,500 points of it: 500 left. Canceled orders give it back.
 await transaction(s=>s.put('orders','GLP-CRED1',order('GLP-CRED1',undefined,{credit_points:1500,points_redeemed:1500})));
 assert.equal(await transaction(s=>accounts.creditLeft(s,id)),500);
 await transaction(async s=>{const o=await s.get('orders','GLP-CRED1');o.status='canceled';await s.put('orders',o.id,o)});
 assert.equal(await transaction(s=>accounts.creditLeft(s,id)),2000);
});
