'use strict';
// "Did it go in the box?" (Jonah, 28 Dec 2026). Five labels were bought for items that had already shipped, because a hold
// only ever said "still owed". Now a box that left with something on hold is a question, and nothing is bought before the answer.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-held-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'held-item-tests-session-secret-32-chars',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),wo=require('../../netlify/functions/lib/waiting-on.cjs'),pq=require('../../netlify/functions/lib/packing-questions.cjs'),shippo=require('../../netlify/functions/lib/shippo.cjs');
require('../../netlify/functions/lib/web-push.cjs').sendAll=async()=>1;const old=global.fetch;global.fetch=async u=>{throw new Error('no network: '+u)};after(()=>{global.fetch=old;fs.rmSync(tmp,{recursive:true,force:true})});
const T=Math.floor(Date.now()/1000),D=86400,cust=n=>({name:n,email:n.split(' ')[0].toLowerCase()+'@x.test',address:'1 Main St',city:'Canton',state:'GA',zip:'30114'});
const line=(id,name,wid)=>({id,name,quantity:1,waiting_id:wid,since:T-9*D});
const order=(id,name,lines,x={})=>({id,is_test:false,brand:'glow',status:'shipped',paid:T-9*D,created:T-9*D,customer:cust(name),items:[{id:1,name:'BAC Water · 3 mL',quantity:1},...lines.map(l=>({id:l.id,name:l.name,quantity:1}))],shipment:{tracking:'1Z'+id.slice(-4),label_created_at:T-9*D,label_url:'x'},delivery:{state:'delivered',first_scan_at:T-8*D},hold:{lines,released:[],notices:{WE:{status:'pending'}},arrivals:{},excluded:[]},...x});
const get=(k,id)=>transaction(s=>s.get(k,id)),ask=async()=>{await pq.scan({notify:false});return (await pq.view()).questions.filter(q=>/^held_/.test(q.kind))},one=async id=>(await ask()).find(q=>q.order_id===id);
const boxes=()=>transaction(async s=>(await s.list('manual_shipments')).filter(m=>m.status!=='canceled'&&m.reason==='waiting'));

test('setup',async()=>transaction(async s=>{for(const p of [{id:1,name:'BAC Water · 3 mL',active:1,stock:9},{id:2,name:'Ellie · 5 mg',active:1,stock:9},{id:3,name:'AICAR · 50 mg',active:0,sold_out:true,stock:0}])await s.put('products',p.id,p);
 await s.put('waiting_on','WE',{id:'WE',product_id:2,name:'Ellie · 5 mg',status:'waiting',created:T-10*D});await s.put('waiting_on','WA',{id:'WA',product_id:3,name:'AICAR · 50 mg',status:'waiting',created:T-10*D});
 for(const o of [order('GLP-AAAAAAAA01','Heather Jansen',[line(2,'Ellie · 5 mg','WE')]),order('GLP-AAAAAAAA02','Owed Olga',[line(2,'Ellie · 5 mg','WE')]),order('GLP-AAAAAAAA03','Quiet Quinn',[line(2,'Ellie · 5 mg','WE')]),
  order('GLP-AAAAAAAA04','Here Holly',[line(2,'Ellie · 5 mg','WE')],{status:'paid',shipment:null,delivery:{}}),order('GLP-AAAAAAAA05','Aicar Amy',[line(3,'AICAR · 50 mg','WA')])])await s.put('orders',o.id,o)}));

test('asked only when the box has left, and never about something taken off the shop',async()=>{const ids=(await ask()).map(q=>q.order_id).sort();assert.deepEqual(ids,['GLP-AAAAAAAA01','GLP-AAAAAAAA02','GLP-AAAAAAAA03']);
 const q=await one('GLP-AAAAAAAA01');assert.match(q.body,/1× Ellie 5 mg was on hold and this box was delivered\. Did it go in the box anyway\?/);assert.deepEqual(q.options.map(o=>o.label),['Yes, it went in','No, still owed'])});
test('marking a box packed asks at once',async()=>{await transaction(async s=>{const o=await s.get('orders','GLP-AAAAAAAA04');o.packed={at:T};await s.put('orders',o.id,o)});assert.match((await one('GLP-AAAAAAAA04')).body,/this box is packed/);
 await transaction(async s=>{const o=await s.get('orders','GLP-AAAAAAAA04');delete o.packed;await s.put('orders',o.id,o)});assert.equal(await one('GLP-AAAAAAAA04'),undefined,'unpacked again: the question goes away')});
test('Yes: nothing is owed, no email, and the minute-by-minute sweep never puts it back',async()=>{await pq.answer((await one('GLP-AAAAAAAA01')).id,'went','Jonah');await wo.sweep();const h=(await get('orders','GLP-AAAAAAAA01')).hold;assert.equal(h.lines.length,0);assert.equal(h.released[0].how,'with_box');assert.equal(h.notices.WE.status,'skipped');assert.equal(await one('GLP-AAAAAAAA01'),undefined)});
test('No: it stays owed, is not asked twice, and gets its box when it lands. No answer: a question, not a box',async()=>{await pq.answer((await one('GLP-AAAAAAAA02')).id,'owed','Jonah');assert.equal(await one('GLP-AAAAAAAA02'),undefined);
 const r=await transaction(s=>wo.route?s.list('waiting_on').then(()=>null):null);assert.equal(r,null);
 const {handle}=require('../../netlify/functions/lib/store-core.cjs');await transaction(async s=>{const st=await s.get('settings','main')||{id:'main'};await s.put('settings','main',st)});
 const c=(await handle({path:'/admin/login',method:'POST',headers:{'x-store-request':'1'},body:{password:process.env.STORE_ADMIN_PASSWORD}})).headers['Set-Cookie'].split(';')[0];
 const a=(await handle({path:'/admin/waiting/arrived',method:'POST',headers:{'x-store-request':'1',cookie:c},body:{id:'WE'}})).body;assert.equal(a.shipments,1);assert.equal(a.asking,1);
 const b=await boxes();assert.deepEqual(b.map(m=>m.to.name),['Owed Olga']);assert.equal(b[0].owed_ok,true);
 const q=await one('GLP-AAAAAAAA03');assert.match(q.body,/It is in stock now, so No makes its own box/);assert.equal((await get('orders','GLP-AAAAAAAA03')).hold.arrivals.WE,undefined,'no it’s-here email yet');
 await pq.answer(q.id,'owed','Jonah');assert.deepEqual((await boxes()).map(m=>m.to.name).sort(),['Owed Olga','Quiet Quinn'])});
test('an extra box nobody confirmed can’t get a label; Yes cancels it, No opens it',async()=>{await transaction(async s=>{await s.put('integrations','shippo',{connected:true,carrier_account:'a',accounts:[{id:'a'}],daily_limit:50});for(const [id,n] of [['SHIP-CORINA0001','Corina L'],['SHIP-CHERYL0001','Cheryl G']])await s.put('manual_shipments',id,{id,status:'open',reason:'waiting',order_id:'',to:cust(n),items:[{id:2,name:'Ellie · 5 mg',quantity:1}],created:T})});
 await assert.rejects(shippo.manualBuy('SHIP-CORINA0001',{servicelevel:'ups_ground'}),e=>/did this already go in the main box/.test(e.message));
 let qs=(await ask()).filter(q=>q.kind==='held_box');assert.equal(qs.length,2);await pq.answer(qs.find(q=>/Corina/.test(q.title)).id,'went','Jonah');await pq.answer(qs.find(q=>/Cheryl/.test(q.title)).id,'owed','Jonah');
 assert.equal((await get('manual_shipments','SHIP-CORINA0001')).status,'canceled');assert.equal((await get('manual_shipments','SHIP-CHERYL0001')).owed_ok,true);await assert.rejects(shippo.manualBuy('SHIP-CHERYL0001',{servicelevel:'ups_ground'}),e=>!/main box/.test(e.message),'past the question now')});
