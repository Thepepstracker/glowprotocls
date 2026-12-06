'use strict';
// Glow Influencers (Jonah, 6 Dec 2026): values first, a preview month paid in store credit, levels from the second month,
// influencer points on every order (plus $500+ surprises), rewards that bring more orders, a weekly plan, five layered pieces
// of advice a day. GoAffPro commission changes only when the owner switches it on.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inf-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-influencers-session-secret-long',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const I=require('../../netlify/functions/lib/influencers.cjs'),P=require('../../netlify/functions/lib/affiliate-payouts.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const H={'x-store-request':'1',host:'127.0.0.1:8787'},call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const T=Math.floor(Date.now()/1000),D=86400;
I._start(T-40*D);
const AFF=[{id:'1',name:'Amy Veteran',first_name:'Amy',email:'amy@example.test',status:'approved',approved_at:T-200*D},{id:'2',name:'Bea New',first_name:'Bea',email:'bea@example.test',status:'approved',approved_at:T-5*D}];
let ORDERS=[{id:'o1',affiliate_id:'1',number:'GLP-BIG000001',total:60000,commission:9000,status:'approved',created:T-3*D},{id:'o2',affiliate_id:'1',number:'GLP-SMALL00001',total:4000,commission:600,status:'approved',created:T-2*D},
 {id:'o3',affiliate_id:'2',number:'GLP-BEA0000001',total:10000,commission:1500,status:'approved',created:T-1*D},{id:'o0',affiliate_id:'1',number:'GLP-OLD0000001',total:90000,commission:1,status:'approved',created:T-60*D}];
const pushes=[];const push={sendTo:async(c,f,m)=>{pushes.push(m);return{sent:0}},sendAll:async m=>{pushes.push(m);return{sent:0}}};
const cache=()=>({at:T,affiliates:AFF,orders:ORDERS,traffic:{},errors:{}});
const sync=()=>I.sync({force:true,refresh:async()=>cache(),push});
test('setup',async()=>{await transaction(async s=>{await require('../../tools/store/seed-data.cjs').seed(s);await s.put('integrations','goaffpro_partners',{id:'goaffpro_partners',...cache(),at:T+3600});
 await s.put('affiliates','amy-veteran',{slug:'amy-veteran',name:'Amy Veteran',goaffpro_id:'1',active:true,brand:'glow'})})});

test('points for every order after the start, once; $500+ adds a bonus and a surprise for the team; a refund takes them back',async()=>{
 await sync();await sync();
 const [amy,bea,reqs,led]=await transaction(async s=>[await s.get('influencers','1'),await s.get('influencers','2'),await s.list('inf_requests'),await s.list('inf_points')]);
 assert.equal(amy.points,600+250+40,'$600 → 600 + 250 bonus, $40 → 40; the order from before the start earns nothing');assert.equal(bea.points,100);
 assert.equal(amy.preview_until,0,'joined before the program: no preview month');assert.equal(bea.preview_until,AFF[1].approved_at+30*D);
 assert.equal(reqs.filter(q=>q.kind==='surprise').length,1);assert.ok(pushes.some(m=>/surprise/i.test(m.title)));assert.equal(led.length,4,'nothing twice');
 ORDERS=ORDERS.map(o=>o.id==='o2'?{...o,status:'rejected'}:o);await sync();await sync();
 assert.equal((await transaction(s=>s.get('influencers','1'))).points,850,'refunded order taken back once')});

test('the app: values, five layered pieces of advice, preview month hides levels; month two shows them and a plan',async()=>{
 const amy=await I.partnerRoute('/partner/inf',{},{id:'1',name:'Amy Veteran',email:'amy@example.test'}),bea=await I.partnerRoute('/partner/inf',{},{id:'2',name:'Bea New'});
 assert.equal(amy.values.length,6);assert.ok(amy.values.every(v=>v.t&&v.why));assert.equal(amy.seen_values,false);
 assert.deepEqual(amy.advice.map(a=>a.layer),['Growth','Leadership','Opportunity','Wellness','Be the glow']);assert.equal(amy.advice.map(a=>a.letter).join(''),'GLOW✦');assert.ok(amy.advice.every(a=>a.text));
 assert.deepEqual((await I.partnerRoute('/partner/inf',{},{id:'1'})).advice,amy.advice,'same five all day');
 assert.equal(amy.preview,null);assert.equal(amy.levels.list.length,5);assert.deepEqual(amy.levels.list.map(l=>l.pct),[15,17,19,22,25]);assert.ok(amy.plan&&amy.plan.tasks.length===5);
 assert.ok(bea.preview&&bea.preview.days_left>=24);assert.equal(bea.levels,null,'levels open after the preview month');assert.equal(bea.plan,null);
 await I.partnerRoute('/partner/inf/seen',{},{id:'1'});assert.equal((await I.partnerRoute('/partner/inf',{},{id:'1'})).seen_values,true);
 await assert.rejects(I.partnerRoute('/partner/inf',{},{id:'1',program:'zader'}),e=>e.status===400)});

test('a full week of disciplines: +100 points, once a week',async()=>{const a={id:'1',name:'Amy Veteran'};let r;
 for(const i of [0,1,2,3,4])r=await I.partnerRoute('/partner/inf/check',{task:i},a);assert.equal(r.bonus,100);assert.equal(r.balance,950);
 await I.partnerRoute('/partner/inf/check',{task:4,done:false},a);r=await I.partnerRoute('/partner/inf/check',{task:4},a);assert.equal(r.bonus,0);assert.equal(r.balance,950);
 await assert.rejects(I.partnerRoute('/partner/inf/check',{task:'x'},a),e=>e.status===400)});

test('rewards: not in the preview month; a flash code is a real 24-hour coupon on their link; level freebies; not enough points',async()=>{
 const amy={id:'1',name:'Amy Veteran',first_name:'Amy',email:'amy@example.test'};
 await assert.rejects(I.partnerRoute('/partner/inf/redeem',{id:'flash'},{id:'2',name:'Bea New'}),e=>e.status===409&&/preview/.test(e.message));
 const f=await I.partnerRoute('/partner/inf/redeem',{id:'flash'},amy);assert.match(f.code,/^FLASHAMY[0-9A-F]{4}$/);assert.equal(f.balance,150);
 const c=await transaction(s=>s.get('coupons',f.code));assert.equal(c.affiliate,'amy-veteran');assert.equal(c.kind,'percent');assert.equal(c.value,10);assert.ok(c.expires>T+D-60&&c.expires<=T+D+60);assert.deepEqual(c.products,[]);
 await assert.rejects(I.partnerRoute('/partner/inf/redeem',{id:'film',details:'GHK-Cu'},amy),e=>e.status===409&&/more points/.test(e.message));
 await transaction(async s=>{const r=await s.get('influencers','1');r.level='diamond';await s.put('influencers','1',r)});
 const film=await I.partnerRoute('/partner/inf/redeem',{id:'film',details:'GHK-Cu'},amy);assert.equal(film.free,true);assert.equal(film.balance,150,'free with Diamond');
 await assert.rejects(I.partnerRoute('/partner/inf/redeem',{id:'film',details:'KPV'},amy),e=>e.status===409,'one free a month');
 await assert.rejects(I.partnerRoute('/partner/inf/redeem',{id:'film'},{...amy}),e=>e.status===409||e.status===400)});

test('levels on the 1st from last month’s sales; GoAffPro commission only when the owner turned it on',async()=>{
 const t=Math.floor(Date.UTC(2027,0,15,17)/1000),last=Math.floor(Date.UTC(2026,11,10,17)/1000),calls=[];const ga=async(p,b,m)=>{calls.push([m,p,b]);return{}};
 const c={affiliates:AFF,orders:[{id:'x1',affiliate_id:'1',total:160000,status:'approved',created:last},{id:'x2',affiliate_id:'2',total:5000,status:'approved',created:last}]};
 let r=await I.levels({t,cache:c,push,ga,force:true});assert.equal(calls.length,0,'switch off: GoAffPro untouched');
 let amy=await transaction(s=>s.get('influencers','1'));assert.equal(amy.level,'gold');assert.equal(amy.plan.kind,'pro');assert.equal((await transaction(s=>s.get('influencers','2'))).plan.kind,'momentum');
 await assert.rejects(I.adminRoute('/admin/partners/influencers/settings',{auto_commission:true},'POST','Staff',false),e=>e.status===403);
 await I.adminRoute('/admin/partners/influencers/settings',{auto_commission:true},'POST','Owner',true);
 await transaction(async s=>{const a=await s.get('influencers','1');a.level='rising';await s.put('influencers','1',a)});
 r=await I.levels({t,cache:c,push,ga,force:true});assert.deepEqual(calls,[['PATCH','/admin/affiliates/1',{commission:{type:'percentage',amount:19,on:'order'}}]]);assert.equal(r.applied,1);
 assert.ok(pushes.some(m=>/reached Gold/.test(m.title)));
 await I.adminRoute('/admin/partners/influencers/settings',{auto_commission:false},'POST','Owner',true)});

test('payouts: commission earned in the preview month is always points, even over $150',async()=>{
 const tx=[{tx_id:1,gid:'2',cents:20000,event:'order',entity:'order',entity_id:'',number:'',created:T-35*D},{tx_id:2,gid:'1',cents:20000,event:'order',entity:'order',entity_id:'',number:'',created:T-35*D}]; // old enough to count without a store order
 const plan=P.plan({tx,cache:{affiliates:AFF,orders:[]},orders:[],prefs:{'2':{method:'cash',via:'zelle',handle:'555-123-4567'},'1':{method:'cash',via:'zelle',handle:'555-123-4567'}},preview:{'2':T+20*D},t:T});
 const bea=plan.find(r=>r.gid==='2'),amy=plan.find(r=>r.gid==='1');assert.equal(bea.preview,true);assert.equal(bea.cash_ok,false);assert.equal(bea.method,'points');assert.equal(bea.due_cents,20000);assert.equal(amy.method,'cash')});

test('Management: the requests queue, Done, and the route is wired',async()=>{
 const v=await I.adminView();assert.ok(v.open.some(q=>q.kind==='surprise')&&v.open.some(q=>q.kind==='film'));assert.equal(v.levels.length,5);
 const id=v.open[0].id;await I.adminRoute('/admin/partners/influencers/done',{id},'POST','Owner',true);assert.ok(!(await I.adminView()).open.some(q=>q.id===id));
 const owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}));const r=await call('/admin/partners/influencers',null,owner);assert.equal(r.status,200);assert.equal(r.body.levels.length,5)});
