'use strict';
// Diversify: sales by website (22 Dec 2026).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const D=require('../../netlify/functions/lib/diversify.cjs');
const T=Math.floor(Date.parse('2026-12-22T20:00:00Z')/1000),o=(id,brand,at,total,x={})=>({id,brand,created:at,total,status:'paid',is_test:false,customer:{name:id},...x});
const SUP=[{id:'beijing',name:'Beijing Peptides',url:'https://beijingpeptides.com',supply:true},{id:'b2b',name:'B2B Peptides',url:'https://b2b.test',supply:true}];
test('each website gets its own total, the parts add up to the whole, and only real paid sales count',()=>{
 const orders=[o('GLP-1',undefined,T-60,10000,{verified_payment_cents:9000}),o('GLP-2','glow',T-3600,5000,{status:'shipped'}),o('ZDR-1','zader',T-120,2500),
  o('GLP-3','glow',T-60,99999,{status:'awaiting_payment'}),o('GLP-4','glow',T-60,99999,{is_test:true}),o('GLP-5','glow',T-60,99999,{comped:true}),o('GLP-6','glow',T-60,99999,{legacy_import:true}),
  o('GLP-7','glow',T-86400-60,4000),o('GLP-8','glow',T-86400+600,7000)];
 const v=D.build({orders,supply:[{id:'BJP-1',site:'beijing',at:T-30,cents:43125,name:'B'}],supplySites:SUP,t:T}),day=v.periods.find(p=>p.id==='today'),by=Object.fromEntries(day.sites.map(s=>[s.id,s]));
 assert.deepEqual([by.glow.cents,by.zader.cents,by.beijing.cents,by.b2b.cents],[14000,2500,43125,0]);assert.equal(day.total_cents,59625);assert.equal(day.orders,4);assert.equal(day.sites[0].id,'beijing','biggest first');
 assert.equal(day.before_cents,4000,'yesterday only up to this time');assert.equal(v.periods.find(p=>p.id==='yesterday').total_cents,11000);
 for(const p of v.periods)assert.equal(p.sites.reduce((n,s)=>n+s.cents,0),p.total_cents,p.id);assert.deepEqual(by.glow.latest.map(x=>x.id),['GLP-1','GLP-2']);assert.ok(!JSON.stringify(v).match(/email|address|phone/))});
test('months: last month and this point last month, also across New Year',()=>{
 const t=Math.floor(Date.parse('2027-01-10T17:00:00Z')/1000),at=s=>Math.floor(Date.parse(s)/1000),v=D.build({orders:[o('A','glow',at('2026-12-05T17:00:00Z'),100),o('B','glow',at('2026-12-20T17:00:00Z'),1000),o('C','glow',at('2027-01-02T17:00:00Z'),10)],t});
 const m=v.periods.find(p=>p.id==='month');assert.equal(m.total_cents,10);assert.equal(m.before_cents,100);assert.equal(v.periods.find(p=>p.id==='last').total_cents,1100)});
test('Management has the button and the page; the route needs a sign-in and is Glow only',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8'),core=fs.readFileSync(path.join(__dirname,'../../netlify/functions/lib/store-core.cjs'),'utf8');
 assert.match(app,/view=diversify">Diversify</);assert.match(app,/view'\)==='diversify'&&BR\(\)\.id==='glow'/);assert.match(core,/'\/admin\/diversify'&&method==='GET'\)\{await transaction\(s=>session\(s,h\)\);if\(brands\.fromHeaders\(h\)\.id!=='glow'\)fail/)});
