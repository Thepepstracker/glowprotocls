'use strict';
// iPhone widget feed (Jonah, 21 Dec 2026: "can you help me make a widget for my phone" → "Glow Lab orders today").
// GET /api/widget/today, no sign-in (a Home Screen widget cannot sign in, and no key may live in its code).
// Because anyone can open it, it carries COUNTS ONLY: orders today, boxes waiting to be packed, and orders per hour today.
// No money, no names, no states, no order ids. Same orders the Order Bell rings for (web-push.cjs counts()).
// Worked out at most once a minute; repeat calls get the saved copy.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const etDay=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
const etHour=t=>Number(new Date(t*1000).toLocaleString('en-US',{timeZone:'America/New_York',hour:'numeric',hourCycle:'h23'}))%24;
const counts=o=>o.is_test===false&&!['canceled','expired'].includes(o.status)&&!(o.proof_required&&!o.submitted_at&&o.status==='order_received');

function summary(orders,t=now()){
 const live=orders.filter(counts),today=etDay(t),hours=Array(24).fill(0);let n=0;
 for(const o of live){if(etDay(o.created||0)!==today)continue;n++;hours[etHour(o.created||0)]++}
 const waiting=live.filter(o=>o.status==='paid'&&!o.box_into);
 return{day:today,orders:n,to_pack:waiting.length,hours,now_hour:etHour(t),checked:t};
}

let cache=null;
async function today(){
 const t=now();if(cache&&t-cache.checked<60)return cache;
 const orders=await transaction(async s=>s.listLite?s.listLite('orders'):s.list('orders'));
 cache=summary(orders,t);return cache;
}

async function route(path,body,h,method){
 if(path!=='/widget/today'||method!=='GET')return null;
 return{status:200,headers:{'Cache-Control':'no-store'},body:await today()};
}

module.exports={route,summary,today,_reset:()=>{cache=null}};
