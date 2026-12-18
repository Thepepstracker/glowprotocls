'use strict';
// Serum batch labels (Jonah, 18 Dec 2026): each bottle's own serum label, printed with its batch number
// (made MMDD - batch of the day - bottle - code, e.g. 1218-01-07-P01) and EXP = made date + 12 months.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-serum-labels-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'serum-label-tests-secret-32-chars!!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs');
const SL=require('../../netlify/functions/lib/serum-labels.cjs');
const call=(p,b,cookie,method)=>handle({path:p,method:method||(b?'POST':'GET'),headers:{'x-store-request':'1',...(cookie?{cookie}:{})},body:b||{}});
const oldFetch=global.fetch;global.fetch=async u=>{throw new Error('unexpected fetch '+u)};
after(()=>{global.fetch=oldFetch;fs.rmSync(tmp,{recursive:true,force:true})});
// The text drawn on each sticker, read back out of the PDF page.
const texts=pdf=>{const s=pdf.toString('latin1'),out=[];for(const m of s.matchAll(/Tm ((?:[\d. ]+ rg \([^)]*\) Tj ?)+)/g))out.push([...m[1].matchAll(/\(([^)]*)\) Tj/g)].map(x=>x[1]).join('').replace(/\\267/g,'·'));return out};
let owner,P15,P50,mini;

test('setup: Protocol 01 15 mL + 50 mL on the site with their real SKUs, and a 1 mL mini',async()=>{await transaction(seed);owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 [P15,P50,mini]=await transaction(async s=>{const ps=(await s.list('products')).filter(p=>!(p.components||[]).length&&!(Number(p.units)>1)&&!p.stock_pool).slice(0,3);
  ps[0].sku='protocol-01-15-ml-0-5-oz';ps[1].sku='protocol-01-50-ml-1-7-oz';ps[2].sku='bf-mini-protocol-01';for(const p of ps){p.stock=0;await s.put('products',p.id,p)}return ps})});

test('numbers and dates',()=>{
 assert.equal(SL.bottleNo('20261218',1,7,'P01',15),'1218-01-07-P01');assert.equal(SL.bottleNo('20261218',2,7,'P01',120),'1218-02-007-P01');
 assert.equal(SL.expOf('20261218'),'20271218');assert.equal(SL.expOf('20280229'),'20290228');assert.equal(SL.usDate('20271218'),'12/18/2027');
 assert.equal(SL.normCode('h01'),'C01');assert.equal(SL.normCode('GEL'),'GLL');assert.equal(SL.normCode('RM'),'RRM');assert.equal(SL.normCode('P02'),'P02')});

test('a finished batch prints one label per bottle, numbered across sizes, minis left out, with the batch and EXP on each',async()=>{
 const r=await call('/admin/serums/batch',{key:'lab-1',recipe:'protocol-01',code:'P01',name:'Protocol 01',made_by:'Jonah',yields:[{id:P15.id,quantity:3},{id:P50.id,quantity:2},{id:mini.id,quantity:4}]},owner);
 const b=r.body.batch,mmdd=b.day.slice(4),exp=SL.usDate(b.exp_day);assert.equal(b.lot,mmdd+'-01-P01');
 const pdf=await call('/admin/labels/batch',{id:b.id},owner);assert.equal(pdf.status,200);assert.equal(pdf.headers['X-Label-Bottles'],'5');
 assert.equal(pdf.headers['X-Label-First'],mmdd+'-01-01-P01');assert.equal(pdf.headers['X-Label-Last'],mmdd+'-01-05-P01');assert.equal(pdf.headers['X-Label-Exp'],exp);
 const raw=Buffer.from(pdf.body._binary,'base64'),s=raw.toString('latin1');
 assert.deepEqual(texts(raw),[1,2,3,4,5].map(n=>`BATCH ${mmdd}-01-0${n}-P01  ·  EXP ${exp}`));
 assert.equal((s.match(/\/Subtype \/Image/g)||[]).length,2,'the 15 mL and 50 mL labels, each image once');
 assert.match(s,/\/BaseFont \/Montserrat-Medium/);assert.match(s,/\/FontFile2 \d+ 0 R/);
 // the same day's second Protocol 01 batch is 02
 const r2=await call('/admin/serums/batch',{key:'lab-2',recipe:'protocol-01',code:'P01',name:'Protocol 01',made_by:'Jonah',yields:[{id:P15.id,quantity:1}]},owner);assert.equal(r2.body.batch.lot,mmdd+'-02-P01');
 const p2=await call('/admin/labels/batch',{id:r2.body.batch.id,start:30},owner);assert.deepEqual(texts(Buffer.from(p2.body._binary,'base64')),[`BATCH ${mmdd}-02-01-P01  ·  EXP ${exp}`]);
 await assert.rejects(call('/admin/labels/batch',{id:r2.body.batch.id,start:31},owner),e=>e.status===400)});

test('old station codes still arrive as the new ones',async()=>{
 const r=await call('/admin/serums/batch',{key:'lab-3',recipe:'cu-hair-01',code:'H01',name:'Cu-Hair 01',made_by:'Jonah',add_stock:false,yields:[{id:P15.id,quantity:1}]},owner);
 assert.equal(r.body.batch.code,'C01');assert.match(r.body.batch.lot,/^\d{4}-01-C01$/)});

test('labels only: Plump Protocol made outside the recipes, no stock touched, vertical label with two lines',async()=>{
 const before=await transaction(s=>s.get('products',P15.id)).then(p=>p.stock);
 const r=await call('/admin/serums/batch',{key:'lab-4',labels_only:true,code:'PLP',made_by:'Heather',bottles:[{label:'serumbox-plump-protocol-7-ml',quantity:12}]},owner);
 const b=r.body.batch;assert.equal(b.name,'Plump Protocol');assert.equal(b.added_to_stock,false);assert.match(b.lot,/-01-PLP$/);
 assert.equal(await transaction(s=>s.get('products',P15.id)).then(p=>p.stock),before);
 const pdf=await call('/admin/labels/batch',{id:b.id},owner),t=texts(Buffer.from(pdf.body._binary,'base64'));assert.equal(t.length,24);assert.equal(t[0],'BATCH '+b.day.slice(4)+'-01-01-PLP');assert.equal(t[23],'EXP '+SL.usDate(b.exp_day));
 assert.equal(pdf.headers['X-Label-Pages'],'2','10 per sheet');
 const p2=await call('/admin/labels/batch',{id:b.id,page:2},owner);assert.equal(texts(Buffer.from(p2.body._binary,'base64')).length,4,'sheet 2 alone: bottles 11 and 12');
 await assert.rejects(call('/admin/serums/batch',{key:'lab-5',labels_only:true,code:'PLP',made_by:'H',bottles:[{label:'serum-protocol-01-15-ml',quantity:1}]},owner),e=>e.status===400&&/not for Plump/.test(e.message));
 await assert.rejects(call('/admin/serums/batch',{key:'lab-6',labels_only:true,code:'XYZ',made_by:'H',bottles:[{label:'serum-protocol-01-15-ml',quantity:1}]},owner),e=>e.status===400)});

test('Glow CPR has no label art yet, a voided batch has no labels, and signed-out people get nothing',async()=>{
 await assert.rejects(call('/admin/serums/batch',{key:'lab-7',labels_only:true,code:'CPR',made_by:'H',bottles:[{label:'serum-protocol-01-15-ml',quantity:1}]},owner),e=>e.status===400);
 const r=await call('/admin/serums/batch',{key:'lab-8',recipe:'protocol-01',code:'P01',name:'Protocol 01',made_by:'Jonah',add_stock:false,yields:[{id:P15.id,quantity:2}]},owner);
 await call('/admin/serums/batch/void',{id:r.body.batch.id},owner);await assert.rejects(call('/admin/labels/batch',{id:r.body.batch.id},owner),e=>e.status===400&&/undone/.test(e.message));
 await assert.rejects(call('/admin/labels/batch',{id:r.body.batch.id}),e=>e.status===401)});

test('every stamp fits inside its label art, in blank space',()=>{
 const lab=require('../../netlify/functions/lib/labels.cjs'),L=lab.lib();
 for(const [code,ids] of Object.entries(SL.CODE_LABELS))for(const id of ids){const l=L.byId.get(id),P=SL.PLACES[l.kind];assert.ok(l&&P,id);
  const ops=SL.stampOps(l.kind,'1231-12-120-'+code,'12/31/2027'),size=+ops.match(/\/F\d ([\d.]+) Tf/)[1];
  for(const m of ops.matchAll(/(-?[\d.]+) (-?[\d.]+) Tm ((?:[\d. ]+ rg \([^)]*\) Tj ?)+)/g)){const x=+m[1],y=+m[2],t=[...m[3].matchAll(/\(([^)]*)\) Tj/g)].map(z=>z[1]).join('').replace(/\\267/g,'·');
   const w=SL.width(t,size,P.font,P.track)-P.track*size;
   if(P.two)assert.ok(y>=40&&y+w<=l.h-40&&x-size*0.7>1609&&x<1970,id+' vertical fit');else assert.ok(x>=10&&x+w<=l.w-10,id+' '+t+' fits across ('+Math.round(x+w)+' of '+l.w+')')}}});
