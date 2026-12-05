'use strict';
// Replacement boxes tell the customer (Jonah, 5 Dec 2026: "send out email to those that have, as well as making sure they get
// notifications for this too"). A replacement box (a missing, broken or wrong item, or the item we were waiting on) used to go
// out with no word to the customer unless it came from the website chat. Now, once UPS has scanned the box:
//   - the customer gets the store's tracking email ("The missing item from your order is on the way", with the tracking number),
//   - and every phone where they turned on order alerts in the Glow app gets "Your replacement is on its way 📦".
// Only after UPS scans it, so nobody is told a box is coming that is still sitting here. Each box is announced once; an email
// the chat already sent (same email id) is never sent twice. Checked every 10 minutes; UPS is asked at most every 30 minutes
// per box, and for 14 days after the label.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const DAYS=14,RECHECK=1800,MAX_PER_RUN=12;
let trackImpl=(c,n)=>require('./shippo.cjs').track(c,n);

const scanned=t=>!!(t&&(t.first_scan_at||t.state==='in_transit'||t.state==='delivered'));
function reasonOf(r){const n=String(r.note||'')+' '+String(r.auto?.why||'');
 if(/waiting on|was waiting|backorder/i.test(n))return 'waiting';if(/broke|crack|leak|damag|shatter|cap fell|seal/i.test(n))return 'damaged';
 if(/wrong/i.test(n))return 'wrong';if(/missing|didn.?t get|never got|not in (the|my) box/i.test(n))return 'missing';return ''}
// What is in the box, for the email: its items, or the count and name at the start of its note ("1 KLOW 80 mg (missing…)").
function itemsOf(r){if(Array.isArray(r.items)&&r.items.length)return r.items.map(i=>({name:String(i.name||'').slice(0,90),quantity:Number(i.quantity)||1}));
 const m=String(r.note||'').match(/^\s*(\d{1,2})\s*[x×]?\s+([^()]+?)\s*(\(|$)/i)||String(r.note||'').match(/^\s*([^()]+?)\s+x\s*(\d{1,2})\b/i);
 if(!m)return[];return /^\d/.test(m[1])?[{name:m[2].trim().slice(0,90),quantity:+m[1]}]:[{name:m[1].trim().slice(0,90),quantity:+m[2]}]}
const mailId=(o,r)=>'REP-'+String(o.id).replace(/^[A-Z]+-/,'')+'-R'+r.n;
const carrierOf=num=>/^1Z/i.test(num)?'ups':/^9\d{15,}/.test(num)?'usps':'';

async function tick({fetchImpl}={}){
 const t=now();
 const due=await transaction(async s=>{const out=[];
  for(const o of await (s.listLite?s.listLite('orders'):s.list('orders'))){if(o.is_test!==false||o.legacy_import)continue;
   for(const r of o.replacements||[]){if(r.notified||!r.tracking||(r.created||0)<t-DAYS*86400)continue;if(!carrierOf(String(r.tracking)))continue;
    if(!scanned(r.track)&&(r.track_tried_at||0)>t-RECHECK)continue;out.push({id:o.id,n:r.n})}}
  return out.slice(0,MAX_PER_RUN)});
 const done=[];
 for(const d of due){
  let fresh=null;
  const cur=await transaction(async s=>{const o=await s.get('orders',d.id);return(o?.replacements||[]).find(x=>x.n===d.n)});if(!cur)continue;
  if(!scanned(cur.track)){const num=String(cur.tracking).replace(/\s+/g,'');try{fresh=await trackImpl(carrierOf(num),num)}catch(e){fresh={state:'error',details:String(e.message||'').slice(0,120),checked_at:now()}}}
  const res=await transaction(async s=>{const o=await s.get('orders',d.id);const r=(o?.replacements||[]).find(x=>x.n===d.n);if(!o||!r||r.notified)return null;
   if(fresh){r.track_tried_at=now();if(fresh.state!=='error')r.track=fresh}
   if(!scanned(r.track)){await s.put('orders',o.id,o);return null}
   const c=o.customer||{},em=require('./store-email.cjs');let job=null;
   if(c.email){try{job=await em.queueManualTracking(s,{id:mailId(o,r),brand:o.brand||'glow',reason:reasonOf(r),to:{name:c.name,email:c.email,address:c.address,address2:c.address2,city:c.city,state:c.state,zip:c.zip},
     service:r.service||'UPS',tracking:String(r.tracking),carrier:carrierOf(String(r.tracking)),order_id:o.id,items:itemsOf(r)})}catch(e){console.error('Replacement email failed.',{order:o.id,message:String(e.message).slice(0,120)})}}
   r.notified={at:now(),email:job||null};await s.put('orders',o.id,o);
   return{job,customer:o.customer_id||null,brand:o.brand||'glow',order:o.id,n:r.n,name:c.name||''}});
  if(!res)continue;
  if(res.job){try{await require('./store-email.cjs').safeDispatch(res.job)}catch{}}
  let pushed=0;if(res.customer&&res.brand==='glow'){try{const wp=require('./web-push.cjs');const p=await wp.sendTo('cust_push_subs',x=>x.customer_id===res.customer&&x.orders!==false,
    {title:'Your replacement is on its way 📦',body:'UPS has the box for order '+res.order+'. Tap to see tracking in your account.',url:'/store-next/account',tag:res.order+':R'+res.n},fetchImpl);pushed=p.sent}catch{}}
  if(pushed)await transaction(async s=>{const o=await s.get('orders',res.order);const r=(o?.replacements||[]).find(x=>x.n===res.n);if(r?.notified){r.notified.push=pushed;await s.put('orders',o.id,o)}});
  done.push({order:res.order,n:res.n,email:!!res.job,push:pushed})}
 return done}

let timer=null,busy=false;
function start(ms=600000){if(timer)return timer;timer=setInterval(async()=>{if(busy)return;busy=true;try{await tick()}catch(e){console.error('replacement-notify',e.message)}busy=false},ms);if(timer.unref)timer.unref();return timer}
function stop(){if(timer)clearInterval(timer);timer=null}
module.exports={tick,start,stop,reasonOf,itemsOf,_setTrack:f=>{trackImpl=f}};
