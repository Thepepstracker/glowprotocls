'use strict';
// Drop-off check (Jonah, 17 Dec 2026: "create in the packing area a bot that checks the orders and see if any of the
// unchecked off boxes have been dropped off or not").
// Every few minutes (with the UPS delivery updates task) it looks at every labelled box that was never checked off at the
// door and asks UPS about it:
//   • UPS has it (any scan): the box went out, so the bot checks it off itself ("✓ UPS scan") and it leaves the list.
//   • UPS has only the label: it was NOT dropped off. Shown on Packing Check as "not dropped off yet", oldest first.
//   • Some items are still on order: it is waiting on stock, shown apart so it doesn't read as a lost box.
//   • Label made today: it goes with today's drop-off, so it isn't flagged yet.
// Store orders were already followed with UPS. Boxes sent by hand (SHIP-…) and replacement boxes (…-R1) were never asked
// about after their label was made, so a box UPS had in transit could sit on the "not out" list forever (Kathryn W.,
// 1Z3G52C30311958631, 17 Dec 2026). The bot asks UPS about those too.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const MOVING=['in_transit','out_for_delivery','delivered','exception'];
const etDate=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
const etHour=()=>Number(new Date().toLocaleString('en-US',{timeZone:'America/New_York',hour:'numeric',hour12:false}))%24;
// Ask again in 10 minutes while drop-offs and pickups happen (noon to 9 PM ET), every 30 minutes otherwise.
const nextAsk=()=>now()+(etHour()>=12&&etHour()<21?10:30)*60;
let trackImpl=null;const track=(n,c)=>trackImpl?trackImpl(n,c):require('./order-tracking.cjs').trackPackage(n,c);

// A fresh UPS answer folded into a box's own track record (the same shape Packing Check already reads).
function fold(prev,d,t=now()){const moving=MOVING.includes(d.state),rec={...(prev||{}),...d,checked_at:t,error:''};
 if(moving&&!rec.first_scan_at)rec.first_scan_at=t;rec.next_check=moving?null:nextAsk();return rec}

// Boxes sent by hand and replacement boxes that are unchecked, unscanned and due to be asked about.
function dueOthers(orders,manuals,t=now(),force=false){const PD=require('./packing-day.cjs'),out=[];
 for(const b of PD.notOut(PD.boxes(orders,manuals),t)){if(b.kind==='order')continue;
  const rec=b.kind==='manual'?b.manual.track:(b.order.replacements||[]).find(r=>r.n===b.n)?.track;
  if(force||!rec||!rec.next_check||rec.next_check<=t)out.push({kind:b.kind,id:b.id,order:b.order?.id,n:b.n,tracking:b.tracking,carrier:(b.kind==='manual'?b.manual.carrier:b.order.shipment?.carrier)||(/^1Z/.test(b.tracking)?'ups':'usps')})}
 return out}

async function ask(list){const res=[];for(let i=0;i<list.length;i+=6){const part=await Promise.all(list.slice(i,i+6).map(async x=>{try{return{...x,d:await track(x.tracking,x.carrier)}}catch(e){return{...x,error:String(e&&e.message||e).slice(0,120)}}}));res.push(...part)}return res}

async function save(answers){const t=now();if(!answers.length)return;
 await transaction(async s=>{for(const a of answers){
  if(a.kind==='manual'){const m=await s.get('manual_shipments',a.id);if(!m)continue;m.track=a.d?fold(m.track,a.d,t):{...(m.track||{}),error:a.error,checked_at:t,next_check:t+30*60};await s.put('manual_shipments',m.id,m)}
  else{const o=await s.get('orders',a.order);const r=(o?.replacements||[]).find(x=>x.n===a.n);if(!r)continue;r.track=a.d?fold(r.track,a.d,t):{...(r.track||{}),error:a.error,checked_at:t,next_check:t+30*60};await s.put('orders',o.id,o)}}})}

// Check off every unchecked box UPS has scanned, then sort what is left. Returns the summary Packing Check shows.
async function sweep(t=now()){const PD=require('./packing-day.cjs');
 return transaction(async s=>{const orders=await (s.listLite?s.listLite('orders'):s.list('orders')),manuals=await s.list('manual_shipments');
  const prev=await s.get('integrations','drop_check')||{},today=etDate(t);let cleared=(prev.cleared||[]).filter(c=>c.at>t-24*3600);
  const all=PD.boxes(orders,manuals).filter(b=>!b.out&&b.made>t-14*86400&&b.made>=PD.OUT_FROM);
  for(const b of all){if(!b.scanned)continue;
   const first=b.kind==='manual'?b.manual.track?.first_scan_at||b.manual.delivery?.first_scan_at:b.kind==='replacement'?(b.order.replacements||[]).find(r=>r.n===b.n)?.track?.first_scan_at:b.order.delivery?.first_scan_at||b.order.track?.first_scan_at;
   const rec={at:first||t,by:'UPS scan',via:'ups',tracking:b.tracking};
   if(b.kind==='order'){const o=await s.get('orders',b.id);if(!o||o.out)continue;o.out=rec;await s.put('orders',o.id,o)}
   else if(b.kind==='replacement'){const o=await s.get('orders',b.order.id);const r=(o?.replacements||[]).find(x=>x.n===b.n);if(!r||r.out)continue;r.out=rec;await s.put('orders',o.id,o)}
   else{const m=await s.get('manual_shipments',b.id);if(!m||m.out)continue;m.out=rec;await s.put('manual_shipments',m.id,m)}
   if(!cleared.some(c=>c.id===b.id))cleared.push({id:b.id,kind:b.kind,name:first_(b.name),where:b.where,tracking:b.tracking,scanned_at:first||null,at:t})}
  const left=PD.notOut(PD.boxes(orders,manuals),t).filter(b=>!cleared.some(c=>c.id===b.id));
  const row=b=>({id:b.id,kind:b.kind,name:first_(b.name),where:b.where,tracking:b.tracking,made:b.made,packed:!!b.packed,days:Math.max(0,Math.floor((t-b.made)/86400))});
  const waiting=[],todayRows=[],notDropped=[];
  for(const b of left){if(b.kind==='order'&&(b.order.hold?.lines||[]).length)waiting.push(row(b));else if(etDate(b.made)===today)todayRows.push(row(b));else notDropped.push(row(b))}
  const rec={id:'drop_check',at:t,cleared:cleared.slice(-60),not_dropped:notDropped,waiting,today:todayRows,counts:{cleared_24h:cleared.length,not_dropped:notDropped.length,waiting:waiting.length,today:todayRows.length}};
  await s.put('integrations','drop_check',rec);return rec})}
const first_=n=>{const p=String(n||'').trim().split(/\s+/);return p.length>1?p[0]+' '+p.at(-1)[0].toUpperCase()+'.':p[0]||'Customer'};

// One pass: ask UPS about the boxes that are due (up to `limit`, or all of them when forced), then sweep.
async function run({limit=10,force=false}={}){
 const t=now(),due=await transaction(async s=>dueOthers(await (s.listLite?s.listLite('orders'):s.list('orders')),await s.list('manual_shipments'),t,force));
 const answers=await ask(due.slice(0,force?40:limit));await save(answers);
 const r=await sweep();return{...r,asked:answers.length,errors:answers.filter(a=>a.error).length}}

module.exports={run,sweep,dueOthers,fold,_setTrack:f=>{trackImpl=f}};
