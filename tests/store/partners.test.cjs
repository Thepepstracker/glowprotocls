'use strict';
// Glow Partners: the affiliate manager dashboard and each affiliate's own app (28 Nov 2026).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'partners-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-partners-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'1',STORE_EMAIL_FROM:'team@example.com',RESEND_API_KEY:'fixture-only'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),partners=require('../../netlify/functions/lib/partners.cjs');
const H={'x-store-request':'1',host:'127.0.0.1:8787'};
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const sent=[];global.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(opts.body));return{ok:true,status:200,json:async()=>({id:'fixture-'+sent.length})}};
const now=Math.floor(Date.now()/1000),day=86400,patches=[];
const GA={affiliates:[
 {id:111,name:'Carla Peace',first_name:'Carla',email:'carla@example.test',status:'approved',ref_code:'carla',created_at:'2026-08-01T12:00:00Z',total_referral_earnings:120.5,total_amount_paid:80,total_amount_pending:40.5},
 {id:222,name:'Tiffany Blount',email:'tiff@example.test',status:'approved',created_at:'2026-08-01T12:00:00Z',total_referral_earnings:999},
 {id:333,name:'New Signup',email:'new@example.test',status:'pending',instagram:'@newsignup',created_at:new Date((now-3600)*1000).toISOString()}],
 orders:[
 {id:1,affiliate_id:111,number:'GLP-PAIDINGA',total:100,subtotal:90,commission:13.5,status:'approved',created:new Date((now-2*day)*1000).toISOString(),customer_email:'karen@example.test'},
 {id:2,affiliate_id:222,number:'GLP-OTHERAFF',total:500,subtotal:500,commission:75,status:'approved',created:new Date((now-day)*1000).toISOString(),customer_email:'secret-buyer@example.test',customer:{first_name:'Secret',last_name:'Buyer'}},
 {id:3,affiliate_id:111,number:'1450',total:60,subtotal:60,commission:9,status:'approved',created:new Date((now-31*day)*1000).toISOString(),customer:{first_name:'Holly',last_name:'Moss',email:'holly@example.test'},line_items:[{name:'GHK-Cu 50 mg',quantity:2}]},
 {id:4,affiliate_id:111,number:'1451',total:40,subtotal:40,commission:6,status:'rejected',created:new Date((now-40*day)*1000).toISOString(),customer_email:'refund@example.test'}],
 traffic:[{id:1,affiliate_id:111,created_at:new Date((now-day)*1000).toISOString()},{id:2,affiliate_id:111,created_at:new Date((now-10*day)*1000).toISOString()}]};
partners._setFetch(async(p,body,method)=>{if(method==='PATCH'){patches.push({p,body});const id=Number(p.split('/').pop());GA.affiliates.find(a=>a.id===id).status=body.status;return{success:1}}
 const q=new URLSearchParams(p.split('?')[1]||''),lim=Number(q.get('limit')||100),since=Number(q.get('since_id')||0),page=rows=>rows.filter(r=>r.id>since).sort((a,b)=>a.id-b.id).slice(0,Math.min(lim,2));// GoAffPro-like: ascending, small pages
 if(p.startsWith('/admin/affiliates')&&q.get('id'))return{affiliates:GA.affiliates.filter(a=>String(a.id)===q.get('id'))};
 if(p.startsWith('/admin/affiliates')){const off=Number(q.get('offset')||0);return{affiliates:GA.affiliates.filter(a=>a.status===q.get('status')).slice(off,off+Math.min(lim,2))}}
 if(p.startsWith('/admin/orders'))return{orders:page(GA.orders)};if(p.startsWith('/admin/traffic'))return{traffic:page(GA.traffic)};throw new Error('unexpected '+p)});
let owner,manager,partner;
before(async()=>{await transaction(seed);owner=cookieOf(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}));
 await call('/admin/staff/invite',{name:'Fixture Manager',email:'manager@example.com',role:'affiliate_manager'},owner);const m=sent.at(-1).text.match(/#staff=([a-f0-9]{64})\.([A-Za-z0-9_-]{43})/);manager=cookieOf(await call('/staff/setup',{id:m[1],token:m[2],password:'fixture manager passphrase for tests'}));
 await transaction(async s=>{await s.put('affiliates','carla-peace',{slug:'carla-peace',name:'Carla Peace',goaffpro_id:'111',commission_bps:1500,active:1});await s.put('affiliates','tiffany-blount',{slug:'tiffany-blount',name:'Tiffany Blount',goaffpro_id:'222',commission_bps:1500,active:1});
  await s.put('coupons','PEACE10',{code:'PEACE10',kind:'percent',value:10,active:1,affiliate:'carla-peace',brand:'glow'});
  const base={brand:'glow',is_test:false,affiliate:'carla-peace',shipping:1500,tax:0,discount:1000,subtotal:10000,total:10500};
  await s.put('orders','GLP-PAIDINGA',{...base,id:'GLP-PAIDINGA',status:'shipped',paid:now-2*day,created:now-2*day,customer:{name:'Karen Lee',email:'Karen@example.test'},items:[{id:1,name:'NAD+ 500 mg',quantity:1,amount:10000}]});
  await s.put('orders','GLP-NOTYETGA',{...base,id:'GLP-NOTYETGA',status:'paid',paid:now-3600,created:now-3600,customer:{name:'Donna Day',email:'donna@example.test'},items:[{id:1,name:'Protocol 01',quantity:2,amount:10000}]});
  await s.put('orders','GLP-SELFBUYX',{...base,id:'GLP-SELFBUYX',status:'paid',paid:now-7200,created:now-7200,goaffpro_status:'failed',customer:{name:'Carla Peace',email:'carla@example.test'},items:[{id:1,name:'Protocol 01',quantity:1,amount:10000}]});
  await s.put('orders','GLP-UNPAIDXX',{...base,id:'GLP-UNPAIDXX',status:'awaiting_payment',paid:null,created:now-7200,customer:{name:'Rita Shaw',email:'rita@example.test'},items:[{id:1,name:'BAC Water',quantity:1,amount:10000}]});
  await s.put('orders','GLP-OTHERAFF',{...base,id:'GLP-OTHERAFF',affiliate:'tiffany-blount',status:'paid',paid:now-day,created:now-day,customer:{name:'Secret Buyer',email:'secret-buyer@example.test'},items:[{id:1,name:'Hidden',quantity:1,amount:10000}]})})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('manager sees who is selling, pending sign-ups and no buyer or store data',async()=>{
 const d=(await call('/admin/partners',null,manager)).body;assert.equal(d.affiliates.length,2);const carla=d.affiliates.find(r=>r.goaffpro_id==='111');
 assert.equal(carla.sales_30,1);assert.equal(carla.sales_all,2,'rejected sale not counted');assert.equal(carla.clicks_30,2);assert.equal(carla.clicks_7,1);assert.equal(carla.tier.key,'selling');assert.equal(carla.storefront,'carla-peace');
 assert.equal(d.pending.length,1);assert.equal(d.pending[0].instagram,'@newsignup');
 const json=JSON.stringify(d);for(const secret of ['karen@example.test','secret-buyer','Secret Buyer','Karen','holly@example.test','total_amount_paid','"paid"','pending_cents'])assert.ok(!json.includes(secret),secret);
 for(const key of ['orders','customers','settings','products','coupons'])assert.equal(key in d,false,key);
});
test('manager approves a sign-up in GoAffPro and posts a message',async()=>{
 const r=(await call('/admin/partners/decide',{goaffpro_id:'333',decision:'approved'},manager)).body;assert.deepEqual(patches.at(-1),{p:'/admin/affiliates/333',body:{status:'approved'}});assert.equal(r.confirmed,true);
 await assert.rejects(call('/admin/partners/decide',{goaffpro_id:'333',decision:'approved'},manager),e=>e.status===409);
 const m=(await call('/admin/partners/message',{title:'Holiday sale',body:'Our 12 days start Monday!'},manager)).body;assert.equal(m.message.by,'Fixture Manager');
});
test('affiliate sets up the app, sees only their own sales with buyers and products',async()=>{
 const inv=(await call('/admin/partners/invite',{goaffpro_id:'111',send_email:true},manager)).body;assert.equal(inv.emailed,true);const setup=inv.link.split('#setup=')[1];assert.match(sent.at(-1).text,/Glow Influencers/);
 assert.equal((await call('/partner/setup/check',{setup})).body.first_name,'Carla');await assert.rejects(call('/partner/setup',{setup,password:'short'}),e=>e.status===400);
 partner=cookieOf(await call('/partner/setup',{setup,password:'carla long password'}));await assert.rejects(call('/partner/setup',{setup,password:'carla long password'}),e=>e.status===403,'one use');
 const d=(await call('/partner/me',null,partner)).body;const by=Object.fromEntries(d.sales.map(x=>[x.number,x]));
 assert.deepEqual(Object.keys(by).sort(),['1450','1451','GLP-NOTYETGA','GLP-PAIDINGA','GLP-SELFBUYX','GLP-UNPAIDXX']);assert.equal(by['GLP-SELFBUYX'].state,'not_counted','GoAffPro refused it (self-purchase)');assert.equal(by['GLP-SELFBUYX'].commission,0);assert.equal(by['GLP-PAIDINGA'].buyer,'Karen Lee');assert.equal(by['GLP-PAIDINGA'].email,'karen@example.test');assert.equal(by['GLP-PAIDINGA'].items[0].name,'NAD+ 500 mg');assert.equal(by['GLP-PAIDINGA'].commission,1350);
 assert.equal(by['GLP-NOTYETGA'].state,'adding');assert.equal(by['GLP-NOTYETGA'].commission,1350);assert.equal(by['GLP-UNPAIDXX'].state,'unpaid');assert.equal(by['GLP-UNPAIDXX'].commission,0);assert.equal(by['1450'].buyer,'Holly Moss');assert.equal(by['1450'].items[0].qty,2);assert.equal(by['1451'].state,'not_counted');
 assert.equal(d.money.earned,12050);assert.equal(d.money.waiting,4050);assert.deepEqual(d.me.codes,[{code:'PEACE10',off:'10% off'}]);assert.equal(d.me.storefront_url,'http://127.0.0.1:8787/store-next/carla-peace');assert.equal(d.messages[0].title,'Holiday sale');
 assert.equal(d.checkins.length,1);assert.equal(d.checkins[0].name,'Holly Moss');
 assert.ok(!JSON.stringify(d).includes('secret-buyer'),'never another affiliate’s buyers');
});
test('the two logins never cross',async()=>{
 await assert.rejects(call('/admin/data',null,partner),e=>e.status===401);await assert.rejects(call('/admin/partners',null,partner),e=>e.status===401);await assert.rejects(call('/admin/orders/x',null,partner),e=>[401,403,404].includes(e.status));
 await assert.rejects(call('/partner/me',null,owner),e=>e.status===401);await assert.rejects(call('/partner/me',null,manager),e=>e.status===401);
 await assert.rejects(call('/partner/me',null,partner.replace(/.$/,c=>c==='a'?'b':'a')),e=>e.status===401,'tampered cookie');
});
test('password sign-in, then Face ID (passkey) sign-in with a real signature',async()=>{
 await assert.rejects(call('/partner/login',{email:'carla@example.test',password:'wrong password!'}),e=>e.status===401);const c=cookieOf(await call('/partner/login',{email:'CARLA@example.test',password:'carla long password'}));
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),credId=crypto.randomBytes(32),rpHash=crypto.createHash('sha256').update('127.0.0.1').digest();
 const st=(await call('/partner/passkey/start',{},c)).body;assert.equal(st.rp_id,'127.0.0.1');
 const reg=Buffer.concat([rpHash,Buffer.from([0x45]),Buffer.from([0,0,0,0]),Buffer.alloc(16),Buffer.from([0,32]),credId]);const cd=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 await assert.rejects(call('/partner/passkey/finish',{id:credId.toString('base64url'),client_data:cd({type:'webauthn.create',challenge:st.challenge,origin:'https://evil.example'}),auth_data:reg.toString('base64url'),public_key:publicKey.export({format:'der',type:'spki'}).toString('base64url'),alg:-7},c),e=>e.status===401,'wrong origin');
 const st2=(await call('/partner/passkey/start',{},c)).body;
 const done=(await call('/partner/passkey/finish',{id:credId.toString('base64url'),client_data:cd({type:'webauthn.create',challenge:st2.challenge,origin:'http://127.0.0.1:8787'}),auth_data:reg.toString('base64url'),public_key:publicKey.export({format:'der',type:'spki'}).toString('base64url'),alg:-7,label:'iPhone'},c)).body;assert.equal(done.passkeys[0].label,'iPhone');
 const sign=async(tamper)=>{const l=(await call('/partner/passkey/login-start',{})).body,raw=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:l.challenge,origin:'http://127.0.0.1:8787'})),ad=Buffer.concat([rpHash,Buffer.from([0x05]),Buffer.from([0,0,0,0])]);
  const sig=crypto.sign('sha256',Buffer.concat([ad,crypto.createHash('sha256').update(raw).digest()]),privateKey);if(tamper)sig[sig.length-3]^=1;return call('/partner/passkey/login',{challenge_id:l.challenge_id,id:credId.toString('base64url'),client_data:raw.toString('base64url'),auth_data:ad.toString('base64url'),signature:sig.toString('base64url')})};
 await assert.rejects(sign(true),e=>e.status===401);const r=await sign(false);assert.match(r.headers['Set-Cookie'],/^glow_partner=/);assert.equal((await call('/partner/me',null,cookieOf(r))).body.me.first_name,'Carla');
});
test('turning off an app login ends every session',async()=>{
 await call('/admin/partners/revoke',{goaffpro_id:'111'},manager);await assert.rejects(call('/partner/me',null,partner),e=>e.status===401);await assert.rejects(call('/partner/login',{email:'carla@example.test',password:'carla long password'}),e=>e.status===401);
});
test('after turning off, a new invite needs a fresh password; blocked in GoAffPro pauses the app; others’ devices cannot be removed',async()=>{
 const inv=(await call('/admin/partners/invite',{goaffpro_id:'111'},manager)).body;await assert.rejects(call('/partner/login',{email:'carla@example.test',password:'carla long password'}),e=>e.status===401,'old password cleared');
 const c=cookieOf(await call('/partner/setup',{setup:inv.link.split('#setup=')[1],password:'carla second password'}));assert.deepEqual((await call('/partner/me',null,c)).body.passkeys,[],'Face ID cleared on turn-off');
 await assert.rejects(call('/partner/passkey/remove',{id:'not-my-device-id-123456'},c),e=>e.status===404);
 GA.affiliates.find(a=>a.id===111).blocked_at='2026-11-28 10:00:00';const d=(await call('/admin/partners/refresh',{},manager)).body;assert.ok(!d.affiliates.some(r=>r.goaffpro_id==='111'),'blocked not listed');
 await assert.rejects(call('/partner/me',null,c),e=>e.status===403&&/paused/.test(e.message));delete GA.affiliates.find(a=>a.id===111).blocked_at;
});
test('GoAffPro dates without a time zone are read as UTC',()=>{const o=partners.cleanOrder({id:9,affiliate_id:1,created:'2026-11-28 15:00:54',total:1});assert.equal(o.created,Date.UTC(2026,10,28,15,0,54)/1000)});
test('product names come from our own order, and GoAffPro "Order GLP-…" lines are not products',async()=>{const o=partners.cleanOrder({id:5,affiliate_id:1,line_items:[{name:'Order GLP-61F9EB00FA',quantity:1},{name:'GHK-Cu 50 mg',quantity:2}]});assert.deepEqual(o.items,[{name:'GHK-Cu 50 mg',qty:2}]);
 const d=(await call('/admin/partners/refresh',{},owner)).body,t=d.affiliates.find(r=>r.goaffpro_id==='222');assert.deepEqual(t.top_products.map(x=>x.name),['Hidden'],'store item name used')});
