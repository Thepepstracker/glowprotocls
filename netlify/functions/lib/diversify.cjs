'use strict';
// "Diversify" (Jonah, 22 Dec 2026: "a place to hit diversify and see the different sales so like glow lab, and the other
// different websites"). GET /admin/diversify: what each website sold, for five periods, with its latest sales.
// Same rules as Management → Today: a sale is a paid, live, not-free order. Store orders count on the day they were placed,
// supplier-site orders on the day the Bitcoin payment settled. Read only.
const {transaction}=require('./store-db.cjs'),brands=require('./brands.cjs');
const DAY=86400,now=()=>Math.floor(Date.now()/1000);
const etDay=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
const sale=o=>o.is_test===false&&!o.legacy_import&&!o.comped&&['paid','shipped'].includes(o.status);
const shift=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const lastMonth=m=>{const y=+m.slice(0,4),n=+m.slice(5);return n===1?(y-1)+'-12':y+'-'+String(n-1).padStart(2,'0')};

function build({orders,supply=[],supplySites=[],t=now()}){
 const today=etDay(t),month=today.slice(0,7),prev=lastMonth(month),dd=today.slice(8),cut=t-DAY;
 const rows=orders.filter(sale).map(o=>({id:o.id,site:brands.orderBrand(o).id,at:o.created||0,cents:o.verified_payment_cents??o.total??0,name:o.customer&&o.customer.name||''}))
  .concat(supply.map(o=>({id:o.id,site:o.site,at:o.at,cents:o.cents,name:o.name||''}))).map(r=>({...r,day:etDay(r.at)})).sort((a,b)=>b.at-a.at);
 const sites=[...['glow','zader'].map(id=>({id,name:brands.get(id).name,url:'https://'+brands.get(id).hosts[0]})),...supplySites];
 if(rows.some(r=>r.site==='peppuppy'))sites.push({id:'peppuppy',name:'Pep Puppy',url:'https://peppuppy.com'});
 // [id, label, which sales, what it is compared with, how that reads]
 const P=[['today','Today',r=>r.day===today,r=>r.day===shift(today,-1)&&r.at<=cut,'yesterday by now'],
  ['yesterday','Yesterday',r=>r.day===shift(today,-1),r=>r.day===shift(today,-2),'the day before'],
  ['week','7 days',r=>r.day>shift(today,-7),r=>r.day<=shift(today,-7)&&r.day>shift(today,-14),'the 7 days before'],
  ['month','This month',r=>r.day.slice(0,7)===month,r=>r.day.slice(0,7)===prev&&r.day.slice(8)<=dd,'this point last month'],
  ['last','Last month',r=>r.day.slice(0,7)===prev,null,'']];
 const sum=l=>l.reduce((n,r)=>n+r.cents,0);
 return{at:t,periods:P.map(([id,label,f,g,vs])=>{const mine=rows.filter(f);return{id,label,total_cents:sum(mine),orders:mine.length,before_cents:g?sum(rows.filter(g)):null,vs,
  sites:sites.map(s=>{const l=mine.filter(r=>r.site===s.id);return{...s,cents:sum(l),orders:l.length,latest:l.slice(0,8).map(({id,name,at,cents})=>({id,name,at,cents}))}}).sort((a,b)=>b.cents-a.cents)}})}}

async function view(){const S=require('./supply-sites.cjs');return transaction(async s=>build({orders:await(s.listLite?s.listLite('orders'):s.list('orders')),
 supply:(await s.list('supply_orders')).filter(o=>['paid','placed','shipped'].includes(o.status)&&o.paid).map(o=>({id:o.id,site:o.site,at:o.paid,cents:o.total_cents,name:o.name})),
 supplySites:['beijing','shanghai','b2b'].map(id=>S.SITES[id]).filter(Boolean).map(x=>({id:x.id,name:x.name,url:'https://'+x.hosts[0],supply:true}))}))}
module.exports={build,view};
