'use strict';
// Free shirts for any time (Jonah, 11 Dec 2026: "a button in the live area to click free tshirts", "turn on free shirts for
// customizable time periods", "every box gets one"). The Live page turns shirts on and off or adds From–To times; Packing
// Check tags every paid order inside a window, one per box, on top of the first-15 shirts each live already gets.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'shirt-win-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'shirt-window-fixture-password',STORE_SESSION_SECRET:'shirt-window-fixture-session-secret-long-x',STORE_ORIGIN:'http://127.0.0.1:8787'});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const {handle}=require('../../netlify/functions/lib/store-core.cjs'),{transaction}=require('../../netlify/functions/lib/store-db.cjs');
const call=(p,b,h={})=>handle({path:p,method:b===undefined?'GET':'POST',headers:{'x-store-request':'1',...h},body:b||{}});let cookie;
const t=s=>Math.floor(Date.parse(s)/1000);

test('on, off, custom times and remove; staff must be signed in; bad times are refused',async()=>{
 await transaction(async s=>require('../../tools/store/seed-data.cjs').seed(s));
 await assert.rejects(call('/admin/live/shirts',{action:'on'}),e=>e.status===401||e.status===403);
 cookie=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];const a=b=>call('/admin/live/shirts',b,{cookie});
 let r=(await a({action:'on'})).body.shirts;assert.equal(r.length,1);assert.equal(r[0].to,null);
 await assert.rejects(a({action:'on'}),/already on/);
 r=(await a({action:'off'})).body.shirts;assert.ok(r[0].to>r[0].from,'turning off closes it');await assert.rejects(a({action:'off'}),/not on/);
 r=(await a({action:'add',from:t('2026-12-11T02:14:53Z'),to:t('2026-12-11T05:01:00Z')})).body.shirts;assert.equal(r.length,2);
 await assert.rejects(a({action:'add',from:t('2026-12-11T05:00:00Z'),to:t('2026-12-11T04:00:00Z')}),/after the start/);
 await assert.rejects(a({action:'add',from:t('2026-12-01T00:00:00Z'),to:t('2026-12-08T00:00:00Z')}),/3 days/);
 const live=(await call('/admin/live',undefined,{cookie})).body;assert.equal(live.shirts.length,2,'the Live page and Packing Check read them from GET /admin/live');
 r=(await a({action:'remove',id:live.shirts.find(w=>w.from===t('2026-12-11T02:14:53Z')).id})).body.shirts;assert.equal(r.length,1)});

const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
const grab=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>0,name+' not found');let d=0,j=html.indexOf('{',i);for(let k=j;k<html.length;k++){const c=html[k];if(c==='{')d++;else if(c==='}'){d--;if(!d)return html.slice(i,k+1)}}throw new Error('unbalanced '+name)};
const line=start=>{const i=html.indexOf(start);assert.ok(i>=0,start+' not found');return html.slice(i,html.indexOf('\n',i))};
test('Packing Check: every paid box in a window gets a shirt (two boxes on one email both get one), on top of the live\'s first 15; unpaid and outside orders do not',async()=>{
 const now=t('2026-12-11T20:00:00Z'),ctx=vm.createContext({Intl,Date:class extends Date{constructor(...a){a.length?super(...a):super(now*1000)}static now(){return now*1000}},Math,Number,String,Object,render(){},
  fetch:()=>Promise.resolve({ok:true,json:()=>Promise.resolve({active:null,lives:[{id:'LIVE-20261210-2114',started_at:t('2026-12-11T02:14:53Z'),ended_at:t('2026-12-11T04:59:34Z')}],shirts:[{id:'SW-1',from:t('2026-12-11T02:14:53Z'),to:t('2026-12-11T05:01:00Z')}]})})});
 const o=(id,at,email,extra={})=>({id,created:t(at),paid:t(at),status:'paid',is_test:false,customer:{email,name:id},...extra});
 vm.runInContext([line('var SHIRT='),'var shirtMap={},shirtList=[],all=[];',line('SHIRT.autoFrom='),...['liveName','windowName','shirtLives','fetchShirtLives','buildShirts'].map(grab)].join('\n'),ctx);
 ctx.all=[o('JUDY','2026-12-11T03:12:03Z','judy@x.test'),o('SHELLEY','2026-12-11T03:36:43Z','s@x.test'),o('MELISSA','2026-12-11T03:44:15Z','judy@x.test'),o('KELLY','2026-12-11T03:50:15Z','k@x.test'),
  o('LATE','2026-12-11T05:00:30Z','late@x.test'),o('AFTER','2026-12-11T05:02:00Z','after@x.test'),{...o('UNPAID','2026-12-11T03:00:00Z','u@x.test'),status:'order_received',paid:null}];
 vm.runInContext('all=this.all',ctx);await vm.runInContext('fetchShirtLives()',ctx);await new Promise(r=>setImmediate(r));
 const m=JSON.parse(vm.runInContext('JSON.stringify(shirtMap)',ctx));
 assert.deepEqual(Object.keys(m).sort(),['JUDY','KELLY','LATE','MELISSA','SHELLEY']);assert.equal(m.MELISSA.everyone,true,'Melissa\'s box (same email as Judy) gets one from the window');assert.equal(m.JUDY.everyone,undefined,'Judy keeps her first-15 shirt, no second');
 assert.equal(m.LATE.everyone,true,'an order after the live ended but before 12:01 AM gets one');assert.match(m.MELISSA.live,/^Free shirts Dec 10, 9:14 PM – Dec 11, 12:01 AM$/)});
test('the Live page has the button, the custom times and the list',()=>{const live=fs.readFileSync(__dirname+'/../../store-next/live.html','utf8');
 for(const x of ['id="shirtBtn"','Turn on free shirts now','type="datetime-local" name="from"','type="datetime-local" name="to"','/admin/live/shirts','data-shirt-rm'])assert.ok(live.includes(x),x)});
