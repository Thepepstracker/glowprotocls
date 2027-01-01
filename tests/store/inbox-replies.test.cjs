'use strict';
// Buyer email replies (Jonah, 3 Dec 2026). Gmail and Claude are replaced by scripted stand-ins here.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-inbox-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'inbox-tests-session-secret-32-chars!!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0',ANTHROPIC_API_KEY:'test-key',GMAIL_CLIENT_ID:'cid',GMAIL_CLIENT_SECRET:'csecret',INBOX_SETTLE_MINUTES:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const inbox=require('../../netlify/functions/lib/inbox-replies.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1','x-forwarded-for':'10.0.0.9',...(cookie?{cookie}:{})},body:b||{}});
// 12 PM Eastern today (a fixed date broke the "today" counts once that day had passed).
const NOON=(()=>{const [y,m,d]=new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}).split('-').map(Number);return Math.floor(Date.UTC(y,m-1,d,17,0,0)/1000)})();
const b64=t=>Buffer.from(t,'utf8').toString('base64url');
function msg(id,thread,{from,subject='Klarna?',text,date=NOON*1000,headers=[],labels=['INBOX']}){return{id,threadId:thread,internalDate:String(date),labelIds:labels,payload:{mimeType:'text/plain',headers:[{name:'From',value:from},{name:'Subject',value:subject},{name:'Message-ID',value:'<'+id+'@mail.example>'},...headers],body:{data:b64(text)}}}}
// Fake Gmail + Claude
let mail={},threads={},sent=[],drafts=[],modified=[],claudeCalls=[],claudeScript=[];
const base=async(url,opts={})=>{const u=String(url);const j=x=>({ok:true,status:200,json:async()=>x});
 if(u.startsWith('https://oauth2.googleapis.com/token')){const p=new URLSearchParams(opts.body);if(p.get('grant_type')==='refresh_token')return j({access_token:'at',expires_in:3600});
  const idt='x.'+Buffer.from(JSON.stringify({email:p.get('code')==='good'?'jonah@glowglps.com':'someone@else.com',email_verified:true})).toString('base64url')+'.y';return j({refresh_token:'rt',access_token:'at',scope:'https://www.googleapis.com/auth/gmail.modify openid email',id_token:idt})}
 if(u.startsWith('https://api.anthropic.com')){const body=JSON.parse(opts.body);claudeCalls.push(body);const step=claudeScript.shift();if(!step)throw new Error('no scripted claude');const r=step(body);if(r&&r.__status)return{ok:false,status:r.__status,json:async()=>r.json};return j(r)}
 const g=u.replace('https://gmail.googleapis.com/gmail/v1/users/me','');
 if(g.startsWith('/messages?'))return j({messages:Object.values(mail).filter(m=>!(m.labelIds||[]).includes('SENT')&&!(m.labelIds||[]).includes('L1')).map(m=>({id:m.id,threadId:m.threadId}))});
 if(g==='/drafts'){const b=JSON.parse(opts.body);drafts.push({threadId:b.message.threadId,raw:Buffer.from(b.message.raw,'base64url').toString('utf8')});return j({id:'d'+drafts.length})}
 if(g.startsWith('/messages/send')){const b=JSON.parse(opts.body);sent.push({threadId:b.threadId,raw:Buffer.from(b.raw,'base64url').toString('utf8')});return j({id:'sent'+sent.length,threadId:b.threadId})}
 let m=g.match(/^\/messages\/([^/?]+)\/modify/);if(m){modified.push({id:m[1],body:JSON.parse(opts.body)});mail[m[1]].labelIds.push('L1');return j({})}
 m=g.match(/^\/messages\/([^/?]+)\?/);if(m)return j(mail[m[1]]);
 m=g.match(/^\/threads\/([^/?]+)\?/);if(m)return j({id:m[1],messages:threads[m[1]].map(id=>mail[id])});
 if(g==='/settings/sendAs')return j({sendAs:[{sendAsEmail:'jonah@glowglps.com',isDefault:true,signature:'<div><b>Jonah Szeder</b></div><div>Business and Supply Coordinator</div><div>www.glowglps.com</div>'}]});
 if(g==='/labels'&&opts.method==='POST')return j({id:'L1'});if(g==='/labels')return j({labels:[]});
 throw new Error('unexpected '+u)};
inbox._setFetch(base);
const reply=(body,needs=false,reason='',extra={})=>()=>({stop_reason:'tool_use',content:[{type:'tool_use',id:'r1',name:'send_reply',input:{body,needs_jonah:needs,reason,...extra}}]});
const verdict=v=>body=>{assert.equal(body.tool_choice,undefined,'no forced tool_choice (some models refuse it)');assert.deepEqual(body.tools.map(t=>t.name),['verdict']);return{stop_reason:'tool_use',content:[{type:'tool_use',id:'v1',name:'verdict',input:v}]}};
const OK=verdict({ok:true});
const decoded=raw=>{const i=raw.indexOf('\r\n\r\n'),head=raw.slice(0,i),rest=raw.slice(i+4);const bd=(head.match(/boundary="([^"]+)"/)||[])[1];
 if(!bd)return{head,body:Buffer.from(rest.replace(/\r\n/g,''),'base64').toString('utf8'),html:''};
 const part=t=>{const p=rest.split('--'+bd).find(x=>x.includes('Content-Type: '+t));const k=p.indexOf('\r\n\r\n');return Buffer.from(p.slice(k+4).replace(/\r\n/g,''),'base64').toString('utf8')};return{head,body:part('text/plain'),html:part('text/html')}};

test('setup: a real buyer and her order',async()=>{await transaction(async s=>{
 await s.put('settings','main',{team_emails:true,demo:false,shipping_cents:1500,free_shipping_cents:25000});
 await s.put('orders','GLP-AMY0000001',{id:'GLP-AMY0000001',created:NOON-86400,status:'awaiting_payment',is_test:false,brand:'glow',total:15800,customer:{name:'Amy Clark',email:'Amy.Clark@Example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:2}],stripe_invoice:{url:'https://invoice.stripe.com/i/test_123',status:'open'}});
 await s.put('orders','GLP-TEST000001',{id:'GLP-TEST000001',created:NOON-86400,status:'paid',is_test:true,brand:'glow',total:100,customer:{name:'Tess',email:'tess@example.org'},items:[]});
 for(const [k,n] of [['BOB','Bob Stone'],['CAR','Cara Lane'],['DAN','Dan Moss']])await s.put('orders','GLP-'+k+'0000001',{id:'GLP-'+k+'0000001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:5000,customer:{name:n,email:n.split(' ')[0].toLowerCase()+'@example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:1}],tracking:'1Z999AA10123456784'});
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
 claudeScript.push(reply('Hi Amy,\n\nThank you for reaching out. Here is your card invoice: https://invoice.stripe.com/i/test_123\n\nPlease let me know if there\'s anything else I can help with.\n\nWarmly,\nJonah'),OK);
 const r=await inbox.run({t:NOON});assert.equal(r.sent,1);assert.equal(sent.length,1);
 const sys=JSON.stringify(claudeCalls[0].system);assert.match(sys,/GLP-AMY0000001/);assert.match(sys,/GLOW SERUMS \(cosmetics for external use only/,'the serum and gift-set facts ride along');assert.match(sys,/SETS AND GIFT BOXES/);assert.match(sys,/invoice\.stripe\.com\/i\/test_123/);
 const convo=claudeCalls[0].messages[0].content;assert.match(convo,/Klarna option/);assert.doesNotMatch(convo,/old quoted text/,'quoted history is dropped');
 const {head,body}=decoded(sent[0].raw);assert.equal(sent[0].threadId,'t3');
 assert.match(head,/^To: amy\.clark@example\.org$/m);assert.match(head,/<jonah@glowglps\.com>/);assert.match(head,/^Subject: Re: Klarna\?$/m);assert.match(head,/^In-Reply-To: <m1@mail\.example>$/m);assert.match(head,/^Auto-Submitted: auto-replied$/m);
 assert.match(body,/^Hi Amy,/);assert.equal((body.match(/Warmly,|Best,/g)||[]).length,1,'one sign-off only');assert.match(body,/Best,\nJonah\n--\nJonah Szeder\nBusiness and Supply Coordinator\nwww\.glowglps\.com$/,'Jonah\'s own Gmail signature');
 const {html}=decoded(sent[0].raw);assert.match(html,/<b>Jonah Szeder<\/b>/);assert.match(html,/<a href="https:\/\/invoice\.stripe\.com\/i\/test_123">/);assert.match(head,/^From: Jonah Szeder <jonah@glowglps\.com>$/m);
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
 claudeScript.push(reply('Hi Amy,\n\nI am so sorry one vial arrived cracked. I\'m looking into this personally and will get back to you today.',true,'Cracked vial: decide on a replacement'),OK);
 await inbox.run({t:NOON+360});const v=await inbox.view();const r=v.replies.find(x=>x.subject==='Re: Broken vial');assert.ok(r.needs_jonah);assert.match(r.reason,/Cracked vial/)});

test('a broken reply from Claude is never sent',async()=>{
 mail.m4=msg('m4','t6',{from:'amy.clark@example.org',subject:'Hello',text:'Quick question',date:NOON*1000+12});threads.t6=['m4'];
 claudeScript.push(reply('   '));const before=sent.length;await inbox.run({t:NOON+480});assert.equal(sent.length,before);
 assert.equal((await inbox.view()).replies.some(r=>r.subject==='Re: Hello'),false,'nothing logged as sent');delete mail.m4});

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

test('the final check reads the draft against the facts before it goes out',async()=>{const review=claudeCalls.find(b=>b.tools?.[0]?.name==='verdict');assert.match(JSON.stringify(review.system),/GLOW SERUMS/,'the final check sees the serum facts too');assert.match(JSON.stringify(review.system),/GLP-AMY0000001/);assert.match(review.messages[0].content,/THE DRAFT REPLY/)});

test('a thank-you with nothing to answer gets no email (logged as read)',async()=>{
 mail.k1=msg('k1','tk',{from:'amy.clark@example.org',subject:'Re: Klarna?',text:'Thank you so much!',date:NOON*1000+20});threads.tk=['k1'];
 claudeScript.push(reply('-',false,'',{no_reply_needed:true}));const before=sent.length,calls=claudeCalls.length;await inbox.run({t:NOON+600});
 assert.equal(sent.length,before);assert.equal(drafts.length,0);assert.equal(claudeCalls.length,calls+1,'no final check needed');
 const v=await inbox.view();assert.equal(v.replies[0].status,'no_reply');assert.equal(v.today,2,'thank-yous do not count toward the daily limit');
 const before2=sent.length;await inbox.run({t:NOON+720});assert.equal(sent.length,before2,'and it is not read again')});

test('the final check fixes a mistake before sending',async()=>{
 mail.f1=msg('f1','tf',{from:'amy.clark@example.org',subject:'When?',text:'When will my order ship?',date:NOON*1000+30});threads.tf=['f1'];
 claudeScript.push(reply('Hi Amy,\n\nYour order will arrive Friday for sure!'),verdict({ok:false,problems:['Promised a delivery day that is not in the facts'],fixed_body:'Hi Amy,\n\nThank you so much for reaching out! Your order GLP-AMY0000001 is waiting for payment. As soon as it is paid, we pack it and email you the tracking.\n\nThank you so much for choosing Glow Lab!'}));
 const before=sent.length;await inbox.run({t:NOON+840});assert.equal(sent.length,before+1);const {body}=decoded(sent[sent.length-1].raw);
 assert.doesNotMatch(body,/Friday/);assert.match(body,/waiting for payment/);const v=await inbox.view();assert.equal(v.replies.find(r=>r.subject==='Re: When?').fixed_by_check,true)});

test('if the final check holds it, nothing is sent: it waits as a Gmail draft for Jonah',async()=>{
 mail.h1=msg('h1','th',{from:'bob@example.org',subject:'Chargeback',text:'I will file a chargeback with my bank today',date:NOON*1000+40});threads.th=['h1'];
 claudeScript.push(reply('Hi Amy,\n\nI am so sorry. I\'m looking into this personally and will get back to you today.',true,'Chargeback threat'),verdict({ok:false,hold:true,hold_reason:'Chargeback threat: Jonah should answer'}));
 const before=sent.length;await inbox.run({t:NOON+960});assert.equal(sent.length,before,'not sent');assert.equal(drafts.length,1);assert.equal(drafts[0].threadId,'th');assert.match(decoded(drafts[0].raw).body,/looking into this and will get back/);
 const v=await inbox.view(),h=v.replies.find(r=>r.subject==='Re: Chargeback');assert.equal(h.status,'held');assert.match(h.reason,/Chargeback/)});

test('if the best model is not available on the key, it falls back to the chat model',async()=>{
 mail.x1=msg('x1','tx',{from:'cara@example.org',subject:'Hours?',text:'Do you ship on Saturdays?',date:NOON*1000+50});threads.tx=['x1'];
 claudeScript.push(()=>({__status:404,json:{error:{message:'model: claude-opus-5-5 not found'}}}),reply('Hi Amy,\n\nThank you so much for reaching out! Orders ship with UPS on business days.\n\nThank you so much for choosing Glow Lab!'),OK);
 const start=claudeCalls.length,before=sent.length;await inbox.run({t:NOON+1080});assert.equal(sent.length,before+1);
 assert.equal(claudeCalls[start].model,'claude-opus-5-5');assert.equal(claudeCalls[start+1].model,'claude-sonnet-5-5');assert.equal(claudeCalls[start+2].model,'claude-sonnet-5-5')});

test('preview writes and checks replies for recent buyer mail without sending or saving anything',async()=>{
 const before={sent:sent.length,drafts:drafts.length,log:(await inbox.view()).replies.length,mods:modified.length};
 claudeScript.push(reply('Hi Amy,\n\nPreview reply one.'),OK,reply('Hi Amy,\n\nPreview reply two.'),OK);
 const r=await inbox.preview({count:2});assert.equal(r.previews.length,2);assert.equal(r.previews[0].result,'send');assert.match(r.previews[0].final,/Best,\nJonah\n--\nJonah Szeder/);
 assert.equal(sent.length,before.sent);assert.equal(drafts.length,before.drafts);assert.equal(modified.length,before.mods);assert.equal((await inbox.view()).replies.length,before.log)});

test('the live UPS check, re-sent packages and Jonah\'s product facts and allowed promises go to Claude',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-DAN0000001',{...(await s.get('orders','GLP-DAN0000001')),tracking:'1Z999AA10123456784',shipment:{carrier:'ups',tracking:'1Z999AA10123456784'}});
  await s.put('manual_shipments','SHIP-T1',{id:'SHIP-T1',order_id:'GLP-DAN0000001',status:'open',reason:'resend',items:[{name:'KPV · 10 mg',quantity:1}],tracking:'1Z999AA10999999999',created:NOON-3600})});
 const tracked=[];inbox._setTrack(async n=>{tracked.push(n);return{state:'delivered',status_text:'Delivered',delivered_date:'2026-12-01',delivered_time:'12:46 PM',delivered_location:'Front Door'}});
 await call('/admin/inbox/settings',{facts:'Nasal sprays: the liquid base is normal 0.9% saline.',promises:'Broken vial: we ship a replacement right away.'},(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0]);
 mail.u1=msg('u1','tu',{from:'Dan <dan@example.org>',subject:'Where is it?',text:'Where is my order?',date:NOON*1000+60});threads.tu=['u1'];
 claudeScript.push(reply('Hey there Dan!\n\nI just checked and it was delivered December 1 at 12:46 PM at your front door.\n\nHave an incredible week!'),OK);
 const start=claudeCalls.length;await inbox.run({t:NOON+1200});const sys=JSON.stringify(claudeCalls[start].system);
 assert.deepEqual(tracked,['1Z999AA10123456784','1Z999AA10999999999'],'every box of the order is checked, the re-sent one too');assert.match(sys,/our_shop/);assert.match(sys,/BE SPECIFIC ABOUT THE BOX/);assert.match(sys,/live_carrier_check/);assert.match(sys,/12:46 PM/);assert.match(sys,/Front Door/);
 assert.match(sys,/sent_again/);assert.match(sys,/1Z999AA10999999999/);assert.match(sys,/0\.9% saline/);assert.match(sys,/Broken vial: we ship a replacement right away/);
 assert.match(JSON.stringify(claudeCalls[start+1].system),/Broken vial: we ship a replacement/,'the final check knows the allowed promises too');
 const v=await inbox.view();assert.match(v.facts,/saline/);assert.match(v.promises,/replacement/)});

test('defaults: saline fact and the broken-vial promise are there before Jonah edits anything',async()=>{const n=await transaction(s=>s.get('integrations','inbox_settings'));const d=await transaction(async s=>{await s.remove('integrations','inbox_settings');return inbox.notes(s)});assert.match(d.facts,/0\.9% saline/);assert.match(d.promises,/replacement vial right away/);if(n)await transaction(s=>s.put('integrations','inbox_settings',n))});

test('a final check that forgets to call verdict is asked once more; a 400 that is not about a missing model does not switch models',async()=>{
 mail.r1=msg('r1','tr',{from:'dan@example.org',subject:'Box?',text:'Did my box ship?',date:NOON*1000+70});threads.tr=['r1'];
 claudeScript.push(reply('Hey there Dan!\n\nYes, it shipped with UPS.\n\nHave an incredible week!'),()=>({stop_reason:'end_turn',content:[{type:'text',text:'Looks good.'}]}),OK);
 const start=claudeCalls.length,before=sent.length;await inbox.run({t:NOON+1320});assert.equal(sent.length,before+1);assert.equal(claudeCalls.length,start+3);
 assert.match(JSON.stringify(claudeCalls[start+2].messages[claudeCalls[start+2].messages.length-1]),/call the verdict tool/)});

test('voice reads the room: light fun only when the customer is light; never for money, late or lost packages, or upset customers',()=>{
 assert.match(inbox.VOICE,/READ THE ROOM/);assert.match(inbox.VOICE,/One man down unfortunately/);assert.match(inbox.VOICE,/fierce warrior/);
 assert.match(inbox.VOICE,/worried, frustrated, upset[\s\S]{0,200}no jokes at all/);assert.doesNotMatch(inbox.VOICE,/small family business|little family business/)});

// Fix it + tell them (4 Dec 2026): a cracked vial gets a replacement box by itself, and the reply says so with the tracking.
test('a cracked vial: it ships the replacement itself, the final check sees what was done, and a refused fix flags Jonah',async()=>{
 const shippo=require('../../netlify/functions/lib/shippo.cjs');const bought=[];
 shippo.replacement=async(id,{note,key})=>{bought.push({id,note,key});return transaction(async s=>{const o=await s.get('orders',id);const r={order_id:id,n:1,note,tracking:'1Z3G52C30299999999',label_url:'x',label_cost_cents:1582,service:'UPS 2nd Day Air',created:Math.floor(Date.now()/1000)};o.replacements=[r];await s.put('orders',id,o);return{...r,status:'label_bought'}})};
 await transaction(async s=>{await s.put('products',51,{id:51,name:'GHK-Cu · 50 mg',stock:4,price:4500,active:true,brand:'glow'});
  await s.put('orders','GLP-CAR0000001',{id:'GLP-CAR0000001',created:NOON-9*86400,status:'shipped',is_test:false,brand:'glow',total:9000,customer:{name:'Carla Diaz',email:'carla@example.org'},items:[{id:51,name:'GHK-Cu · 50 mg',quantity:2,price:4500,amount:9000}],tracking:'1ZCARLA',shipment:{tracking:'1ZCARLA',label_created_at:NOON-8*86400},delivery:{delivered:true}})});
 mail.c1=msg('c1','tc1',{from:'Carla Diaz <carla@example.org>',subject:'Cracked',text:'One of my GHK-Cu vials came cracked :(',date:NOON*1000+40});threads.tc1=['c1'];
 const tool=(name,input)=>()=>({stop_reason:'tool_use',content:[{type:'tool_use',id:'a1',name,input}]});
 let reviewSaw='';
 claudeScript.push(tool('ship_replacement',{order_number:'GLP-CAR0000001',items:[{product_id:51,quantity:1}],why:'1 GHK-Cu vial arrived cracked'}),
  body=>{const last=JSON.stringify(body.messages[body.messages.length-1]);assert.match(last,/1Z3G52C30299999999/,'Claude gets the real tracking back');return reply('Hi Carla,\n\nI am so sorry one GHK-Cu vial arrived cracked. A replacement vial ships today, here is the tracking: https://www.ups.com/track?loc=en_US&tracknum=1Z3G52C30299999999\n\nThanks for your patience!')()},
  body=>{reviewSaw=body.messages[0].content;return OK(body)});
 await inbox.run({t:NOON+900});
 assert.equal(bought.length,1);assert.match(reviewSaw,/ACTIONS ALREADY DONE[\s\S]*1Z3G52C30299999999/);
 const o=await transaction(s=>s.get('orders','GLP-CAR0000001'));assert.equal(o.replacements[0].auto.source,'email');
 assert.equal((await transaction(s=>s.get('products',51))).stock,3);
 let v=(await inbox.view()).replies.find(r=>r.to==='carla@example.org');assert.equal(v.status,'sent');assert.equal(v.needs_jonah,false);assert.match(v.actions[0].said,/Replacement shipped for GLP-CAR0000001/);
 // A second order from her that never shipped: the tool refuses, nothing is bought, and Jonah is flagged even if the draft forgot to.
 await transaction(async s=>{await s.put('orders','GLP-CAR0000002',{id:'GLP-CAR0000002',created:NOON-3600,status:'paid',paid:NOON-3600,is_test:false,brand:'glow',total:4500,customer:{name:'Carla Diaz',email:'carla@example.org'},items:[{id:51,name:'GHK-Cu · 50 mg',quantity:1,price:4500,amount:4500}]})});
 mail.c2=msg('c2','tc2',{from:'carla@example.org',subject:'Missing',text:'My new order is missing the vial',date:NOON*1000+50});threads.tc2=['c2'];
 claudeScript.push(tool('ship_replacement',{order_number:'GLP-CAR0000002',items:[{product_id:51,quantity:1}],why:'missing'}),
  reply('Hi Carla,\n\nI\'m looking into this personally and will get back to you today.\n\nThanks for your patience!'),OK);
 await inbox.run({t:NOON+1000});assert.equal(bought.length,1,'nothing bought for an order that has not shipped');
 v=(await inbox.view()).replies.find(r=>r.subject==='Re: Missing');assert.equal(v.needs_jonah,true);assert.match(v.reason,/has not shipped/)});

test('preview never ships anything; the voice knows what it can fix and the Skool link',async()=>{
 assert.match(inbox.VOICE,/WHAT YOU FIX YOURSELF/);
 // 7 Dec 2026: answer and explain everything the facts can answer in one email; "looking into it" only for the rest.
 assert.match(inbox.VOICE,/ANSWER IT ALL IN ONE EMAIL/);assert.match(inbox.VOICE,/don't need to buy a sprayer/);assert.match(inbox.VOICE,/only for the part you really can't answer/);assert.match(inbox.VOICE,/ship_replacement/);assert.match(inbox.VOICE,/add_to_order/);
 const cb=require('../../netlify/functions/lib/chatbot.cjs');assert.match(cb.facts({}),/skool\.com\/glow-lab-inner-circle-2611/);
 assert.deepEqual(inbox.ACTION_TOOLS.map(t=>t.name),['ship_replacement','add_to_order'])});

// One reply per person (Jonah, 6 Dec 2026: "only one message is sent when needed"). Elizabeth sent 3 emails on 4 Dec and
// got 3 replies in 6 minutes; now the replier waits until the person has been quiet, then answers everything once.
test('two emails in a row from one buyer: nothing while they are still writing, then ONE reply that covers both',async()=>{
 process.env.INBOX_SETTLE_MINUTES='8';
 try{await transaction(async s=>s.put('orders','GLP-EVE0000001',{id:'GLP-EVE0000001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:9000,customer:{name:'Eve Burst',email:'eve@example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:2}],tracking:'1Z999AA10123456784'}));
  const T0=NOON+3*3600;
  mail.e1=msg('e1','te1',{from:'Eve Burst <eve@example.org>',subject:'Missing item',text:'My KPV is missing from the box.',date:T0*1000});threads.te1=['e1'];
  mail.e2=msg('e2','te2',{from:'Eve Burst <eve@example.org>',subject:'one more thing',text:'Also the cap on the other one was loose.',date:(T0+120)*1000});threads.te2=['e2'];
  const before=sent.length,calls=claudeCalls.length;
  await inbox.run({t:T0+180});assert.equal(sent.length,before,'she wrote 1 minute ago: wait');assert.equal(claudeCalls.length,calls,'nothing written yet');
  claudeScript.push(reply('Hi Eve,\n\nA new KPV is on its way, and I added a replacement for the loose one too.\n\nThanks for your patience!'),OK);
  await inbox.run({t:T0+120+9*60});
  assert.equal(sent.length,before+1,'one reply for both emails');assert.equal(sent[sent.length-1].threadId,'te2','in the thread of her newest email');
  const prompt=claudeCalls[calls].messages[0].content;assert.match(prompt,/loose/);assert.match(prompt,/THEY ALSO SENT THESE[\s\S]*KPV is missing/,'the other email rides along');
  assert.ok(modified.some(x=>x.id==='e1')&&modified.some(x=>x.id==='e2'),'both emails are labeled');
  const n=sent.length;await inbox.run({t:T0+120+15*60});assert.equal(sent.length,n,'never answered again');
  const v=await inbox.view();const r=v.replies.find(x=>x.to==='eve@example.org');assert.equal(r.status,'sent');assert.match(r.question,/missing[\s\S]*loose|loose[\s\S]*missing/)}
 finally{process.env.INBOX_SETTLE_MINUTES='0'}});

test('a later email from the same buyer: the reply knows what we already told her, and the voice bans stock lines',async()=>{
 const T1=NOON+4*3600;mail.e3=msg('e3','te3',{from:'Eve Burst <eve@example.org>',subject:'still waiting',text:'Any update on my replacement?',date:T1*1000});threads.te3=['e3'];
 claudeScript.push(reply('Hi Eve,\n\nIt ships today and you will get the tracking by email.\n\nHave a great evening!'),OK);const calls=claudeCalls.length;
 await inbox.run({t:T1+60});const prompt=claudeCalls[calls].messages[0].content;
 assert.match(prompt,/WHAT WE ALREADY TOLD THEM[\s\S]*A new KPV is on its way/);
 const sys=JSON.stringify(claudeCalls[calls].system);assert.match(sys,/Never use these stock lines/);assert.match(sys,/Thank you for letting me know/);assert.match(sys,/answer all of them together in this one reply/);
 const rv=JSON.stringify(claudeCalls[calls+1].system);assert.match(rv,/does not repeat what WHAT WE ALREADY TOLD THEM already said/)});

test('asking again about something still waiting on Jonah is marked ASKED AGAIN in his alert',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-GAI0000001',{id:'GLP-GAI0000001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:5000,customer:{name:'Gail Again',email:'gail@example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:1}]});await s.put('inbox_replies','old-gail',{id:'old-gail',at:NOON+4*3600+30,day:new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),to:'gail@example.org',status:'sent',needs_jonah:true,reason:'Refund question',reply:'I am looking into this personally.'})});
 const T2=NOON+5*3600;mail.g9=msg('g9','tg9',{from:'Gail Again <gail@example.org>',subject:'refund?',text:'Did you look at my refund yet?',date:T2*1000});threads.tg9=['g9'];
 const pushes=[];const wp=require('../../netlify/functions/lib/web-push.cjs');const keep=wp.sendAll;wp.sendAll=async m=>{pushes.push(m);return 1};
 try{claudeScript.push(reply('Hi Gail,\n\nIt is still with Jonah today.\n\nThanks for your patience!',true,'Refund question'),OK);await inbox.run({t:T2+60});
  assert.ok(pushes.some(p=>/ASKED AGAIN/.test(p.body)),'the alert says he asked again')}finally{wp.sendAll=keep}});

test('carrier check in plain words: address problem, only a label, delivered (7 Dec 2026, Fay J.)',()=>{
 const T=Math.floor(Date.parse('2026-12-07T22:00:00Z')/1000);
 let r=inbox._readCheck({state:'in_transit',details:'Address Change Requested',last_at:T-3000,location:'Phoenix, AZ'},T-9*86400,T);
 assert.equal(r.problem,'Address Change Requested');assert.match(r.means,/problem: Address Change Requested/);assert.equal(r.last_location,'Phoenix, AZ');
 r=inbox._readCheck({state:'pre_transit',details:'Shipper created a label, UPS has not received the package yet.',eta:T+86400},T-14*86400,T);
 assert.match(r.means,/only the shipping label.*14 days.*Do not say it is on the way/);assert.equal(r.expected_delivery,undefined,'no promised date for a box the carrier never got');assert.equal(r.problem,undefined);
 r=inbox._readCheck({state:'delivered',delivered_date:'2026-12-02',delivered_time:'8:31 PM',delivered_location:'Front Door'},T-5*86400,T);
 assert.equal(r.means,'Delivered.');assert.match(r.delivered,/2026-12-02 · 8:31 PM · Front Door/)});

test('photos: a cracked-vial picture is downloaded from Gmail and shown to Claude and to the final check; an unreadable HEIC is named so the reply can ask again; logos are skipped',async()=>{
 const sharp=require('sharp');const jpg=await sharp({create:{width:3000,height:2000,channels:3,background:'#c33'}}).jpeg().toBuffer();
 const heic=Buffer.alloc(20000,7),logo=await sharp({create:{width:20,height:20,channels:3,background:'#000'}}).png().toBuffer();
 const att={};let fetched=0;
 mail.p1={id:'p1',threadId:'tp1',internalDate:String(NOON*1000+70),labelIds:['INBOX'],payload:{mimeType:'multipart/mixed',headers:[{name:'From',value:'Dan Moss <dan@example.org>'},{name:'Subject',value:'Broken vial'},{name:'Message-ID',value:'<p1@mail.example>'}],
  parts:[{mimeType:'text/plain',body:{data:b64('Look, it came like this')}},
   {mimeType:'image/jpeg',filename:'IMG_1234.jpg',body:{attachmentId:'A1',size:jpg.length}},
   {mimeType:'image/heic',filename:'IMG_1235.HEIC',body:{attachmentId:'A2',size:heic.length}},
   {mimeType:'image/png',filename:'logo.png',body:{data:logo.toString('base64url'),size:logo.length}}]}};threads.tp1=['p1'];
 att.A1=jpg;att.A2=heic;
 inbox._setFetch(async(url,opts={})=>{const m=String(url).match(/\/messages\/p1\/attachments\/(A\d)$/);if(m){fetched++;return{ok:true,status:200,json:async()=>({data:att[m[1]].toString('base64url'),size:att[m[1]].length})}}return base(url,opts)});
 let writerSaw,reviewSaw;
 claudeScript.push(body=>{writerSaw=body.messages[0].content;return reply('Hi Dan,\n\nThank you for the photo. I can see the vial arrived cracked, and I am so sorry. The other picture would not open on my end, could you send it again as a regular photo?\n\nThanks!')()},body=>{reviewSaw=body.messages[0].content;return OK(body)});
 await inbox.run({t:NOON+1100});
 assert.equal(fetched,2,'both attachments downloaded (the logo is too small to bother)');
 assert.ok(Array.isArray(writerSaw),'the email goes to Claude as text + pictures');
 const imgs=writerSaw.filter(c=>c.type==='image');assert.equal(imgs.length,1,'one readable photo');assert.equal(imgs[0].source.media_type,'image/jpeg');
 const meta=await sharp(Buffer.from(imgs[0].source.data,'base64')).metadata();assert.ok(Math.max(meta.width,meta.height)<=1568,'resized for Claude');
 assert.match(writerSaw[0].text,/PHOTOS THEY SENT[\s\S]*IMG_1235\.HEIC/,'the HEIC that could not open is named');
 assert.ok(Array.isArray(reviewSaw)&&reviewSaw.some(c=>c.type==='image'),'the final check sees the photo too');
 const v=(await inbox.view()).replies.find(r=>r.subject==='Re: Broken vial');assert.equal(v.status,'sent');assert.equal(v.photos,1);assert.equal(v.photos_unread,1);
 assert.deepEqual(inbox._photoParts(mail.p1.payload).map(p=>p.name),['IMG_1234.jpg','IMG_1235.HEIC'])});

test('first person only: never "Jonah will…" about himself, and never "personally" (Jonah, 8 Dec 2026)',async()=>{
 const v=require('fs').readFileSync(require.resolve('../../netlify/functions/lib/inbox-replies.cjs'),'utf8');assert.match(v,/YOU ARE JONAH/);assert.ok(!/say "I'm looking into this personally/.test(v),'the script no longer tells it to say that');
 mail.j1=msg('j1','tj1',{from:'Bob Stone <bob@example.org>',subject:'Which spray?',text:'Not sure which nasal I got',date:NOON*1000+80});threads.j1=['j1'];threads.tj1=['j1'];
 claudeScript.push(reply('Hey Bob!\n\nIf what you got doesn\'t look like a nasal spray, just reply with a quick photo and Jonah will take a look for you. I\'m looking into this personally as well, and Jonah\'s checking the box today.'),OK);
 const before=sent.length;await inbox.run({t:NOON+1200});assert.equal(sent.length,before+1);
 const b=decoded(sent[sent.length-1].raw).body.split('\n\n').slice(0,2).join('\n\n');
 assert.match(b,/I will take a look for you/);assert.match(b,/I'm looking into this as well/);assert.match(b,/I'm checking the box today/);
 assert.ok(!/Jonah|personally/.test(b),'no third person, no "personally": '+b)});

// 9 Dec 2026: 32 of 40 replies were handed to Jonah and nothing tracked whether he followed up.
test('Waiting on you: one row per customer, oldest first, until Done; done hand-offs stop counting as "asked again"',async()=>{
 const T=Math.floor(Date.now()/1000);
 await transaction(async s=>{for(const r of await s.list('inbox_replies'))await s.delete?.('inbox_replies',r.id);
  const put=(id,to,name,at,extra={})=>s.put('inbox_replies',id,{id,to,name,at,day:'x',status:'sent',needs_jonah:true,reason:'Check on '+id,orders:['GLP-'+id.toUpperCase()],...extra});
  await put('w1','fay@example.com','Fay J',T-3*86400);await put('w2','fay@example.com','Fay J',T-3600,{reason:'Cloudy BAC water'});
  await put('w3','dev@example.com','Devan K',T-2*86400,{status:'held'});await put('w4','old@example.com','Old One',T-30*86400);
  await s.put('inbox_replies','w5',{id:'w5',to:'ok@example.com',name:'Fine',at:T,day:'x',status:'sent',needs_jonah:false})});
 const w=inbox.waitingOf(await transaction(s=>s.list('inbox_replies'))).filter(x=>/example\.com$/.test(x.to));
 assert.deepEqual(w.map(x=>x.to),['fay@example.com','dev@example.com'],'oldest first; 30-day-old and no-need rows left out');
 assert.equal(w[0].n,2);assert.equal(w[0].reasons[0].text,'Cloudy BAC water','newest reason first');assert.equal(w[1].reasons[0].held,true);
 const owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 const r=await call('/admin/inbox/done',{to:'FAY@example.com'},owner);assert.equal(r.status,200);
 assert.ok(!r.body.waiting.some(x=>x.to==='fay@example.com'),'both of Fay\'s rows are closed');assert.ok(r.body.waiting.some(x=>x.to==='dev@example.com'));
 const rows=await transaction(s=>s.list('inbox_replies'));assert.ok(rows.find(x=>x.id==='w1').done_at&&rows.find(x=>x.id==='w2').done_at);assert.ok(!rows.find(x=>x.id==='w3').done_at);
 await assert.rejects(call('/admin/inbox/done',{to:''},owner),/Whose/);
});

// ---- Reading the situation (Jonah, 10 Dec 2026: "analyzing the situation and if it needs immediate response with a statement saying we are still looking into the situation") ----
test('the read of the situation: safe fallbacks when Claude leaves it out or gets it wrong',()=>{
 assert.deepEqual(inbox.readOf({},{}),{needs:false,situation:'',kind:'other',urgency:'',reply_type:'answer'},'nothing given: a plain answer');
 assert.equal(inbox.readOf({reply_type:'answer'},{needs:true}).reply_type,'looking_into_it','needs Jonah is never called an answer');
 assert.equal(inbox.readOf({reply_type:'looking_into_it'},{}).needs,true,'a looking-into-it reply always lands on Waiting on you');
 assert.equal(inbox.readOf({reply_type:'fixed'},{fixed:false}).reply_type,'answer','"fixed" only when a tool really did it');
 assert.equal(inbox.readOf({},{fixed:true}).reply_type,'fixed');
 assert.equal(inbox.readOf({urgency:'later'},{needs:true,waiting:1}).urgency,'now','wrote again while still waiting: urgent, whatever Claude said');
 assert.equal(inbox.readOf({urgency:'soon',kind:'weird'},{needs:true}).urgency,'today');assert.equal(inbox.readOf({kind:'weird'},{}).kind,'other');
 assert.equal(inbox.readOf({situation:'  2 nasal kits\n missing  '},{}).situation,'2 nasal kits missing')});
test('voice: read the situation first, name what is being looked into, and a still-looking update when they write again',()=>{
 for(const re of [/FIRST, READ THE SITUATION/,/urgency "now"/,/reply_type "looking_into_it"/,/reply_type "still_looking"/,/NEVER write "not forgotten"/,/Never send a looking-into-it line for something the facts answer/])assert.match(inbox.VOICE,re);
 assert.match(inbox.HOUSE_FACTS,/lyophilized/i);assert.match(inbox.HOUSE_FACTS,/does not affect the product/)});
test('she writes again while still waiting: Claude is told what is still open, the reply is logged as still-looking and urgent, and Jonah\'s alert leads with URGENT',async()=>{
 const T=Math.floor(Date.now()/1000),day=new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'});
 await transaction(async s=>{await s.put('orders','GLP-NINA000001',{id:'GLP-NINA000001',created:NOON-3*86400,status:'shipped',is_test:false,brand:'glow',total:9000,customer:{name:'Nina Kits',email:'nina@example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:1}]});
  await s.put('inbox_replies','old-nina',{id:'old-nina',at:NOON+2*3600,day,to:'nina@example.org',name:'Nina Kits',status:'sent',needs_jonah:true,reason:'2 nasal kits were not in the box for GLP-NINA000001',reply:'I\'m looking into why the two nasal kits weren\'t in your box, and I\'ll get back to you today.',orders:['GLP-NINA000001']})});
 const T2=NOON+6*3600;mail.n1=msg('n1','tn1',{from:'Nina Kits <nina@example.org>',subject:'nasal kits',text:'Any news on my nasal kits?',date:T2*1000});threads.tn1=['n1'];
 const pushes=[];const wp=require('../../netlify/functions/lib/web-push.cjs');const keep=wp.sendAll;wp.sendAll=async m=>{pushes.push(m);return 1};const before=claudeCalls.length;
 try{claudeScript.push(reply('Hi Nina,\n\nYou are not forgotten. I\'m still looking into the two nasal kits for your order, and you\'ll hear from me today.\n\nThanks for your patience!',true,'Nina asked again about the 2 nasal kits',{situation:'Asked again about 2 nasal kits missing from GLP-NINA000001',kind:'missing_item',urgency:'today',reply_type:'still_looking'}),OK);
  await inbox.run({t:T2+60})}finally{wp.sendAll=keep}
 const calls=claudeCalls.slice(before),wrote=calls[0],checked=calls[1],asText=c=>typeof c==='string'?c:c.map(x=>x.text||'').join('\n');
 assert.match(asText(wrote.messages[0].content),/STILL WAITING ON ME[\s\S]*2 nasal kits were not in the box/,'the open hand-off is in front of Claude');
 assert.ok(wrote.system.some(x=>/lyophilized/i.test(x.text)),'the always-on product fact is in the facts');
 assert.match(asText(checked.messages[0].content),/THE WRITER'S READ OF THE SITUATION: Asked again about 2 nasal kits[\s\S]*reply type: still_looking/,'the final check sees the read');
 const v=await inbox.view(),r=v.replies.find(x=>x.subject==='Re: nasal kits');assert.equal(r.reply_type,'still_looking');assert.equal(r.kind,'missing_item');assert.equal(r.urgency,'now','asked again → urgent');assert.match(r.situation,/2 nasal kits/);
 assert.ok(pushes.some(p=>/^URGENT: /.test(p.title)&&/URGENT Nina/.test(p.body)),'phone alert leads with URGENT');
 const w=v.waiting.find(x=>x.to==='nina@example.org');assert.equal(w.urgent,true);assert.match(w.situation,/2 nasal kits/);assert.equal(v.waiting[0].urgent,true,'urgent people come first on Waiting on you');assert.match(v.house_facts,/lyophilized/i)});
test('a first hand-off that can wait is not marked urgent, and a full answer carries no urgency',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-OWEN000001',{id:'GLP-OWEN000001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:4000,customer:{name:'Owen Ask',email:'owen@example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:1}]})});
 const T3=NOON+7*3600;mail.ow1=msg('ow1','tow1',{from:'Owen Ask <owen@example.org>',subject:'wholesale',text:'Do you sell wholesale?',date:T3*1000});threads.tow1=['ow1'];
 claudeScript.push(reply('Hey Owen!\n\nI\'m looking into wholesale for you and will get back to you today.\n\nHave a wonderful day!',true,'Wholesale question',{situation:'Asks if we sell wholesale',kind:'other',urgency:'later',reply_type:'looking_into_it'}),OK);await inbox.run({t:T3+60});
 let v=await inbox.view(),r=v.replies.find(x=>x.subject==='Re: wholesale');assert.equal(r.urgency,'later');assert.equal(v.waiting.find(x=>x.to==='owen@example.org').urgent,false);
 assert.ok(v.waiting.findIndex(x=>x.to==='nina@example.org')<v.waiting.findIndex(x=>x.to==='owen@example.org'),'urgent before not urgent');
 mail.ow2=msg('ow2','tow2',{from:'Owen Ask <owen@example.org>',subject:'powder',text:'My powder came broken apart, is that ok?',date:(T3+600)*1000});threads.tow2=['ow2'];
 claudeScript.push(reply('Hey Owen!\n\nThat is completely fine. The powder can break apart in shipping and it does not affect the product.\n\nI hope this helps!',false,'',{situation:'Powder arrived broken apart; asks if it is ok',kind:'product_question',reply_type:'answer',urgency:'now'}),OK);await inbox.run({t:T3+700});
 v=await inbox.view();r=v.replies.find(x=>x.subject==='Re: powder');assert.equal(r.needs_jonah,false);assert.equal(r.reply_type,'answer');assert.equal(r.urgency,'','no urgency on a full answer')});

// ---- The subject line is read too (Jonah, 10 Dec 2026: Dolores W.'s whole question was in the subject, the body was blank,
// and the reply said her email "came through blank") ----
test('a question written only in the subject line reaches Claude as the message; the voice never calls it blank',async()=>{
 assert.match(inbox._said(msg('x','t',{from:'a@b.c',subject:'Hi this is Dolores. The stuff won\'t come out after I mix it. What do I do',text:''})),/body is empty\. Their message is the subject line: "Hi this is Dolores\. The stuff won't come out/);
 assert.equal(inbox._said(msg('x','t',{from:'a@b.c',subject:'Re: Glow Lab order received GLP-E25FE5DF2E · $94.00',text:'I finally received my order.'})),'I finally received my order.','our own subject is not repeated');
 assert.equal(inbox._said(msg('x','t',{from:'a@b.c',subject:'Wrong item',text:'I got a KPV vial'})),'Subject: Wrong item\nI got a KPV vial','their own subject is shown with the body');
 assert.match(inbox.VOICE,/READ THE SUBJECT LINE TOO[\s\S]*Never tell someone their email came through blank when the subject line has words/);
 await transaction(async s=>{await s.put('orders','GLP-DOLO000001',{id:'GLP-DOLO000001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:5000,customer:{name:'Dolores Wilson',email:'dolores@example.org'},items:[{id:1,name:'BPC-157 · 10 mg',quantity:1}]})});
 const T=NOON+8*3600;mail.d1=msg('d1','td1',{from:'Dolores Wilson <dolores@example.org>',subject:'Hi this is Dolores wilson. Im trying to mix the peptides but the stuff won\'t come out. What do I do',text:'',date:T*1000});threads.td1=['d1'];const before=claudeCalls.length;
 claudeScript.push(reply('Hi Dolores,\n\nEverything we sell is for laboratory research only, so we can\'t help with mixing.\n\nHave a wonderful day!',false,'',{situation:'Asks how to mix a vial',kind:'product_question',reply_type:'answer'}),OK);await inbox.run({t:T+60});
 const wrote=claudeCalls[before],txt=typeof wrote.messages[0].content==='string'?wrote.messages[0].content:wrote.messages[0].content.map(x=>x.text||'').join('\n');
 assert.match(txt,/Their message is the subject line: "Hi this is Dolores wilson\. Im trying to mix the peptides/);assert.doesNotMatch(txt,/\(no text\)/);
 const v=await inbox.view(),r=v.replies.find(x=>x.to==='dolores@example.org');assert.match(r.question,/trying to mix the peptides/,'Management shows what she asked')});

// The senior check (Jonah, 18 Dec 2026: "if its like really important, i need you to look at it and if you can solve it,
// then solve it, but if not it comes to me").
const resolve=x=>body=>{assert.ok(body.thinking&&body.thinking.budget_tokens>0,'the second look thinks it through');assert.ok(body.tools.some(t=>t.name==='resolve'));assert.match(JSON.stringify(body.system),/most senior person/);return{stop_reason:'tool_use',content:[{type:'tool_use',id:'z1',name:'resolve',input:x}]}};
test('an important email that the second look can solve: the solving reply goes out and nothing reaches Jonah',async()=>{
 await transaction(async s=>{for(const [k,n] of [['SDAN','Sid Dane'],['SCAR','Cora Senn']])await s.put('orders','GLP-'+k+'000001',{id:'GLP-'+k+'000001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:5000,customer:{name:n,email:n.split(' ')[0].toLowerCase()+'@senior.example'},items:[{id:1,name:'KPV · 10 mg',quantity:1}],tracking:'1Z999AA10123456784'})});
 mail.sx1=msg('sx1','tsx1',{from:'Sid Dane <sid@senior.example>',subject:'Never got my order',text:'I never received my order and I want a refund.',date:(NOON+3000)*1000});threads.tsx1=['sx1'];
 const draftsBefore=drafts.length,sentBefore=sent.length;
 claudeScript.push(reply('Hi Dan,\n\nI\'m looking into your order and will get back to you today.\n\nThanks for your patience!',true,'Says never received; wants refund',{urgency:'now',kind:'not_delivered',reply_type:'looking_into_it'}),OK,
  resolve({solved:true,reply:'Hi Dan,\n\nYour KPV went out in the same box as your other order, and UPS shows it on its way to you now.\n\nHave a great day!',what_happened:'x',checked:'y'}),OK);
 const r=await inbox.run({t:NOON+3600});assert.equal(r.sent,1);assert.equal(sent.length,sentBefore+1);assert.equal(drafts.length,draftsBefore,'no draft for Jonah');
 assert.match(decoded(sent.at(-1).raw).body,/same box as your other order/);
 const log=await transaction(s=>s.list('inbox_replies'));const rec=log.find(x=>x.in_reply_to==='sx1');assert.equal(rec.senior.solved,true);assert.equal(rec.needs_jonah,false);
 const sys=JSON.stringify(claudeCalls.find(c=>JSON.stringify(c.system).includes('Never got my order')||true).system);assert.match(sys,/HOW OUR SHOP WORKS/,'the Glow brain rides along');assert.match(sys,/NEVER SAY/)});
test('an important email it cannot solve: an honest reply now, a brief for Jonah, and a follow-up saved as a Gmail draft',async()=>{
 mail.sx2=msg('sx2','tsx2',{from:'Cora Senn <cora@senior.example>',subject:'Chargeback',text:'If I don\'t get my money back I will file a chargeback.',date:(NOON+4000)*1000});threads.tsx2=['sx2'];
 const draftsBefore=drafts.length;
 claudeScript.push(reply('Hi Cara,\n\nI\'m looking into your refund request for your KPV order and will get back to you today.\n\nThanks for your patience!',true,'Refund + chargeback threat',{urgency:'now',kind:'payment',reply_type:'looking_into_it'}),OK,
  resolve({solved:false,reply:'Hi Cara,\n\nI\'m looking into a refund for your KPV order right now, and I\'ll get back to you today.\n\nThanks for your patience!',what_happened:'Wants a refund, says chargeback otherwise.',checked:'GLP-CAR0000001 shipped, tracking 1Z999AA10123456784.',decision:'Refund or re-ship?',recommend:'Refund in full: she has not received it.',follow_up:'Hi Cara,\n\nI\'ve refunded your KPV order in full. You\'ll see it back on your card in a few days.\n\nHave a wonderful week!'}),OK);
 const r=await inbox.run({t:NOON+4600});assert.equal(r.sent,1);
 assert.equal(drafts.length,draftsBefore+1,'the follow-up waits as a draft in her thread');assert.equal(drafts.at(-1).threadId,'tsx2');assert.match(decoded(drafts.at(-1).raw).body,/refunded your KPV order/);
 const log=await transaction(s=>s.list('inbox_replies'));const rec=log.find(x=>x.in_reply_to==='sx2');assert.equal(rec.needs_jonah,true);assert.equal(rec.senior.solved,false);assert.equal(rec.senior.recommend,'Refund in full: she has not received it.');assert.equal(rec.senior.follow_up_draft,'d'+drafts.length)});
test('important() picks the right emails',()=>{
 assert.equal(inbox.important({needs_jonah:true,urgency:'now'},{action:'send'},'where is it'),true);
 assert.equal(inbox.important({needs_jonah:true,urgency:'today'},{action:'send'},'can you send an invoice'),false);
 assert.equal(inbox.important({needs_jonah:false},{action:'send'},'I had a reaction to the serum'),true);
 assert.equal(inbox.important({needs_jonah:false},{action:'hold'},'hi'),true);
 assert.equal(inbox.important({no_reply:true},{action:'send'},'refund'),false)});

test('Beijing, Shanghai and B2B mail is never answered as Glow Lab, even from a Glow buyer (Jonah, 27 Dec 2026)',async()=>{
 mail={};threads={};sent.length=0;drafts.length=0;const calls=claudeCalls.length,T=NOON+4000;const from='Dan Moss <dan@example.org>',d=(T-600)*1000;
 mail.sup1=msg('sup1','tsup1',{from,date:d,subject:'Re: Beijing Peptides: payment received (BJP-7B5422AF53)',text:'Hi checking on the status of my order any update?'});
 mail.sup2=msg('sup2','tsup2',{from:'Bob Stone <bob@example.org>',date:d,subject:'any update?',text:'Any news?\n\nOn Tue, Dec 22, 2026 at 11:36 AM Shanghai Peptides <support@glowglps.com> wrote:\n> Payment received.'});
 mail.sup3=msg('sup3','tsup3',{from:'New Person <new@example.org>',date:d,subject:'Hello',text:'When does it ship?',headers:[{name:'To',value:'orders@beijingpeptides.com'}]});
 for(const k of ['sup1','sup2','sup3'])threads['t'+k]=[k];
 const r=await inbox.run({t:T});assert.equal(r.status,'ok');assert.equal(sent.length,0);assert.equal(drafts.length,0);assert.equal(claudeCalls.length,calls,'Claude is not even asked');
 for(const [k,site] of [['sup1','Beijing Peptides'],['sup2','Shanghai Peptides'],['sup3','Beijing Peptides']])assert.equal(inbox.supplySite(mail[k]),site);
 assert.equal(inbox.supplySite(msg('g','tg',{from,subject:'Re: Glow Lab GLP-DAN0000001',text:'Is this a peptide from Beijing? Where is my order'})),'');
 await inbox.run({t:T+120});assert.equal(sent.length,0)});
test('buyer alerts are quiet by default: no phone alert, and a buyer who got no answer still lands on the waiting list until Done',async()=>{
 const T=NOON+7*3600;await transaction(async s=>{const st=await s.get('settings','main');st.team_emails=false;await s.put('settings','main',st);
  await s.put('orders','GLP-QUIET00001',{id:'GLP-QUIET00001',created:NOON-86400,status:'shipped',is_test:false,brand:'glow',total:5000,customer:{name:'Quinn Quiet',email:'quinn@example.org'},items:[{id:1,name:'KPV · 10 mg',quantity:1}]});
  for(const n of [1,2,3])await s.put('inbox_replies','q'+n,{id:'q'+n,at:NOON,day:new Date(T*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'}),to:'quinn@example.org',name:'Quinn Quiet',status:'sent',needs_jonah:false,reply:'x'})});
 mail.q9=msg('q9','tq9',{from:'Quinn Quiet <quinn@example.org>',subject:'hello?',text:'Still here',date:T*1000});threads.tq9=['q9'];
 const before=await transaction(s=>inbox.waitingCount(s)),pushes=[],wp=require('../../netlify/functions/lib/web-push.cjs'),keep=wp.sendAll,n=sent.length;wp.sendAll=async m=>{pushes.push(m);return 1};
 try{await inbox.run({t:T+60})}finally{wp.sendAll=keep}
 assert.deepEqual(pushes,[]);assert.equal(sent.length,n);const after=await transaction(s=>inbox.waitingCount(s));assert.equal(after.waiting,before.waiting+1);assert.equal(after.unanswered,before.unanswered+1);
 await inbox.markDone('quinn@example.org');assert.deepEqual(await transaction(s=>inbox.waitingCount(s)),before)});
