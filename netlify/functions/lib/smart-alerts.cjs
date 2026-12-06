'use strict';
// Smart alerts (Jonah, 6 Dec 2026: "the best features, modern features … smart alerts"). Runs in the Autopilot pass.
//  • STOCK (Glow Admin): a product that just became "order now" on the smart dashboard (runs out before a new order could
//    arrive). Once per product per day, between 8 AM and 9 PM Eastern, grouped into one alert.
//  • LIVE (Glow Admin): while a live is on, each sales milestone ($1k, $2.5k, $5k, $7.5k, $10k, then every $5k) once.
//  (Back in stock for customers already exists: "Notify me when it's back", email + app alert, shop-extras.cjs.)
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const money=c=>'$'+Math.round((c||0)/100).toLocaleString('en-US');
function et(t=now()){const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000)).forEach(x=>p[x.type]=x.value);return{date:p.year+'-'+p.month+'-'+p.day,min:Number(p.hour)*60+Number(p.minute)}}
const MILES=[100000,250000,500000,750000,1000000];
const milestone=c=>{let m=0;for(const x of MILES)if(c>=x)m=x;if(c>=1500000)m=Math.floor(c/500000)*500000;return m};
const STOCK_EVERY=1800;

async function state(){return await transaction(s=>s.get('integrations','smart_alerts'))||{id:'smart_alerts',stock:{},live:{},stock_at:0}}
async function save(x){await transaction(s=>s.put('integrations','smart_alerts',x))}

// Products that need ordering now: new to the list today → one grouped alert.
async function stockCheck({t=now(),push=require('./web-push.cjs'),smart=()=>require('./smart-dash.cjs').smart({t})}={}){
 const x=await state(),d=et(t);if(d.min<8*60||d.min>=21*60||(x.stock_at||0)>t-STOCK_EVERY)return{status:'waiting'};
 x.stock_at=t;const r=(await smart()).restock||{},now_items=(r.items||[]).filter(i=>i.status==='now');
 const fresh=now_items.filter(i=>x.stock[i.name]!==d.date);for(const i of now_items)x.stock[i.name]=d.date;
 for(const k of Object.keys(x.stock))if(x.stock[k]!==d.date&&!now_items.some(i=>i.name===k))delete x.stock[k];
 await save(x);if(!fresh.length)return{status:'ok',sent:0};
 const line=i=>i.name+(i.store!=null?' ('+Math.max(0,i.store)+' left'+(i.suggest?', order '+i.suggest:'')+')':'');
 await push.sendAll({kind:'stock',title:'📦 Order now: '+fresh.length+' running out',body:fresh.slice(0,4).map(line).join(' · ').slice(0,190),url:'/store-next/admin#smart',tag:'stock-'+d.date});
 return{status:'sent',sent:fresh.length}}

// Live milestones.
async function liveCheck({t=now(),push=require('./web-push.cjs')}={}){
 const live=require('./live.cjs');const got=await transaction(async s=>{const a=await s.get('live_sessions','active');const L=a&&a.live?await s.get('live_sessions',a.live):null;if(!L||L.ended_at||t-L.started_at>8*3600)return null;
  return{L,orders:await (s.listLite?s.listLite('orders'):s.list('orders'))}});if(!got)return{status:'no_live'};
 const sum=live.summary(got.orders,got.L),m=milestone(sum.sales_cents),x=await state(),had=x.live[got.L.id]||0;
 if(m<=had||!m){return{status:'ok'}}
 x.live={[got.L.id]:m};await save(x);
 await push.sendAll({kind:'live',title:'🔥 Live just passed '+money(m),body:sum.orders+' orders · '+sum.buyers+' buyers · '+sum.minutes+' min in · '+money(sum.per_minute_cents*60)+'/hour',url:'/store-next/live.html',tag:'live-'+got.L.id});
 return{status:'sent',milestone:m}}

async function tick(opts={}){const out={};for(const [k,f] of [['stock',stockCheck],['live',liveCheck]]){try{out[k]=await f(opts)}catch(e){out[k]={status:'error',message:String(e.message).slice(0,120)}}}return out}

module.exports={tick,stockCheck,liveCheck,milestone};
