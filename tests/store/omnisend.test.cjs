'use strict';
// Omnisend connection (Heather, 9 Dec 2026): Glow orders go to Omnisend from the scheduled worker only.
// Nothing without a key, never test / Zader / canceled orders, each event once, checkout events off unless switched on,
// no address or phone leaves the store, and the storefront snippet stays off staff screens.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-omnisend-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_SESSION_SECRET:'omnisend-tests-session-secret-32-chars+',STORE_ORIGIN:'https://glowglps.com'});
delete process.env.OMNISEND_API_KEY;delete process.env.OMNISEND_CHECKOUT_EVENTS;delete process.env.OMNISEND_SYNC_DAYS;
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),om=require('../../netlify/functions/lib/omnisend.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const t=Math.floor(Date.now()/1000);
const order=(id,x={})=>({id,brand:'glow',is_test:false,created:t-3600,status:'order_received',checkout_stage:'submitted',submitted_at:t-3500,paid:null,customer:{name:'Pat Q Tester',email:'Pat@Example.com',address:'1 Main St',city:'Atlanta',state:'GA',zip:'30301',phone:'4045550100'},items:[{id:7,sku:'nad-500-mg',name:'NAD+ · 500 mg',quantity:2,price:2500,amount:5000}],subtotal:5000,discount:0,shipping:800,tax:0,total:5800,receipt:'base64-image',payment_reference:'venmo-123',...x});
const put=o=>transaction(s=>s.put('orders',o.id,o));
const sent=[];const send=async e=>{sent.push(e);return{ok:true}};

test('no key: nothing is read or sent',async()=>{await put(order('GLP-AAAA000001'));const r=await om.sync(20,send);assert.deepEqual(r,{status:'not_configured',sent:0});assert.equal(sent.length,0)});

test('placed order once, with no address, phone, screenshot or payment reference',async()=>{
 process.env.OMNISEND_API_KEY='test-key-0123456789abcdef-0123456789';
 const r=await om.sync(20,send);assert.equal(r.sent,1);const e=sent[0];
 assert.equal(e.eventName,'placed order');assert.equal(e.eventVersion,'v2');assert.equal(e.origin,'api');assert.equal(e.contact.email,'pat@example.com');
 assert.deepEqual(Object.keys(e.contact),['email'],'no subscription status is ever set');
 assert.equal(e.properties.totalPrice,58);assert.equal(e.properties.paymentStatus,'awaitingPayment');assert.equal(e.properties.orderNumber,'GLP-AAAA000001');
 assert.deepEqual(e.properties.billingAddress,{firstName:'Pat',lastName:'Q Tester'});assert.equal(e.properties.lineItems[0].productQuantity,2);assert.equal(e.properties.lineItems[0].productPrice,25);
 const raw=JSON.stringify(e);for(const secret of ['1 Main St','30301','4045550100','base64-image','venmo-123'])assert.ok(!raw.includes(secret),secret);
 assert.equal((await om.sync(20,send)).sent,0,'second pass sends nothing');assert.equal(sent.length,1);
 assert.equal(e.eventID,om.eventId('placed order','GLP-AAAA000001'));assert.match(e.eventID,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('paid later: one paid-for-order event; paid at first sight: placed order only',async()=>{
 await put(order('GLP-AAAA000001',{status:'paid',paid:t-60}));await put(order('GLP-BBBB000002',{status:'shipped',paid:t-600,customer:{name:'Lee',email:'lee@example.com'}}));
 sent.length=0;assert.equal((await om.sync(20,send)).sent,2);
 const a=sent.find(e=>e.properties.orderNumber==='GLP-AAAA000001'),b=sent.find(e=>e.properties.orderNumber==='GLP-BBBB000002');
 assert.equal(a.eventName,'paid for order');assert.equal(a.properties.paymentStatus,'paid');
 assert.equal(b.eventName,'placed order');assert.equal(b.properties.paymentStatus,'paid');assert.equal(b.properties.fulfillmentStatus,'fulfilled');assert.deepEqual(b.properties.billingAddress,{firstName:'Lee',lastName:''});
 sent.length=0;assert.equal((await om.sync(20,send)).sent,0);
});

test('never sent: test orders, Zader, canceled, expired, card payment in progress, bad email, old orders',async()=>{
 for(const [id,x] of [['GLP-T000000001',{is_test:true}],['GLP-T000000002',{is_test:undefined}],['ZDR-0000000003',{brand:'zader'}],['GLP-C000000004',{status:'canceled'}],['GLP-E000000005',{status:'expired'}],['GLP-P000000006',{checkout_stage:'paying'}],['GLP-M000000007',{customer:{name:'x',email:'not-an-email'}}],['GLP-O000000008',{created:t-40*86400,submitted_at:t-40*86400}]])await put(order(id,x));
 sent.length=0;assert.equal((await om.sync(50,send)).sent,0);assert.equal(sent.length,0);
});

test('saved checkouts: off by default, one started-checkout after 30 minutes when switched on',async()=>{
 await put(order('GLP-D000000009',{checkout_stage:'draft',submitted_at:null,proof_required:true,created:t-3600,customer:{name:'Dana',email:'dana@example.com'}}));
 await put(order('GLP-D000000010',{checkout_stage:'draft',submitted_at:null,proof_required:true,created:t-300,customer:{name:'New',email:'new@example.com'}}));
 sent.length=0;assert.equal((await om.sync(50,send)).sent,0,'off by default');
 process.env.OMNISEND_CHECKOUT_EVENTS='1';assert.equal((await om.sync(50,send)).sent,1);
 assert.equal(sent[0].eventName,'started checkout');assert.equal(sent[0].eventVersion,'');assert.equal(sent[0].properties.cartID,'GLP-D000000009');assert.equal(sent[0].properties.value,58);
 // The customer then submits: placed order goes out, and the checkout event is not repeated.
 await put(order('GLP-D000000009',{customer:{name:'Dana',email:'dana@example.com'}}));sent.length=0;assert.equal((await om.sync(50,send)).sent,1);assert.equal(sent[0].eventName,'placed order');
 delete process.env.OMNISEND_CHECKOUT_EVENTS;
});

test('a failed send is retried, a rejected one is not, and orders are never rewritten',async()=>{
 await put(order('GLP-F000000011',{customer:{name:'Flo',email:'flo@example.com'}}));
 let calls=0;const flaky=async()=>{calls++;return calls===1?{ok:false,status:503,retry:true}:{ok:true}};
 assert.deepEqual(await om.sync(50,flaky),{status:'ok',sent:0,failed:1});assert.deepEqual(await om.sync(50,flaky),{status:'ok',sent:1,failed:0});
 await put(order('GLP-R000000012',{customer:{name:'Rex',email:'rex@example.com'}}));
 assert.equal((await om.sync(50,async()=>({ok:false,status:400,retry:false}))).failed,1);sent.length=0;assert.equal((await om.sync(50,send)).sent,0,'a rejected order is left for review, not resent');
 const rec=await transaction(s=>s.get('omnisend_sync','GLP-R000000012'));assert.equal(rec.last_error,'HTTP 400');
 const stored=await transaction(s=>s.get('orders','GLP-AAAA000001'));assert.equal(stored.receipt,'base64-image','the stored payment screenshot is untouched');
 assert.equal((await om.sync(50,async()=>{throw new Error('network down')})).status,'ok','a network error never throws');
});

test('storefront snippet: Glow storefront only, never staff screens, and the worker knows the task',()=>{
 const root=path.join(__dirname,'../..'),js=fs.readFileSync(path.join(root,'store-next/omnisend.js'),'utf8'),html=fs.readFileSync(path.join(root,'store-next/index.html'),'utf8');
 assert.equal(html.split('<script src="/store-next/omnisend.js" defer></script>').length,2);
 for(const p of ['packing.html','partners.html','receiving.html','supply.html','supply-admin.html','zader.html'])assert.ok(!fs.readFileSync(path.join(root,'store-next',p),'utf8').includes('omnisend'),p);
 const run=(hostname,pathname,gpc)=>{const scripts=[];const ctx={location:{hostname,pathname},navigator:{globalPrivacyControl:gpc},window:{},document:{createElement:()=>({}),getElementsByTagName:()=>[{parentNode:{insertBefore:e=>scripts.push(e.src)}}]}};new Function('location','navigator','window','document',js)(ctx.location,ctx.navigator,ctx.window,ctx.document);return{scripts,queue:ctx.window.omnisend}};
 assert.deepEqual(run('glowglps.com','/store-next/black-friday').scripts,['https://omnisnippet1.com/inshop/launcher-v2.js']);assert.deepEqual(run('glowglps.com','/').queue[0],['brandID','6ab1c4b49b0f973742e4007d']);
 for(const [h,p,g] of [['glowglps.com','/store-next/admin'],['glowglps.com','/store-next/admin/orders'],['glowglps.com','/store-next/packing.html'],['zaderhealth.com','/'],['localhost','/store-next/'],['preview.sevalla.app','/store-next/'],['glowglps.com','/store-next/',true]])assert.deepEqual(run(h,p,g).scripts,[],h+p);
 assert.deepEqual(run('glowglps.com','/store-next/administer').scripts.length,1,'only the real staff paths are excluded');
 assert.ok(fs.readFileSync(path.join(root,'tools/sevalla/worker.cjs'),'utf8').includes("task==='omnisend'"));
});
