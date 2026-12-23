'use strict';
// Year in Glow counts orders from the two earlier websites too (Jonah, 23 Dec 2026). Fictional people only.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-yh-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'yh-owner-password',STORE_SESSION_SECRET:'year-history-tests-session-secret-32c',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{historyRoute,readRecap,withHistory}=require('../../netlify/functions/lib/year-in-glow.cjs');
const id=e=>crypto.createHash('sha256').update(e).digest('hex'),MAYA=id('maya@example.org'),JO=id('jo@example.org'),T=iso=>Date.parse(iso)/1000;
const run=b=>transaction(s=>historyRoute(s,b));
const woo=(n,who,date,items,x={})=>({id:'WOO-'+n,customer_id:who,created:T(date),paid:T(date),total:5000,items,...x});
const item=(name,quantity=1,sku='')=>({name,sku,quantity,amount:3000*quantity});
const recap=who=>readRecap({'x-store-request':'1','x-glow-account':who},{transaction,brands:{fromHeaders:()=>({id:'glow'})},accounts:{session:async()=>({id:who,verified:true})}}).then(r=>r.body);
const ROWS=[woo(101,MAYA,'2026-06-10T15:00:00Z',[item('Tirzepatide 20 mg'),item('SS-31 10 mg')],{discount:900,rewards_discount:400}),
 woo(102,MAYA,'2026-07-10T15:00:00Z',[item('GLP-2T - 20 mg',2),item('Glow Protocol 01™ Copper Peptide Renewal Serum')]),
 woo(103,JO,'2026-08-10T15:00:00Z',[item('Retired Duo')])];
test('setup',()=>transaction(async s=>{
 for(const [i,name,x] of [[11,'GLP-2T · 20 mg'],[28,'Mito-31 · 10 mg'],[32,'Protocol 01 · 15 mL / 0.5 oz'],[159,'Eloralintide · 5 mg',{active:false}],[160,'Ellie · 5 mg']])await s.put('products',i,{id:i,name,sku:'s-'+i,active:true,...x});
 await s.put('orders','GLP-AAAAAAAAAA',{id:'GLP-AAAAAAAAAA',brand:'glow',customer_id:MAYA,status:'shipped',is_test:false,created:T('2026-11-05T15:00:00Z'),paid:T('2026-11-05T15:00:00Z'),total:4000,shipping:0,receipt:'private-image',items:[{id:11,name:'GLP-2T · 20 mg',quantity:1,price:4000,amount:4000}]});
}));
test('a preview saves nothing and lists names with no match today',async()=>{
 const r=await run({source:'woo',orders:ROWS});
 assert.deepEqual([r.preview,r.orders,r.customers,r.total_cents],[true,3,2,15000]);assert.deepEqual(r.unmatched,[{name:'Retired Duo',orders:1}]);
 assert.equal((await transaction(s=>s.list('recap_history'))).length,0);
 await assert.rejects(run({source:'woo',orders:ROWS,action:'import'}),/Type IMPORT/)});
test('old and new orders add up to one story under today\u2019s product names, and nobody sees another person\u2019s',async()=>{
 await run({source:'woo',orders:ROWS,action:'import',confirm:'IMPORT 3'});
 const m=await recap(MAYA);assert.equal(m.orders,3);assert.equal(m.earlier,2);assert.equal(m.first,'2026-06-10');assert.equal(m.last,'2026-11-05');
 assert.deepEqual(m.top[0],{name:'GLP-2T · 20 mg',quantity:4,orders:3});assert.ok(m.top.some(p=>p.name==='Mito-31 · 10 mg'));assert.ok(m.top.some(p=>p.name.startsWith('Protocol 01')));
 assert.equal(m.paid,14000);assert.equal(m.discounts,500);assert.doesNotMatch(JSON.stringify(m),/Tirz|WOO|private|Retired/);
 const j=await recap(JO);assert.equal(j.orders,1);assert.equal(j.top[0].name,'Retired Duo');
 assert.equal((await recap(id('new@example.org'))).orders,0)});
test('an order moved into this store is counted once; importing twice changes nothing; one store can be taken out',async()=>{
 const old=[{id:'GLP-AAAAAAAAAA',customer_id:MAYA,created:T('2026-10-07T15:00:00Z'),paid:T('2026-10-07T15:00:00Z'),total:4000,items:[item('GLP-2T · 20 mg')]},
  {id:'GLP-BBBBBBBBBB',customer_id:MAYA,created:T('2026-10-20T15:00:00Z'),paid:T('2026-10-20T15:00:00Z'),total:4000,items:[item('Eloralintide 5mg')]}];
 await run({source:'netlify',orders:old,action:'import',confirm:'IMPORT 2'});await run({source:'netlify',orders:old,action:'import',confirm:'IMPORT 2'});
 const m=await recap(MAYA);assert.equal(m.orders,4);assert.ok(m.top.some(p=>p.name==='Ellie · 5 mg'));
 assert.equal((await run({source:'netlify',action:'remove',confirm:'REMOVE netlify'})).removed,2);assert.equal((await recap(MAYA)).orders,3)});
test('a canceled copy in this store is not brought back by the old one, and bad rows are refused whole',async()=>{
 assert.deepEqual(withHistory([{id:'GLP-CCCCCCCCCC',status:'canceled'}],{orders:[{id:'GLP-CCCCCCCCCC'}]},MAYA).length,1);
 for(const x of [{id:'GLP-X'},{customer_id:'maya@example.org'},{created:0},{total:-5},{items:null}])await assert.rejects(run({source:'woo',orders:[{...ROWS[0],...x}]}));
 await assert.rejects(run({source:'woo',orders:[ROWS[0],ROWS[0]]}),/twice/)});
test('stored history holds no name, email or address and stays out of the store\u2019s own orders',async()=>{
 const [rows,orders]=await transaction(async s=>[await s.list('recap_history'),await s.list('orders')]);
 assert.doesNotMatch(JSON.stringify(rows),/@|address|email|phone/);assert.equal(orders.length,1)});
test('only a signed-in owner can bring orders in',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../../netlify/functions/lib/store-core.cjs'),'utf8');
 assert.match(src,/'\/admin\/year-in-glow\/history'&&method==='POST'\)\{if\(!owner\)fail/)});
