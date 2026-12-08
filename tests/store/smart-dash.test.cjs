'use strict';
// Smart dashboard (Jonah, 6 Dec 2026): what to order per warehouse, where the month lands, a few notes. Pure functions.
const {test}=require('node:test'),assert=require('node:assert/strict');
const sd=require('../../netlify/functions/lib/smart-dash.cjs');
const DAY=86400,T=Math.floor(Date.UTC(2026,11,10,17,0)/1000); // Thu 10 Dec 2026, noon Eastern
const P=(id,name,stock,extra={})=>({id,name,stock,active:true,brand:'glow',...extra});
const sale=(id,items,daysAgo,total=10000)=>({id,is_test:false,status:'shipped',brand:'glow',created:T-daysAgo*DAY,paid:T-daysAgo*DAY,total,items});

test('lead time is the median days from ordered to delivered, per warehouse',()=>{
 const lt=sd.leadTimes([{supplier:'ERP',ordered_on:'2026-12-01',delivered_on:'2026-12-03'},{supplier:'ERP',ordered_on:'2026-11-20',delivered_on:'2026-11-26'},{supplier:'ERP',ordered_on:'2026-11-28',delivered_on:'2026-12-01'},{supplier:'JKL',ordered_on:'2026-12-01',delivered_on:'2026-12-05'},{supplier:'JKL',ordered_on:'2026-12-02'}]);
 assert.deepEqual(lt,{ERP:{days:3,samples:3},JKL:{days:4,samples:1}})});

test('restock: order amount covers lead time + 14 days minus stock and what is on the way, rounded up to 10',()=>{
 const products=[P(1,'KLOW · 80 mg',2),P(2,'NAD+ · 500 mg',200),P(3,'KPV · 5 mg',-12),P(4,'KPV Nasal Spray · 10 mg',1),P(5,'BAC Water · 3 mL',0),P(6,'Slow · 5 mg',2)];
 const orders=[];for(let d=0;d<30;d++)orders.push(sale('A'+d,[{id:1,quantity:1},{id:2,quantity:1},{id:3,quantity:1},{id:5,quantity:3}],d+0.2));
 orders.push(sale('S1',[{id:6,quantity:1}],20));orders.push(sale('S2',[{id:4,quantity:1}],1));orders.push(sale('S3',[{id:4,quantity:2}],3));
 orders.push({...sale('U1',[{id:1,quantity:50}],1),status:'awaiting_payment'}); // unpaid: not a sale
 const shipments=[{supplier:'ERP',status:'shipped',ordered_on:'2026-12-08',lines:[{product_id:1,qty:10}]},{supplier:'ERP',status:'received',ordered_on:'2026-12-01',delivered_on:'2026-12-04',lines:[{product_id:1,qty:40}]}];
 const sources={products:[{product_id:1,last_supplier:'ERP'},{product_id:3,last_supplier:'JKL'}]};
 const r=sd.restock({products,orders,shipments,sources,t:T});const by=n=>r.items.find(i=>i.name.startsWith(n));
 const k=by('KLOW');assert.equal(k.supplier,'ERP');assert.equal(k.lead_days,3);assert.equal(k.per_day,1);assert.equal(k.incoming,10,'a received box is not "on the way"');
 assert.equal(k.suggest,10,'1 a day × (3 + 14) − (2 + 10) = 5 → 10');assert.equal(k.status,'soon');
 assert.equal(by('NAD+'),undefined,'200 on hand covers it: not listed');
 const kpv=by('KPV · 5');assert.equal(kpv.count_off,true);assert.equal(kpv.store,-12);assert.equal(kpv.suggest,20,'planned from zero, not from −12');assert.equal(kpv.status,'now');
 assert.equal(by('KPV Nasal').supplier,'Make here');assert.equal(by('BAC Water').supplier,'Other');assert.equal(by('BAC Water').suggest,60);
 assert.equal(by('Slow'),undefined,'1 sold in 30 days: nothing to plan');
 assert.deepEqual(Object.keys(r.by_supplier).sort(),['ERP','JKL','Make here','Other']);assert.ok(r.now>=2)});

test('forecast: the rest of the month at each weekday\'s own average, and what is needed a day for the goal',()=>{
 const orders=[];for(let i=1;i<=28;i++){const ts=T-i*DAY,wd=new Date(ts*1000).toLocaleDateString('en-US',{timeZone:'America/New_York',weekday:'short'});orders.push(sale('F'+i,[],i,wd==='Mon'?100000:10000))}
 orders.push(sale('TODAY',[],0.01,5000));
 const f=sd.forecast({orders,goal_cents:5000000,t:T});
 assert.equal(f.best_weekday.day,'Mon');assert.equal(f.best_weekday.cents,100000);
 // Dec 10 (Thu): Dec 1–9 sales + today $50, then 21 more days: 3 Mondays at $1,000 and 18 other days at $100, plus the rest of today ($50).
 const dec=orders.filter(o=>new Date(o.created*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'}).startsWith('2026-12')).reduce((n,o)=>n+o.total,0);
 assert.equal(f.mtd_cents,dec);assert.equal(f.projected_cents,dec+3*100000+18*10000+5000);
 assert.equal(f.need_per_day_cents,Math.round((5000000-dec)/22))});

test('forecast: one huge sale day (Black Friday launch) does not inflate the month — each weekday uses its middle day',()=>{
 const orders=[];for(let i=1;i<=28;i++)orders.push(sale('G'+i,[],i,i===17?1300000:10000)); // one $13,000 day among $100 days
 const f=sd.forecast({orders,t:T});const dec=orders.filter(o=>new Date(o.created*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'}).startsWith('2026-12')).reduce((n,o)=>n+o.total,0);
 assert.equal(f.projected_cents,dec+22*10000,'21 more days + today, all at the usual $100')});

test('notes: plain sentences, at most 4, only what is worth acting on',()=>{
 const r={items:[{name:'KPV · 5 mg',status:'now',count_off:true,store:-12,sold7:0,sold30:24},{name:'KLOW · 80 mg',status:'soon',count_off:false,store:6,sold7:14,sold30:20}],by_supplier:{JKL:[{name:'KPV · 5 mg',qty:20,status:'now'}],ERP:[{name:'KLOW · 80 mg',qty:10,status:'soon'}]},now:1,soon:1};
 const f={month:'2026-12',projected_cents:4000000,goal_cents:7800000,need_per_day_cents:250000,usual_per_day_cents:150000,best_weekday:{day:'Mon',cents:385000}};
 const n=sd.notes({r,f});assert.ok(n.length<=4);
 assert.match(n[0].text,/^1 item will run out before a new order could arrive \(KPV 5 mg\)\. Send the JKL order today\.$/);
 assert.match(n[1].text,/1 item shows below zero in the store \(KPV 5 mg at -12\)\. Count it on the shelf/);
 assert.match(n[2].text,/December lands near \$40,000\. Hitting \$78,000 takes about \$2,500 a day/);
 assert.match(n[3].text,/KLOW · 80 mg is selling 3× faster this week/);
 assert.deepEqual(sd.notes({r:{items:[],by_supplier:{},now:0,soon:0},f:{month:'2026-12',goal_cents:0}}),[],'nothing to say: nothing said')});
