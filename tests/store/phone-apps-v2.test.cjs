'use strict';
// Phone apps, all three (Jonah, 6 Dec 2026: "the best features, modern features … live widgets + badges, smart alerts,
// Face ID + speed"): Face ID for Glow Admin and Glow Lab, smart alert choices per phone, stock and live alerts,
// new-sale alerts for Glow Partners, the live numbers call, and the service workers' slow-signal files.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-apps-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-phone-apps-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs');
const wp=require('../../netlify/functions/lib/web-push.cjs'),sa=require('../../netlify/functions/lib/smart-alerts.cjs'),pp=require('../../netlify/functions/lib/partner-push.cjs'),pulse=require('../../netlify/functions/lib/pulse.cjs');
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const H={'x-store-request':'1',host:'127.0.0.1:8787'};
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const T=Math.floor(Date.now()/1000);
test('setup',async()=>{await transaction(require('../../tools/store/seed-data.cjs').seed)});
const rpHash=crypto.createHash('sha256').update('127.0.0.1').digest(),cd=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
// A real phone passkey, made and used with node:crypto.
function device(){const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),credId=crypto.randomBytes(32);let count=0;
 return{id:credId.toString('base64url'),
  reg:st=>({id:credId.toString('base64url'),client_data:cd({type:'webauthn.create',challenge:st.challenge,origin:'http://127.0.0.1:8787'}),auth_data:Buffer.concat([rpHash,Buffer.from([0x45]),Buffer.from([0,0,0,0]),Buffer.alloc(16),Buffer.from([0,32]),credId]).toString('base64url'),public_key:publicKey.export({format:'der',type:'spki'}).toString('base64url'),alg:-7,label:'iPhone'}),
  get:(l,{replay=false}={})=>{if(!replay)count++;const raw=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:l.challenge,origin:'http://127.0.0.1:8787'})),c=Buffer.alloc(4);c.writeUInt32BE(count);const ad=Buffer.concat([rpHash,Buffer.from([0x05]),c]);
   return{challenge_id:l.challenge_id,id:credId.toString('base64url'),client_data:raw.toString('base64url'),auth_data:ad.toString('base64url'),signature:crypto.sign('sha256',Buffer.concat([ad,crypto.createHash('sha256').update(raw).digest()]),privateKey).toString('base64url')}}}}

test('Glow Admin: Face ID after a password sign-in, then sign in with a glance; a copied answer is blocked',async()=>{
 const owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password',remember:true}));
 const d=device(),st=(await call('/admin/passkey/start',{},owner)).body;assert.equal(st.rp_id,'127.0.0.1');assert.equal(st.rp_name,'Glow Admin');
 const done=(await call('/admin/passkey/finish',d.reg(st),owner)).body;assert.equal(done.devices.length,1);assert.equal(done.devices[0].label,'iPhone');
 await assert.rejects(call('/admin/passkey/start',{}),e=>e.status===401,'only while signed in');
 const l=(await call('/admin/passkey/login-start',{})).body,first=d.get(l);const r=await call('/admin/passkey/login',first);assert.match(r.headers['Set-Cookie'],/^glow_next_admin=.*Max-Age=2592000/);
 assert.ok((await call('/admin/data',null,cookieOf(r))).body.orders,'the Face ID session opens Management');
 const l2=(await call('/admin/passkey/login-start',{})).body;await assert.rejects(call('/admin/passkey/login',{...d.get(l2,{replay:true})}),e=>e.status===401,'same counter again = copied');
 // A customer passkey can't open Management.
 const list=(await call('/admin/passkey/list',{},owner)).body.devices;assert.equal(list.length,1);await call('/admin/passkey/remove',{id:list[0].id},owner);
 const l3=(await call('/admin/passkey/login-start',{})).body;await assert.rejects(call('/admin/passkey/login',d.get(l3)),e=>e.status===401,'turned off')});

test('Glow Lab: a customer turns on Face ID and signs in with it; a password change turns it off',async()=>{
 const pw=await accounts.passwordHash('customer long password 1');
 await transaction(s=>s.put('customers',accounts.hash('ann@example.test'),{id:accounts.hash('ann@example.test'),email:'ann@example.test',name:'Ann Lee',verified:true,auth_version:1,password:pw,created:T}));
 const c=cookieOf(await call('/account/login',{email:'ann@example.test',password:'customer long password 1'}));
 const d=device(),st=(await call('/account/passkey/start',{},c)).body;assert.equal(st.rp_name,'Glow Lab');await call('/account/passkey/finish',d.reg(st),c);
 const l=(await call('/account/passkey/login-start',{})).body,r=await call('/account/passkey/login',d.get(l));const c2=cookieOf(r);assert.equal((await call('/account',null,c2)).body.customer.email,'ann@example.test');
 // The customer passkey never opens Management.
 const la=(await call('/admin/passkey/login-start',{})).body;await assert.rejects(call('/admin/passkey/login',d.get(la)),e=>e.status===401);
 await transaction(async s=>{const a=await s.get('customers',accounts.hash('ann@example.test'));a.auth_version=2;await s.put('customers',a.id,a)});
 const l2=(await call('/account/passkey/login-start',{})).body;await assert.rejects(call('/account/passkey/login',d.get(l2)),e=>e.status===401&&/password changed/.test(e.message))});

test('smart alerts: each phone hears only what it picked; quiet hours; big orders can ring through',()=>{
 const at=h=>Math.floor(Date.parse('2026-12-08T00:00:00-05:00')/1000)+h*3600; // h o'clock Eastern
 const all={},big={prefs:{orders:'big',big_cents:20000}},quiet={prefs:{quiet:true,quiet_from:22*60,quiet_to:7*60,quiet_big:true,big_cents:25000}},noPack={prefs:{packing:false,stock:false}};
 const small={order:'GLP-1',total:5000,title:'NEW ORDER'},large={order:'GLP-2',total:30000},pack={title:'❓ Packing needs you',tag:'packing-q'},stock={kind:'stock',title:'📦'},inbox={title:'x',url:'/store-next/admin#inbox'};
 assert.ok(wp.wants(all,small,at(12)));assert.equal(wp.wants(big,small,at(12)),false);assert.ok(wp.wants(big,large,at(12)));
 assert.equal(wp.wants(quiet,small,at(23)),false,'quiet at 11 PM');assert.ok(wp.wants(quiet,large,at(23)),'big order rings through');assert.ok(wp.wants(quiet,small,at(9)),'not quiet at 9 AM');
 assert.equal(wp.wants(noPack,pack,at(12)),false);assert.equal(wp.wants(noPack,stock,at(12)),false);assert.ok(wp.wants(noPack,inbox,at(12)));
 assert.ok(wp.wants(quiet,{tag:'test',title:'test'},at(23)),'a test always arrives');
 assert.equal(wp.kindOf(inbox),'messages');assert.equal(wp.kindOf(pack),'packing');assert.equal(wp.kindOf(small),'orders');
 assert.deepEqual(wp.cleanPrefs({orders:'nope',big_cents:-5,quiet:'yes'}),wp.PREF_DEFAULT,'junk falls back to the defaults')});

test('smart alerts: the phone keeps its choices when it turns alerts on again',async()=>{
 const owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}));const sub={endpoint:'https://web.push.apple.com/abc',keys:{p256dh:'k'.repeat(40),auth:'a'.repeat(20)}};
 await call('/admin/push/subscribe',{subscription:sub,device:'iPhone app'},owner);
 assert.equal((await call('/admin/push/prefs',{endpoint:sub.endpoint},owner)).body.prefs.orders,'all');
 await call('/admin/push/prefs',{endpoint:sub.endpoint,prefs:{orders:'big',big_cents:15000,stock:false}},owner);await call('/admin/push/subscribe',{subscription:sub,device:'iPhone app'},owner);
 const p=(await call('/admin/push/prefs',{endpoint:sub.endpoint},owner)).body.prefs;assert.equal(p.orders,'big');assert.equal(p.big_cents,15000);assert.equal(p.stock,false);
 await transaction(async s=>s.remove('push_subs',(await s.list('push_subs'))[0].id))});

test('stock alert: products that just became "order now", once a day, grouped',async()=>{
 const sent=[],push={sendAll:async m=>{sent.push(m);return{sent:1}}},t=Math.floor(Date.parse('2026-12-08T15:00:00Z')/1000);
 const smart=items=>async()=>({restock:{items}});
 await sa.stockCheck({t,push,smart:smart([{name:'BAC Water · 3 mL',status:'now',store:-3,suggest:170},{name:'KPV · 5 mg',status:'soon',store:4}])});
 assert.equal(sent.length,1);assert.equal(sent[0].kind,'stock');assert.match(sent[0].body,/BAC Water · 3 mL \(0 left, order 170\)/);
 await sa.stockCheck({t:t+3600,push,smart:smart([{name:'BAC Water · 3 mL',status:'now',store:-3}])});assert.equal(sent.length,1,'not again the same day');
 await sa.stockCheck({t:t+7200,push,smart:smart([{name:'BAC Water · 3 mL',status:'now'},{name:'Mito-31 · 10 mg',status:'now',store:1,suggest:10}])});assert.equal(sent.length,2);assert.match(sent[1].title,/1 running out/);
 const night=Math.floor(Date.parse('2026-12-09T03:00:00Z')/1000);assert.equal((await sa.stockCheck({t:night,push,smart:smart([{name:'X',status:'now'}])})).status,'waiting','not at 10 PM');
 assert.equal(sa.milestone(99900),0);assert.equal(sa.milestone(260000),250000);assert.equal(sa.milestone(1720000),1500000)});

test('Glow Partners: a new sale alerts that partner’s phone only; the first check sends nothing old',async()=>{
 await transaction(async s=>{await s.put('partner_push_subs','x1',{id:'x1',endpoint:'https://web.push.apple.com/x1',keys:{},gid:'111'});await s.put('partner_push_subs','x2',{id:'x2',endpoint:'https://web.push.apple.com/x2',keys:{},gid:'222'})});
 const orders=[{id:'1',affiliate_id:'111',commission:1350,buyer:'Karen Smith',items:[{name:'GHK-Cu · 50 mg'}],status:'approved',created:T-3600}];
 const sent=[],push={sendTo:async(col,pick,m)=>{for(const x of (await transaction(s=>s.list(col))).filter(pick))sent.push([x.id,m.title,m.body]);return{sent:1}}};
 await pp.tick({force:true,refresh:async()=>({orders}),push});assert.equal(sent.length,0,'first check remembers only');
 orders.push({id:'9',affiliate_id:'111',commission:900,buyer:'Lola Diaz',items:[{name:'KPV · 10 mg'},{name:'BAC'}],status:'approved',created:T-60},{id:'10',affiliate_id:'333',commission:500,buyer:'Not Mine',status:'approved',created:T-60});
 await pp.tick({force:true,refresh:async()=>({orders}),push});assert.deepEqual(sent.map(x=>x[0]),['x1']);assert.match(sent[0][1],/New sale 🎉 · \$9\.00 for you/);assert.match(sent[0][2],/^Lola just ordered KPV · 10 mg \+ more/)});

test('live numbers: today vs the same time yesterday, boxes to pack, not out, questions, the live',()=>{
 const t=Math.floor(Date.parse('2026-12-08T20:00:00Z')/1000),o=(id,at,total,status='paid',x={})=>({id,is_test:false,brand:'glow',created:at,paid:at,status,total,customer:{name:'A B'},...x});
 const orders=[o('A',t-3600,10000),o('B',t-7200,5000,'shipped',{shipment:{tracking:'1ZB',label_url:'u',label_created_at:t-600}}),o('Y1',t-86400-3600,4000,'shipped'),o('Y2',t-86400+3600,9000,'shipped'),o('T',t-60,99999,'paid',{is_test:true})];
 const p=pulse.pulse({orders,questions:[{status:'open'},{status:'answered'}],live:{sales_cents:250000,orders:20,minutes:80},t});
 assert.equal(p.sales_cents,15000);assert.equal(p.orders,2);assert.equal(p.yday_cents,4000,'yesterday only up to this time');assert.equal(p.to_pack,2,'the paid order without a label and the labelled box not packed yet');assert.equal(p.to_label,1);assert.equal(p.questions,1);assert.equal(p.live.sales_cents,250000);assert.equal(p.badge,2)});

test('speed: each app’s worker keeps its own files for a slow signal, never pages or data',()=>{
 for(const f of ['admin-sw.js','app-sw.js','partners-sw.js']){const src=fs.readFileSync(path.join(__dirname,'../../store-next',f),'utf8');assert.match(src,/function fileFirst/,f);assert.match(src,/isFile\(e\.request\)/,f);
  const STATIC=new RegExp(src.match(/STATIC = \/(.+)\/;/)[1]);assert.ok(STATIC.test('/store-next/app.js'));assert.ok(STATIC.test('/img/store-app-192.png'));assert.ok(!STATIC.test('/api/admin/data'));assert.ok(!STATIC.test('/store-next/admin'))}
 const js=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');for(const f of ['function pulseCard','function fxCard','function paPrefs','function haptic'])assert.ok(js.includes(f),f)});
