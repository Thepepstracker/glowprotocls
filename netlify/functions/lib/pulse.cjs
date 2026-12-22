'use strict';
// Live numbers for the Glow Admin app (Jonah, 6 Dec 2026: "live widgets + badges"). One small call the app makes every
// 20 seconds while it is open: today's sales against the same time yesterday, boxes to pack, boxes not out the door,
// unpaid orders, questions waiting on Packing, and the live show if one is on. Same counting rules as Today.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const etDay=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
function pulse({orders,manuals=[],questions=[],live=null,supply=[],t=now()}){
 const wp=require('./web-push.cjs'),pd=require('./packing-day.cjs');
 const counted=orders.filter(wp.counts),today=etDay(t),yday=etDay(t-86400);
 // Yesterday up to this same minute: a fair "ahead / behind".
 const ydayCut=t-86400; // the same minute yesterday
 // Sales = paid orders placed today, the same rule as Packing's "Today" and the admin Today card (7 Dec 2026: three
 // screens showed three different "today" numbers). Unpaid orders are not sales yet; free (comped) orders never are.
 const sale=o=>['paid','shipped'].includes(o.status)&&!o.comped&&!o.legacy_import;
 const todays=counted.filter(o=>sale(o)&&etDay(o.created||0)===today),ydays=counted.filter(o=>sale(o)&&etDay(o.created||0)===yday&&(o.created||0)<=ydayCut);
 // Beijing, Shanghai and B2B sales count in Glow's money too (22 Dec 2026).
 const supT=supply.filter(o=>etDay(o.created)===today),supY=supply.filter(o=>etDay(o.created)===yday&&o.created<=ydayCut);
 const sum=l=>l.reduce((n,o)=>n+(o.verified_payment_cents??o.total??0),0);
 const paidToday=todays;
 const unpaid=orders.filter(o=>o.is_test===false&&['awaiting_payment','payment_review','order_received'].includes(o.status)&&!(o.proof_required&&!o.submitted_at&&o.status==='order_received')).length;
 const packList=pd.toPack(orders,manuals,t),toPack=packList.length,toLabel=packList.filter(b=>b.kind==='order'&&!b.label).length;
 const notOut=pd.notOut(pd.boxes(orders,manuals),t).length;
 return{at:t,sales_cents:sum(todays)+sum(supT),orders:todays.length+supT.length,paid_cents:sum(paidToday)+sum(supT),yday_cents:sum(ydays)+sum(supY),yday_orders:ydays.length+supY.length,supply_cents:sum(supT),to_pack:toPack,to_label:toLabel,not_out:notOut,unpaid,questions:questions.filter(q=>q.status==='open').length,
  live:live?{on:true,sales_cents:live.sales_cents,orders:live.orders,minutes:live.minutes}:null,badge:toPack}}
// The Zader dashboard gets Zader's numbers only (10 Dec 2026). Glow's view is unchanged: it counts every box, as Packing does.
async function route(brand){return transaction(async s=>{let orders=await (s.listLite?s.listLite('orders'):s.list('orders')),manuals=await s.list('manual_shipments'),questions=await s.list('packing_questions');
 if(brand&&brand!=='glow'){const sc=require('./brand-scope.cjs');orders=orders.filter(o=>sc.of(o)===brand);const ids=new Set(orders.map(o=>o.id));manuals=manuals.filter(m=>ids.has(m.order_id)||sc.of(m)===brand&&!m.order_id);questions=questions.filter(q=>ids.has(q.order_id)||sc.ownsId(q.order_id||q.id,brand));return pulse({orders,manuals,questions,live:null})}
 let live=null;try{const a=await s.get('live_sessions','active'),L=a&&a.live?await s.get('live_sessions',a.live):null;if(L&&!L.ended_at&&now()-L.started_at<8*3600)live=require('./live.cjs').summary(orders,L)}catch{}
 return pulse({orders,manuals,questions,live,supply:await require('./supply-sites.cjs').salesRows(s)})})}
module.exports={pulse,route};
