'use strict';
// Free shirts every live (Jonah, 3 Dec 2026: "make sure the shirts are applied every time during live"). Packing Check reads
// the Live log: every live from the Wed 2 Dec one on gets its first 15 paid orders tagged, a live still running counts up to
// now, logs under 15 minutes are skipped, and the four hand-typed November lives stay exactly as they were.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
const grab=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>0,name+' not found');
 let d=0,j=html.indexOf('{',i);for(let k=j;k<html.length;k++){const c=html[k];if(c==='{')d++;else if(c==='}'){d--;if(!d)return html.slice(i,k+1)}}throw new Error('unbalanced '+name)};
const line=start=>{const i=html.indexOf(start);assert.ok(i>=0,start+' not found');return html.slice(i,html.indexOf('\n',i))};
const t=s=>Math.floor(Date.parse(s)/1000);
const load=(liveData,now)=>{const ctx=vm.createContext({Intl,Date:class extends Date{constructor(...a){a.length?super(...a):super(now*1000)}static now(){return now*1000}},Math,Number,String,Object,
  fetch:()=>Promise.resolve({ok:true,json:()=>Promise.resolve(liveData)}),render(){}});
 vm.runInContext([line('var SHIRT='),'var shirtMap={},shirtList=[],all=[];',line('SHIRT.autoFrom='),...['liveName','shirtLives','fetchShirtLives','buildShirts'].map(grab)].join('\n'),ctx);return ctx};
const paid=(id,at,email)=>({id,created:t(at),paid:t(at),status:'paid',is_test:false,customer:{email,name:id}});

test('every logged live from 2 Dec gets the first 15 paid orders; short logs and 28/30 Nov are skipped',async()=>{
 const lives=[{id:'LIVE-20261202-2117',started_at:t('2026-12-03T02:17:04Z'),ended_at:t('2026-12-03T05:13:24Z')},
  {id:'LIVE-20261130-2314',started_at:t('2026-12-01T04:14:14Z'),ended_at:t('2026-12-01T04:21:46Z')},
  {id:'LIVE-20261128-2241',started_at:t('2026-11-29T03:41:07Z'),ended_at:t('2026-11-29T03:46:56Z')},
  {id:'LIVE-20261205-2000',started_at:t('2026-12-06T01:00:00Z'),ended_at:t('2026-12-06T01:05:00Z')}];
 const c=load({lives,active:null},t('2026-12-03T20:00:00Z'));await vm.runInContext('fetchShirtLives()',c);await new Promise(r=>setImmediate(r));
 assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(SHIRT.auto.map(function(L){return L.id}))',c)),['LIVE-20261202-2117']);
 const names=JSON.parse(vm.runInContext('JSON.stringify(shirtLives().map(function(L){return L.name}))',c));
 assert.equal(names.length,5,'the 4 hand-typed lives stay');assert.equal(names[4],'Wednesday night live · Dec 2, 9:17 PM');
 const orders=[];for(let k=0;k<20;k++)orders.push(paid('D'+k,new Date(t('2026-12-03T02:20:00Z')*1000+k*60000).toISOString(),'p'+k+'@x.test'));
 orders.push(paid('BEFORE','2026-12-03T02:00:00Z','b@x.test'),paid('AFTER','2026-12-03T05:30:00Z','a@x.test'),{...paid('UNPAID','2026-12-03T02:18:00Z','u@x.test'),paid:null,status:'awaiting_payment'});
 orders.splice(1,0,paid('D0-again','2026-12-03T02:20:30Z','p0@x.test'));
 c.all=orders;vm.runInContext('buildShirts()',c);const map=JSON.parse(vm.runInContext('JSON.stringify(shirtMap)',c));
 const got=Object.keys(map).filter(id=>map[id].live===names[4]).sort((a,b)=>map[a].rank-map[b].rank);
 assert.equal(got.length,15);assert.equal(got[0],'D0');assert.equal(got[14],'D14');
 for(const x of ['BEFORE','AFTER','UNPAID','D0-again','D15'])assert.equal(map[x],undefined,x)});

test('a live that is still running tags orders as they come in',async()=>{
 const start=t('2026-12-04T01:30:00Z'),now=t('2026-12-04T02:00:00Z');
 const c=load({lives:[],active:{id:'LIVE-20261203-2030',started_at:start,ended_at:null}},now);await vm.runInContext('fetchShirtLives()',c);await new Promise(r=>setImmediate(r));
 const L=JSON.parse(vm.runInContext('JSON.stringify(SHIRT.auto)',c));assert.equal(L.length,1);assert.ok(L[0].to>now&&L[0].to<=now+60);
 c.all=[paid('LIVE1','2026-12-04T01:45:00Z','l@x.test')];vm.runInContext('buildShirts()',c);
 assert.equal(JSON.parse(vm.runInContext('JSON.stringify(shirtMap)',c)).LIVE1.rank,1)});

test('the Live log failing leaves the hand-typed lives working',async()=>{
 const c=load(null,t('2026-12-03T20:00:00Z'));c.fetch=()=>Promise.resolve({ok:false});await vm.runInContext('fetchShirtLives()',c);
 c.all=[paid('N23','2026-11-23T06:00:00Z','n@x.test')];vm.runInContext('buildShirts()',c);
 assert.equal(JSON.parse(vm.runInContext('JSON.stringify(shirtMap)',c)).N23.live,'Monday midnight live')});
