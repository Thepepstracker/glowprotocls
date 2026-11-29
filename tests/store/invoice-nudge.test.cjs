'use strict';
// Unpaid order → Stripe card invoice + one friendly email from us with the pay link (Jonah, 29 Nov 2026).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inv-nudge-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'nudge-fixture-admin-password',STORE_SESSION_SECRET:'nudge-fixture-session-secret-long-enough-xx',STORE_ORIGIN:'http://127.0.0.1:8787',
 STRIPE_SECRET_KEY:'sk_live_fixture0000000000000',STRIPE_WEBHOOK_SECRET:'whsec_fixturesecret',STORE_EMAIL_ENABLED:'1',RESEND_API_KEY:'re_fixture',STORE_EMAIL_FROM:'support@glowglps.com',STORE_EMAIL_REPLY_TO:'support@glowglps.com'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const calls=[],mails=[];let invoices={},n=0;
global.fetch=async(url,opts={})=>{const u=String(url),body=opts.body&&!String(opts.body).startsWith('{')?Object.fromEntries(new URLSearchParams(opts.body)):{};calls.push({u,method:opts.method||'GET',idem:opts.headers?.['Idempotency-Key']||''});const ok=d=>({ok:true,status:200,json:async()=>d,text:async()=>JSON.stringify(d)});
 if(u.includes('resend.com')){mails.push(JSON.parse(opts.body));return ok({id:'em_'+mails.length})}
 const p=u.replace('https://api.stripe.com/v1','');
 if(p.startsWith('/customers?'))return ok({data:[]});if(p==='/customers')return ok({id:'cus_1'});
 if(p==='/invoices'&&opts.method==='POST'){const key=calls.at(-1).idem;const ex=Object.values(invoices).find(i=>i.idem===key);if(ex)return ok(ex);const id='in_'+(++n);invoices[id]={id,idem:key,status:'draft',amount_due:0,livemode:true,currency:'usd'};return ok(invoices[id])}
 if(p==='/invoiceitems'){const inv=invoices[body.invoice];if(!inv.added){inv.added=1;inv.amount_due+=Number(body.amount)}return ok({id:'ii_1'})}
 let m=p.match(/^\/invoices\/(in_\d+)\/finalize$/);if(m){Object.assign(invoices[m[1]],{status:'open',number:'GLOW-1',hosted_invoice_url:'https://invoice.stripe.com/i/'+m[1]});return ok(invoices[m[1]])}
 m=p.match(/^\/invoices\/(in_\d+)\/(send|void)$/);if(m)return ok(invoices[m[1]]);
 throw new Error('unexpected '+u)};
const customer={name:'ANNETTE APPLEGATE',email:'nudge@example.com',phone:'2025550198',address:'1 Example Road',city:'Example',state:'GA',zip:'30301'};
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}});let owner;
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:25000,auto_invoice:true,auto_invoice_since:1,payment_links:{venmo:'https://www.venmo.com/u/glowglps',zelle:'fixture@example.com'}});await s.put('products',1,{id:1,brand:'glow',sku:'n-1',name:'Secret Peptide 10 mg',price:2500,stock:100,active:1})});
 owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0]});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('Venmo order: becomes a card invoice (made quietly in Stripe), one email from us with the pay link, once a day',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:2}],payment_method:'venmo',customer,idempotency_key:crypto.randomUUID()})).body;mails.length=0;calls.length=0;
 await assert.rejects(call('/admin/order/invoice-nudge',{id:r.order.id}),e=>e.status===401);
 const x=(await call('/admin/order/invoice-nudge',{id:r.order.id},{cookie:owner})).body;assert.equal(x.invoice,'sent');
 const o=await transaction(s=>s.get('orders',r.order.id));assert.equal(o.payment_method,'card_invoice');assert.equal(o.payment_method_before,'venmo');assert.equal(o.status,'awaiting_payment');assert.equal(o.stripe_invoice.status,'open');assert.equal(o.stripe_invoice.via,'store_email');assert.ok(o.expires>Date.now()/1000+6*86400);
 assert.ok(!calls.some(c=>/\/send$/.test(c.u)),'Stripe does not send its own email');
 const m=mails.find(m=>m.to[0]==='nudge@example.com');assert.ok(m,'our email went out');assert.match(m.html,/invoice\.stripe\.com\/i\/in_1/);assert.match(m.text,/Hi Annette,/);assert.match(m.text,/\$65\.00/);assert.match(m.subject,/pay securely/);
 const y=(await call('/admin/order/invoice-nudge',{id:r.order.id},{cookie:owner})).body;assert.equal(y.invoice,'reused');assert.equal(mails.filter(m=>m.to[0]==='nudge@example.com').length,1,'no second email the same day');assert.equal(n,1,'no second invoice')});
test('refuses paid orders and orders with a screenshot',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'zelle',customer:{...customer,email:'n2@example.com'},idempotency_key:crypto.randomUUID()})).body;
 await transaction(async s=>{const o=await s.get('orders',r.order.id);o.receipt='x';o.status='payment_submitted';await s.put('orders',o.id,o)});
 await assert.rejects(call('/admin/order/invoice-nudge',{id:r.order.id},{cookie:owner}),e=>e.status===409)});
