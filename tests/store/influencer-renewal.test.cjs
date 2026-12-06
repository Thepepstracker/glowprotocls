'use strict';
// Glow Influencers re-application (Jonah, 6 Dec 2026): the current affiliates fill out a new form by email; they keep
// working until the deadline, then their shop link pauses; approval starts the 30-day preview month.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inf-renew-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-renew-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const I=require('../../netlify/functions/lib/influencers.cjs'),R=require('../../netlify/functions/lib/influencer-renewal.cjs'),P=require('../../netlify/functions/lib/affiliate-payouts.cjs');
const mails=[];const oldFetch=global.fetch;global.fetch=async(url,opts)=>{if(String(url).includes('resend.com')){mails.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'m'+mails.length})}}throw new Error('unexpected fetch '+url)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const H={'x-store-request':'1',host:'127.0.0.1:8787'},call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const T=Math.floor(Date.now()/1000),D=86400;I._start(T+D); // everyone below joined before the program
const AFF=[{id:'1',name:'Amy Old',email:'amy@example.test',status:'approved',approved_at:T-200*D,instagram:'@amy'},{id:'2',name:'Bo Old',email:'bo@example.test',status:'approved',approved_at:T-90*D},{id:'3',name:'Cy Blocked',email:'cy@example.test',status:'blocked',approved_at:T-90*D}];
const good={experience:'pro',goals:['income','audience'],hours:'5-10',instagram:'@amy',main:'instagram',audience_size:'1k-10k',agree:true};
let owner;
test('setup',async()=>{await transaction(async s=>{await require('../../tools/store/seed-data.cjs').seed(s);await s.put('integrations','goaffpro_partners',{id:'goaffpro_partners',at:T+3600,affiliates:AFF,orders:[],traffic:{},errors:{}});
 await s.put('affiliates','amy-old',{slug:'amy-old',name:'Amy Old',goaffpro_id:'1',active:1,brand:'glow'});await s.put('affiliates','bo-old',{slug:'bo-old',name:'Bo Old',goaffpro_id:'2',active:1,brand:'glow'})});
 owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}))});

test('owner previews, then sends to the current approved affiliates only, once each',async()=>{
 const v=(await call('/admin/partners/influencers/renewals',null,owner)).body;assert.equal(v.audience,2);assert.equal(v.not_invited.length,2);assert.match(v.preview.subject,/Glow Influencers/);assert.match(v.preview.text,/3 minutes/);assert.ok(!/small|little|family business/i.test(v.preview.text));
 await assert.rejects(call('/admin/partners/influencers/renewals/send',{confirm:'nope'},owner),e=>e.status===400);
 const r=(await call('/admin/partners/influencers/renewals/send',{confirm:'SEND',days:14},owner)).body;assert.equal(r.invited,2);assert.equal(r.emailed,2);
 const m=mails.filter(x=>/your new application/.test(x.subject));assert.equal(m.length,2);assert.deepEqual(m.map(x=>x.to[0]).sort(),['amy@example.test','bo@example.test']);assert.match(m[0].text,/\/influencers#renew=\d+\.[A-Za-z0-9_-]{32}/);
 const again=(await call('/admin/partners/influencers/renewals/send',{confirm:'SEND',days:14},owner)).body;assert.equal(again.invited,0,'nobody twice')});

test('the emailed link opens the form without signing in; the form checks goals, socials and research-use-only',async()=>{
 const link=mails.find(x=>x.to[0]==='amy@example.test').text.match(/#renew=(\d+\.[A-Za-z0-9_-]{32})/)[1];
 const c=(await call('/partner/renew/check',{token:link})).body;assert.equal(c.first,'Amy');assert.equal(c.status,'invited');assert.equal(c.prefill.instagram,'@amy');assert.ok(c.choices.goals.income);
 await assert.rejects(call('/partner/renew/check',{token:'1.'+'x'.repeat(32)}),e=>e.status===403);
 await assert.rejects(call('/partner/renew',{...good,goals:[],token:link}),e=>e.status===400&&/goal/.test(e.message));
 await assert.rejects(call('/partner/renew',{...good,instagram:'',token:link}),e=>e.status===400&&/at least one place/.test(e.message));
 await assert.rejects(call('/partner/renew',{...good,agree:false,token:link}),e=>e.status===400&&/Glow On/.test(e.message)&&/research use only/.test(e.message));
 assert.equal((await call('/partner/renew',{...good,token:link})).body.status,'submitted');assert.ok(mails.some(x=>x.to[0]==='amy@example.test'&&/We got your/.test(x.subject)))});

test('missed the deadline: shop link pauses (store only, not GoAffPro); 7 more days turns it back on',async()=>{
 await transaction(async s=>{const r=await s.get('inf_renewals','2');r.deadline=T-60;await s.put('inf_renewals','2',r)});
 assert.equal(await R.tick(),1);assert.equal(await R.tick(),0,'once');assert.equal((await transaction(s=>s.get('affiliates','bo-old'))).active,0);
 const st=await R.appState('2');assert.equal(st.missed,true);
 const v=(await call('/admin/partners/influencers/renewals',null,owner)).body;assert.equal(v.missed.length,1);assert.equal(v.submitted.length,1);
 await call('/admin/partners/influencers/renewals/extend',{gid:'2'},owner);assert.equal((await transaction(s=>s.get('affiliates','bo-old'))).active,1);assert.equal((await R.appState('2')).missed,false)});

test('approve = fresh start with the 30-day preview month; commission from before approval is not forced to points',async()=>{
 await assert.rejects(call('/admin/partners/influencers/renewals/decide',{gid:'2',decision:'approve'},owner),e=>e.status===409,'Bo has not applied');
 await call('/admin/partners/influencers/renewals/decide',{gid:'1',decision:'approve'},owner);
 const inf=await transaction(s=>s.get('influencers','1'));assert.ok(inf.preview_until>T+29*D&&inf.preview_from>=T);assert.equal(inf.experience,'pro');assert.equal(inf.seen_values,false);
 assert.ok(mails.some(x=>x.to[0]==='amy@example.test'&&/You’re in/.test(x.subject)));
 const tx=[{tx_id:1,gid:'1',cents:20000,event:'order',entity:'order',entity_id:'',number:'',created:T-40*D},{tx_id:2,gid:'1',cents:20000,event:'order',entity:'order',entity_id:'',number:'',created:inf.preview_from+60}];
 const plan=P.plan({tx,cache:{affiliates:AFF,orders:[]},orders:[],prefs:{'1':{method:'cash',via:'zelle',handle:'555-123-4567'}},preview:{'1':{from:inf.preview_from,until:inf.preview_until}},t:inf.preview_from+120});
 const old=plan.find(r=>r.gid==='1'&&!r.preview),pv=plan.find(r=>r.gid==='1'&&r.preview);assert.equal(old.due_cents,20000);assert.equal(old.method,'cash');assert.ok(!pv||pv.method==='points')});

test('in the app: the form state and sending it from the app',async()=>{
 await transaction(async s=>{const r=await s.get('inf_renewals','2');r.status='invited';await s.put('inf_renewals','2',r)});
 const st=await R.appState('2');assert.equal(st.status,'invited');assert.ok(st.days_left>=6);
 assert.equal((await R.appSubmit('2',{...good,experience:'new'})).status,'submitted');await assert.rejects(R.appSubmit('9',good),e=>e.status===404)});
