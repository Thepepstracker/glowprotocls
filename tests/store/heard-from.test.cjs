'use strict';
// Where they heard about us (Jonah, 12 Dec 2026): the answers added up in Management, and accounts made at checkout get
// the one question on the choose-your-password page.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-heard-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'heard-from-test-admin-password',STORE_SESSION_SECRET:'heard-from-test-session-secret-long-enough',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs'),hf=require('../../netlify/functions/lib/heard-from.cjs');
let adminCookie;const call=(p,b,cookie='',ip='fx')=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',cookie,'x-nf-client-connection-ip':ip},body:b||{}}),admin=(p,b)=>call(p,b,adminCookie);
before(async()=>{await transaction(s=>seed(s));const r=await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD});adminCookie=r.headers['Set-Cookie'].split(';')[0]});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));

test('answers are added up with week, month, buyers and spend; unpaid, test and other-brand orders do not count',()=>{
 const t=1797000000,D=86400;
 const customers=[{email:'A@x.test',created:t-2*D,heard_from:'tiktok'},{email:'b@x.test',created:t-20*D,heard_from:'tiktok'},{email:'c@x.test',created:t-60*D,heard_from:'live'},{email:'d@x.test',created:t-90*D,heard_from:''},{email:'e@x.test',created:t-D,heard_from:'other',heard_other:'My salon'},{email:'f@x.test',created:t-D,heard_from:'other',heard_other:'my salon'}];
 const o=(email,total,extra={})=>({customer:{email},total,is_test:false,paid:t-D,status:'paid',...extra});
 const orders=[o('a@x.test',5000),o('a@x.test',3000,{status:'shipped'}),o('b@x.test',9999,{status:'awaiting_payment',paid:null}),o('c@x.test',12000),o('c@x.test',1000,{is_test:true}),o('c@x.test',1000,{brand:'zader'}),o('c@x.test',1000,{comped:true}),o('d@x.test',4000)];
 const r=hf.summarize(customers,orders,t),by=Object.fromEntries(r.rows.map(x=>[x.key,x]));
 assert.equal(r.answered_total,5);assert.equal(r.rows[0].key,'tiktok');
 assert.deepEqual([by.tiktok.accounts,by.tiktok.week,by.tiktok.month,by.tiktok.buyers,by.tiktok.orders,by.tiktok.spent_cents,by.tiktok.avg_cents,by.tiktok.share],[2,1,2,1,2,8000,8000,40]);
 assert.deepEqual([by.live.accounts,by.live.month,by.live.buyers,by.live.spent_cents],[1,0,1,12000]);
 assert.deepEqual([r.none.accounts,r.none.spent_cents,r.none.share],[1,4000,null]);
 assert.equal(by.instagram.accounts,0);assert.deepEqual(r.other_answers,[{text:'My salon',count:2}]);assert.equal(r.asked_since,t-60*D);
});

test('Management reads the breakdown (owner only), and checkout accounts answer once on the password page',async()=>{
 await assert.rejects(call('/admin/heard-from'),e=>e.status===401||e.status===403);
 const email='checkout.buyer@example.test',id=accounts.hash(email);await call('/account/register',{name:'Checkout Buyer',email},'','reg');
 const link=(await admin('/admin/customer/setup-link',{customer_id:id})).body;
 await call('/account/setup',{customer_id:id,token:link.token,password:'a secure customer passphrase 2026',heard_from:'skool'},'','setup');
 let a=await transaction(s=>s.get('customers',id));assert.equal(a.signup.heard_from,'skool');
 const again=(await admin('/admin/customer/setup-link',{customer_id:id})).body;await call('/account/setup',{customer_id:id,token:again.token,password:'another secure passphrase 2026',heard_from:'tiktok'},'','reset');
 a=await transaction(s=>s.get('customers',id));assert.equal(a.signup.heard_from,'skool','a reset never changes the first answer');
 const bad=accounts.hash('bad.answer@example.test');await call('/account/register',{name:'Bad',email:'bad.answer@example.test'},'','reg2');const l2=(await admin('/admin/customer/setup-link',{customer_id:bad})).body;await call('/account/setup',{customer_id:bad,token:l2.token,password:'a secure customer passphrase 2026',heard_from:'<script>'},'','setup2');
 assert.equal((await transaction(s=>s.get('customers',bad))).signup?.heard_from||'','');
 const r=(await admin('/admin/heard-from')).body;assert.equal(r.rows.find(x=>x.key==='skool').accounts,1);assert.ok(r.none.accounts>=1);
});
