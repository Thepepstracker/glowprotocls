'use strict';
// Bitcoin at glowglps.com checkout through BTCPay (Jonah, 8 Dec 2026: "add bitcoin payments to glowglps.com", "5% off like Zelle",
// "Auto when synced"). Bitcoin shows only once BTCPay is connected and its node is synced; an order is paid only by BTCPay's own invoice.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-btc-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'btc-test-admin-password',STORE_SESSION_SECRET:'btc-test-session-secret-long-enough-xxxx',STORE_ORIGIN:'http://127.0.0.1:8787'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),core=require('../../netlify/functions/lib/store-core.cjs'),{handle}=core;
const S=require('../../netlify/functions/lib/supply-sites.cjs'),BP=require('../../netlify/functions/lib/btcpay-pay.cjs'),pd=require('../../netlify/functions/lib/pay-discount.cjs');
const oldFetch=global.fetch;global.fetch=async url=>{if(String(url).includes('resend.com'))return{ok:true,status:200,json:async()=>({id:'m'})};throw new Error('unexpected fetch '+url)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
const H={'x-store-request':'1',host:'127.0.0.1:8787'};
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{...H,...h},body:b||{}});
const cust={name:'Btc Test',email:'btc@example.com',phone:'2025550101',address:'1 Test St',city:'Test',state:'GA',zip:'30301'};

// A fake BTCPay Server.
const B={invoices:{},key:'K'.repeat(40),hooks:[]};
S._setFetch(async(url,opt)=>{const u=new URL(url);if(opt.headers?.Authorization!=='token '+B.key)return{ok:false,status:401,text:async()=>'{"message":"bad key"}'};
 const j=v=>({ok:true,status:200,text:async()=>JSON.stringify(v)});
 if(u.pathname==='/api/v1/stores'&&opt.method==='GET')return j([{id:'STORE1',name:'Glow'}]);
 if(u.pathname==='/api/v1/stores/STORE1/webhooks'&&opt.method==='POST'){const b=JSON.parse(opt.body);B.hooks.push(b);return j({id:'WH1',secret:b.secret})}
 if(u.pathname==='/api/v1/stores/STORE1/invoices'&&opt.method==='POST'){const b=JSON.parse(opt.body);const id='INV'+(Object.keys(B.invoices).length+1);B.invoices[id]={id,status:'New',additionalStatus:'None',amount:b.amount,currency:b.currency,metadata:b.metadata,checkoutLink:'https://btcpay.test/i/'+id,checkout:b.checkout};return j(B.invoices[id])}
 const m=u.pathname.match(/^\/api\/v1\/stores\/STORE1\/invoices\/(INV\d+)$/);if(m&&B.invoices[m[1]])return j(B.invoices[m[1]]);return{ok:false,status:404,text:async()=>'{}'}});

let owner,order,token;
before(async()=>{await transaction(seed);await transaction(async s=>{const x=await s.get('settings','main');await s.put('settings','main',{...x,demo:false,checkout_enabled:true,tax_mode:'none',shipping_cents:1500,free_shipping_cents:0,zelle_discount_pct:5,payment_links:{zelle:'recipient@example.com'}});const p=await s.get('products',1);await s.put('products',1,{...p,price:10000,stock:50,intro_active:false,promo_excluded:false,active:1})});
 owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0]});

test('Bitcoin takes the same 5% off the products as Zelle, never shipping',()=>{
 assert.equal(pd.pctFor({zelle_discount_pct:5},'bitcoin'),5);assert.equal(pd.pctFor({zelle_discount_pct:5},'venmo'),0);
 const o={subtotal:10000,discount:0,payment_discount:0,shipping:1500,total:11500};assert.ok(pd.reprice(o,'bitcoin',{zelle_discount_pct:5}));assert.deepEqual([o.payment_discount,o.total],[500,11000])});

test('hidden until BTCPay is connected and synced; no Bitcoin order can be placed before that',async()=>{
 BP._health(true);assert.equal((await call('/catalog')).body.settings.bitcoin_auto,false,'not connected yet');
 await assert.rejects(call('/orders',{items:[{id:1,quantity:1}],payment_method:'bitcoin',idempotency_key:crypto.randomUUID(),customer:cust}),e=>e.status===400&&/not available/.test(e.message));
 const r=(await call('/admin/supply/connect',{url:'https://btcpay.test'},{cookie:owner})).body;const state=new URL(new URL(r.authorize).searchParams.get('redirect')).searchParams.get('state');
 assert.equal((await S.authorized(state,{apiKey:B.key})).ok,true);
 BP._health(false);assert.equal((await call('/catalog')).body.settings.bitcoin_auto,false,'connected but still syncing');
 BP._health(true);assert.equal((await call('/catalog')).body.settings.bitcoin_auto,true,'synced: Bitcoin shows at checkout')});

test('order with Bitcoin: 5% off saved; Pay with Bitcoin makes one BTCPay invoice for the exact total and reuses it',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'bitcoin',idempotency_key:crypto.randomUUID(),customer:cust})).body;order=r.order;token=r.token;
 assert.equal(order.payment_discount,500);assert.equal(order.total,10000-500+1500);
 await assert.rejects(call('/orders/'+order.id+'/bitcoin',{}),e=>e.status===401||e.status===403||e.status===404);
 const p=(await call('/orders/'+order.id+'/bitcoin',{},{'x-order-token':token})).body;assert.equal(p.checkout,'https://btcpay.test/i/INV1');
 const inv=B.invoices.INV1;assert.equal(inv.amount,'110.00');assert.equal(inv.currency,'USD');assert.equal(inv.metadata.orderId,order.id);assert.equal(inv.metadata.source,'glow-store');assert.ok(inv.checkout.redirectURL,'buyer comes back to the order');
 const again=(await call('/orders/'+order.id+'/bitcoin',{},{'x-order-token':token})).body;assert.equal(again.checkout,'https://btcpay.test/i/INV1');assert.equal(Object.keys(B.invoices).length,1,'reused, not a second invoice')});

test('a webhook alone is not proof; only BTCPay’s settled invoice marks the order paid, once',async()=>{
 assert.equal((await core.btcpayInvoiceEvent('INV1')).status,'waiting');assert.notEqual((await transaction(s=>s.get('orders',order.id))).status,'paid');
 B.invoices.INV1.status='Processing';assert.equal((await core.btcpayInvoiceEvent('INV1')).status,'confirming');
 B.invoices.INV1.status='Settled';const r=await core.btcpayInvoiceEvent('INV1');assert.equal(r.status,'paid');
 const o=await transaction(s=>s.get('orders',order.id));assert.equal(o.status,'paid');assert.equal(o.payment_method,'bitcoin');assert.equal(o.payment_reference,'btcpay:INV1');assert.equal(o.btcpay.status,'paid');
 assert.equal((await core.btcpayInvoiceEvent('INV1')).status,'already');
 await assert.rejects(call('/orders/'+order.id+'/bitcoin',{},{'x-order-token':token}),e=>e.status===409&&/already paid/.test(e.message))});

test('the signed webhook reaches store orders too; a bad signature does nothing',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'bitcoin',idempotency_key:crypto.randomUUID(),customer:cust})).body;
 const p=(await call('/orders/'+r.order.id+'/bitcoin',{},{'x-order-token':r.token})).body,id=p.checkout.split('/').pop();B.invoices[id].status='Settled';
 const raw=Buffer.from(JSON.stringify({type:'InvoiceSettled',invoiceId:id}));assert.equal((await S.webhook(raw,{'btcpay-sig':'sha256=00'})).status,400);
 assert.notEqual((await transaction(s=>s.get('orders',r.order.id))).status,'paid');
 const st=await transaction(s=>s.get('settings','supply_settings')),sig='sha256='+crypto.createHmac('sha256',S.unseal(st.btcpay.webhook_secret)).update(raw).digest('hex');
 assert.equal((await S.webhook(raw,{'btcpay-sig':sig})).status,200);assert.equal((await transaction(s=>s.get('orders',r.order.id))).status,'paid')});

test('short or foreign invoices never mark an order paid; the poll catches a missed webhook',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:2}],payment_method:'bitcoin',idempotency_key:crypto.randomUUID(),customer:cust})).body;
 const p=(await call('/orders/'+r.order.id+'/bitcoin',{},{'x-order-token':r.token})).body,id=p.checkout.split('/').pop();
 B.invoices[id].amount='5.00';B.invoices[id].status='Settled';const v=await core.btcpayInvoiceEvent(id);assert.equal(v.status,'review');
 let o=await transaction(s=>s.get('orders',r.order.id));assert.notEqual(o.status,'paid');assert.equal(o.btcpay.status,'short');
 B.invoices.INV99={id:'INV99',status:'Settled',additionalStatus:'None',amount:'999.00',metadata:{source:'someone-else',orderId:r.order.id}};assert.equal((await core.btcpayInvoiceEvent('INV99')).status,'ignored');
 const r2=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'bitcoin',idempotency_key:crypto.randomUUID(),customer:cust})).body;
 const p2=(await call('/orders/'+r2.order.id+'/bitcoin',{},{'x-order-token':r2.token})).body,id2=p2.checkout.split('/').pop();B.invoices[id2].status='Settled';
 assert.ok(await core.btcpayPoll()>=1);o=await transaction(s=>s.get('orders',r2.order.id));assert.equal(o.status,'paid')});

test('switching to Bitcoin on the payment screen applies the discount and starts a fresh invoice for the new amount',async()=>{
 const r=(await call('/orders',{items:[{id:1,quantity:1}],payment_method:'zelle',idempotency_key:crypto.randomUUID(),customer:cust})).body;
 await transaction(async s=>{const o=await s.get('orders',r.order.id);o.payment_method='venmo';pd.reprice(o,'venmo',{zelle_discount_pct:5});await s.put('orders',o.id,o)});
 const p=(await call('/orders/'+r.order.id+'/bitcoin',{},{'x-order-token':r.token})).body,id=p.checkout.split('/').pop();
 const o=await transaction(s=>s.get('orders',r.order.id));assert.equal(o.payment_method,'bitcoin');assert.equal(o.total,11000);assert.equal(B.invoices[id].amount,'110.00')});

// Zader Health pays in Bitcoin the same way (Jonah, 10 Dec 2026: "make sure the bitcoin works on it too, as well as zader health").
test('a Zader order paid in Bitcoin: Bitcoin is offered on zaderhealth.com, the invoice says Zader Health (never Glow), the buyer returns to Zader, and it is marked paid',async()=>{
 const ZH={host:'zaderhealth.com'};const cat=(await call('/catalog',undefined,ZH)).body;assert.equal(cat.brand.id,'zader');assert.equal(cat.settings.bitcoin_auto,true,'Bitcoin shows on Zader once the node is synced');
 const zp=cat.products.find(p=>p.in_stock);const r=(await call('/orders',{items:[{id:zp.id,quantity:1}],payment_method:'bitcoin',idempotency_key:crypto.randomUUID(),customer:{...cust,email:'zbtc@example.com'}},ZH)).body;
 assert.match(r.order.id,/^ZDR-/);assert.equal(r.order.payment_method,'bitcoin');assert.ok(r.order.payment_discount>0,'same 5% off the products as Zelle');
 const p=(await call('/orders/'+r.order.id+'/bitcoin',{},{...ZH,'x-order-token':r.token})).body,id=p.checkout.split('/').pop(),inv=B.invoices[id];
 assert.equal(inv.amount,(r.order.total/100).toFixed(2));assert.equal(inv.metadata.itemDesc,'Zader Health order '+r.order.id);assert.doesNotMatch(JSON.stringify({d:inv.metadata.itemDesc,u:inv.checkout.redirectURL}),/Glow|glowglps/);assert.match(inv.checkout.redirectURL,/^https:\/\/zaderhealth\.com\//);
 inv.status='Settled';assert.equal((await core.btcpayInvoiceEvent(id)).status,'paid');const o=await transaction(s=>s.get('orders',r.order.id));assert.equal(o.status,'paid');assert.equal(o.brand,'zader');assert.equal(o.payment_reference,'btcpay:'+id);
 const glowInv=Object.values(B.invoices).find(x=>/^GLP-/.test(x.metadata.orderId));assert.match(glowInv.metadata.itemDesc,/^Glow Lab order GLP-/,'Glow invoices read as before')});
