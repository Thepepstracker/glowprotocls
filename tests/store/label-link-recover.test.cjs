'use strict';
// Andrea Carey (15 Nov 2026): the label was bought in Shippo but its PDF link never reached the store, so it was never
// printed and the box never shipped. Printing such an order now reads the link back from Shippo and keeps it.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'label-recover-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-label-recover-session-secret-x',STORE_ORIGIN:'http://127.0.0.1:8787'});
const shippo=require('../../netlify/functions/lib/shippo.cjs');let asked=[];
shippo.labelUrlFor=async tx=>{asked.push(tx);if(tx==='b'.repeat(32))throw Object.assign(new Error('Shippo has no label file for this purchase (ERROR).'),{status:502});return{label_url:'https://shippo-delivery-east.s3.amazonaws.com/label-'+tx.slice(0,4)+'.pdf',tracking:'1Z1'}};
const realFetch=global.fetch;global.fetch=async(url,o)=>{if(String(url).startsWith('https://shippo-delivery'))return new Response(Buffer.from('%PDF-1.4 fixture'),{status:200});return realFetch(url,o)};
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',host:'glowglps.com',...(cookie?{cookie}:{})},body:b||{}}),cookie=r=>r.headers['Set-Cookie'].split(';')[0];
let owner;
before(async()=>{await transaction(async s=>{await s.put('settings','main',{demo:false});
 await s.put('orders','GLP-LOST1',{id:'GLP-LOST1',status:'shipped',brand:'glow',created:1,is_test:false,items:[],customer:{name:'Andrea'},shippo_transaction_id:'a'.repeat(32),shipment:{carrier:'ups',tracking:'1Z1',shippo_transaction_id:'a'.repeat(32),label_url:''}});
 await s.put('orders','GLP-LOST2',{id:'GLP-LOST2',status:'shipped',brand:'glow',created:2,is_test:false,items:[],customer:{name:'T'},shipment:{carrier:'ups',tracking:'1Z2',shippo_transaction_id:'b'.repeat(32)}});
 await s.put('orders','GLP-NONE',{id:'GLP-NONE',status:'paid',brand:'glow',created:3,is_test:false,items:[],customer:{name:'N'}});
 await s.put('manual_shipments','SHIP-LOST',{id:'SHIP-LOST',status:'open',created:4,shippo_transaction_id:'c'.repeat(32),label_status:'bought'})});
 owner=cookie(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD}))});
after(()=>{global.fetch=realFetch;fs.rmSync(tmp,{recursive:true,force:true})});
test('an order with a Shippo purchase but no link gets its label, and the link is saved',async()=>{
 const r=(await call('/admin/order/label-pdf',{id:'GLP-LOST1'},owner)).body;assert.equal(r.name,'glow-label-GLP-LOST1.pdf');assert.ok(Buffer.from(r.pdf,'base64').toString().startsWith('%PDF-'));
 const o=await transaction(s=>s.get('orders','GLP-LOST1'));assert.match(o.shipment.label_url,/^https:\/\/shippo-delivery/);assert.ok(o.label_url_recovered>0);
 asked=[];await call('/admin/order/label-pdf',{id:'GLP-LOST1'},owner);assert.deepEqual(asked,[],'second print uses the saved link');});
test('a manual shipment is recovered the same way',async()=>{await call('/admin/order/label-pdf',{id:'SHIP-LOST'},owner);const m=await transaction(s=>s.get('manual_shipments','SHIP-LOST'));assert.match(m.label_url,/label-cccc/)});
test('if Shippo has no file, staff see why (409, not a hidden 502)',async()=>{await assert.rejects(call('/admin/order/label-pdf',{id:'GLP-LOST2'},owner),e=>e.status===409&&/no label file/.test(e.message))});
test('an order with no purchase at all still says it has no label',async()=>{await assert.rejects(call('/admin/order/label-pdf',{id:'GLP-NONE'},owner),e=>e.status===409&&/no label yet/.test(e.message))});
