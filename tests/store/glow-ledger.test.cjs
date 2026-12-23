'use strict';
// Glow's own commission ledger (10 Dec 2026): the switch from GoAffPro. Opening balances = what GoAffPro owes; new paid orders
// earn here; nothing counted twice; orders stop going to GoAffPro; payouts read the ledger.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-ledger-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-glow-ledger-session-secret-long',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const A=require('../../netlify/functions/lib/goaffpro-archive.cjs'),L=require('../../netlify/functions/lib/glow-ledger.cjs'),P=require('../../netlify/functions/lib/affiliate-payouts.cjs'),R=require('../../netlify/functions/lib/goaffpro-orders.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const H={'x-store-request':'1',host:'127.0.0.1:8787'},call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const calls=[];const GA=async p=>{calls.push(p);const [b,q]=p.split('?');const u=new URLSearchParams(q||'');const first=!Number(u.get('offset'));
 if(b==='/admin/affiliates')return{affiliates:first&&(!u.get('status')||u.get('status')==='approved')?[{id:1,name:'Carla Peace',email:'carla@x.test',status:'approved',payment_method:'paypal'},{id:2,name:'Tiff B',email:'tiff@x.test',status:'approved'}]:[]};
 if(b==='/admin/payments/pending')return{affiliates:[{affiliate_id:1,name:'Carla Peace',amount:98.5575},{affiliate_id:2,name:'Tiff B',amount:379.2955}]};
 if(b==='/admin/orders')return{orders:Number(u.get('since_id'))?[]:[{id:1,affiliate_id:1,number:'GLP-G1',total:'700',subtotal:'657.05',commission:'98.5575',status:'approved',created:'2026-12-05T12:00:00Z'},{id:2,affiliate_id:2,number:'GLP-G2',total:'9',subtotal:'9',commission:'500',status:'approved',created:'2026-12-01T12:00:00Z'}]};
 if(b==='/admin/rewards')return{rewards:first?[{id:9,affiliate_id:2,amount:'379.2955',status:'approved',created_at:'2026-12-10T00:00:00Z'},{id:8,affiliate_id:2,amount:'77',status:'rejected',created_at:'2026-12-11T00:00:00Z'}]:[]};return{}};
A._setGa(GA);P._setGa(async p=>{throw new Error('GoAffPro must not be called after the switch: '+p)});
const T=Math.floor(Date.now()/1000);
const order=(id,x)=>({id,brand:'glow',is_test:false,status:'paid',paid:T+5,created:T+5,subtotal:20000,discount:2000,shipping:0,tax:0,total:18000,affiliate:'carla-peace',goaffpro_affiliate_id:'1',customer:{name:'Pat Buyer',email:'pat@x.test'},items:[{id:1,name:'KPV · 10 mg',quantity:2,amount:20000,price:10000}],...x});
let owner;
test('setup',async()=>{await transaction(async s=>{await require('../../tools/store/seed-data.cjs').seed(s);await s.put('affiliates','carla-peace',{slug:'carla-peace',name:'Carla Peace',email:'carla@x.test',brand:'glow',goaffpro_id:'1',commission_bps:1500,active:1,status:'approved'})});
 owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}))});
test('nothing changes before the switch',async()=>{assert.equal(await L.on(),false);assert.equal(L.target(order('GLP-X'),null,null).cents,0)});
test('the switch needs a fresh GoAffPro copy, owner only, once',async()=>{await assert.rejects(L.start('Owner'),/Refresh from GoAffPro first/);
 await A._pull('Owner');
 const r=await call('/admin/influencer-admin/switch',{},owner);assert.equal(r.status,200);assert.equal(r.body.on,true);assert.equal(r.body.opening_cents,9856+37930);assert.equal(r.body.opening_people,2);
 await assert.rejects(L.start('Owner'),/already counted here/)});
test('a paid order after the switch earns 15% of products after discount, once; GoAffPro is not sent anything',async()=>{
 await transaction(s=>s.put('orders','GLP-A1',order('GLP-A1')));const before=calls.length;
 const r=await R.report('GLP-A1');assert.equal(r.status,'ledger');assert.equal(calls.length,before,'no GoAffPro call');
 await R.report('GLP-A1');await L.reconcile();
 const lines=(await transaction(s=>s.list('glow_ledger'))).filter(e=>e.order_id==='GLP-A1');assert.equal(lines.length,1);assert.equal(lines[0].cents,2700);assert.equal(lines[0].gid,'1')});
test('already in GoAffPro, self-bought, unpaid or test: nothing',async()=>{
 await transaction(async s=>{await s.put('orders','GLP-S1',order('GLP-S1',{goaffpro_status:'synced'}));await s.put('orders','GLP-S2',order('GLP-S2',{customer:{email:'CARLA@x.test'}}));await s.put('orders','GLP-S3',order('GLP-S3',{status:'order_received',paid:0}));await s.put('orders','GLP-S4',order('GLP-S4',{is_test:true}));await s.put('orders','GLP-S5',order('GLP-S5',{paid:T-86400}))});
 await L.reconcile();const lines=(await transaction(s=>s.list('glow_ledger'))).filter(e=>/GLP-S/.test(e.order_id||''));assert.equal(lines.length,0)});
test('a cancel later is taken back',async()=>{await transaction(async s=>{const o=await s.get('orders','GLP-A1');o.status='canceled';await s.put('orders','GLP-A1',o)});await L.reconcile();
 const sum=(await transaction(s=>s.list('glow_ledger'))).filter(e=>e.order_id==='GLP-A1').reduce((a,e)=>a+e.cents,0);assert.equal(sum,0);
 await transaction(async s=>{const o=await s.get('orders','GLP-A1');o.status='shipped';o.delivery={delivered:true};await s.put('orders','GLP-A1',o)});await L.reconcile()});
test('payouts read the ledger: opening balances + delivered orders, GoAffPro never called',async()=>{
 const u=await P.unpaid({force:true});assert.equal(u.source,'ledger');const by={};for(const x of u.tx)by[x.gid]=(by[x.gid]||0)+x.cents;assert.equal(by['1'],9856+2700);assert.equal(by['2'],37930);
 const owed=await L.owed();assert.equal(owed.get('1'),12556)});
test('Influencer Admin shows the switch and owed from the ledger',async()=>{const r=await call('/admin/influencer-admin',null,owner);assert.equal(r.body.ledger.on,true);
 const carla=r.body.owed.find(x=>x.goaffpro_id==='1');assert.equal(carla.owed_cents,12556);assert.ok(r.body.sales.some(s=>s.number==='GLP-A1'),'our sale is listed')});
test('our own clicks: a visit on an influencer shop link counts for them, other pages do not',async()=>{const G=require('../../netlify/functions/lib/growth.cjs');
 await transaction(async s=>{await G.affClick(s,{referer:'https://glowglps.com/store-next/carla-peace'});await G.affClick(s,{referer:'https://glowglps.com/carla-peace/'});await G.affClick(s,{referer:'https://glowglps.com/store-next/'});await G.affClick(s,{referer:'https://glowglps.com/store-next/nobody-here'})});
 const c=await transaction(s=>G.affClicks(s));assert.deepEqual(c,{'carla-peace':{d30:2,d7:2}})});
test('after the switch, Approve makes the influencer here (our own id), not in GoAffPro',async()=>{const id=await L.localId();assert.match(id,/^9\d{9}$/);
 await transaction(s=>s.put('affiliates','new-gal',{slug:'new-gal',name:'New Gal',email:'new@x.test',goaffpro_id:id,local:true,active:1,brand:'glow',commission_bps:1500}));
 const la=await L.localAffiliates();assert.equal(la[0].id,id);assert.equal(la[0].email,'new@x.test')});

test('after the switch GoAffPro is never read again: lists, copies and refreshes use what we kept',async()=>{
 const Pt=require('../../netlify/functions/lib/partners.cjs');Pt._setFetch(async p=>{throw new Error('GoAffPro must not be read: '+p)});const n=calls.length;
 const d=await Pt.refresh(true);assert.ok(d.affiliates.some(a=>a.name==='Carla Peace'));assert.deepEqual(d.errors,{});assert.equal(d.ledger,true);
 await assert.rejects(A._pull('Owner'),/not read any more/);const r=await call('/admin/influencer-admin/refresh',{},owner);assert.equal(r.body.started,false);assert.equal(calls.length,n);
 assert.equal((await call('/admin/data',null,owner)).body.own_commission,true)});
