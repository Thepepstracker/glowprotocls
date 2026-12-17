'use strict';
// Phone link for Packing Check (Jonah, 17 Dec 2026): scan the QR on the computer, the phone becomes its scanner.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-link-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'link-tests-session-secret-32-chars-long-x',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),link=require('../../netlify/functions/lib/packing-link.cjs');
const call=(p,b,cookie)=>handle({path:p,method:'POST',headers:{'x-store-request':'1',...(cookie?{cookie}:{})},body:b||{}});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const st=pr=>pr.then(r=>r.status,e=>e.status||500);
let owner;
test('setup',async()=>{await transaction(seed);owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0]});

test('the computer needs its sign-in; the phone needs the code',async()=>{
 assert.equal(await st(call('/admin/packing/link',{})),401);
 assert.equal(await st(call('/packing/link/join',{code:'x'.repeat(32)})),410,'unknown code');
 assert.equal(await st(call('/packing/link/scan',{token:'nope',text:'x'})),401)});

test('link, scan, poll, publish, wait',async()=>{
 const mk=(await call('/admin/packing/link',{},owner)).body;assert.match(mk.url,/^\/store-next\/scan\.html#k=[A-Za-z0-9_-]{30,}$/);const code=mk.url.split('#k=')[1];
 let p=(await call('/admin/packing/link/poll',{id:mk.id,after:0,ms:1},owner)).body;assert.equal(p.phone,null);assert.equal(p.pairing,true);
 const j=(await call('/packing/link/join',{code,name:'iPhone'})).body;assert.ok(j.token);
 assert.equal(await st(call('/packing/link/join',{code})),410,'one phone per code');
 p=(await call('/admin/packing/link/poll',{id:mk.id,after:0,ms:1},owner)).body;assert.equal(p.phone.live,true);assert.equal(p.phone.name,'iPhone');
 // A long poll on the computer wakes up when the phone scans.
 const waiting=call('/admin/packing/link/poll',{id:mk.id,after:0},owner);
 const sc=(await call('/packing/link/scan',{token:j.token,kind:'scan',text:'https://glowglps.com/v/12'})).body;assert.equal(sc.ok,true);
 p=(await waiting).body;assert.equal(p.events.length,1);assert.equal(p.events[0].text,'https://glowglps.com/v/12');assert.equal(p.events[0].kind,'scan');
 await call('/packing/link/scan',{token:j.token,kind:'tap',name:'Glow Fuel Nasal Spray',delta:1});
 p=(await call('/admin/packing/link/poll',{id:mk.id,after:1,ms:1},owner)).body;assert.deepEqual(p.events.map(e=>[e.kind,e.name,e.delta]),[['tap','Glow Fuel Nasal Spray',1]]);
 // The phone's wait wakes up when the computer publishes.
 const pw=call('/packing/link/wait',{token:j.token,v:0});
 await call('/admin/packing/link/state',{id:mk.id,state:{step:'items',msg:{t:'✓ GLP-2T',cls:'good',n:3},box:{id:'GLP-0000000001',name:'Pat Buyer',have:1,total:2,label:true,items:[{n:'GLP-2T · 15 mg',want:2,got:1},{n:'Glow Fuel Nasal Spray',want:1,got:0,tap:true}],waits:[]},evil:'<script>'}},owner);
 const w=(await pw).body;assert.equal(w.v,1);assert.equal(w.state.step,'items');assert.equal(w.state.box.items[1].tap,true);assert.equal(w.state.evil,undefined,'only known fields');assert.equal(w.computer,true);
 // End: both sides are told.
 await call('/admin/packing/link/end',{id:mk.id},owner);
 assert.equal(await st(call('/packing/link/scan',{token:j.token,text:'x'})),401);
 assert.equal(await st(call('/admin/packing/link/poll',{id:mk.id,after:0,ms:1},owner)),410)});

test('the QR code runs out after 10 minutes',async()=>{
 const mk=(await call('/admin/packing/link',{},owner)).body,code=mk.url.split('#k=')[1];
 link._links.get(mk.id).created-=link.PAIR_MS+1000;
 assert.equal(await st(call('/packing/link/join',{code})),410)});

test('scans are rate limited',async()=>{
 const mk=(await call('/admin/packing/link',{},owner)).body,code=mk.url.split('#k=')[1],j=(await call('/packing/link/join',{code})).body;
 const codes=[];for(let i=0;i<14;i++)codes.push(await st(call('/packing/link/scan',{token:j.token,text:'1Z'+i})));
 assert.ok(codes.includes(429));assert.equal(codes[0],200)});

test('label scan for another box is refused when the box is named',async()=>{
 const N=Math.floor(Date.now()/1000);
 await transaction(async s=>{const base={status:'shipped',is_test:false,brand:'glow',created:N-600,paid:N-600,items:[{id:1,name:'X',quantity:1,price:100}],customer:{name:'Pat Buyer',city:'Canton',state:'GA'}};
  await s.put('orders','GLP-00000000LA',{...base,id:'GLP-00000000LA',tracking:'1Z999AA10123456784',shipment:{tracking:'1Z999AA10123456784',label_url:'x',label_created_at:N-300}});
  await s.put('orders','GLP-00000000LB',{...base,id:'GLP-00000000LB',customer:{name:'Sam Other',city:'Rome',state:'GA'},tracking:'1Z999AA10123456791',shipment:{tracking:'1Z999AA10123456791',label_url:'x',label_created_at:N-300}})});
 const day=require('../../netlify/functions/lib/packing-day.cjs');day._from(0);
 const wrong=(await call('/admin/packing/out',{code:'1Z999AA10123456791',expect:'GLP-00000000LA'},owner)).body;
 assert.equal(wrong.ok,false);assert.equal(wrong.bad,'wrong_box');assert.match(wrong.say,/WRONG LABEL.*Sam/);
 assert.equal((await transaction(s=>s.get('orders','GLP-00000000LB'))).out,undefined,'nothing marked');
 const right=(await call('/admin/packing/out',{code:'1Z999AA10123456784',expect:'GLP-00000000LA'},owner)).body;assert.equal(right.ok,true);
 const o=await transaction(s=>s.get('orders','GLP-00000000LA'));assert.ok(o.out);assert.ok(o.packed)});

test('pages: computer button + phone scanner',()=>{const pk=fs.readFileSync(path.join(__dirname,'../../store-next/packing.html'),'utf8'),sc=fs.readFileSync(path.join(__dirname,'../../store-next/scan.html'),'utf8');
 assert.match(pk,/id="linkPhone"/);assert.match(pk,/function linkHandle/);assert.match(pk,/expect:A\?A\.id:''/);
 assert.match(sc,/\/api\/packing\/link\//);assert.match(sc,/noindex/);assert.match(sc,/CODE_128/)});
