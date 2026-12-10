'use strict';
// GoAffPro archive (10 Dec 2026): copies everything, owner only, never writes to GoAffPro, summary has no payout details.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ga-arch-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-ga-archive-session-secret-long',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const A=require('../../netlify/functions/lib/goaffpro-archive.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const H={'x-store-request':'1',host:'127.0.0.1:8787'},call=(p,b,cookie,m)=>handle({path:p,method:m||(b?'POST':'GET'),headers:{...H,...(cookie?{cookie}:{})},body:b||{}}),cookieOf=r=>r.headers['Set-Cookie'].split(';')[0];
const AFF=[{id:1,name:'Carla Peace',email:'c@x.test',status:'approved',payment_method:'paypal',payment_details:{paypal_email:'secret@x.test'},login_token:'LIVE-TOKEN',registration_ip:'1.2.3.4',tax_identification_number:'123'},
 {id:2,name:'Bea Blocked',email:'b@x.test',status:'blocked'},{id:3,name:'Ivy Invited',email:'i@x.test',status:'invited'}];
const ORD=Array.from({length:300},(_,i)=>({id:i+1,affiliate_id:1,number:'GLP-'+(i+1),commission:1.5,created:'2026-11-0'+(1+i%9)+'T00:00:00Z'}));
const calls=[];
A._setGa(async p=>{calls.push(p);const [base,q]=p.split('?');const u=new URLSearchParams(q||'');
 if(base==='/admin/affiliates'){if(u.get('status')==='rejected')throw new Error('bad status');const st=u.get('status');const l=AFF.filter(a=>!st||a.status===st||(!st&&a.status==='approved'));return{affiliates:Number(u.get('offset'))?[]:l}}
 if(base==='/admin/orders'){const since=Number(u.get('since_id'));return{orders:ORD.filter(o=>o.id>since).slice(0,Number(u.get('limit')))}}
 if(base==='/admin/payments/transactions/unpaid')return{transactions:[{tx_id:9,affiliate_id:1,amount:42.5},{tx_id:10,affiliate_id:1,amount:7.5}]};
 if(base==='/admin/payments')return{payments:Number(u.get('offset'))?[]:[{id:5,affiliate_id:1,amount:100,payment_details:{paypal_email:'secret@x.test'}}]};
 if(base==='/admin/coupons')return{coupons:Number(u.get('offset'))?[]:[{code:'PEACE10',affiliate_id:1}]};
 if(base==='/admin/store/config')return{config:{commission:15}};
 return{}});
let owner;
test('owner only',async()=>{await transaction(s=>require('../../tools/store/seed-data.cjs').seed(s));
 owner=cookieOf(await call('/admin/login',{password:'fixture-owner-password'}));
 await assert.rejects(call('/admin/partners/goaffpro-archive'),/Sign in/);
 await assert.rejects(A.adminRoute('/admin/partners/goaffpro-archive','GET','Staff',false),/Only the owner/)});
test('copies everything, read-only, sensitive fields dropped',async()=>{const m=await A._pull('Owner');
 assert.equal(m.counts.affiliates,3);assert.equal(m.counts.orders,300);assert.equal(m.counts.unpaid,2);assert.equal(m.counts.payments,1);assert.equal(m.counts.coupons,1);assert.equal(m.counts.config,1);
 assert.ok(!m.errors.affiliates,'one bad status does not lose the affiliates');
 assert.ok(calls.every(p=>!/POST|PATCH/.test(p)));
 assert.equal(m.summary.owed_cents,5000);assert.equal(m.summary.owed[0].name,'Carla Peace');assert.equal(m.summary.paid_cents,10000);assert.equal(m.summary.commission_all_cents,45000);
 assert.deepEqual(m.summary.by_status,{approved:1,blocked:1,invited:1});
 assert.ok(!JSON.stringify(m.summary).includes('secret@x.test'),'no payout details in the summary');
 const v=await call('/admin/partners/goaffpro-archive',null,owner);assert.equal(v.status,200);assert.ok(!JSON.stringify(v.body).includes('secret@x.test'));assert.equal(v.body.archive.summary.affiliates,3);
 const d=await call('/admin/partners/goaffpro-archive/download',null,owner);assert.equal(d.status,200);
 const carla=d.body.affiliates.find(a=>a.name==='Carla Peace');assert.equal(carla.payment_details.paypal_email,'secret@x.test');
 for(const k of ['login_token','registration_ip','tax_identification_number'])assert.ok(!(k in carla),k+' dropped');
 assert.ok(!('__key' in carla));assert.equal(d.body.config.config.commission,15)});
test('a second copy replaces the first, no duplicates',async()=>{ORD.length=10;const m=await A._pull('Owner');assert.equal(m.counts.orders,10);
 const n=await transaction(s=>s.list('ga_archive_orders'));assert.equal(n.length,10)});
