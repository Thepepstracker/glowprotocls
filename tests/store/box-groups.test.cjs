'use strict';
// One box, one label (Jonah, 12 Dec 2026): same customer + same address → the first order gets the label, the others go in
// its box, are never labelled on their own, and ship with the main label's tracking.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-box-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'box-test-admin-password',STORE_SESSION_SECRET:'box-test-session-secret-long-enough-xx'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),bg=require('../../netlify/functions/lib/box-groups.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const C=(name,email,address,zip='30107')=>({name,email,address,address2:'',city:'Ball Ground',state:'GA',zip});
const O=(id,created,customer,extra={})=>({id,brand:'glow',is_test:false,status:'paid',paid:created,created,customer,items:[{id:1,quantity:1}],tracking:'',...extra});

test('groups same email + same address, keeps different addresses apart, skips labelled/test/unpaid',async()=>{
 const amy=C('Amy Jones','amy@x.test','12 Oak St'),orders=[O('A1',100,amy),O('A2',200,{...amy,email:'AMY@x.test',address:'12 oak st.'}),O('A3',300,amy),
  O('B1',100,C('Bo Lee','bo@x.test','1 Main')),O('B2',150,C('Bo Lee','bo@x.test','99 Other Rd','30114')),
  O('C1',100,C('Cy','cy@x.test','5 Elm')),O('C2',120,C('Cy','cy@x.test','5 Elm'),{tracking:'1Z1'}),O('D1',100,C('Di','di@x.test','7 Pine')),O('D2',130,C('Di','di@x.test','7 Pine'),{status:'awaiting_payment'}),O('E1',100,C('Ed','ed@x.test','8 Ash'),{is_test:true}),O('E2',110,C('Ed','ed@x.test','8 Ash'),{is_test:true})];
 const {groups,split}=bg.suggest(orders);
 assert.deepEqual(groups,[{main:'A1',others:['A2','A3'],name:'Amy Jones',orders:3}]);
 assert.equal(split.length,1);assert.deepEqual(split[0].orders.sort(),['B1','B2']);
});

test('apply links the box; Shippo and the 4 PM run skip the others; the main label ships them with the same tracking',async()=>{
 const amy=C('Amy Jones','amy@x.test','12 Oak St');
 await transaction(async s=>{for(const o of [O('A1',100,amy),O('A2',200,amy),O('A3',300,amy)])await s.put('orders',o.id,o)});
 const r=await bg.route('/admin/box-groups/apply',{},'POST','Heather');assert.equal(r.boxes,1);assert.equal(r.labels_saved,2);
 const [a1,a2]=await transaction(async s=>[await s.get('orders','A1'),await s.get('orders','A2')]);
 assert.deepEqual(a1.box_orders,['A2','A3']);assert.equal(a2.box_into,'A1');
 // Label buyers skip the orders that go in another box
 const shippoSrc=fs.readFileSync(path.join(__dirname,'../../netlify/functions/lib/shippo.cjs'),'utf8');assert.match(shippoSrc,/const eligible=o=>!o\?\.box_into&&/);
 const ld=fs.readFileSync(path.join(__dirname,'../../netlify/functions/lib/label-deadline.cjs'),'utf8');assert.match(ld,/o\.manual\|\|o\.box_into\)continue/);
 // Main label bought → the others ship with it
 const shipped=await transaction(async s=>{const m=await s.get('orders','A1');m.status='shipped';m.tracking='1ZMAIN';m.shipment={carrier:'ups',tracking:'1ZMAIN',label_url:'https://x'};await s.put('orders','A1',m);return bg.follow(s,m)});
 assert.deepEqual(shipped.map(o=>o.id),['A2','A3']);
 const a3=await transaction(s=>s.get('orders','A3'));assert.equal(a3.status,'shipped');assert.equal(a3.tracking,'1ZMAIN');assert.equal(a3.shipment.same_box_as,'A1');assert.equal(a3.shipment.label_url,null);
 // Nothing left to group
 assert.equal((await bg.route('/admin/box-groups',{},'GET','x')).groups.length,0);
});

test('unlink puts an order back on its own label',async()=>{
 const di=C('Di','di@x.test','7 Pine');await transaction(async s=>{for(const o of [O('D1',100,di),O('D2',200,di)])await s.put('orders',o.id,o)});
 await bg.route('/admin/box-groups/apply',{main:'D1'},'POST','x');await bg.route('/admin/box-groups/unlink',{id:'D2'},'POST','x');
 const [d1,d2]=await transaction(async s=>[await s.get('orders','D1'),await s.get('orders','D2')]);assert.equal(d2.box_into,undefined);assert.equal(d1.box_orders,undefined);
});
