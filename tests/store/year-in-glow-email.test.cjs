'use strict';
// The big Year in Glow email: who gets it, what it may never say, and that nobody gets it twice.
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
Object.assign(process.env,{STORE_EMAIL_ENABLED:'1',RESEND_API_KEY:'test',STORE_EMAIL_FROM:'support@example.com',STORE_ORIGIN:'https://glowglps.com',STORE_SESSION_SECRET:'x'.repeat(40),STORE_POSTAL_ADDRESS:'180 Test St, Ball Ground, GA'});
const Mail=require('../../netlify/functions/lib/year-in-glow-email.cjs'),sha=e=>crypto.createHash('sha256').update(e).digest('hex');
function store(rows){const m=new Map(Object.entries(rows).map(([k,v])=>[k,new Map(v.map(r=>[r.id,r]))]));const of=k=>m.get(k)||m.set(k,new Map()).get(k);
 return{list:async k=>[...of(k).values()],get:async(k,id)=>of(k).get(id)||null,put:async(k,id,v)=>void of(k).set(id,v)}}
const O=(id,email,x={})=>({id,brand:'glow',is_test:false,status:'shipped',paid:1,customer:{name:'JANE DOE',email},...x});
const rows=()=>({orders:[O('GLP-1','A@x.com'),O('GLP-2','a@x.com '),O('GLP-3','b@x.com'),O('GLP-4','test@x.com',{is_test:true}),O('ZDR-1','zader@x.com',{brand:'zader'}),O('GLP-5','unpaid@x.com',{status:'awaiting_payment',paid:null}),O('GLP-6','typo@gmail.coml'),O('GLP-7','hasapp@x.com'),O('GLP-8','alerts@x.com')],
 cust_push_subs:[{id:'p1',customer_id:sha('alerts@x.com')}],
 customers:[{id:sha('old@x.com'),email:'old@x.com',name:'Olga'},{id:sha('never@x.com'),email:'never@x.com'},{id:sha('hasapp@x.com'),email:'hasapp@x.com',app_seen_at:5}],
 recap_history:[{id:sha('old@x.com'),orders:[{id:'WOO-1'}]},{id:sha('gone@x.com'),orders:[{id:'WOO-2'}]},{id:sha('a@x.com'),orders:[{id:'WOO-3'}]}],
 email_prefs:[{id:sha('b@x.com').slice(0,40),unsubscribed:true}]});
test('everyone who paid for a Glow order and has no app gets one, and nobody else',async()=>{
 const a=await Mail.audience(store(rows()));
 assert.deepEqual(a.list.map(p=>p.email).sort(),['a@x.com','old@x.com']);
 assert.deepEqual(a.counts,{live:4,older:1,no_email:1,bad_email:1,unsubscribed:1,has_app:2,total:2});
});
test('an old-website email is used only when it matches that customer’s own record',async()=>{
 const a=await Mail.audience(store(rows()),[{email:'Gone@x.com',name:'Gail'},{email:'stranger@x.com'}]);
 assert.deepEqual(a.list.map(p=>p.email).sort(),['a@x.com','gone@x.com','old@x.com']);
});
test('sending needs the exact number typed, goes in passes and never repeats',async()=>{
 const r=rows();r.orders=Array.from({length:95},(_,i)=>O('GLP-'+i,'p'+i+'@x.com'));r.recap_history=[];r.email_prefs=[];const s=store(r);
 await assert.rejects(Mail.route(s,{mode:'send',confirm:'SEND 1'}),/SEND 95/);
 const seen=new Set();for(const [queued,left] of [[40,55],[40,15],[15,0],[0,0]]){
  const x=await Mail.route(s,{mode:'send',confirm:'SEND 95'});assert.equal(x.result.queued,queued);assert.equal(x.result.left,left);
  for(const id of x.jobs){assert(!seen.has(id));seen.add(id);await s.put('email_outbox',id,{...await s.get('email_outbox',id),status:'accepted'})}}
 assert.equal(seen.size,95);
});
test('without a mailing address nothing can be sent',async()=>{
 const was=process.env.STORE_POSTAL_ADDRESS;process.env.STORE_POSTAL_ADDRESS='';
 await assert.rejects(Mail.route(store(rows()),{mode:'test',test_to:'me@x.com'}),/mailing address/);
 assert.equal((await Mail.route(store(rows()),{mode:'preview'})).result.ready,'needs_postal_address');process.env.STORE_POSTAL_ADDRESS=was;
});
test('the email has an unsubscribe link and address, tells them to get the app, and holds nothing private or medical',()=>{
 const c=Mail.content({link:'https://glowglps.com/store-next/?hi=KEY',first:'Jane',footer:{unsubscribe:'https://glowglps.com/api/unsubscribe/u',address:'180 Test St',reason:'You’re getting this because you ordered from Glow Lab.'}});
 for(const v of [c.html.replace(/style="[^"]*"/g,''),c.text]){assert.match(v,/api\/unsubscribe\/u/);assert.match(v,/180 Test St/);assert.match(v,/Glow Lab app/);assert.match(v,/store-next\/\?hi=KEY/);assert.match(v,/don.t forward|do not forward/);
  assert.doesNotMatch(v,/peptide|\bmg\b|dose|GLP-\d|weight|research|\$\d|small (team|business|shop)|family business/i)}
 assert.equal(c.subject,'Jane, your Year in Glow is here ✨');assert(Buffer.byteLength(c.html)<100000,'Gmail cuts off emails over 102 KB');
 const evil=Mail.content({link:'x',first:'<b>x',footer:{unsubscribe:'u',address:'a',reason:'r'}}).html;assert(!evil.includes('<b>x'));
});
test('each person gets their own link, and only its fingerprint is stored',async()=>{
 const r=rows();r.orders=[O('GLP-1','a@x.com'),O('GLP-2','c@x.com')];r.recap_history=[];r.email_prefs=[];const s=store(r);await Mail.route(s,{mode:'send',confirm:'SEND 2'});
 const l=await s.list('app_links');assert.equal(l.length,2);assert.deepEqual(l.map(x=>x.email).sort(),['a@x.com','c@x.com']);assert(l.every(x=>/^[a-f0-9]{64}$/.test(x.id)&&x.expires-x.created===14*86400));
});
