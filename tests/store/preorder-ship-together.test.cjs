'use strict';
// Pre-order "ship it all together" (Jonah, 15 Dec 2026): checkout asks "ship together when the pre-order arrives, or in
// 2 separate packages?". Together = the whole order is held with the pre-order line and released when it arrives.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-together-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'together-tests-session-secret-32-chars-x',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs'),wo=require('../../netlify/functions/lib/waiting-on.cjs');
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',...(cookie?{cookie}:{})},body:b||{}});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const N=()=>Math.floor(Date.now()/1000);
const cust={name:'Pat Buyer',email:'pat@example.test',phone:'+14045550111',address:'1 Main St',city:'Canton',state:'GA',zip:'30114'};
const put=o=>transaction(s=>s.put('orders',o.id,o)).then(()=>o),get=id=>transaction(s=>s.get('orders',id));
const order=(id,items,extra={})=>put({id,status:'paid',is_test:false,brand:'glow',created:N()-60,paid:N()-60,total:5000,items:items.map(([p,q])=>({id:p.id,name:p.name,quantity:q,price:p.price})),customer:cust,...extra});
let owner,A,B,C;

test('setup',async()=>{await transaction(seed);await transaction(async s=>{const st=await s.get('settings','main');Object.assign(st,{demo:false,checkout_enabled:true,tax_mode:'none',payment_links:{...(st.payment_links||{}),zelle:'recipient@example.com'}});await s.put('settings','main',st)});
 owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 [A,B,C]=await transaction(async s=>(await s.list('products')).filter(p=>p.active&&!(p.components||[]).length&&!(Number(p.units)>1)&&!p.stock_pool).slice(0,3))});

test('together: the whole order waits, and comes off when the pre-order arrives',async()=>{
 await order('GLP-00000000TG1',[[A,1],[B,2]],{ship_together:true});
 await order('GLP-00000000TG2',[[A,1],[B,2]]); // 2 separate packages (the default)
 const w=(await call('/admin/waiting/add',{product_id:A.id,reason:'Pre-order, new batch on the way'},owner)).body;assert.ok(w.ok);
 const t=await get('GLP-00000000TG1'),s2=await get('GLP-00000000TG2');
 assert.equal(wo.fullyHeld(t),true,'together: everything held');
 assert.deepEqual(t.hold.lines.filter(l=>l.together).map(l=>[l.id,l.quantity]),[[B.id,2]]);
 assert.equal(wo.fullyHeld(s2),false,'separate: the rest ships now');
 assert.match(wo.holdEmail(t,{id:w.id,name:A.name,reason:''}).lines.join(' '),/whole order together in one box/);
 assert.match(wo.holdEmail(s2,{id:w.id,name:A.name,reason:''}).lines.join(' '),/rest of your order is shipping as normal/);
 await wo.sweep();assert.equal((await get('GLP-00000000TG1')).hold.lines.length,2,'sweep again adds nothing');
 const r=(await call('/admin/waiting/arrived',{id:w.id},owner)).body;assert.equal(r.ok,true);
 const t2=await get('GLP-00000000TG1');assert.equal(t2.hold.lines.length,0,'all released together');
 assert.deepEqual(t2.hold.released.map(l=>l.how),['with_box','with_box']);assert.equal(r.shipments,0,'one box, no extra shipment')});

test('together with two pre-orders: held until the last one arrives',async()=>{
 await order('GLP-00000000TG3',[[A,1],[B,1],[C,1]],{ship_together:true});
 const wa=(await call('/admin/waiting/add',{product_id:A.id,reason:'Pre-order'},owner)).body,wb=(await call('/admin/waiting/add',{product_id:B.id,reason:'Pre-order'},owner)).body;
 let o=await get('GLP-00000000TG3');assert.equal(wo.fullyHeld(o),true);
 await call('/admin/waiting/arrived',{id:wa.id},owner);o=await get('GLP-00000000TG3');
 assert.equal(wo.fullyHeld(o),true,'B still waiting, so C and A stay held');
 await call('/admin/waiting/remove',{id:wb.id},owner);o=await get('GLP-00000000TG3');
 assert.equal(o.hold.lines.length,0,'removing the last real wait frees the together lines')});

test('checkout: ship_together is kept only for a pre-order + in-stock cart',async()=>{
 await transaction(async s=>{const p=await s.get('products',A.id);p.preorder=true;p.stock=50;await s.put('products',p.id,p);const q=await s.get('products',B.id);q.stock=50;await s.put('products',q.id,q)});
 const mk=async(items,key)=>(await call('/orders',{customer:cust,items,payment_method:'zelle',ship_together:true,idempotency_key:key,agree:true})).body;
 const mixed=await mk([{id:A.id,quantity:1},{id:B.id,quantity:1}],'tg-key-mixed-000000001');
 const mixedId=mixed.order?.id||mixed.id;assert.ok(mixedId,JSON.stringify(mixed).slice(0,300));
 assert.equal((await get(mixedId)).ship_together,true);
 const only=await mk([{id:B.id,quantity:1}],'tg-key-plain-000000002');assert.equal((await get(only.order?.id||only.id)).ship_together,undefined,'no pre-order, no flag')});

test('checkout page has the question and sends the choice',()=>{const app=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8');
 assert.match(app,/Your cart has an item on pre-order/);assert.match(app,/2 separate packages/);assert.match(app,/values\.po_ship==='together'\?\{ship_together:true\}/);
 const pk=fs.readFileSync(path.join(__dirname,'../../store-next/packing.html'),'utf8');assert.match(pk,/customer asked to ship it all together/)});
