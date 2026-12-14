'use strict';
// Zelle + card (Jonah, 14 Dec 2026: "a partial payment method, so one that can take zelle then like the apple pay").
// The customer says how much they'll send by Zelle; the card part is paid first on Stripe (card / Apple Pay / Google Pay).
// The 5% Zelle savings is on the Zelle part only. After the card part it is an order waiting for the Zelle screenshot;
// staff verify the Zelle and it is paid in full.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-split-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'split-owner-password',STORE_SESSION_SECRET:'split-pay-tests-session-secret-32chars!',STORE_ORIGIN:'http://127.0.0.1:8787',STRIPE_SECRET_KEY:'sk_test_NotARealKey123456',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),payDiscount=require('../../netlify/functions/lib/pay-discount.cjs'),refunds=require('../../netlify/functions/lib/refunds.cjs');
const call=(p,b,cookie='',extra={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',cookie,'x-nf-client-connection-ip':'fx',...extra},body:b||{}}).catch(e=>({status:e.status||500,body:{error:e.message}}));
const ok=d=>({ok:true,status:200,json:async()=>d}),stripe=[],S={};let n=0,oldFetch;
const fake=async(url,opts={})=>{const u=String(url);if(!u.startsWith('https://api.stripe.com/v1'))throw new Error('no network in tests: '+u);const p=u.slice(25),m=opts.method||'GET',b=new URLSearchParams(opts.body||'');stripe.push({p,m,b});
 if(p==='/checkout/sessions'&&m==='POST'){const id='cs_sp_'+(++n);S[id]={id,url:'https://checkout.stripe.com/c/pay/'+id,status:'open',payment_status:'unpaid',currency:'usd',livemode:false,amount_total:Number(b.get('line_items[0][price_data][unit_amount]')),metadata:{order_id:b.get('metadata[order_id]')},expires_at:Number(b.get('expires_at'))};return ok(S[id])}
 const g=p.match(/^\/checkout\/sessions\/(cs_sp_\d+)(\/expire)?/);if(g){const s=S[g[1]];if(g[2]&&s.status==='open')s.status='expired';return ok(s)}
 throw new Error('unmocked '+m+' '+p)};
let owner;
const body=(extra={})=>({items:[{id:1,quantity:4}],coupon:'',affiliate:'',points_redeemed:0,customer:{name:'Sam Split',email:'sam.split@example.test',phone:'2025550102',address:'2 Test Road',city:'Test',state:'TX',zip:'75001'},payment_method:'split',idempotency_key:crypto.randomUUID(),...extra});
const paid=o=>{const s=Object.values(S).find(x=>x.metadata.order_id===o);Object.assign(s,{status:'complete',payment_status:'paid',payment_intent:{id:'pi_'+o,status:'succeeded',amount_received:s.amount_total}});return s};
before(async()=>{oldFetch=global.fetch;global.fetch=fake;await transaction(seed);await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none',zelle_discount_pct:5,payment_links:{...(x.payment_links||{}),zelle:'9432418176'}});const p=await s.get('products',1);p.stock=50;await s.put('products',1,p)});
 const r=await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD});owner=r.headers['Set-Cookie'].split(';')[0]});
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});

test('The split adds up: Zelle part + card part = the total, 5% off the Zelle part only',()=>{
 for(const [t0,basis,want] of [[25000,23500,10000],[25000,23500,24500],[30000,28500,undefined],[5000,3500,4900],[25000,23500,1]]){const r=payDiscount.split(t0,basis,5,want);
  assert.equal(r.zelle_cents+r.card_cents,t0-r.discount);assert.ok(r.zelle_cents>=100&&r.card_cents>=100);assert.equal(r.discount,payDiscount.off(5,Math.min(r.share_cents,basis)))}
 const r=payDiscount.split(25000,23500,5,9500);assert.equal(r.zelle_cents,9500);assert.equal(r.discount,500);assert.equal(r.card_cents,15000,'$100 of the order by Zelle: send $95, card $150');
 assert.equal(payDiscount.split(150,100,5,50),null,'too small to split');
});

test('Quote: the bag shows the two parts and the discount on the Zelle part',async()=>{
 const full=(await call('/quote',{...body(),payment_method:'card_now'})).body,z=(await call('/quote',{...body(),payment_method:'zelle'})).body;
 const q=(await call('/quote',{...body(),split_zelle_cents:5000})).body;assert.ok(q.split,JSON.stringify(q).slice(0,300));
 assert.equal(q.split.zelle_cents,5000);assert.equal(q.split.zelle_cents+q.split.card_cents,q.total);
 assert.ok(q.payment_discount>0&&q.payment_discount<z.payment_discount,'less off than paying all by Zelle');assert.equal(q.total,full.total-q.payment_discount);
});

test('Checkout: card part on Stripe first, then an order waiting for the Zelle; staff verify → paid in full',async()=>{
 const r=await call('/orders',body({split_zelle_cents:5000}));assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.pay_first,true);
 const id=r.body.order.id,req=stripe.filter(x=>x.p==='/checkout/sessions'&&x.m==='POST').at(-1);assert.ok(!(await transaction(x=>x.get('orders',id))),'not an order until the card part is paid');
 const hold=(await transaction(s=>s.get('pay_first',id))).order;assert.equal(Number(req.b.get('line_items[0][price_data][unit_amount]')),hold.split.card_cents,'Stripe charges only the card part');
 assert.equal(req.b.get('line_items[0][price_data][product_data][name]'),'Glow Lab');
 paid(id);const c=await call('/orders/'+id+'/pay-check',{token:r.body.token});assert.equal(c.body.status,'paid');
 let o=await transaction(s=>s.get('orders',id));assert.equal(o.status,'order_received');assert.equal(o.payment_method,'split');assert.equal(o.proof_required,true);assert.equal(o.expires,null,'never expires by itself');
 assert.ok(o.split.card_paid_at);assert.equal(o.split.card_paid_cents,hold.split.card_cents);assert.equal(o.stripe_checkout.payment_intent,'pi_'+id);assert.ok(!o.paid);
 assert.match(o.staff_notes.at(-1).text,/Zelle \+ card/);
 // Can't change it or switch to Bitcoin once the card part is in.
 assert.equal((await call('/orders/'+id+'/edit-quote',{items:[{id:1,quantity:1}]},'',{'x-order-token':r.body.token})).status,409);
 // The Zelle screenshot: always counted as the Zelle part, whatever the menu says.
 const png=await require('sharp')({create:{width:20,height:20,channels:3,background:'#fff'}}).png().toBuffer();
 const sub=await call('/orders/'+id+'/receipt',{file:png.toString('base64'),mime:'image/png',payment_method:'venmo',reference:'ZEL123'},'',{'x-order-token':r.body.token});
 assert.equal(sub.status===200||sub.status===undefined,true,JSON.stringify(sub.body||sub).slice(0,200));o=await transaction(s=>s.get('orders',id));assert.equal(o.status,'payment_submitted');assert.equal(o.payment_method,'split');
 // A refund past the card part goes back by Zelle by hand; up to the card part, on Stripe.
 // Staff see the Zelle arrived and mark it paid: paid in full, the whole total.
 const v=await call('/admin/status',{id,status:'paid',verified:true},owner);assert.ok(!v.status||v.status===200,JSON.stringify(v.body).slice(0,200));
 o=await transaction(s=>s.get('orders',id));assert.equal(o.status,'paid');assert.equal(o.verified_payment_cents,o.total);assert.equal(o.balance_due_cents,0);assert.equal(o.payment_method,'split');
 const pv=await transaction(s=>refunds.preview(s,{id,amount_cents:o.split.card_cents}));assert.equal(pv.method,'stripe');
 const pv2=await transaction(s=>refunds.preview(s,{id,full:true}));assert.equal(pv2.method,'manual');assert.equal(pv2.method_name,'Zelle');
});

test('Not offered when it can’t work: preview store, no Zelle, staff orders, too small',async()=>{
 assert.equal((await call('/orders',body({order_for_customer:true}),owner)).status,400);
 await transaction(async s=>{const x=await s.get('settings','main');x.payment_links={...x.payment_links,zelle:''};await s.put('settings','main',x)});
 assert.match((await call('/orders',body())).body.error,/not available/);
 await transaction(async s=>{const x=await s.get('settings','main');x.payment_links={...x.payment_links,zelle:'9432418176'};x.demo=true;await s.put('settings','main',x)});
 assert.match((await call('/orders',body())).body.error,/not available/);
 await transaction(async s=>{const x=await s.get('settings','main');x.demo=false;await s.put('settings','main',x)});
});
