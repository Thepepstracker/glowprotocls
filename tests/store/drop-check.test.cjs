'use strict';
// Drop-off check (Jonah, 17 Dec 2026): a bot asks UPS about every labelled box nobody checked off at the door. UPS has it →
// checked off for him; UPS has only the label → "not dropped off yet"; waiting-on-stock and today's labels kept apart.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-drop-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'drop-owner-password',STORE_SESSION_SECRET:'drop-check-tests-session-secret-32xx',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs');
const pd=require('../../netlify/functions/lib/packing-day.cjs'),dc=require('../../netlify/functions/lib/drop-check.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const T=Math.floor(Date.now()/1000);pd._from(T-30*86400);
const UPS={'1ZMANUALINTRANSIT1':'in_transit','1ZMANUALLABELONLY1':'label_created','1ZREPLINTRANSIT001':'in_transit','1ZTODAYLABEL00001':'label_created'};
const asked=[];dc._setTrack(async n=>{asked.push(n);if(n==='1ZBROKEN000000001')throw new Error('UPS tracking did not answer.');return{state:UPS[n]||'label_created',status_text:'x',checked_at:Math.floor(Date.now()/1000)}});
const cust=n=>({name:n,email:n.toLowerCase().replace(/\W/g,'')+'@x.test',city:'Ashley',state:'IL'});
const shipped=(id,name,tr,made,x={})=>({id,is_test:false,brand:'glow',status:'shipped',created:made-600,customer:cust(name),items:[{id:1,name:'P',quantity:1}],tracking:tr,shipment:{tracking:tr,carrier:'ups',label_created_at:made,label_url:'https://x/'+id+'.pdf'},...x});
const manual=(id,name,tr,made,x={})=>({id,status:'bought',tracking:tr,carrier:'ups',label_created_at:made,created:made,to:{name,city:'Canton',state:'GA'},...x});
const D2=T-2*86400;

test('setup',async()=>{await transaction(async s=>{
 for(const o of [
  shipped('GLP-UPSHASIT01','Ana Scanned','1ZORDERSCANNED001',D2,{delivery:{state:'in_transit',first_scan_at:D2+3600}}),
  shipped('GLP-NOTDROP001','Bea Left','1ZORDERLABELONLY1',D2,{delivery:{state:'label_created'},packed:{at:D2+600}}),
  shipped('GLP-WAITING001','Cy Wait','1ZORDERWAITING001',D2,{hold:{lines:[{id:1,name:'AICAR',quantity:1}]}}),
  shipped('GLP-TODAY00001','Di Today','1ZTODAYLABEL00001',T-600),
  shipped('GLP-CHECKED001','Ed Out','1ZORDERCHECKED001',D2,{out:{at:D2+7200,by:'Jonah'}}),
  shipped('GLP-REPLACE001','Flo Repl','1ZORDERREPLBASE01',D2-86400,{delivery:{state:'delivered',first_scan_at:D2-80000,delivered:true},replacements:[{n:1,tracking:'1ZREPLINTRANSIT001',created:D2,label_url:'https://x/r.pdf'}]})])await s.put('orders',o.id,o);
 for(const m of [manual('SHIP-INTRANSIT1','Kathryn Williamson','1ZMANUALINTRANSIT1',D2),manual('SHIP-LABELONLY1','Gail Here','1ZMANUALLABELONLY1',D2,{packed:{at:D2}}),manual('SHIP-BROKEN0001','Hal Err','1ZBROKEN000000001',D2)])await s.put('manual_shipments',m.id,m)})});

test('UPS-scanned boxes are checked off; label-only boxes are not dropped off; waiting and today are kept apart',async()=>{
 const r=await dc.run({force:true});
 assert.deepEqual(asked.sort(),['1ZBROKEN000000001','1ZMANUALINTRANSIT1','1ZMANUALLABELONLY1','1ZREPLINTRANSIT001'],'only boxes sent by hand and replacements are asked about here; orders are followed by the UPS updates task');
 assert.equal(r.errors,1);
 assert.deepEqual(r.cleared.map(c=>c.id).sort(),['GLP-REPLACE001','GLP-REPLACE001-R1','GLP-UPSHASIT01','SHIP-INTRANSIT1'],'the first box UPS delivered was never checked off either');
 assert.deepEqual(r.not_dropped.map(c=>c.id).sort(),['GLP-NOTDROP001','SHIP-BROKEN0001','SHIP-LABELONLY1']);
 assert.deepEqual(r.waiting.map(c=>c.id),['GLP-WAITING001']);assert.deepEqual(r.today.map(c=>c.id),['GLP-TODAY00001']);
 assert.equal(r.not_dropped.find(c=>c.id==='GLP-NOTDROP001').days,2);
 const {o,m,rep}=await transaction(async s=>({o:await s.get('orders','GLP-UPSHASIT01'),m:await s.get('manual_shipments','SHIP-INTRANSIT1'),rep:(await s.get('orders','GLP-REPLACE001')).replacements[0]}));
 assert.equal(o.out.by,'UPS scan');assert.equal(o.out.at,D2+3600,'checked off at the time UPS first scanned it');
 assert.equal(m.out.via,'ups');assert.equal(m.track.state,'in_transit');assert.ok(m.track.first_scan_at);assert.equal(m.track.next_check,null,'once UPS has it, it is not asked again');
 assert.equal(rep.out.by,'UPS scan');
 const left=await transaction(async s=>(await s.get('manual_shipments','SHIP-LABELONLY1')).track);assert.equal(left.state,'label_created');assert.ok(left.next_check>T,'label-only boxes are asked again later');
 // Packing Check's own list agrees: the checked-off boxes are gone from "not out".
 const v=await (async()=>{const x=await transaction(async s=>({orders:await s.list('orders'),manuals:await s.list('manual_shipments'),printLog:[]}));return pd.day(x)})();
 const ids=v.not_out.map(b=>b.id);for(const id of ['GLP-UPSHASIT01','SHIP-INTRANSIT1','GLP-REPLACE001-R1'])assert.ok(!ids.includes(id),id);
 assert.ok(ids.includes('GLP-NOTDROP001'))});

test('a normal pass only asks about boxes that are due; already-checked boxes are never touched',async()=>{
 asked.length=0;const r=await dc.run({limit:10});assert.deepEqual(asked,[],'every box was asked a moment ago (the failed one waits 30 minutes)');
 assert.ok(!asked.includes('1ZMANUALINTRANSIT1'),'UPS already has it');assert.ok(!asked.includes('1ZMANUALLABELONLY1'),'asked a minute ago, not due yet');
 const e=await transaction(s=>s.get('orders','GLP-CHECKED001'));assert.equal(e.out.by,'Jonah');
 assert.ok(r.cleared.length>=3,'the last 24 hours of check-offs are kept')});

test('a repeat buyer’s extra label: the box went out on their other order, so it is "same box as", not lost; Still here undoes it',async()=>{
 const c=x=>({name:'Tammy Ellis',email:'tammy@x.test',address:'5 Oak Rd',zip:'30114',city:'Canton',state:'GA',...x});
 await transaction(async s=>{
  await s.put('orders','GLP-TAMMYMAIN1',shipped('GLP-TAMMYMAIN1','Tammy Ellis','1ZTAMMYUNUSED0001',D2,{customer:c(),packed:{at:D2},delivery:{state:'label_created'}}));
  await s.put('orders','GLP-TAMMYUSED1',shipped('GLP-TAMMYUSED1','Tammy Ellis','1ZTAMMYUSED000001',D2+3600,{customer:c(),delivery:{state:'delivered',first_scan_at:D2+7200,delivered:true}}));
  await s.put('orders','GLP-OTHERADDR1',shipped('GLP-OTHERADDR1','Tammy Ellis','1ZTAMMYOTHERADR01',D2,{customer:c({address:'9 Pine St',zip:'30107'}),delivery:{state:'label_created'}}))});
 const r=await dc.sweep();
 const ride=r.rode.find(x=>x.id==='GLP-TAMMYMAIN1');assert.ok(ride,'went in the box with her other order');assert.equal(ride.with,'GLP-TAMMYUSED1');
 assert.ok(r.not_dropped.some(x=>x.id==='GLP-OTHERADDR1'),'a different address is a different box: still flagged');
 assert.ok(!r.not_dropped.some(x=>x.id==='GLP-TAMMYMAIN1'));
 const o=await transaction(s=>s.get('orders','GLP-TAMMYMAIN1'));assert.equal(o.out.via,'same_box');assert.equal(o.out.with,'GLP-TAMMYUSED1');
 const k=await dc.keep('GLP-TAMMYMAIN1');assert.ok(k.not_dropped.some(x=>x.id==='GLP-TAMMYMAIN1'),'Still here puts it back');assert.ok(!k.rode.some(x=>x.id==='GLP-TAMMYMAIN1'));
 const again=await dc.sweep();assert.ok(again.not_dropped.some(x=>x.id==='GLP-TAMMYMAIN1'),'and the bot never matches it again');
 const u=await dc.keep('GLP-TAMMYMAIN1',{undo:true});assert.ok(u.rode.some(x=>x.id==='GLP-TAMMYMAIN1'),'undo lets the bot match it again')});

test('a box marked out by hand that UPS still doesn’t have three days later comes back; USPS, fresh marks and scanned boxes do not (22 Dec 2026)',async()=>{
 const old=T-5*86400,out=at=>({at,by:'owner'}),lo={delivery:{state:'label_created'}};
 await transaction(async s=>{for(const o of [shipped('GLP-NEVERLEFT1','Ann Never','1ZNEVERLEFT000001',old,{...lo,out:out(T-4*86400),packed:{at:T-4*86400}}),shipped('GLP-FRESHMARK1','Bob Fresh','1ZFRESHMARK000001',old,{...lo,out:out(T-86400)}),
  shipped('GLP-USPSBOX001','Cat Usps','9305520845500024215549',old,{...lo,out:out(T-4*86400)}),shipped('GLP-REALLYOUT1','Dee Out','1ZREALLYOUT000001',old,{out:out(T-4*86400),delivery:{state:'in_transit',first_scan_at:T-3*86400}})])await s.put('orders',o.id,o);
  await s.put('products',990001,{id:990001,name:'AICAR',preorder:true,active:true});await s.put('manual_shipments','SHIP-AICARWAIT1',manual('SHIP-AICARWAIT1','Shelly Wait','1ZAICARWAIT000001',D2,{items:[{id:990001,name:'AICAR',quantity:1}]}))});
 const r=await dc.sweep(),nd=r.not_dropped.map(x=>x.id);assert.ok(nd.includes('GLP-NEVERLEFT1'));for(const id of ['GLP-FRESHMARK1','GLP-USPSBOX001','GLP-REALLYOUT1'])assert.ok(!nd.includes(id),id);
 const o=await transaction(s=>s.get('orders','GLP-NEVERLEFT1'));assert.equal(o.out,undefined);assert.equal(o.packed,undefined);assert.ok(o.came_back);
 assert.ok(r.waiting.some(x=>x.id==='SHIP-AICARWAIT1')&&!nd.includes('SHIP-AICARWAIT1'),'a pre-order-only box sent by hand waits on stock');assert.equal((await dc.sweep()).not_dropped.filter(x=>x.id==='GLP-NEVERLEFT1').length,1)});
