'use strict';
// Packing fixes itself or asks (Jonah, 4 Dec 2026: "the problems need to be able to fix themselves or ask questions to fix the problem").
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-pq-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'pq-owner-password',STORE_SESSION_SECRET:'packing-questions-tests-session-secret-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
delete process.env.PACKING_TEXT_TO;
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),ld=require('../../netlify/functions/lib/label-deadline.cjs'),pq=require('../../netlify/functions/lib/packing-questions.cjs');
const shippoMod=require('../../netlify/functions/lib/shippo.cjs'),push=require('../../netlify/functions/lib/web-push.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const pushed=[];push.sendAll=async m=>{pushed.push(m);return 1};
const T=Math.floor(Date.now()/1000);
const order=(id,extra={})=>({id,is_test:false,brand:'glow',status:'paid',paid:T-3600,created:T-3700,customer:{name:'Kritzia Liz '+id.slice(-2),email:id.toLowerCase()+'@x.test',address:'1 Calle Sol',city:'Ponce',state:'TX',zip:'75001'},items:[{id:1,quantity:1,name:'X'}],...extra});
const REFUSE='No ups second day air rate for this address. Shippo: Hard: Invalid Shipment Contents Value.';
// Fake Shippo: GLP-PR0000001 is refused by both UPS services and bought by USPS; GLP-NONE000001 is refused by everyone.
const calls=[];
const mark=async(id,svc)=>transaction(async s=>{const o=await s.get('orders',id);Object.assign(o,{status:'shipped',tracking:'1Z'+id.slice(-4),shipment:{tracking:'1Z',service:svc,label_created_at:T},shippo_needs_review:false,shippo_message:'',shippo_status:'synced'});await s.put('orders',id,o)});
const review=async(id,msg)=>{await transaction(async s=>{const o=await s.get('orders',id);Object.assign(o,{shippo_needs_review:true,shippo_status:'needs_review',shippo_message:msg});await s.put('orders',id,o)});return{status:'needs_review',message:msg}};
const fake={buy:async(id,{servicelevel,override})=>{calls.push(id+':'+servicelevel+(override?':override':''));
  if(id==='GLP-PR00000001'&&/^ups_/.test(servicelevel))return review(id,REFUSE.replace('ups second day air',servicelevel.replace(/_/g,' ')));
  if(id==='GLP-NONE000001')return review(id,'Shippo could not buy the label: Address not found');
  if(id==='GLP-BIG0000001'&&!override)return{status:'price_check',cents:servicelevel==='usps_priority'?2150:2300,service:servicelevel,limit_cents:1599};
  await mark(id,servicelevel);return{status:'synced'}},
 retry:async(id,o)=>{await transaction(async s=>{const x=await s.get('orders',id);x.shippo_needs_review=false;x.shippo_message='';await s.put('orders',id,x)});return fake.buy(id,o)}};
Object.assign(shippoMod,{buy:fake.buy,retry:fake.retry});

test('setup',async()=>{await transaction(async s=>{for(const o of [order('GLP-PR00000001'),order('GLP-NONE000001'),order('GLP-BIG0000001'),
  order('GLP-LOST000001',{status:'shipped',tracking:'1ZLOST',shipment:{tracking:'1ZLOST',label_created_at:T-4*86400},packed:{at:T-4*86400}}),
  order('GLP-UNPK000001',{status:'shipped',tracking:'1ZUNPK',shipment:{tracking:'1ZUNPK',label_created_at:T-4*86400}}),
  order('GLP-SCAN000001',{status:'shipped',tracking:'1ZSCAN',shipment:{tracking:'1ZSCAN',label_created_at:T-4*86400},delivery:{first_scan_at:T-3*86400}}),
  order('GLP-NEW0000001',{status:'shipped',tracking:'1ZNEW',shipment:{tracking:'1ZNEW',label_created_at:T-3600}})])await s.put('orders',o.id,o)})});

test('a carrier that will not take the box: it tries the next one by itself and says what it did',async()=>{
 const r=await ld.run({force:true,shippo:fake});assert.equal(r.status,'ok');
 assert.deepEqual(calls.filter(c=>c.startsWith('GLP-PR')),['GLP-PR00000001:ups_second_day_air','GLP-PR00000001:ups_ground','GLP-PR00000001:usps_priority']);
 assert.equal((await transaction(s=>s.get('orders','GLP-PR00000001'))).status,'shipped');
 const st=await ld.state();assert.match(st.fixes.find(f=>f.id==='GLP-PR00000001').text,/UPS 2nd Day Air and UPS Ground would not take it, so it bought USPS Priority/);
 assert.ok(st.gaveup['GLP-NONE000001'],'every carrier refused: it stops trying and asks');
 const n=calls.filter(c=>c.startsWith('GLP-NONE')).length;await ld.run({force:true,shippo:fake});assert.equal(calls.filter(c=>c.startsWith('GLP-NONE')).length,n,'not tried again until answered')});

test('what it could not fix becomes one question each, announced once',async()=>{
 const r=await pq.scan();const v=await pq.view(),kinds=v.questions.map(q=>q.kind+':'+q.order_id).sort();
 assert.deepEqual(kinds,['never_scanned:GLP-LOST000001','no_carrier:GLP-NONE000001','over20:GLP-BIG0000001']);
 assert.match(v.questions.find(q=>q.kind==='over20').body,/\$21\.50/);
 const qp=()=>pushed.filter(m=>m.tag==='packing-q');assert.equal(qp().length,1);assert.match(qp()[0].title,/Packing needs you \(2\)/,"the never-scanned one waits quietly");
 await pq.scan();assert.equal(qp().length,1,'not announced twice');
 assert.ok(v.fixed.some(f=>f.id==='GLP-PR00000001'),'the fix shows under "Fixed by itself"')});

test('answers: Buy it buys over $20; Hold adds DO NOT SHIP; Already dropped off snoozes',async()=>{
 const by=k=>pq.view().then(v=>v.questions.find(q=>q.kind===k));
 let r=await pq.answer((await by('over20')).id,'buy','owner');assert.match(r.said,/Bought USPS Priority \$21\.50/);assert.ok(calls.includes('GLP-BIG0000001:usps_priority:override'));
 r=await pq.answer((await by('no_carrier')).id,'hold','owner');assert.match(r.said,/Held/);
 const o=await transaction(s=>s.get('orders','GLP-NONE000001'));assert.equal(ld.doNotShip(o),true);
 r=await pq.answer((await by('never_scanned')).id,'dropped','owner');assert.match(r.said,/3 days/);
 await pq.scan();assert.equal((await pq.view()).questions.length,0,'all answered; none come back while snoozed');
 await assert.rejects(pq.answer('nope','buy','owner'),/already gone/)});

test('Shippo billing: one question for all of them, not one per order',()=>{const today=ld._et().date;
 const orders=['A','B'].map(x=>order('GLP-BILL00000'+x));const w=pq.wanted(orders,{date:today,failed:{'GLP-BILL00000A':'Shippo could not buy the label: billing issue','GLP-BILL00000B':'Your request has failed due to a billing issue'}});
 assert.equal(w.length,1);assert.equal(w[0].kind,'billing');assert.match(w[0].body,/2 labels waiting/)});

test('a stale "needs a look" from a carrier refusal is no longer stopped: the run tries another carrier',()=>{
 const {todo,stopped}=ld.sort([order('GLP-OLD0000001',{shippo_needs_review:true,shippo_status:'needs_review',shippo_message:REFUSE})]);assert.equal(todo.length,1);assert.equal(stopped.length,0);
 const s2=ld.sort([order('GLP-OLD0000002',{shippo_needs_review:true,shippo_status:'needs_review',shippo_message:'A label purchase may have reached Shippo. Nothing more is bought until it is checked.'})]);assert.equal(s2.stopped.length,1,'a maybe-bought label still waits for a person')});

test('never scanned follows the red box: not a box already resent by hand, not a packed USPS box, not a box still waiting to be packed; a voided label is asked about',()=>{
 const old=T-5*86400,sh=(x={})=>({status:'shipped',tracking:'1Z',shipment:{tracking:'1Z',label_created_at:old,...x}});
 const orders=[order('GLP-RESENT00001',sh()),order('GLP-USPSPK00001',{...sh({carrier:'usps'}),packed:{at:old}}),order('GLP-UPSLOST0001',{...sh(),packed:{at:old}}),order('GLP-NOTPACKED01',sh()),order('GLP-VOIDED00001',{label_refund:{status:'QUEUED'},label_gen:2,shippo_transaction_id:'tx_old'})];
 const w=pq.wanted(orders,null,[{id:'SHIP-1',order_id:'GLP-RESENT00001',status:'label',tracking:'1ZNEW',created:old+3600}]);
 assert.deepEqual(w.map(q=>q.kind+':'+q.order_id).sort(),['never_scanned:GLP-UPSLOST0001','voided:GLP-VOIDED00001'])});

// Missing items from email reach Packing (Jonah, 5 Dec 2026: "make sure the missing item and stuff like that gets sent over to
// the packing area … we are having too many messups").
test('a missing-item email the helper could not fix becomes a Packing card; a replacement made since closes it',()=>{
 const o=order('GLP-MISS000001',{status:'shipped',customer:{name:'Esperanza Gutierrez',city:'Dallas',state:'TX'}});
 const refused={id:'m1',at:T-3600,name:'Esperanza Gutierrez',question:'My KLOW was missing from the box',orders:['GLP-MISS000001'],actions:[{tool:'ship_replacement',ok:false,order_id:'GLP-MISS000001',said:'Order GLP-MISS000001 already has a replacement box (x).'}]};
 const flagged={id:'m2',at:T-7200,name:'Denise Byrd',question:'The GHK vial came cracked',needs_jonah:true,reason:'Broken vial',orders:['GLP-MISS000001'],actions:[]};
 const done={id:'m3',at:T-1800,name:'Juli',question:'oxytocin missing',actions:[{tool:'ship_replacement',ok:true,order_id:'GLP-MISS000001'}]};
 const chat={id:'m4',at:T-1800,name:'Pat',question:'When does my order ship?',needs_jonah:true,reason:'Asked about a refund',orders:[],actions:[]};
 const old={...refused,id:'m5',at:T-15*86400};
 let q=pq.wanted([o],null,[],[refused,flagged,done,chat,old]).filter(x=>x.kind==='missing_email');
 // Two emails about the same order are one card (6 Dec 2026): the newest, with the count.
 assert.deepEqual(q.map(x=>x.key),['missing_email:m1']);
 assert.match(q[0].body,/^Emailed 2 times\. Newest: “My KLOW was missing/);assert.match(q[0].body,/Not sent by itself/);
 assert.match(pq.wanted([o],null,[],[flagged]).find(x=>x.kind==='missing_email').body,/Left for you/);
 assert.deepEqual(q[0].options.map(x=>x.key),['sent','notneeded']);
 const covered={...o,replacements:[{n:1,created:T-600}]};
 assert.equal(pq.wanted([covered],null,[],[refused,flagged]).filter(x=>x.kind==='missing_email').length,0,'a replacement made after the email covers it');
 assert.equal(pq.wanted([o],null,[{order_id:'GLP-MISS000001',status:'open',created:T-60}],[refused]).filter(x=>x.kind==='missing_email').length,0,'a box sent by hand covers it')});

// 7 Dec 2026: Esperanza wrote about GLP – F987805483 from the email on Briana's order; the card showed Briana. And a card stays
// until it is answered (14 days), not 4.
test('the missing-item card uses the order written in the email, and stays past 4 days until answered',()=>{
 const briana=order('GLP-BRIANA0001',{status:'canceled',customer:{name:'Briana Walls',city:'Virginia Beach',state:'VA'}});
 const esp=order('GLP-F987805483',{status:'shipped',customer:{name:'Esperanza Gutierrez',city:'Dallas',state:'TX'}});
 const mail={id:'e1',at:T-5*86400,name:'Briana Walls',question:'On this order; GLP – F987805483 I have one vial missing, one KLOW',needs_jonah:true,reason:'missing KLOW',orders:['GLP-BRIANA0001'],actions:[]};
 const q=pq.wanted([briana,esp],null,[],[mail]).filter(x=>x.kind==='missing_email');
 assert.equal(q.length,1,'5 days old and never answered: still on Packing');assert.equal(q[0].order_id,'GLP-F987805483');assert.match(q[0].title,/Dallas/);
 const typo={...mail,id:'e2',question:'order GLP-0000000000 is missing a vial'};
 assert.equal(pq.wanted([briana,esp],null,[],[typo]).find(x=>x.kind==='missing_email').order_id,'GLP-BRIANA0001','a number that is not a real order falls back');
 assert.equal(pq.wanted([briana,esp],null,[],[{...mail,at:T-15*86400}]).filter(x=>x.kind==='missing_email').length,0,'after 14 days it drops off')});

test('the missing-item card is announced and answered',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-MISS000002',order('GLP-MISS000002',{status:'shipped',shipment:{tracking:'1ZMISS',label_created_at:T-3600},delivery:{first_scan_at:T-3000}}));
  await s.put('inbox_replies','r-miss',{id:'r-miss',at:T-600,name:'Esperanza Gutierrez',question:'KLOW missing from my box',orders:['GLP-MISS000002'],actions:[{tool:'ship_replacement',ok:false,order_id:'GLP-MISS000002',said:'Too many replacements lately.'}]})});
 const before=pushed.length;await pq.scan();
 assert.ok(pushed.slice(before).some(p=>/Esperanza G\./.test(p.body)),'announced once');
 const v=await pq.view(),q=v.questions.find(x=>x.kind==='missing_email'&&x.order_id==='GLP-MISS000002');assert.ok(q);
 const r=await pq.answer(q.id,'sent','owner');assert.match(r.said,/sent/);await pq.scan();
 assert.ok(!(await pq.view()).questions.some(x=>x.id===q.id),'answered: gone from the list')});
