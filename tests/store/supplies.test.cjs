'use strict';
// Supplies receiving from Amazon (Jonah, 4 Dec 2026). Amazon's emails → Coming; counts → On hand; low ones → Reorder.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-supplies-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'supplies-owner-password',STORE_SESSION_SECRET:'supplies-tests-session-secret-32-chars!!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0',GMAIL_CLIENT_ID:'cid',GMAIL_CLIENT_SECRET:'csecret',SUPPLIES_GMAIL:'heather@gmail.example'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),sup=require('../../netlify/functions/lib/supplies.cjs');
const call=(p,b,cookie)=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...(cookie?{cookie}:{})},body:b||{}}).catch(e=>({status:e.status||500,body:{error:e.message}}));
let owner;after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const enc=s=>Buffer.from(s,'utf8').toString('base64url');
const MAIL={
 m1:{from:'"Amazon.com" <auto-confirm@amazon.com>',subject:'Ordered: "Scotch Heavy Duty Shipping Packaging Tape..." and 2 more items',date:Date.UTC(2026,11,1,15),html:'<p>Order #<b>112-1234567-1234567</b></p><p>Arriving Friday, December 5</p><table><tr><td>Scotch Heavy Duty Shipping Packaging Tape, 6 Rolls</td></tr><tr><td>Quantity: 2</td></tr><tr><td>Bubble Mailers 6x9 inch, 50 Pack</td></tr><tr><td>Quantity: 1</td></tr><tr><td>Thermal Shipping Labels 4x6, 500 Labels</td></tr><tr><td>Quantity: 3</td></tr></table>'},
 m2:{from:'Amazon.com <shipment-tracking@amazon.com>',subject:'Shipped: "Scotch Heavy Duty Shipping Packaging Tape..." and 2 more items',date:Date.UTC(2026,11,2,15),html:'<p>Your package has shipped. Order # 112-1234567-1234567</p><p>Arriving tomorrow</p>'},
 m3:{from:'Amazon.com <order-update@amazon.com>',subject:'Delivered: "Scotch Heavy Duty Shipping Packaging Tape..." and 2 more items',date:Date.UTC(2026,11,3,20),html:'<p>Your package was delivered. Order # 112-1234567-1234567</p>'},
 m4:{from:'"Amazon.com" <auto-confirm@amazon.com>',subject:'Ordered: "Glass Vials 3 mL Clear, 100 Pack"',date:Date.UTC(2026,11,3,21),html:'<p>Order # 113-7654321-7654321</p><p>Arriving Mon, Dec 8</p>'},
 m5:{from:'Amazon Prime <prime@amazon.com>',subject:'Your Prime Video picks',date:Date.UTC(2026,11,3,22),html:'<p>Watch now</p>'},
 m6:{from:'Someone <phish@example.com>',subject:'Delivered: "Free iPhone"',date:Date.UTC(2026,11,3,22),html:'<p>Order # 999-1111111-2222222</p>'}};
let gmailCalls=0;
before(async()=>{await transaction(require('../../tools/store/seed-data.cjs').seed);owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 sup._setFetch(async(url,opt={})=>{const u=String(url);const ok=d=>({ok:true,status:200,json:async()=>d});
  if(u==='https://oauth2.googleapis.com/token'){const b=new URLSearchParams(opt.body);if(b.get('grant_type')==='authorization_code')return ok({refresh_token:'rt',access_token:'at',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.readonly openid email',id_token:'x.'+Buffer.from(JSON.stringify({email:'heather@gmail.example'})).toString('base64url')+'.y'});return ok({access_token:'at',expires_in:3600})}
  if(u.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?')){gmailCalls++;assert.match(decodeURIComponent(u),/from:amazon\.com/);return ok({messages:Object.keys(MAIL).map(id=>({id}))})}
  const m=u.match(/\/messages\/(m\d)\?format=full$/);if(m){const x=MAIL[m[1]];return ok({id:m[1],internalDate:String(x.date),payload:{mimeType:'text/html',headers:[{name:'From',value:x.from},{name:'Subject',value:x.subject}],body:{data:enc(x.html)}}})}
  throw new Error('unexpected '+u)})});

test('reads one Amazon email',()=>{const p=sup.parse(MAIL.m1.subject,sup.bodyText({mimeType:'text/html',body:{data:enc(MAIL.m1.html)}}),MAIL.m1.date);
 assert.equal(p.order,'112-1234567-1234567');assert.equal(p.kind,'ordered');assert.equal(p.more,2);assert.match(p.arriving,/Friday, December 5/);
 assert.deepEqual(p.items.map(i=>[i.name,i.qty]),[['Scotch Heavy Duty Shipping Packaging Tape, 6 Rolls',2],['Bubble Mailers 6x9 inch, 50 Pack',1],['Thermal Shipping Labels 4x6, 500 Labels',3]]);
 assert.equal(sup.parse('Delivered: "x"','Order # 112-1234567-1234567').kind,'delivered');assert.equal(sup.parse('Out for delivery: "x"','Order # 112-1234567-1234567').kind,'out');assert.equal(sup.parse('Your Prime Video picks','').kind,'')});

test('staff only; Heather connects her Gmail (read-only) and the orders come in',async()=>{
 assert.notEqual((await call('/admin/supplies')).status,200);
 const c=(await call('/admin/supplies/connect',{},owner)).body;assert.match(c.url,/scope=https%3A%2F%2Fwww\.googleapis\.com%2Fauth%2Fgmail\.readonly/);assert.doesNotMatch(c.url,/gmail\.modify|gmail\.send/);assert.equal(new URL(c.url).searchParams.get('login_hint'),'heather@gmail.example');
 const state=new URL(c.url).searchParams.get('state');const f=await call('/admin/supplies/connect-finish',{code:'abc',state},owner);assert.equal(f.status,200,JSON.stringify(f.body));assert.equal(f.body.email,'heather@gmail.example');
 const v=(await call('/admin/supplies',undefined,owner)).body;assert.equal(v.conn.email,'heather@gmail.example');
 const a=v.orders.find(o=>o.id==='112-1234567-1234567'),b=v.orders.find(o=>o.id==='113-7654321-7654321');
 assert.equal(a.status,'delivered','ordered → shipped → delivered');assert.equal(a.items.length,3,'items from the Ordered email are kept');assert.ok(a.ordered_at&&a.shipped_at&&a.delivered_at);assert.match(a.link,/orderID=112-1234567-1234567/);
 assert.equal(b.status,'ordered');assert.match(b.arriving,/Mon, Dec 8/);assert.equal(b.items[0].name,'Glass Vials 3 mL Clear, 100 Pack');
 assert.ok(!v.orders.some(o=>o.id==='999-1111111-2222222'),'not from amazon.com: ignored');assert.equal(v.orders.length,2);
 // Seen emails are not read twice.
 const before=gmailCalls;const r=(await call('/admin/supplies/sync',{},owner)).body;assert.equal(r.read,0);assert.equal(gmailCalls,before+1)});

test('on hand, + On hand from a delivered order, and the reorder list',async()=>{
 const t=(await call('/admin/supplies/item',{name:'Packing tape',unit:'rolls',on_hand:3,low_at:4,reorder_qty:12,amazon_url:'https://www.amazon.com/dp/B000TEST'},owner)).body.supply;assert.equal(t.id,'packing-tape');
 assert.equal((await call('/admin/supplies/item',{name:'Mailers',amazon_url:'https://evil.example/x'},owner)).status,400);
 let v=(await call('/admin/supplies',undefined,owner)).body;assert.deepEqual(v.reorder.map(x=>x.id),['packing-tape']);
 await call('/admin/supplies/adjust',{id:'packing-tape',delta:12,order:'112-1234567-1234567',note:'From Amazon order'},owner);
 v=(await call('/admin/supplies',undefined,owner)).body;assert.equal(v.supplies.find(x=>x.id==='packing-tape').on_hand,15);assert.equal(v.reorder.length,0);
 assert.equal(v.orders.find(o=>o.id==='112-1234567-1234567').put_away[0].qty,12);
 await call('/admin/supplies/adjust',{id:'packing-tape',delta:-20},owner);v=(await call('/admin/supplies',undefined,owner)).body;assert.equal(v.supplies[0].on_hand,0,'never below zero');
 await call('/admin/supplies/order',{id:'112-1234567-1234567',hidden:true},owner);v=(await call('/admin/supplies',undefined,owner)).body;assert.equal(v.orders.find(o=>o.id==='112-1234567-1234567').hidden,true)});

test('the page exists and is separate from peptide receiving',()=>{const h=fs.readFileSync(path.join(__dirname,'../../store-next/supplies.html'),'utf8');assert.match(h,/\/admin\/supplies/);assert.doesNotMatch(h,/\/admin\/inventory\/receive/)});
test('a different Google account is refused',async()=>{const c=(await call('/admin/supplies/connect',{},owner)).body;const state=new URL(c.url).searchParams.get('state');
 process.env.SUPPLIES_GMAIL='szederheather@gmail.com';try{const f=await call('/admin/supplies/connect-finish',{code:'abc',state},owner);assert.equal(f.status,409);assert.match(f.body.error,/Connect szederheather@gmail\.com/)}finally{process.env.SUPPLIES_GMAIL='heather@gmail.example'}});
test('by default it asks for szederheather@gmail.com',async()=>{const old=process.env.SUPPLIES_GMAIL;delete process.env.SUPPLIES_GMAIL;try{const c=(await call('/admin/supplies/connect',{},owner)).body;assert.equal(new URL(c.url).searchParams.get('login_hint'),'szederheather@gmail.com')}finally{process.env.SUPPLIES_GMAIL=old}});
