'use strict';
// Packing dependability (Jonah, 6 Dec 2026: "update the packing area … dependability … so that we dont miss orders"):
// out-the-door scans, the 4 PM close-out, the success rate from customer emails, labels and slips printed with no page
// open, UPS problem questions, and label problems that fix themselves.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-pd-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'pd-owner-password',STORE_SESSION_SECRET:'packing-day-tests-session-secret-32xx',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
delete process.env.PACKING_TEXT_TO;
const {transaction}=require('../../netlify/functions/lib/store-db.cjs');
const pd=require('../../netlify/functions/lib/packing-day.cjs'),pq=require('../../netlify/functions/lib/packing-questions.cjs'),feed=require('../../netlify/functions/lib/print-feed.cjs');
const ld=require('../../netlify/functions/lib/label-deadline.cjs'),shippoMod=require('../../netlify/functions/lib/shippo.cjs'),push=require('../../netlify/functions/lib/web-push.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const pushed=[];push.sendAll=async m=>{pushed.push(m);return 1};
const T=Math.floor(Date.now()/1000);pd._from(T-30*86400);feed._from(T-30*86400);
const cust=n=>({name:n,email:n.toLowerCase().replace(/\W/g,'')+'@x.test',address:'1 Main St',city:'Ashley',state:'IL',zip:'62808'});
const shipped=(id,name,tr,x={})=>({id,is_test:false,brand:'glow',status:'shipped',created:T-7200,paid:T-7000,customer:cust(name),items:[{id:1,name:'GLP-2T · 15 mg',quantity:1}],
 tracking:tr,shipment:{tracking:tr,service:'UPS Ground',carrier:'ups',label_created_at:T-3600,label_url:'https://x.goshippo.com/'+id+'.pdf'},...x});

test('setup',async()=>{await transaction(async s=>{
 await s.put('products',1,{id:1,name:'GLP-2T · 15 mg',active:true,brand:'glow',stock:10,price:5000});
 for(const o of [
  shipped('GLP-OUT0000001','Carrie Woolever','1Z3G52C30304923771',{packed:{at:T-1800},voided_labels:[{tracking:'1Z3G52C30326946438',at:T-86400}],relabel:{at:T-86400,old:'1Z3G52C30326946438'}}),
  shipped('GLP-USPS000001','Donna Posey','9405550106151062640318',{shipment:{tracking:'9405550106151062640318',service:'USPS Priority',carrier:'usps',label_created_at:T-3600}}),
  shipped('GLP-SCAN000001','Eve Ross','1ZSCANNED000000001',{delivery:{first_scan_at:T-600,state:'in_transit'}}),
  shipped('GLP-OLD0000001','Old Box','1ZOLDBOX000000001',{shipment:{tracking:'1ZOLDBOX000000001',label_created_at:T-31*86400}}),
  shipped('GLP-CANC000001','Cancel Me','1ZCANCEL000000001',{status:'canceled'}),
  {id:'GLP-PAID000001',is_test:false,brand:'glow',status:'paid',paid:T-600,created:T-700,customer:cust('Kim Paid'),items:[{id:1,name:'X',quantity:1}]},
  shipped('GLP-REPL000001','Rita Rep','1ZRITA00000000001',{delivery:{first_scan_at:T-9000,state:'in_transit'},replacements:[{n:1,tracking:'1ZRITAR1000000001',created:T-1200,label_url:'https://x.goshippo.com/r.pdf'}]})])await s.put('orders',o.id,o)})});

test('out the door: UPS and USPS labels scan out; old, canceled, slip and unknown codes say what is wrong',async()=>{
 let r=await pd.scanOut('1Z3G52C30304923771','heather');assert.equal(r.ok,true);assert.equal(r.id,'GLP-OUT0000001');assert.match(r.say,/✅ Out · Carrie W\./);assert.equal(r.packed_now,false,'already marked packed');
 const o=await transaction(s=>s.get('orders','GLP-OUT0000001'));assert.equal(o.out.by,'heather');assert.equal(o.packed.at,T-1800,'an earlier packed mark is kept');assert.equal(o.relabel,undefined,'scanning the new label clears the relabel warning');
 r=await pd.scanOut('1Z3G52C30304923771','heather');assert.equal(r.ok,true);assert.equal(r.already,true);
 // USPS: the barcode is 420 + ZIP + the tracking number (with a GS1 separator).
 r=await pd.scanOut('42062808\u001d9405550106151062640318','heather');assert.equal(r.ok,true);assert.equal(r.id,'GLP-USPS000001');assert.equal(r.warn,'');assert.equal(r.packed_now,true);assert.match(r.say,/Packed & out · Donna P\./);
 {const u=await transaction(s=>s.get('orders','GLP-USPS000001'));assert.equal(u.packed.by,'heather','scanning out confirms it was packed');assert.equal(u.packed.fp,'1:1');assert.equal(u.packed.via,'out_scan')}
 r=await pd.scanOut('1Z3G52C30326946438','heather');assert.equal(r.ok,false);assert.equal(r.bad,'old_label');assert.match(r.say,/OLD LABEL.*946438.*923771/);
 r=await pd.scanOut('1ZCANCEL000000001');assert.equal(r.bad,'canceled');
 r=await pd.scanOut('https://glowglps.com/store-next/unbox/abcdef123456');assert.equal(r.bad,'slip');
 r=await pd.scanOut('GLP-PAID000001');assert.equal(r.bad,'no_label');
 r=await pd.scanOut('1ZNOTOURS00000000');assert.equal(r.bad,'unknown');
 r=await pd.scanOut('1ZRITAR1000000001');assert.equal(r.ok,true);assert.equal(r.id,'GLP-REPL000001-R1');
 await pd.undoOut('GLP-REPL000001-R1');assert.equal((await transaction(s=>s.get('orders','GLP-REPL000001'))).replacements[0].out,undefined)});

test('the day: boxes not out, before 4 PM and after; old boxes and scanned boxes are not listed',async()=>{
 await transaction(s=>s.put('orders','GLP-NOTP000001',shipped('GLP-NOTP000001','Nora Tp','1ZNOTP00000000001')));
 const x=await transaction(async s=>({orders:await s.list('orders'),manuals:await s.list('manual_shipments'),printLog:await s.list('print_log')}));
 const d=pd.day(x);const ids=d.not_out.map(r=>r.id);
 assert.deepEqual(ids.sort(),['GLP-NOTP000001','GLP-REPL000001-R1'],'Carrie and Donna were scanned; Eve UPS has; the old box predates scanning; the canceled order is not a box');
 assert.equal(d.out_today,2);assert.deepEqual(d.no_label.map(r=>r.id),['GLP-PAID000001']);
 assert.deepEqual(d.not_printed.map(r=>r.id),['GLP-NOTP000001'],'a box scanned out is not chased for printing');assert.deepEqual(d.not_packed.map(r=>r.id),['GLP-NOTP000001']);
 await transaction(s=>s.remove('orders','GLP-NOTP000001'))});

test('4 PM close-out: once per weekday, a phone alert either way',async()=>{
 const tue1630=Math.floor(Date.parse('2026-12-08T21:30:00Z')/1000),tue1500=Math.floor(Date.parse('2026-12-08T20:00:00Z')/1000),sun=Math.floor(Date.parse('2026-12-06T21:30:00Z')/1000);
 assert.equal((await pd.closeout({at:tue1500})).status,'waiting');assert.equal((await pd.closeout({at:sun})).status,'waiting');
 pushed.length=0;const r=await pd.closeout({at:tue1630});assert.equal(r.status,'sent');assert.equal(r.clear,false);assert.equal(pushed.length,1);assert.match(pushed[0].title,/^⛔ 4 PM/);
 assert.equal((await pd.closeout({at:tue1630+600})).status,'done','only once a day')});

test('success rate: problem emails and replacement boxes count against the last 30 days',async()=>{
 const orders=[];for(let i=0;i<40;i++)orders.push(shipped('GLP-SR'+String(i).padStart(8,'0'),'Buyer '+i,'1ZSR'+i,{shipment:{tracking:'1ZSR'+i,label_created_at:T-5*86400}}));
 orders[3].replacements=[{n:1,note:'GHK-Cu cracked',created:T-2*86400}];
 const inbox=[{at:T-86400,question:'My KPV was missing from the box',orders:['GLP-SR00000007']},{at:T-86400,question:'Where is my package?',orders:['GLP-SR00000008']},
  {at:T-86400,question:'The vial came broken',orders:['GLP-SR00000003']},{at:T-86400,question:'thank you!',orders:['GLP-SR00000009']}];
 const r=pd.successRate({orders,inbox});assert.equal(r.boxes,40);assert.equal(r.problems,2);assert.equal(r.rate,95);
 assert.deepEqual(r.list.map(x=>x.id).sort(),['GLP-SR00000003','GLP-SR00000007'])});

test('print feed: a new store label goes to the Mac helper with its packing slip, once; Packing Check sees the helper has it',async()=>{
 feed._setFetch(async u=>({ok:true,arrayBuffer:async()=>Buffer.from('%PDF-1.4 label '+u)}));
 await transaction(async s=>{await s.put('orders','GLP-FEED000001',shipped('GLP-FEED000001','Fiona Feed','1ZFEED0000000001',{shipment:{tracking:'1ZFEED0000000001',service:'UPS Ground',carrier:'ups',label_created_at:T-120,label_url:'https://x.goshippo.com/feed.pdf'}}));
  await s.put('orders','GLP-FRSH000001',shipped('GLP-FRSH000001','Too Fresh','1ZFRSH0000000001',{shipment:{tracking:'1ZFRSH0000000001',label_created_at:T-10,label_url:'https://x.goshippo.com/fresh.pdf'}}));
  await s.put('print_log','GLP-USPS000001',{id:'GLP-USPS000001',label:{at:T},updated:T});await s.put('print_log','GLP-OUT0000001',{id:'GLP-OUT0000001',label:{at:T},updated:T});
  await s.put('print_log','GLP-SCAN000001',{id:'GLP-SCAN000001',label:{at:T},updated:T});await s.put('print_log','GLP-REPL000001',{id:'GLP-REPL000001',label:{at:T},updated:T})});
 const j=await feed.jobs(5);assert.deepEqual(j.map(x=>x.id),['GLP-FEED000001'],'a label under a minute old waits; printed ones are skipped');
 assert.equal(j[0].slip.name,'glow-slip-GLP-FEED000001.html');assert.match(j[0].slip.html,/^<!doctype html>/);assert.match(j[0].slip.html,/Fiona/);assert.match(j[0].slip.html,/GLP-2T/);
 assert.ok((await transaction(s=>s.get('print_log','GLP-FEED000001'))).feed.at>=T,'Packing Check waits while the helper has it');
 assert.equal((await feed.jobs(5)).length,0,'not sent twice');
 await feed.done('GLP-FEED000001',true,'request id is YXWL_CTP800BD-1700',true);
 const pl=await transaction(s=>s.get('print_log','GLP-FEED000001'));assert.equal(pl.label.via,'printer');assert.equal(pl.slip.via,'printer');assert.equal(pl.feed,undefined);
 // An order whose label was voided before the helper took it is dropped.
 await transaction(async s=>{const o=await s.get('orders','GLP-FRSH000001');o.shipment.label_created_at=T-120;await s.put('orders',o.id,o)});
 await transaction(async s=>{await s.put('print_feed','GLP-FRSH000001',{id:'GLP-FRSH000001',kind:'order',order_id:'GLP-FRSH000001',label_url:'https://x.goshippo.com/fresh.pdf',created:T,status:'waiting',tries:0});const o=await s.get('orders','GLP-FRSH000001');o.status='paid';await s.put('orders',o.id,o)});
 assert.equal((await feed.jobs(5)).length,0);assert.equal((await transaction(s=>s.get('print_feed','GLP-FRSH000001'))).status,'gave_up')});

test('the server-made slip is Packing Check’s own slip, in Eastern time',()=>{
 const sr=require('../../netlify/functions/lib/slip-render.cjs');
 const o=shipped('GLP-SLIP000001','Ann Lee','1ZSLIP',{created:Math.floor(Date.parse('2026-12-07T03:30:00Z')/1000),gift:{to_name:'Bea Lee',from_name:'Ann',message:'Merry!',occasion:'christmas'}});
 const h=sr.render(o,{products:[{id:1,name:'GLP-2T · 15 mg'}]});assert.match(h,/Merry Christmas/);assert.match(h,/BEA/);assert.match(h,/Dec 6, 2026/,'10:30 PM Eastern on Dec 6 stays Dec 6');assert.match(h,/<svg/)});

test('a print-feed slip (order as stored, no unbox_key) still carries the mystery gift ticket for that order',()=>{
 const sr=require('../../netlify/functions/lib/slip-render.cjs'),ub=require('../../netlify/functions/lib/unbox.cjs');
 const o=shipped('GLP-ABCDEF0123','Cara Pike','1ZGIFT');delete o.unbox_key;delete o.gift;
 const h=sr.render(o,{products:[{id:1,name:'GLP-2T · 15 mg'}]});assert.match(h,/OPEN YOUR MYSTERY GIFT/);assert.ok(ub.key(o),'the order has its own code');assert.equal(o.unbox_key,undefined,'the stored order is not changed')});

test('UPS problems become a question; several emails about one order are one question',()=>{
 const o=shipped('GLP-UPSP000001','Pat Prob','1ZPROB',{delivery:{state:'exception',status_text:'The address is incorrect. UPS is attempting to update it.',last_at:T-3600,first_scan_at:T-86400}});
 const ok=shipped('GLP-UPSO000001','Okay Box','1ZOKAY',{delivery:{state:'in_transit',status_text:'Departed from facility',first_scan_at:T-86400}});
 const att=shipped('GLP-UPSA000001','Att Empt','1ZATT',{track:{state:'in_transit',sub:'delivery_attempted',details:'Delivery attempted',last_at:T-600}});
 const inbox=[{id:'a',at:T-3600,question:'my vial was broken',orders:['GLP-UPSO000001'],needs_jonah:true},{id:'b',at:T-1800,question:'still broken, please help',orders:['GLP-UPSO000001'],needs_jonah:true}];
 const qs=pq.wanted([o,ok,att],null,[],inbox);
 const ups=qs.filter(q=>q.kind==='ups_problem');assert.deepEqual(ups.map(q=>q.order_id).sort(),['GLP-UPSA000001','GLP-UPSP000001']);assert.match(ups.find(q=>q.order_id==='GLP-UPSP000001').body,/address is incorrect/);
 const me=qs.filter(q=>q.kind==='missing_email');assert.equal(me.length,1);assert.match(me[0].body,/Emailed 2 times/)});

test('Buy new label falls back to a cheaper service instead of stopping at the price check',async()=>{
 const calls=[];Object.assign(shippoMod,{buy:async(id,{servicelevel,auto})=>{calls.push(servicelevel+(auto?':auto':''));
   if(servicelevel==='ups_second_day_air')return{status:'price_check',cents:1927};
   await transaction(async s=>{const o=await s.get('orders',id);Object.assign(o,{status:'shipped',tracking:'1ZNEWLABEL',shipment:{tracking:'1ZNEWLABEL',label_created_at:T}});await s.put('orders',o.id,o)});return{status:'synced'}},retry:async()=>({status:'failed'})});
 await transaction(async s=>{await s.put('orders','GLP-VOID000001',{id:'GLP-VOID000001',is_test:false,brand:'glow',status:'paid',paid:T-86400,created:T-86500,customer:cust('Vee Oid'),items:[{id:1,name:'X',quantity:1}],label_refund:{status:'PENDING',transaction:'t1'},shippo_transaction_id:'t1'});
  await s.put('packing_questions','voided:GLP-VOID000001:2',{id:'voided:GLP-VOID000001:2',kind:'voided',order_id:'GLP-VOID000001',status:'open',options:[{key:'buynew',label:'Buy new label'},{key:'hold',label:'Hold it'}]})});
 const r=await pq.answer('voided:GLP-VOID000001:2','buynew','owner');assert.match(r.said,/UPS Ground label bought/);assert.deepEqual(calls,['ups_second_day_air','ups_ground'],'a staff click, not the automatic buyer');
 void ld});

// Ashlyn Boudria / Carrie Woolever (7 Dec 2026): packed, labelled just before out-scanning began, UPS only had the label —
// and they were on no list. A box the carrier was asked about and only knows the label a day later is "not out".
test('a box labelled before scanning began still shows as not out once the carrier only has the label',()=>{
 const from=pd.OUT_FROM;pd._from(T-86400);
 try{
  const old=T-3*86400;
  const orders=[shipped('GLP-ASHLYN0001','Ashlyn Boudria','1ZASHLYN000000001',{packed:{at:T-2*86400},shipment:{tracking:'1ZASHLYN000000001',label_created_at:old},track:{state:'pre_transit',checked_at:T-600}}),
   shipped('GLP-UNCHECKED1','Never Asked','1ZUNCHECK00000001',{shipment:{tracking:'1ZUNCHECK00000001',label_created_at:old}}),
   shipped('GLP-GONE000001','Went Out','1ZGONE00000000001',{shipment:{tracking:'1ZGONE00000000001',label_created_at:old},track:{state:'in_transit',first_scan_at:old+3600}})];
  const ids=pd.day({orders,manuals:[],printLog:[]}).not_out.map(r=>r.id);
  assert.deepEqual(ids,['GLP-ASHLYN0001'],'only the box UPS has never scanned; one never checked and one already moving stay off');
 }finally{pd._from(from)}});

test('boxes to pack: one count for Packing and the admin app (7 Dec 2026: admin said 1, Packing said 22)',()=>{
 const pd=require('../../netlify/functions/lib/packing-day.cjs');const t=Math.floor(Date.parse('2026-12-07T21:00:00Z')/1000);
 const o=(id,status,x={})=>({id,is_test:false,status,customer:{name:'A B'},items:[{id:1,name:'KPV',quantity:1}],...x});
 const lab=(at,x={})=>({shipment:{label_url:'u',label_created_at:at},...x});
 const orders=[o('P1','paid'),o('P2','paid',{hold:{lines:[{id:1,quantity:1}]}}),o('S1','shipped',lab(t-3600)),o('S2','shipped',lab(t-3600,{packed:{at:t}})),
  o('S3','shipped',lab(t-3600,{track:{state:'in_transit'}})),o('S4','shipped',lab(t-8*86400)),o('S5','shipped',lab(t-3600,{out:{at:t}})),o('T','paid',{is_test:true}),
  o('R','shipped',{...lab(t-9*86400,{delivery:{delivered:true}}),replacements:[{n:1,created:t-3600,label_url:'x'},{n:2,created:t-3600,packed:{at:t}}]})];
 const manuals=[{id:'SHIP-1',created:t-3600,tracking:'1Z1'},{id:'SHIP-2',created:t-3600,tracking:'1Z2',packed:{at:t}},{id:'SHIP-3',created:t-9*86400,tracking:'1Z3',packed:{at:t}}];
 const l=pd.toPack(orders,manuals,t);assert.deepEqual(l.map(b=>b.id).sort(),['P1','R-R1','S1','SHIP-1']);assert.equal(l.filter(b=>b.kind==='order'&&!b.label).length,1)});

test('out the door: the packing slip QR scans the box out and marks it packed (7 Dec 2026)',async()=>{
 const ub=require('../../netlify/functions/lib/unbox.cjs'),T=Math.floor(Date.now()/1000);
 const mk=(id,x={})=>({id,is_test:false,brand:'glow',status:'shipped',created:T-7200,paid:T-7000,customer:{name:'Sally Slip',city:'Canton',state:'GA'},items:[{id:7,name:'KPV · 10 mg',quantity:2}],shipment:{tracking:'1ZSLIP0000000001',label_url:'https://x/l.pdf',label_created_at:T-3600},...x});
 await transaction(async s=>{await s.put('orders','GLP-ABCDEF0123',mk('GLP-ABCDEF0123'));await s.put('orders','GLP-ABCDEF0124',mk('GLP-ABCDEF0124',{status:'paid',shipment:null}));await s.put('orders','GLP-ABCDEF0125',mk('GLP-ABCDEF0125',{status:'canceled'}))});
 const url=id=>'https://glowglps.com/store-next/unbox/'+ub.key({id,brand:'glow'});
 let r=await pd.scanOut(url('GLP-ABCDEF0123'),'jonah');assert.equal(r.ok,true);assert.equal(r.id,'GLP-ABCDEF0123');assert.match(r.say,/Packed & out · Sally S\./);
 const o=await transaction(s=>s.get('orders','GLP-ABCDEF0123'));assert.equal(o.out.via,'slip');assert.equal(o.packed.fp,'7:2');
 r=await pd.scanOut(url('GLP-ABCDEF0123'),'jonah');assert.equal(r.already,true);
 r=await pd.scanOut(url('GLP-ABCDEF0124'));assert.equal(r.bad,'no_label');
 r=await pd.scanOut(url('GLP-ABCDEF0125'));assert.equal(r.bad,'canceled');
 r=await pd.scanOut('https://glowglps.com/store-next/unbox/GLP-ABCDEF0123.AAAAAAAAAAAA');assert.equal(r.bad,'slip','a forged slip code is refused');
 const l=pd.toPack([o],[],T);assert.equal(l.length,0,'packed and out: off the to-pack count');
 await pd.undoOut('GLP-ABCDEF0123');const u=await transaction(s=>s.get('orders','GLP-ABCDEF0123'));assert.equal(u.out,undefined);assert.equal(u.packed,undefined,'undo also takes back the packed mark the scan made')});

test('two orders packed in one box on one label are one box, not two (Tammy Whitehead, 18 Dec 2026)',()=>{
 const main=shipped('GLP-85B87B6634','Tammy Whitehead','1Z3G52C30200971045',{box_orders:['GLP-58A7DB7C8E']});
 const kid=shipped('GLP-58A7DB7C8E','Tammy Whitehead','1Z3G52C30200971045',{box_into:'GLP-85B87B6634'});
 const own=shipped('GLP-OWNLABEL001','Tammy Whitehead','1Z3G52C30200739062',{box_into:'GLP-85B87B6634'});
 const ids=pd.boxes([main,kid,own],[]).map(b=>b.id);
 assert.deepEqual(ids,['GLP-85B87B6634','GLP-OWNLABEL001'],'the order riding on the main label is not a second box; one with its own label still is');
});
