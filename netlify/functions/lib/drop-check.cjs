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
  // Went in another order's box (Jonah, 18 Dec 2026: "remember the packages that went out with the orders that ordered
  // before … like the free shipping thing, but we still printed out the labels"). A repeat buyer's orders go in one box, but a
  // label was printed for each, and the box went out on just one of them (Tammy E., monica-doser, Melanie D., Kellie P.,
  // Judy H. and Susan U. on 17 Dec). So an unscanned order counts as gone when the same customer, at the same address, had
  // another box UPS scanned after this label was made and within a week of it. It is checked off as "Same box as …" and
  // listed apart. "Still here" puts it back on the list for good (ride_no).
  let rode=(prev.rode||[]).filter(c=>c.at>t-24*3600);
  const em=o=>String(o?.customer?.email||'').trim().toLowerCase(),addr=o=>String((o?.customer?.address||o?.customer?.address1||'')+'|'+(o?.customer?.zip||'')).toLowerCase().replace(/[^a-z0-9|]/g,'');
  const firstScan=b=>b.kind==='order'?b.order.delivery?.first_scan_at||b.order.track?.first_scan_at||null:null;
  const went=PD.boxes(orders,manuals).filter(b=>b.kind==='order'&&b.scanned&&firstScan(b));
  for(const b of PD.notOut(PD.boxes(orders,manuals),t)){if(b.kind!=='order'||cleared.some(c=>c.id===b.id)||b.order.ride_no||(b.order.hold?.lines||[]).length)continue;
   const e=em(b.order);if(!e)continue;
   const sib=went.filter(x=>x.id!==b.id&&x.tracking!==b.tracking&&em(x.order)===e&&addr(x.order)===addr(b.order)&&firstScan(x)>=b.made-3600&&firstScan(x)<=b.made+7*86400).sort((a,c)=>firstScan(a)-firstScan(c))[0];
   if(!sib)continue;const o=await s.get('orders',b.id);if(!o||o.out)continue;
   o.out={at:firstScan(sib),by:'Same box as '+sib.id,via:'same_box',with:sib.id,tracking:sib.tracking};await s.put('orders',o.id,o);
   if(!rode.some(c=>c.id===b.id))rode.push({id:b.id,kind:'order',name:first_(b.name),where:b.where,tracking:b.tracking,with:sib.id,with_tracking:sib.tracking,scanned_at:firstScan(sib),at:t})}
  const left=PD.notOut(PD.boxes(orders,manuals),t).filter(b=>!cleared.some(c=>c.id===b.id)&&!rode.some(c=>c.id===b.id));
  const row=b=>({id:b.id,kind:b.kind,name:first_(b.name),where:b.where,tracking:b.tracking,made:b.made,packed:!!b.packed,days:Math.max(0,Math.floor((t-b.made)/86400))});
  // A box somebody marked out by hand that UPS still doesn't have three days later never left: it goes back on the packing list.
  // (22 Dec 2026: this replaces the "Labels not moving" board; USPS often doesn't scan, so UPS labels only.)
  const back=[];for(const b of PD.boxes(orders,manuals)){const o0=b.out;if(!o0||['ups','same_box'].includes(o0.via)||b.scanned||!b.label_only||!/^1Z/.test(b.tracking)||o0.at>t-3*86400||b.made<t-14*86400)continue;
   if(b.kind==='manual'){const m=await s.get('manual_shipments',b.id);if(!m?.out)continue;delete m.out;delete m.packed;m.came_back=t;await s.put('manual_shipments',m.id,m)}
   else{const o=await s.get('orders',b.order.id),x=b.kind==='replacement'?(o?.replacements||[]).find(r=>r.n===b.n):o;if(!x?.out)continue;delete x.out;delete x.packed;x.came_back=t;await s.put('orders',o.id,o)}
   back.push(row(b))}
  // Waiting on stock: something is on hold, or every item of a box sent by hand or a replacement is a pre-order (AICAR, 22 Dec 2026).
  const pre=new Set((await s.list('products')).filter(p=>p.preorder===true).map(p=>p.id)),its=b=>b.kind==='manual'?b.manual.items||[]:(b.order.replacements||[]).find(r=>r.n===b.n)?.items||[];
  const stock=b=>b.kind==='order'?(b.order.hold?.lines||[]).length>0:its(b).length>0&&its(b).every(i=>pre.has(i.id));
  const waiting=[],todayRows=[],notDropped=back;
  for(const b of left){if(stock(b))waiting.push(row(b));else if(etDate(b.made)===today)todayRows.push(row(b));else notDropped.push(row(b))}
  const rec={id:'drop_check',at:t,cleared:cleared.slice(-60),rode:rode.slice(-60),not_dropped:notDropped,waiting,today:todayRows,counts:{cleared_24h:cleared.length,rode_24h:rode.length,not_dropped:notDropped.length,waiting:waiting.length,today:todayRows.length}};
  await s.put('integrations','drop_check',rec);return rec})}
const first_=n=>{const p=String(n||'').trim().split(/\s+/);return p.length>1?p[0]+' '+p.at(-1)[0].toUpperCase()+'.':p[0]||'Customer'};

// One pass: ask UPS about the boxes that are due (up to `limit`, or all of them when forced), then sweep.
async function run({limit=10,force=false}={}){
 const t=now(),due=await transaction(async s=>dueOthers(await (s.listLite?s.listLite('orders'):s.list('orders')),await s.list('manual_shipments'),t,force));
 const answers=await ask(due.slice(0,force?40:limit));await save(answers);
 const r=await sweep();return{...r,asked:answers.length,errors:answers.filter(a=>a.error).length}}

// "Still here": a box the bot thought went in another order's box is put back on the list and never matched again.
// undo: take a "Still here" back, so the next sweep may match it again.
async function keep(id,{undo=false}={}){id=String(id||'').toUpperCase().slice(0,40);await transaction(async s=>{const o=await s.get('orders',id);if(!o)throw Object.assign(new Error('Not found.'),{status:404});
 if(undo){delete o.ride_no;await s.put('orders',o.id,o);return}
 if(o.out?.via==='same_box')delete o.out;o.ride_no={at:now()};await s.put('orders',o.id,o);const r=await s.get('integrations','drop_check');if(r){r.rode=(r.rode||[]).filter(c=>c.id!==id);await s.put('integrations','drop_check',r)}});return sweep()}
module.exports={run,sweep,keep,dueOthers,fold,_setTrack:f=>{trackImpl=f}};
