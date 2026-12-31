'use strict';
// Heather's New Year message: her exact words, everyone on file once, nobody who unsubscribed.
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
Object.assign(process.env,{STORE_EMAIL_ENABLED:'1',RESEND_API_KEY:'test',STORE_EMAIL_FROM:'support@example.com',STORE_ORIGIN:'https://glowglps.com',STORE_SESSION_SECRET:'x'.repeat(40),STORE_POSTAL_ADDRESS:'180 Test St, Ball Ground, GA'});
const Mail=require('../../netlify/functions/lib/new-year-email.cjs'),sha=e=>crypto.createHash('sha256').update(e).digest('hex');
function store(rows){const m=new Map(Object.entries(rows).map(([k,v])=>[k,new Map(v.map(r=>[r.id,r]))]));const of=k=>m.get(k)||m.set(k,new Map()).get(k);
 return{list:async k=>[...of(k).values()],get:async(k,id)=>of(k).get(id)||null,put:async(k,id,v)=>void of(k).set(id,v)}}
const O=(id,email,x={})=>({id,brand:'glow',is_test:false,status:'shipped',paid:1,customer:{name:'J',email},...x}),C=e=>({id:sha(e),email:e});
const rows=()=>({orders:[O('GLP-1','A@x.com'),O('GLP-2','a@x.com '),O('GLP-3','off@x.com'),O('GLP-4','test@x.com',{is_test:true}),O('BJP-1','beijing@x.com',{brand:'beijing'}),O('GLP-5','typo@gmail.coml'),O('GLP-6','app@x.com')],
 customers:[C('a@x.com'),C('account@x.com'),C('test@x.com'),C('beijing@x.com'),{...C('app@x.com'),app_seen_at:5}],
 email_outbox:[{id:'y1',kind:'year_in_glow_2026',status:'accepted',to:'oldsite@x.com'},{id:'y2',kind:'year_in_glow_2026_test',status:'accepted',to:'me@x.com'},{id:'y3',kind:'order_shipped',status:'accepted',to:'z@x.com'}],
 email_prefs:[{id:sha('off@x.com').slice(0,40),unsubscribed:true}]});
test('everyone on file once: buyers, old websites, accounts and app users; not tests, other brands or unsubscribed',async()=>{
 const a=await Mail.audience(store(rows()));
 assert.deepEqual(a.list.map(p=>p.email).sort(),['a@x.com','account@x.com','app@x.com','oldsite@x.com']);
 assert.equal(a.counts.unsubscribed,1);assert.equal(a.counts.other_brand_or_test,2);assert.equal(a.counts.bad_email,1);
});
test('sending needs the exact number, goes in passes and never repeats',async()=>{
 const s=store({orders:Array.from({length:95},(_,i)=>O('GLP-'+i,'p'+i+'@x.com'))});await assert.rejects(Mail.route(s,{mode:'send',confirm:'SEND 1'}),/SEND 95/);
 const seen=new Set();for(const [q,l] of [[40,55],[40,15],[15,0],[0,0]]){const x=await Mail.route(s,{mode:'send',confirm:'SEND 95'});assert.equal(x.result.queued,q);assert.equal(x.result.left,l);
  for(const id of x.jobs){assert(!seen.has(id));seen.add(id);await s.put('email_outbox',id,{...await s.get('email_outbox',id),status:'accepted'})}}
 assert.equal(seen.size,95);
});
test('Heather’s words, unsubscribe link and address, and nothing about products',()=>{
 const c=Mail.content({unsubscribe:'https://glowglps.com/api/unsubscribe/u',address:'180 Test St',reason:'why'});
 const plain=c.text.split('\n--')[0].replace(/\s+/g,' ').replace(/’/g,"'").trim();
 assert.equal(plain,"2026 will always be the year I met you. I'm a little sad to see it go. But I can't wait to share 2027 with each of you. Happy New Year, with love, Heather and Glow Lab. 🐝❤️");
 for(const v of [c.html,c.text]){assert.match(v,/unsubscribe\/u/);assert.match(v,/180 Test St/);assert.doesNotMatch(v,/peptide|\bmg\b|dose|vial|\$\d|small business/i)}
});
