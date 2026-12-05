'use strict';
// Replacement boxes tell the customer once UPS has them (Jonah, 5 Dec 2026: "send out email to those that have, as well as
// making sure they get notifications for this too").
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-rn-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'rn-owner-password',STORE_SESSION_SECRET:'replacement-notify-tests-session-secret-32',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),rn=require('../../netlify/functions/lib/replacement-notify.cjs'),em=require('../../netlify/functions/lib/store-email.cjs'),wp=require('../../netlify/functions/lib/web-push.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const T=Math.floor(Date.now()/1000);
const mails=[],pushes=[],asked=[];
em.queueManualTracking=async(s,m)=>{mails.push(m);return 'manual-tracking-'+m.id};em.safeDispatch=async()=>({});
wp.sendTo=async(col,pick,m)=>{const subs=[{customer_id:'cust-1',orders:true},{customer_id:'cust-1',orders:false},{customer_id:'cust-2',orders:true}].filter(pick);pushes.push({col,m,n:subs.length});return{sent:subs.length,tried:subs.length}};
const UPS={'1ZSCANNED':{state:'in_transit',first_scan_at:T-3600},'1ZWAITING':{state:'pre_transit',first_scan_at:null}};
rn._setTrack(async(c,n)=>{asked.push(n);return{...UPS[n],tracking:n,carrier:c,checked_at:T}});
const order=(id,reps,extra={})=>({id,is_test:false,brand:'glow',status:'shipped',customer_id:'cust-1',customer:{name:'Esperanza Gutierrez',email:'esperanza@x.test',address:'1 Main',city:'Dallas',state:'TX',zip:'75001'},items:[],replacements:reps,...extra});

test('setup',()=>transaction(async s=>{
 await s.put('orders','GLP-AAAA000001',order('GLP-AAAA000001',[{n:1,created:T-86400,tracking:'1ZSCANNED',note:'1 KLOW 80 mg (missing from box)',service:'UPS 2nd Day Air'}]));
 await s.put('orders','GLP-BBBB000001',order('GLP-BBBB000001',[{n:1,created:T-86400,tracking:'1ZWAITING',note:'1 GHK-Cu 50 mg (vial arrived broken)',items:[{name:'GHK-Cu · 50 mg',quantity:1}]}],{customer_id:'cust-2'}));
 await s.put('orders','GLP-CCCC000001',order('GLP-CCCC000001',[{n:1,created:T-20*86400,tracking:'1ZSCANNED',note:'old'}]));
 await s.put('orders','GLP-TEST000001',order('GLP-TEST000001',[{n:1,created:T-3600,tracking:'1ZSCANNED',note:'test'}],{is_test:true}))}));

test('a box UPS has scanned: one tracking email and one app alert; a box still here: nothing yet',async()=>{
 const done=await rn.tick();assert.deepEqual(done.map(d=>d.order),['GLP-AAAA000001']);
 assert.equal(mails.length,1);const m=mails[0];assert.equal(m.id,'REP-AAAA000001-R1','same email id the chat uses, so never twice');
 assert.equal(m.reason,'missing');assert.equal(m.tracking,'1ZSCANNED');assert.deepEqual(m.items,[{name:'KLOW 80 mg',quantity:1}]);assert.equal(m.to.email,'esperanza@x.test');
 assert.equal(pushes.length,1);assert.equal(pushes[0].col,'cust_push_subs');assert.equal(pushes[0].n,1,'only her phones with order alerts on');assert.match(pushes[0].m.title,/replacement is on its way/);
 const a=await transaction(s=>s.get('orders','GLP-AAAA000001'));assert.ok(a.replacements[0].notified.at);assert.equal(a.replacements[0].notified.push,1);
 const b=await transaction(s=>s.get('orders','GLP-BBBB000001'));assert.equal(b.replacements[0].notified,undefined);assert.equal(b.replacements[0].track.state,'pre_transit');
 assert.ok(!asked.includes('1ZSCANNED')||asked.filter(x=>x==='1ZSCANNED').length===1);assert.ok(!mails.some(x=>/CCCC|TEST/.test(x.id)),'too old and test orders are skipped')});

test('never twice, and UPS is not asked again within 30 minutes',async()=>{const n=asked.length;
 assert.deepEqual(await rn.tick(),[]);assert.equal(mails.length,1);assert.equal(asked.length,n,'the waiting box is not re-asked yet');
 UPS['1ZWAITING']={state:'in_transit',first_scan_at:T};await transaction(async s=>{const o=await s.get('orders','GLP-BBBB000001');o.replacements[0].track_tried_at=T-3600;await s.put('orders',o.id,o)});
 const done=await rn.tick();assert.deepEqual(done.map(d=>d.order),['GLP-BBBB000001']);assert.equal(mails[1].reason,'damaged');assert.deepEqual(mails[1].items,[{name:'GHK-Cu · 50 mg',quantity:1}])});

test('reasons and items read from the note',()=>{
 assert.equal(rn.reasonOf({note:'Wolverine Nasal Spray x2 (was waiting on it)'}),'waiting');assert.deepEqual(rn.itemsOf({note:'Wolverine Nasal Spray x2 (was waiting on it)'}),[{name:'Wolverine Nasal Spray',quantity:2}]);
 assert.equal(rn.reasonOf({note:'Replacement box (Jonah, 3 Dec)'}),'');assert.deepEqual(rn.itemsOf({note:'Replacement box (Jonah, 3 Dec)'}),[]);
 assert.equal(rn.reasonOf({note:'Glow Eyes Luxe with KPV 10 mL (missing) + Oxytocin'}),'missing')});
