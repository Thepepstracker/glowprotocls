'use strict';
// Pay first, then the order (Jonah, 3 Dec 2026). "Pay now" sends the customer to Stripe with ONE line, "Glow Lab". Nothing is an
// order until Stripe says paid: not in Orders, no order email, no new-order alert. Stock and points are held while they pay and
// given back if they cancel or the page expires.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-payfirst-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'payfirst-owner-password',STORE_SESSION_SECRET:'pay-first-tests-session-secret-32chars!!',STORE_ORIGIN:'http://127.0.0.1:8787',STRIPE_SECRET_KEY:'sk_test_NotARealKey123456',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),accounts=require('../../netlify/functions/lib/customer-accounts.cjs'),payFirst=require('../../netlify/functions/lib/pay-first.cjs');
const call=(p,b,cookie='',ip='fx')=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',cookie,'x-nf-client-connection-ip':ip},body:b||{}}).catch(e=>({status:e.status||500,body:{error:e.message}}));
const ok=d=>({ok:true,status:200,json:async()=>d}),stripe=[],S={};let n=0,oldFetch;
const fake=async(url,opts={})=>{const u=String(url);if(!u.startsWith('https://api.stripe.com/v1'))throw new Error('no network in tests: '+u);const p=u.slice(25),m=opts.method||'GET',b=new URLSearchParams(opts.body||'');stripe.push({p,m,b});
 if(p==='/checkout/sessions'&&m==='POST'){const id='cs_pf_'+(++n);S[id]={id,url:'https://checkout.stripe.com/c/pay/'+id,status:'open',payment_status:'unpaid',currency:'usd',livemode:false,amount_total:Number(b.get('line_items[0][price_data][unit_amount]')),metadata:{order_id:b.get('metadata[order_id]')},expires_at:Number(b.get('expires_at'))};return ok(S[id])}
 const g=p.match(/^\/checkout\/sessions\/(cs_pf_\d+)(\/expire)?/);if(g){const s=S[g[1]];if(g[2]&&s.status==='open'){s.status='expired'}return ok(s)}
 throw new Error('unmocked '+m+' '+p)};
let owner;const stock=()=>transaction(async s=>(await s.get('products',1)).stock);
const body=(extra={})=>({items:[{id:1,quantity:2}],coupon:'',affiliate:'',points_redeemed:0,customer:{name:'Pat Payer',email:'pat.payer@example.test',phone:'2025550101',address:'1 Test Road',city:'Test',state:'TX',zip:'75001'},payment_method:'card_now',idempotency_key:crypto.randomUUID(),...extra});
const paid=(o)=>{const s=Object.values(S).find(x=>x.metadata.order_id===o);Object.assign(s,{status:'complete',payment_status:'paid',payment_intent:{id:'pi_'+o,status:'succeeded',amount_received:s.amount_total}});return s};
before(async()=>{oldFetch=global.fetch;global.fetch=fake;await transaction(seed);await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none'});const p=await s.get('products',1);p.stock=50;await s.put('products',1,p)});
 const r=await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD});owner=r.headers['Set-Cookie'].split(';')[0]});
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});

test('Pay now: the Stripe page says only "Glow Lab"; nothing is in Orders yet; the stock is held',async()=>{
 const r=await call('/orders',body());assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.pay_first,true);assert.match(r.body.pay_url,/^https:\/\/checkout\.stripe\.com\//);
 const id=r.body.order.id;assert.ok(!(await transaction(x=>x.get('orders',id))),'not an order yet');assert.equal(await stock(),48);
 const req=stripe.find(x=>x.p==='/checkout/sessions'&&x.m==='POST');const flat=decodeURIComponent(req.b.toString());
 assert.equal(req.b.get('line_items[0][price_data][product_data][name]'),'Glow Lab');assert.equal(req.b.get('payment_intent_data[description]'),'Glow Lab');
 const product=await transaction(s=>s.get('products',1));assert.ok(!flat.includes(product.name.split(' · ')[0]),'no product name goes to Stripe');
 assert.deepEqual(req.b.getAll('payment_method_types[]'),['card'],'card only (Cash App Pay removed 12 Dec 2026)');assert.match(req.b.get('success_url'),/\?paid=/);
 // Not in the owner's order list either.
 const d=(await call('/admin/data',undefined,owner)).body;assert.equal(d.orders.some(o=>o.id===id),false);
 // A wrong token learns nothing.
 assert.equal((await call('/orders/'+id+'/pay-check',{token:'nope'})).status,404);
 // Still open on Stripe: still not an order.
 assert.equal((await call('/orders/'+id+'/pay-check',{token:r.body.token})).body.status,'pending');assert.ok(!(await transaction(x=>x.get('orders',id))));
 // Paid on Stripe → a real, paid order (once), same stock.
 paid(id);const c=await call('/orders/'+id+'/pay-check',{token:r.body.token});assert.equal(c.body.status,'paid');assert.equal(c.body.order.id,id);
 const o=await transaction(s=>s.get('orders',id));assert.equal(o.status,'paid');assert.equal(o.payment_method,'card_now');assert.equal(o.payment_reference,'pi_'+id);assert.equal(o.payment_verification_source,'stripe_checkout');assert.equal(o.checkout_stage,'submitted');
 assert.equal(await stock(),48);assert.equal((await call('/orders/'+id+'/pay-check',{token:r.body.token})).body.status,'paid');
 assert.equal((await transaction(s=>s.list('orders'))).filter(x=>x.id===id).length,1);assert.equal((await transaction(s=>s.get(payFirst.COL,id))).status,'paid');
 // Now it shows for the team.
 assert.ok((await call('/admin/data',undefined,owner)).body.orders.some(x=>x.id===id));
});

test('Back from Stripe without paying: the stock goes back and there is no order',async()=>{
 const before=await stock();const r=await call('/orders',body());const id=r.body.order.id;assert.equal(await stock(),before-2);
 const c=await call('/orders/'+id+'/pay-cancel',{token:r.body.token});assert.equal(c.body.status,'closed');
 assert.equal(await stock(),before);assert.ok(!(await transaction(x=>x.get('orders',id))));assert.equal((await transaction(s=>s.get(payFirst.COL,id))).status,'closed');
 assert.ok(stripe.some(x=>x.p.endsWith('/expire')),'the Stripe page was closed too');
});

test('Never came back: the minute check settles a paid one and gives back an expired one',async()=>{
 const before=await stock();const a=(await call('/orders',body())).body,b=(await call('/orders',body())).body;
 await transaction(async s=>{for(const id of [a.order.id,b.order.id]){const r=await s.get(payFirst.COL,id);r.created-=600;await s.put(payFirst.COL,id,r)}});
 paid(a.order.id);Object.values(S).find(x=>x.metadata.order_id===b.order.id).status='expired';
 const r=await payFirst.sweep();assert.equal(r.checked,2);
 assert.equal((await transaction(s=>s.get('orders',a.order.id))).status,'paid');assert.ok(!(await transaction(x=>x.get('orders',b.order.id))));assert.equal(await stock(),before-2);
});

test('Held points go back on cancel and are spent once when paid',async()=>{
 const email='points.payer@example.test',cid=accounts.hash(email),token=crypto.randomBytes(32).toString('base64url');
 await transaction(async s=>{await s.put('customers',cid,{id:cid,email,name:'Points Payer',created:1,verified:true,auth_version:1,password:null});await s.put('customer_sessions',accounts.hash(token),{customer_id:cid,auth_version:1,expires:Math.floor(Date.now()/1000)+86400});await accounts.event(s,cid,'grant','adjustment',300,0,null,'test')});
 const cookie='glow_next_customer='+token,w=()=>transaction(s=>accounts.wallet(s,cid));
 const b=body({points_redeemed:100,customer:{...body().customer,email,name:'Points Payer'}});
 const r=await call('/orders',b,cookie);assert.equal(r.status,201,JSON.stringify(r.body));assert.equal((await w()).reserved,100);
 await call('/orders/'+r.body.order.id+'/pay-cancel',{token:r.body.token});assert.equal((await w()).reserved,0);assert.equal((await w()).balance,300);
 const r2=await call('/orders',{...b,idempotency_key:crypto.randomUUID()},cookie);paid(r2.body.order.id);await call('/orders/'+r2.body.order.id+'/pay-check',{token:r2.body.token});
 const after=await w();assert.equal(after.reserved,0);assert.ok(after.balance<300+100,'100 spent');assert.equal((await transaction(s=>s.get('orders',r2.body.order.id))).points_redeemed,100);
});

test('Stripe got less than the total: it becomes an order for the team to check, not a paid one',async()=>{
 const r=await call('/orders',body());const id=r.body.order.id,s=paid(id);s.payment_intent.amount_received=100;
 const c=await call('/orders/'+id+'/pay-check',{token:r.body.token});assert.equal(c.body.status,'review');
 const o=await transaction(x=>x.get('orders',id));assert.equal(o.status,'order_received');assert.match(o.staff_notes.at(-1).text,/needs review: received less than the total/);
});

test('Pay now is not offered for staff orders or in preview; other methods are unchanged',async()=>{
 assert.equal((await call('/orders',body({order_for_customer:true}),owner)).status,400);
 await transaction(async s=>{const x=await s.get('settings','main');x.demo=true;await s.put('settings','main',x)});
 assert.match((await call('/orders',body())).body.error,/not available/);
 await transaction(async s=>{const x=await s.get('settings','main');x.demo=false;await s.put('settings','main',x)});
 const cat=(await call('/catalog')).body;assert.equal(cat.settings.pay_now,true);
});
