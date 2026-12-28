'use strict';
// Smart dashboard (Jonah, 6 Dec 2026: "numbers that mean something, actively adjusting in a smarter way, predicting things,
// suggesting things, making the ordering easier for us since we really have a catch with our inventory … as smart as we can
// make it without it being overbearing. Simplistic dashboards").
//
// GET /admin/smart → one read for Management → Today:
//   restock   what to order now and soon, per warehouse (ERP / JKL), with how many to order. From each item's recent sales
//             speed (last 7 / 14 / 30 days, the newest weighted most), the store count (already net of boxes waiting to go
//             out, so a negative count = customers waiting on it), what is already on the way, and how long each warehouse
//             really takes (ordered → delivered, from the incoming list).
//   forecast  where the month lands: what is in, plus the rest of the month at each weekday's own 4-week average
//             (lives make some days much bigger than others, so a flat daily average is off).
//   notes     at most 4 plain sentences worth acting on. Nothing is said when nothing needs saying.
// Read only: it changes nothing.
const {transaction}=require('./store-db.cjs');
const DAY=86400;
const now=()=>Math.floor(Date.now()/1000);
const etDay=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
const etWeekday=t=>new Date(t*1000).toLocaleDateString('en-US',{timeZone:'America/New_York',weekday:'short'});
const dayNum=d=>Math.round(Date.parse(d+'T12:00:00Z')/864e5);
const COVER_DAYS=14,DEFAULT_LEAD=5,ROUND=10;
const poolKey=p=>p.stock_pool||('p'+p.id);
const lineDraws=l=>Array.isArray(l&&l.draws)&&l.draws.length?l.draws:[{id:l.id,qty:Math.max(1,Number.isSafeInteger(l&&l.units)?l.units:1)}];
const sale=o=>o&&o.is_test===false&&!o.legacy_import&&['paid','shipped'].includes(o.status)&&(o.brand||'glow')==='glow';
const val=o=>Number.isFinite(o.verified_payment_cents)?o.verified_payment_cents:(o.total||0);
const median=a=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2};

// Where an item comes from: the warehouse it was last checked in from (ERP / JKL), nasal sprays are made here from vials,
// and the rest (BAC water, serums, merch) is bought elsewhere.
function whereFrom(name,sup){if(/nasal spray|\bnasal\b/i.test(name))return 'Make here';if(sup==='ERP'||sup==='JKL')return sup;
 if(/bac water|serum|protocol 0|glow eyes|cu-hair|rose recovery|mist|tee\b|tote|magnet|pouch|thermal|hoodie|shirt/i.test(name))return 'Other';return 'ERP or JKL'}
// How long each warehouse takes, ordered → delivered, from the incoming list (days, median, at least 1).
function leadTimes(shipments){const by={};for(const x of shipments||[]){if(!x.ordered_on||!x.delivered_on)continue;const d=dayNum(x.delivered_on)-dayNum(x.ordered_on);if(d<0||d>60)continue;(by[x.supplier||'Other']=by[x.supplier||'Other']||[]).push(d)}
 const out={};for(const [k,v] of Object.entries(by))out[k]={days:Math.max(1,Math.round(median(v))),samples:v.length};return out}

function restock({products,orders,shipments,sources,t=now()}){
 const byId=new Map(products.map(p=>[p.id,p])),pools=new Map();
 for(const p of products){if((p.brand||'glow')!=='glow'||p.made_to_order)continue;const k=poolKey(p);let x=pools.get(k);
  if(!x){x={key:k,name:p.name,product_id:p.id,store:Number(p.stock)||0,active:false,named:false,s7:0,s14:0,s30:0,incoming:0,eta:'',supplier:''};pools.set(k,x)}
  if(p.active)x.active=true;if(!(Number(p.units)>1)&&!(p.components||[]).length&&!x.named){x.name=p.name;x.product_id=p.id;x.store=Number(p.stock)||0;x.named=true}}
 for(const o of orders){if(!sale(o))continue;const age=t-(o.paid||o.created||0);if(age>30*DAY)continue;
  for(const l of o.items||[])for(const d of lineDraws(l)){const p=byId.get(d.id);if(!p)continue;const x=pools.get(poolKey(p));if(!x)continue;const q=(l.quantity||0)*(d.qty||1);x.s30+=q;if(age<=14*DAY)x.s14+=q;if(age<=7*DAY)x.s7+=q}}
 for(const sh of shipments||[]){if(['received'].includes(sh.status))continue;for(const l of sh.lines||[]){const p=l.product_id!=null&&byId.get(l.product_id);if(!p)continue;const x=pools.get(poolKey(p));if(!x)continue;
  x.incoming+=Number(l.qty)||0;const e=sh.eta||(sh.status==='delivered'?etDay(t):'');if(e&&(!x.eta||e<x.eta))x.eta=e;if(!x.supplier)x.supplier=sh.supplier||''}}
 const src=new Map(((sources&&sources.products)||[]).map(r=>[r.product_id,r.last_supplier]));
 const lead=leadTimes(shipments);
 const items=[];
 for(const x of pools.values()){if(!x.active)continue;
  const per=0.5*(x.s7/7)+0.3*(x.s14/14)+0.2*(x.s30/30);
  if(per<0.1&&x.store>=0)continue; // fewer than ~3 a month and nobody waiting: nothing to plan
  const supplier=whereFrom(x.name,src.get(x.product_id)||x.supplier||'');const L=(lead[supplier]||{}).days||DEFAULT_LEAD;
  // A store count below zero is not real stock (the shelf can't hold less than nothing): the count is off. Plan from zero and
  // say so, so the order amount is not inflated by a wrong count (Jonah, 6 Dec 2026: "we really have a catch with our inventory").
  const off=x.store<0,base=Math.max(0,x.store),have=base+x.incoming,left=per>0?base/per:null,leftAll=per>0?have/per:null;
  const need=Math.ceil(per*(L+COVER_DAYS)-have),suggest=need>0?Math.ceil(need/ROUND)*ROUND:0;
  const status=(leftAll!=null&&leftAll<L+3)?'now':(leftAll!=null&&leftAll<L+10)?'soon':'ok';
  if(status==='ok'&&suggest===0)continue;
  items.push({key:x.key,product_id:x.product_id,name:x.name,supplier,lead_days:L,store:x.store,count_off:off,incoming:x.incoming,eta:x.eta||null,
   sold7:x.s7,sold30:x.s30,per_day:Math.round(per*10)/10,days_left:left==null?null:Math.max(0,Math.round(left)),runs_out:left==null?null:etDay(t+Math.max(0,left)*DAY),suggest,status})}
 const rank={now:0,soon:1,ok:2};items.sort((a,b)=>rank[a.status]-rank[b.status]||(a.days_left??999)-(b.days_left??999)||b.per_day-a.per_day);
 const by_supplier={};for(const i of items)if(i.status!=='ok'&&i.suggest>0)(by_supplier[i.supplier]=by_supplier[i.supplier]||[]).push({name:i.name,qty:i.suggest,status:i.status});
 return{items,by_supplier,lead_days:lead,cover_days:COVER_DAYS,now:items.filter(i=>i.status==='now').length,soon:items.filter(i=>i.status==='soon').length}}

// The month at each weekday's own pace (last 4 weeks), plus what is already in.
function forecast({orders,goal_cents=0,t=now()}){
 const today=etDay(t),month=today.slice(0,7),y=+month.slice(0,4),m=+month.slice(5),dim=new Date(Date.UTC(y,m,0)).getUTCDate(),dayN=+today.slice(8);
 const paid=orders.filter(sale);let mtd=0,todaySum=0;const byDay=new Map();
 for(const o of paid){const d=etDay(o.created||0);if(d.slice(0,7)===month)mtd+=val(o);if(d===today)todaySum+=val(o);byDay.set(d,(byDay.get(d)||0)+val(o))}
 // Each weekday's usual day over the 4 finished weeks before today: the middle of its 4 days (median), so one huge sale day
 // (Black Friday launch Monday, $13k) or one dead day doesn't swing the whole month (Jonah, 8 Dec 2026: "is the on track
 // for correct?" — the plain average said $49k for December while December was running at about $36k).
 const wk={};for(let i=1;i<=28;i++){const ts=t-i*DAY,d=etDay(ts),w=etWeekday(ts);(wk[w]=wk[w]||[]).push(byDay.get(d)||0)}
 const avg=w=>{const a=[...(wk[w]||[])].sort((x,y)=>x-y),n=a.length;return n?(n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2):0};
 let rest=Math.max(0,avg(etWeekday(t))-todaySum);for(let i=1;i<=dim-dayN;i++)rest+=avg(etWeekday(t+i*DAY));
 const projected=Math.round(mtd+rest),left=dim-dayN+1;
 const lastMonth=(()=>{const pm=m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');let n=0;for(const o of paid){const d=etDay(o.created||0);if(d.slice(0,7)===pm&&+d.slice(8)<=dayN)n+=val(o)}return n})();
 const best=Object.entries(wk).map(([w])=>[w,avg(w)]).sort((a,b)=>b[1]-a[1])[0]||null;
 return{month,mtd_cents:mtd,projected_cents:projected,goal_cents,need_per_day_cents:goal_cents>mtd?Math.round((goal_cents-mtd)/left):0,usual_per_day_cents:Math.round((rest+todaySum)/left),
  same_point_last_month_cents:lastMonth,best_weekday:best&&best[1]>0?{day:best[0],cents:Math.round(best[1])}:null}}

const money=c=>'$'+Math.round((c||0)/100).toLocaleString('en-US');
function notes({r,f,products,orders,t=now()}){const out=[];
 if(r.now){const names=[...new Set(r.items.filter(i=>i.status==='now').map(i=>i.name.replace(/ · /,' ').replace(/ · .*/,'')))].slice(0,3);const sups=Object.keys(r.by_supplier).filter(k=>r.by_supplier[k].some(x=>x.status==='now'));
  const wh=sups.filter(x=>x==='ERP'||x==='JKL');
  out.push({kind:'restock',tone:'warn',text:r.now+' item'+(r.now===1?'':'s')+' will run out before a new order could arrive ('+names.join(', ')+(r.now>3?'…':'')+'). '+(wh.length?'Send the '+wh.join(' and ')+' order today.':'Order them today.')})}
 const off=r.items.filter(i=>i.count_off).sort((a,b)=>a.store-b.store);
 if(off.length)out.push({kind:'count',tone:'warn',text:off.length+' item'+(off.length===1?' shows':'s show')+' below zero in the store ('+off.slice(0,3).map(i=>i.name.replace(/ · /,' ').replace(/ · .*/,'')+' at '+i.store).join(', ')+(off.length>3?'…':'')+'). Count '+(off.length===1?'it':'them')+' on the shelf in Receiving so the order amounts are right.'})
 if(f.goal_cents&&f.projected_cents<f.goal_cents)out.push({kind:'goal',tone:'warn',text:'At the usual pace '+new Date(Date.UTC(+f.month.slice(0,4),+f.month.slice(5)-1,15)).toLocaleDateString('en-US',{month:'long',timeZone:'UTC'})+' lands near '+money(f.projected_cents)+'. Hitting '+money(f.goal_cents)+' takes about '+money(f.need_per_day_cents)+' a day from here (usual is '+money(f.usual_per_day_cents)+').'});
 else if(f.goal_cents&&f.projected_cents>=f.goal_cents)out.push({kind:'goal',tone:'good',text:'On the usual pace the month lands near '+money(f.projected_cents)+', past the '+money(f.goal_cents)+' goal.'});
 // Fastest riser: sold this week well above its 30-day speed.
 const up=r.items.concat([]).filter(i=>i.sold7>=4&&i.sold30>0&&i.sold7/7>1.8*(i.sold30/30)).sort((a,b)=>b.sold7-a.sold7)[0];
 if(up)out.push({kind:'trend',tone:'info',text:up.name+' is selling '+(Math.round((up.sold7/7)/(up.sold30/30)*10)/10)+'× faster this week than its monthly average. Its order amount already counts that.'});
 if(f.best_weekday)out.push({kind:'pattern',tone:'info',text:({Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'}[f.best_weekday.day]||f.best_weekday.day)+' is the biggest day lately (about '+money(f.best_weekday.cents)+'). A live or a deal that day goes furthest.'});
 return out.slice(0,4)}

async function smart({t=now()}={}){return transaction(async s=>{
 const [products,orders,inc,goals]=await Promise.all([s.list('products'),s.listLite?s.listLite('orders'):s.list('orders'),s.get('integrations','incoming'),s.get('integrations','goals')]);
 let sources=null;try{sources=await require('./inventory.cjs').sourcesOf(s)}catch{}
 const r=restock({products,orders,shipments:(inc&&inc.shipments)||[],sources,t});
 const f=forecast({orders:orders.concat(await require('./supply-sites.cjs').salesRows(s)),goal_cents:Number(goals?.months?.[etDay(t).slice(0,7)])||0,t});
 return{at:t,restock:r,forecast:f,notes:notes({r,f,products,orders,t})}})}

module.exports={smart,restock,forecast,notes,leadTimes};
