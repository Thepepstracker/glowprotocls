'use strict';
// Buyer email replies (Jonah, 3 Dec 2026). Gmail and Claude are replaced by scripted stand-ins here.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-inbox-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'inbox-tests-session-secret-32-chars!!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0',ANTHROPIC_API_KEY:'test-key',GMAIL_CLIENT_ID:'cid',GMAIL_CLIENT_SECRET:'csecret'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const inbox=require('../../netlify/functions/lib/inbox-replies.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1','x-forwarded-for':'10.0.0.9',...(cookie?{cookie}:{})},body:b||{}});
const NOON=Math.floor(Date.UTC(2026,11,3,17,0,0)/1000); // 12 PM Eastern
const b64=t=>Buffer.from(t,'utf8').toString('base64url');
function msg(id,thread,{from,subject='Klarna?',text,date=NOON*1000,headers=[],labels=['INBOX']}){return{id,threadId:thread,internalDate:String(date),labelIds:labels,payload:{mimeType:'text/plain',headers:[{name:'From',value:from},{name:'Subject',value:subject},{name:'Message-ID',value:'<'+id+'@mail.example>'},...headers],body:{data:b64(text)}}}}
// Fake Gmail + Claude
let mail={},threads={},sent=[],modified=[],claudeCalls=[],claudeScript=[];
inbox._setFetch(async(url,opts={})=>{const u=String(url);const j=x=>({ok:true,status:200,json:async()=>x});
 if(u.startsWith('https://oauth2.googleapis.com/token')){const p=new URLSearchParams(opts.body);if(p.get('grant_type')==='refresh_token')return j({access_token:'at',expires_in:3600});
  const idt='x.'+Buffer.from(JSON.stringify({email:p.get('code')==='good'?'jonah@glowglps.com':'someone@else.com',email_verified:true})).toString('base64url')+'.y';return j({refresh_token:'rt',access_token:'at',scope:'https://www.googleapis.com/auth/gmail.modify openid email',id_token:idt})}
 if(u.startsWith('https://api.anthropic.com')){const body=JSON.parse(opts.body);claudeCalls.push(body);const step=claudeScript.shift();if(!step)throw new Error('no scripted claude');return j(step(body))}
 const g=u.replace('https://gmail.googleapis.com/gmail/v1/users/me','');
 if(g.startsWith('/messages?'))return j({messages:Object.values(mail).filter(m=>!(m.labelIds||[]).includes('SENT')&&!(m.labelIds||[]).includes('L1')).map(m=>({id:m.id,threadId:m.threadId}))});
 if(g.startsWith('/messages/send')){const b=JSON.parse(opts.body);sent.push({threadId:b.threadId,raw:Buffer.from(b.raw,'base64url').toString('utf8')});return j({id:'sent'+sent.length,threadId:b.threadId})}
 let m=g.match(/^\/messages\/([^/?]+)\/modify/);if(m){modified.push({id:m[1],body:JSON.parse(opts.body)});mail[m[1]].labelIds.push('L1');return j({})}
 m=g.match(/^\/messages\/([^/?]+)\?/);if(m)return j(mail[m[1]]);
 m=g.match(/^\/threads\/([^/?]+)\?/);if(m)return j({id:m[1],messages:threads[m[1]].map(id=>mail[id])});
 if(g==='/labels'&&opts.method==='POST')return j({id:'L1'});if(g==='/labels')return j({labels:[]});
 throw new Error('unexpected '+u)});
const reply=(body,needs=false,reason='')=>()=>({stop_reason:'tool_use',content:[{type:'tool_use',id:'r1',name:'send_reply',input:{body,needs_jonah:needs,reason}}]});
const decoded=raw=>{const [head,...rest]=raw.split('\r\n\r\n');return{head,body:Buffer.from(rest.join('').replace(/\r\n/g,''),'base64').toString('utf8')}};

test('setup: a real buyer and her order',async()=>{await transaction(async s=>{
 await s.put('settings','main',{demo:false,shipping_cents:1500,free_shipping_cents:25000});
 await s.put('orders','GLP-AMY0000001',{id:'GLP-AMY0000001',created:NOON-86400,status:'awaiting_payment',is_test:false,brand:'glow',total:15800,customer:{name:'Amy Clark',email:'Amy.Clark@Example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:2}],stripe_invoice:{url:'https://invoice.stripe.com/i/test_123',status:'open'}});
 await s.put('orders','GLP-TEST000001',{id:'GLP-TEST000001',created:NOON-86400,status:'paid',is_test:true,brand:'glow',total:100,customer:{name:'Tess',email:'tess@example.org'},items:[]});
 await s.put('integrations','gmail_inbox',{id:'gmail_inbox',email:'jonah@glowglps.com',refresh_token:'rt',connected:NOON-3600,ver:'v1'})})});

test('quiet hours: nothing is read at 3 AM Eastern',async()=>{const r=await inbox.run({t:NOON-9*3600});assert.equal(r.status,'quiet_hours');assert.equal(sent.length,0)});

test('not a buyer (or only a test order): left alone, never answered',async()=>{
 mail.s1=msg('s1','t1',{from:'Spam Co <sales@spam.example>',text:'Buy our leads'});threads.t1=['s1'];
 mail.s2=msg('s2','t2',{from:'Tess <tess@example.org>',text:'hello'});threads.t2=['s2'];
 const r=await inbox.run({t:NOON});assert.equal(r.sent,0);assert.equal(sent.length,0);assert.equal(claudeCalls.length,0);assert.equal(modified.length,0)});

test('automatic emails from a buyer address are skipped',async()=>{
 mail.a1=msg('a1','ta',{from:'Amy Clark <amy.clark@example.org>',text:'I am out of office',headers:[{name:'Auto-Submitted',value:'auto-replied'}]});threads.ta=['a1'];
 await inbox.run({t:NOON});assert.equal(sent.length,0)});

test('a real buyer gets a reply in the same thread, from Jonah, with her real facts',async()=>{
 mail.m1=msg('m1','t3',{from:'Amy Clark <amy.clark@example.org>',subject:'Klarna?',text:'Hi I can\'t find the Klarna option on my invoice.\n\nOn Tue, Dec 2, 2026 at 9:00 AM Jonah wrote:\n> old quoted text'});threads.t3=['m1'];
 claudeScript.push(reply('Hi Amy,\n\nThank you for reaching out. Here is your card invoice: https://invoice.stripe.com/i/test_123\n\nPlease let me know if there\'s anything else I can help with.\n\nWarmly,\nJonah'));
 const r=await inbox.run({t:NOON});assert.equal(r.sent,1);assert.equal(sent.length,1);
 const sys=JSON.stringify(claudeCalls[0].system);assert.match(sys,/GLP-AMY0000001/);assert.match(sys,/invoice\.stripe\.com\/i\/test_123/);
 const convo=claudeCalls[0].messages[0].content;assert.match(convo,/Klarna option/);assert.doesNotMatch(convo,/old quoted text/,'quoted history is dropped');
 const {head,body}=decoded(sent[0].raw);assert.equal(sent[0].threadId,'t3');
 assert.match(head,/^To: amy\.clark@example\.org$/m);assert.match(head,/<jonah@glowglps\.com>/);assert.match(head,/^Subject: Re: Klarna\?$/m);assert.match(head,/^In-Reply-To: <m1@mail\.example>$/m);assert.match(head,/^Auto-Submitted: auto-replied$/m);
 assert.match(body,/^Hi Amy,/);assert.equal((body.match(/Warmly,/g)||[]).length,1,'one sign-off only');assert.match(body,/Warmly,\nJonah\nGlow Lab Protocols\nglowglps\.com$/);
 assert.equal(modified[0].id,'m1');assert.deepEqual(modified[0].body.addLabelIds,['L1']);
 const v=await inbox.view();assert.equal(v.today,1);assert.equal(v.replies[0].to,'amy.clark@example.org');assert.deepEqual(v.replies[0].orders,['GLP-AMY0000001'])});

test('mail from before connecting (older than a day) is left alone',async()=>{
 mail.o1=msg('o1','to',{from:'amy.clark@example.org',subject:'Old',text:'old question',date:(NOON-3*86400)*1000});threads.to=['o1'];
 const before=sent.length;await inbox.run({t:NOON+60});assert.equal(sent.length,before)});

test('the same email is never answered twice',async()=>{const before=sent.length;await inbox.run({t:NOON+120});assert.equal(sent.length,before)});

test('if Jonah already answered after it, nothing is sent',async()=>{
 mail.m2=msg('m2','t4',{from:'amy.clark@example.org',text:'Thanks!',date:NOON*1000+5});mail.j2=msg('j2','t4',{from:'Jonah <jonah@glowglps.com>',text:'You are welcome',date:NOON*1000+6,labels:['SENT']});threads.t4=['m2','j2'];
 const before=sent.length;await inbox.run({t:NOON+240});assert.equal(sent.length,before)});

test('needs Jonah: still a kind reply, flagged in the log',async()=>{
 mail.m3=msg('m3','t5',{from:'amy.clark@example.org',subject:'Broken vial',text:'One vial came cracked',date:NOON*1000+9});threads.t5=['m3'];
 claudeScript.push(reply('Hi Amy,\n\nI am so sorry one vial arrived cracked. I\'m looking into this personally and will get back to you today.',true,'Cracked vial: decide on a replacement'));
 await inbox.run({t:NOON+360});const v=await inbox.view();const r=v.replies.find(x=>x.subject==='Re: Broken vial');assert.ok(r.needs_jonah);assert.match(r.reason,/Cracked vial/)});

test('a broken reply from Claude is never sent',async()=>{
 mail.m4=msg('m4','t6',{from:'amy.clark@example.org',subject:'Hello',text:'Quick question',date:NOON*1000+12});threads.t6=['m4'];
 claudeScript.push(reply('   '));const before=sent.length;await inbox.run({t:NOON+480});assert.equal(sent.length,before)});

test('Connect Gmail only accepts jonah@glowglps.com, and only from a fresh link',async()=>{
 const {url}=await inbox.connectStart();const u=new URL(url);assert.equal(u.searchParams.get('scope'),'https://www.googleapis.com/auth/gmail.modify openid email');assert.equal(u.searchParams.get('access_type'),'offline');assert.equal(u.searchParams.get('redirect_uri'),'http://127.0.0.1:8787/store-next/admin');
 await assert.rejects(()=>inbox.connectFinish({code:'bad',state:u.searchParams.get('state')}),/someone@else\.com/);
 await assert.rejects(()=>inbox.connectFinish({code:'good',state:u.searchParams.get('state')}),/expired/,'a link works once');
 const again=new URL((await inbox.connectStart()).url);const r=await inbox.connectFinish({code:'good',state:again.searchParams.get('state')});assert.equal(r.email,'jonah@glowglps.com')});

test('routes: owner only',async()=>{const anon=await call('/admin/inbox').catch(e=>({status:e.status}));assert.ok([401,403].includes(anon.status));
 const owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];const r=await call('/admin/inbox',null,owner);assert.equal(r.status,200);assert.equal(r.body.connected,true);assert.equal(r.body.inbox,'jonah@glowglps.com')});

test('helpers: quoted text, automatic senders, addresses',()=>{
 assert.equal(inbox.freshText('Where is it?\n\nOn Mon, Dec 1, 2026 at 1:00 PM Glow wrote:\n> Your order'),'Where is it?');
 assert.equal(inbox.addressOf('"Pat Lee" <Pat@Example.org>'),'pat@example.org');
 assert.equal(inbox.isAutomatic({payload:{headers:[{name:'From',value:'no-reply@ups.com'}]}}),true);
 assert.equal(inbox.isAutomatic({payload:{headers:[{name:'From',value:'Pat <pat@example.org>'}]}}),false);
 assert.equal(inbox.cleanBody('Hi **Pat**,\n\nThanks!\n\nWarmly,\nJonah'),'Hi Pat,\n\nThanks!')});
