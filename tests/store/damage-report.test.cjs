'use strict';
// "Arrived broken or damaged?" on the delivered email (Jonah, 15 Dec 2026): a photo report from the private order link.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-damage-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'damage-fixture-password',STORE_SESSION_SECRET:'damage-fixture-session-secret-longer-than-32',STORE_ORIGIN:'https://glowglps.com',STORE_EMAIL_ENABLED:'0'});
const sharp=require('sharp');require('../../netlify/functions/lib/catalog-photo-upload.cjs').configureImageProcessor(sharp);
const {handle,tokenHash}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs'),em=require('../../netlify/functions/lib/store-email.cjs'),dr=require('../../netlify/functions/lib/damage-reports.cjs');
const call=(p,body,headers={})=>handle({path:p,method:body===undefined?'GET':'POST',headers:{'x-store-request':'1',...headers},body:body||{}});
const N=()=>Math.floor(Date.now()/1000);let o,tok,jpeg;
before(async()=>{jpeg=(await sharp({create:{width:40,height:30,channels:3,background:'#c33'}}).jpeg().toBuffer()).toString('base64');
 o={id:'GLP-DAMAGE0001',brand:'glow',is_test:false,status:'shipped',created:N()-5*86400,token_hash:tokenHash('secret-order-token'),customer:{name:'Kelly Test',email:'kelly@example.com',address:'1 Main St',city:'Florence',state:'AL',zip:'35630'},items:[{id:43,name:'Tesamorelin · 10 mg',quantity:1,price:4100},{id:5,name:'BAC Water · 20 mL',quantity:2,price:900}],shipment:{carrier:'ups',tracking:'1ZTEST',label_created_at:N()-4*86400},delivery:{delivered:true,state:'delivered'}};
 await transaction(async s=>{await s.put('orders',o.id,o);await s.put('products',43,{id:43,name:'Tesamorelin · 10 mg',brand:'glow',price:4100,stock:10,active:1});await s.put('products',5,{id:5,name:'BAC Water · 20 mL',brand:'glow',price:900,stock:10,active:1})});
 tok=dr.reportUrl(o).split('#')[1].split('.').slice(1).join('.')});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('the delivered email carries the report box and link',()=>{
 const u=dr.reportUrl(o);assert.match(u,/^https:\/\/glowglps\.com\/store-next\/report\.html#GLP-DAMAGE0001\.r_\d+_/);
 const c=em.template('Your package was delivered.',['Hi Kelly,'],null,null,null,null,{report:u});assert.match(c.html,/Arrived broken or damaged\?/);assert.match(c.html,/Report a damaged item/);assert.match(c.text,/ship a replacement for free: https:\/\/glowglps\.com\/store-next\/report\.html#/)});
test('a report needs the private link, an item from the order and a photo',async()=>{
 const p='/orders/'+o.id+'/damage-report';
 await assert.rejects(call(p,{items:[{id:43,quantity:1}],photos:[{mime:'image/jpeg',file:jpeg}]},{'x-order-token':'nope'}),e=>e.status===404);
 await assert.rejects(call(p,{items:[{id:99,quantity:1}],photos:[{mime:'image/jpeg',file:jpeg}]},{'x-order-token':tok}),/Choose items from this order/);
 await assert.rejects(call(p,{items:[{id:43,quantity:1}],photos:[]},{'x-order-token':tok}),/at least one photo/);
 await assert.rejects(call(p,{items:[{id:5,quantity:3}],photos:[{mime:'image/jpeg',file:jpeg}]},{'x-order-token':tok}),/how many/)});
test('a good report is saved with its photos; when the automatic box can\'t be bought it goes to Jonah',async()=>{
 const r=(await call('/orders/'+o.id+'/damage-report',{items:[{id:43,quantity:1},{id:5,quantity:1}],photos:[{mime:'image/jpeg',file:jpeg},{mime:'image/jpeg',file:jpeg}],note:'Vial cracked'},{'x-order-token':tok})).body;
 assert.equal(r.ok,true);assert.match(r.message,/replacement/);
 const reps=await transaction(s=>s.list('damage_reports'));assert.equal(reps.length,1);assert.equal(reps[0].photos.length,2);assert.equal(reps[0].note,'Vial cracked');assert.deepEqual(reps[0].items.map(i=>[i.id,i.quantity]),[[43,1],[5,1]]);
 assert.ok(['needs_jonah','replacement_sent'].includes(reps[0].status));
 const ph=await transaction(s=>s.get('damage_photos',reps[0].photos[0]));assert.equal(ph.mime,'image/webp');assert.equal(ph.order_id,o.id)});
