'use strict';
// Packing day (Jonah, 6 Dec 2026: "update the packing area … not only functionality but also dependability … so that we
// dont miss orders as much and continue to shrink our margin of error and human factor").
//
// 1. OUT THE DOOR. Every box's shipping label is scanned with a phone as it goes on the UPS pile. A box with a label that was
//    never scanned out (and that UPS has not scanned either) shows on Packing Check, so a labelled box can't sit on a shelf
//    unseen (Cassie W. and Monica F. in September, Carrie W. in November). Scanning a cancelled label says so out loud:
//    "OLD LABEL — put the new one on".
// 2. 4 PM CLOSE-OUT. Once a day at 4 PM Eastern: every paid order has a label, every label is printed, every box is packed
//    and scanned out. Phone alert either way ("✅ All out" or the short list), email to the team only when something is left.
// 3. SUCCESS RATE. Of the boxes that went out in the last 30 days, how many came back as a problem: a customer email about a
//    missing, broken or wrong item or a box that never came (read from the buyer email helper's log), or a replacement box.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
let OUT_FROM=1796590800; // 6 Dec 2026 4 PM ET: boxes labelled before this went out before scanning existed
const CLOSE_MIN=16*60,WINDOW=30*86400;
const first=n=>{const p=String(n||'').trim().split(/\s+/);return p.length>1?p[0]+' '+p.at(-1)[0].toUpperCase()+'.':p[0]||'Customer'};
const where=c=>[c?.city,c?.state].filter(Boolean).join(', ');
const clean=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function et(t=now()){const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000)).forEach(x=>p[x.type]=x.value);return{date:p.year+'-'+p.month+'-'+p.day,min:Number(p.hour)*60+Number(p.minute)}}
const MOVING=['in_transit','out_for_delivery','delivered','exception'];
// The carrier has the box: any scan at all.
// The carrier was asked and only knows the label (Ashlyn Boudria / Carrie Woolever, 7 Dec 2026: packed, never scanned).
const PRE=['pre_transit','label_created'];
function labelOnly(x){const d=x?.delivery||{},t=x?.track||{};return !carrierHas(x)&&(PRE.includes(t.state)||PRE.includes(d.state))}
function carrierHas(x){const d=x?.delivery||{},t=x?.track||{};return !!(d.first_scan_at||d.delivered||t.first_scan_at||MOVING.includes(d.state)||MOVING.includes(t.state))}
const live=o=>o&&o.is_test===false&&!o.legacy_import;

// Every box that has a label right now: store orders, replacement boxes (<order>-R<n>) and boxes sent by hand (SHIP-…).
// Orders packed into another order's box (box_into) ride on that box's label: one box, not two (Jonah, 18 Dec 2026: Tammy
// Whitehead's two orders, one label …971045, showed as two boxes not dropped off). One with its own label still counts.
function boxes(orders,manuals){const out=[],trk=new Map();for(const o of orders)trk.set(o.id,clean(o.shipment?.tracking||o.tracking));
 for(const o of orders){if(!live(o))continue;const c=o.customer||{};
  if(o.box_into&&trk.get(o.box_into)&&trk.get(o.box_into)===trk.get(o.id)){for(const r of o.replacements||[])if(r.tracking&&!r.canceled)out.push({kind:'replacement',id:o.id+'-R'+r.n,order:o,n:r.n,tracking:clean(r.tracking),made:r.created||0,name:c.name||'',where:where(c),out:r.out||null,packed:!!r.packed,scanned:carrierHas({track:r.track}),label_only:labelOnly({track:r.track})});continue}
  if(o.status==='shipped'&&(o.shipment?.tracking||o.tracking))out.push({kind:'order',id:o.id,order:o,tracking:clean(o.shipment?.tracking||o.tracking),made:o.shipment?.label_created_at||0,name:c.name||'',where:where(c),out:o.out||null,packed:!!o.packed,scanned:carrierHas(o),label_only:labelOnly(o),relabel:o.relabel||null});
  for(const r of o.replacements||[])if(r.tracking&&!r.canceled)out.push({kind:'replacement',id:o.id+'-R'+r.n,order:o,n:r.n,tracking:clean(r.tracking),made:r.created||0,name:c.name||'',where:where(c),out:r.out||null,packed:!!r.packed,scanned:carrierHas({track:r.track}),label_only:labelOnly({track:r.track})})}
 for(const m of manuals||[]){if(m.status==='canceled'||!m.tracking)continue;const t=m.to||{};
  out.push({kind:'manual',id:m.id,manual:m,tracking:clean(m.tracking),made:m.label_created_at||m.created||0,name:t.name||'',where:where(t),out:m.out||null,packed:!!m.packed,scanned:carrierHas(m),label_only:labelOnly(m)})}
 return out}

// A scanned barcode → its box. UPS labels carry the 1Z number; USPS labels carry "420" + ZIP + the tracking number, so a
// tracking number that ends the scanned code matches too.
function match(code,list){const c=clean(code);if(c.length<10)return null;
 return list.find(b=>b.tracking===c)||list.find(b=>b.tracking.length>=12&&c.endsWith(b.tracking))||null}
function oldLabel(code,orders){const c=clean(code);if(c.length<10)return null;
 for(const o of orders){if(!live(o))continue;for(const v of o.voided_labels||[]){const t=clean(v.tracking);if(t.length>=10&&(c===t||(t.length>=12&&c.endsWith(t))))return{o,tracking:t}}}return null}

// Scan one box out. Returns what to say (green or red) for the phone.
async function scanOut(code,who,expect){
 const raw=String(code||'').trim().slice(0,200);if(!raw)bad('Scan the shipping label.');
 // The packing slip's QR works too (Jonah, 7 Dec 2026: "allow me to scan the barcode on the packing label to scan it out, like
 // confirms i packed the order"). Each slip's QR is /store-next/unbox/<order id>.<signature>; a good signature names the order.
 const slip=raw.match(/\/unbox\/([A-Za-z0-9._-]{10,40})/),slipId=slip?(()=>{try{return require('./unbox.cjs').parse(slip[1])}catch{return null}})():null;
 if(slip&&!slipId)return{ok:false,bad:'slip',say:'That packing slip code isn’t one of ours. Scan the shipping label instead.'};
 if(!slip&&/\/store-next\//i.test(raw))return{ok:false,bad:'slip',say:'That code isn’t a box. Scan the shipping label or the packing slip.'};
 return transaction(async s=>{const orders=await (s.listLite?s.listLite('orders'):s.list('orders')),manuals=await s.list('manual_shipments');
  const all=boxes(orders,manuals);let b=slipId?all.find(x=>x.kind==='order'&&x.id===slipId)||null:match(raw,all);
  if(slipId&&!b){const o=orders.find(x=>live(x)&&x.id===slipId);const nm=first(o?.customer?.name);
   if(!o)return{ok:false,bad:'unknown',say:'No order has that packing slip.'};
   if(o.status==='canceled')return{ok:false,bad:'canceled',id:o.id,name:nm,say:'STOP. '+nm+'’s order was canceled. Don’t ship this box.'};
   return{ok:false,bad:'no_label',id:o.id,name:nm,say:nm+'’s order has no label yet. It can’t go out.'}}
  if(!b){const cx=orders.find(x=>live(x)&&x.status==='canceled'&&match(raw,[{tracking:clean(x.shipment?.tracking||x.tracking)}]));
   if(cx)return{ok:false,bad:'canceled',id:cx.id,name:first(cx.customer?.name),say:'STOP. '+first(cx.customer?.name)+'’s order was canceled. Don’t ship this box.'};
   const v=oldLabel(raw,orders);if(v){const o=await s.get('orders',v.o.id),c=o.customer||{},cur=o.shipment?.tracking||o.tracking||'';
    return{ok:false,bad:'old_label',id:o.id,name:first(c.name),say:'OLD LABEL. '+first(c.name)+'’s label '+v.tracking.slice(-6)+' was cancelled. Peel it off'+(cur?' and put the new label ('+String(cur).slice(-6)+') on.':'. A new label is needed first.'),current:cur}}
   const o=orders.find(x=>live(x)&&clean(x.id)===clean(raw));if(o)return{ok:false,bad:o.status==='paid'?'no_label':'wrong_code',id:o.id,name:first(o.customer?.name),say:o.status==='paid'?first(o.customer?.name)+'’s order has no label yet. It can’t go out.':'Scan the barcode on the shipping label, not the order number.'};
   return{ok:false,bad:'unknown',say:'No box has that label. Is it one of ours? Try again, or check the label.'}}
  // Phone link box check (17 Dec 2026): the label scan closes the box that is open on the screen, so a label for another box
  // is refused and nothing is marked.
  if(expect){const want=String(expect).toUpperCase(),mine=b.id===want||(b.kind==='replacement'&&b.order.id===want);
   if(!mine)return{ok:false,bad:'wrong_box',id:b.id,name:first(b.name),say:'WRONG LABEL. That label is for '+first(b.name)+(b.where?' · '+b.where:'')+', not this box.'}}
  // Scanning a box out confirms it was packed: a box not yet marked packed is marked packed by this scan (same record as
  // ticking it on Packing Check, so the card moves to Packed everywhere).
  const t=now(),by=String(who||'staff').slice(0,30),rec={at:t,by,tracking:b.tracking,...(slipId?{via:'slip'}:{})};let already=null,packedNow=false;
  const pack=x=>{if(x.packed)return;x.packed={at:t,by,fp:(x.items||[]).map(i=>i.id+':'+i.quantity).join(','),seconds:null,via:'out_scan'};packedNow=true};
  if(b.kind==='order'){const o=await s.get('orders',b.id);already=o.out||null;if(!already)o.out=rec;pack(o);delete o.relabel;delete o.box_check;await s.put('orders',o.id,o)}
  else if(b.kind==='replacement'){const o=await s.get('orders',b.order.id);const r=(o.replacements||[]).find(x=>x.n===b.n);already=r.out||null;if(!already)r.out=rec;pack(r);await s.put('orders',o.id,o)}
  else{const m=await s.get('manual_shipments',b.id);already=m.out||null;if(!already)m.out=rec;pack(m);await s.put('manual_shipments',m.id,m)}
  const waits=b.kind==='order'&&(b.order.hold?.lines||[]).length?'Some items are still on order and are not in this box.':'';
  return{ok:true,id:b.id,kind:b.kind,name:first(b.name),where:b.where,already:!!already,packed_now:packedNow,warn:waits,say:(already?'Already out · ':packedNow?'✅ Packed & out · ':'✅ Out · ')+first(b.name)+(b.where?' · '+b.where:'')}})}

// Undo a scan (the box came back off the pile). A packed mark that the scan itself made is undone with it.
async function undoOut(id,who){id=String(id||'').toUpperCase().slice(0,60);
 return transaction(async s=>{const m=id.match(/^(.+)-R(\d+)$/);
  if(/^SHIP-/.test(id)){const x=await s.get('manual_shipments',id);if(!x)bad('Not found.',404);delete x.out;if(x.packed?.via==='out_scan')delete x.packed;await s.put('manual_shipments',id,x)}
  else if(m){const o=await s.get('orders',m[1]);const r=(o?.replacements||[]).find(x=>x.n===Number(m[2]));if(!r)bad('Not found.',404);delete r.out;if(r.packed?.via==='out_scan')delete r.packed;await s.put('orders',o.id,o)}
  else{const o=await s.get('orders',id);if(!o)bad('Not found.',404);delete o.out;if(o.packed?.via==='out_scan')delete o.packed;await s.put('orders',o.id,o)}
  return{ok:true}})}

// Boxes to pack: the same count Packing Check shows in its header, so the admin app and Packing never disagree
// (Jonah, 7 Dec 2026: "the packing area seems to have a different number than the admin area" — admin said 1, which
// was only paid orders still waiting for a label; Packing said 22). Same rules as the cards on Packing:
// a paid order (unless every line is waiting on stock), a labelled order for 7 days until the carrier scans it, a
// replacement box (4 days, or 14 while the carrier still reports on it), a box sent by hand (5 days, or until it has
// a label and is packed). Anything marked packed, scanned out the door or scanned by the carrier is done.
function heldAll(o){const h=o?.hold?.lines||[];if(!h.length)return false;
 return (o.items||[]).every(i=>Math.min(h.filter(l=>l.id===Number(i.id)).reduce((n,l)=>n+(l.quantity||0),0),i.quantity)>=i.quantity)}
function hasLabel(o){return !!(o?.shipment&&(o.shipment.label_url||o.shipment.shippo_transaction_id))}
function toPack(orders,manuals,t=now()){const out=[];
 for(const o of orders||[]){if(!live(o)||o.status==='canceled')continue;const c=o.customer||{};
  if(o.status==='paid'){if(!heldAll(o)&&!o.packed)out.push({kind:'order',id:o.id,name:c.name||'',label:false});}
  else if(o.status==='shipped'&&hasLabel(o)&&!carrierHas(o)&&!o.delivery?.delivered&&(o.shipment.label_created_at||0)>t-7*86400&&!o.packed&&!o.out)out.push({kind:'order',id:o.id,name:c.name||'',label:true});
  for(const r of o.replacements||[]){if(r.canceled)continue;const at=r.created||0,tr=r.track||{};
   if(carrierHas({track:tr})||at<t-14*86400||(at<t-4*86400&&!(tr.state&&tr.state!=='error'))||r.packed||r.out)continue;
   out.push({kind:'replacement',id:o.id+'-R'+r.n,name:c.name||'',label:!!r.label_url})}}
 for(const m of manuals||[]){if(m.status==='canceled'||!((m.created||0)>t-5*86400||!m.tracking||!m.packed))continue;
  if(m.packed||m.out||(m.tracking&&carrierHas(m)))continue;out.push({kind:'manual',id:m.id,name:m.to?.name||'',label:!!m.tracking})}
 return out}

// Labelled boxes that have not gone out the door (and the carrier has not scanned), from when scanning began.
// A box labelled before out-scanning began still counts once the carrier, asked, has only the label a day later: it never
// left (7 Dec 2026). Older unchecked boxes stay out of the list (they went out before scanning existed).
function notOut(list,t=now()){return list.filter(b=>!b.out&&!b.scanned&&b.made>t-14*86400&&(b.made>=OUT_FROM||(b.label_only&&b.made<t-86400))).sort((a,b)=>a.made-b.made)}

// How the day stands. dl = label run state, pl = print log records.
function day({orders,manuals,printLog,t=now()}){
 const ld=require('./label-deadline.cjs'),{todo,stopped}=ld.sort(orders),list=boxes(orders,manuals),pls=new Map((printLog||[]).map(r=>[r.id,r]));
 const today=et(t).date,isToday=ts=>ts&&et(ts).date===today;
 const waiting=notOut(list,t);
 const notPrinted=list.filter(b=>b.kind==='order'&&!b.scanned&&!b.out&&b.made>=OUT_FROM&&b.made>t-3*86400&&!(pls.get(b.id)?.label));
 const notPacked=list.filter(b=>b.kind==='order'&&!b.scanned&&!b.out&&!b.packed&&b.made>=OUT_FROM&&b.made>t-7*86400);
 const outToday=list.filter(b=>b.out&&isToday(b.out.at)).length;
 const relabel=list.filter(b=>b.relabel&&!b.scanned&&!b.out);
 const row=b=>({id:b.id,kind:b.kind,name:first(b.name),where:b.where,tracking:b.tracking,made:b.made,packed:b.packed});
 return{date:today,minute:et(t).min,close_min:CLOSE_MIN,out_today:outToday,
  no_label:todo.map(o=>({id:o.id,name:first(o.customer?.name),where:where(o.customer)})),stopped:stopped.map(r=>({id:r.o.id,name:first(r.o.customer?.name),why:r.why})),
  not_printed:notPrinted.map(row),not_packed:notPacked.map(row),not_out:waiting.map(row),relabel:relabel.map(b=>({...row(b),old:String(b.relabel.old||'').slice(-6)}))}}
const allClear=d=>!d.no_label.length&&!d.not_printed.length&&!d.not_packed.length&&!d.not_out.length;

// Success rate, backed by the customers' own emails.
const PROBLEM=/\b(missing|broke|broken|crack|cracked|leak|leaking|wrong (item|product|one|order)|did ?n[o']?t (get|receive|come)|never (got|received|came|arrived)|was ?n[o']?t in|not in (the|my) (box|package)|damaged|shattered|lost|empty (box|package))\b/i;
function successRate({orders,inbox,t=now()}){
 const shipped=orders.filter(o=>live(o)&&!o.manual&&['shipped'].includes(o.status)&&(o.shipment?.label_created_at||0)>t-WINDOW&&(o.shipment?.label_created_at||0)<=t-86400);
 const ids=new Set(shipped.map(o=>o.id)),probs=new Map();
 for(const r of inbox||[]){const txt=String(r.question||'')+' '+String(r.subject||'');if(!PROBLEM.test(txt))continue;
  const oid=(r.orders||[]).find(x=>ids.has(x));if(!oid||probs.has(oid))continue;probs.set(oid,{id:oid,why:'Emailed: “'+String(r.question||r.subject||'').replace(/\s+/g,' ').slice(0,110)+'”',at:r.at||0})}
 for(const o of shipped)for(const r of o.replacements||[])if(!probs.has(o.id))probs.set(o.id,{id:o.id,why:'Replacement box'+(r.note?': '+String(r.note).slice(0,90):''),at:r.created||0});
 const n=shipped.length,p=probs.size;
 return{days:30,boxes:n,problems:p,rate:n?Math.round(1000*(n-p)/n)/10:null,list:[...probs.values()].sort((a,b)=>b.at-a.at).slice(0,25).map(x=>{const o=shipped.find(y=>y.id===x.id);return{...x,name:first(o?.customer?.name)}})}}

async function load(){return transaction(async s=>({orders:await (s.listLite?s.listLite('orders'):s.list('orders')),manuals:await s.list('manual_shipments'),printLog:await s.list('print_log'),inbox:await s.list('inbox_replies').catch(()=>[])}))}
async function view(){const x=await load();const d=day(x);return{...d,all_clear:allClear(d),success:successRate(x),closeout:await transaction(s=>s.get('integrations','packing_closeout')),drop:await transaction(s=>s.get('integrations','drop_check'))}}

// Once a day at 4 PM Eastern (Autopilot pass). Never on weekends: nothing ships.
async function closeout({at=now(),force=false}={}){
 const t=et(at),wd=new Date(t.date+'T12:00:00Z').getUTCDay();if(!force&&(t.min<CLOSE_MIN||wd===0||wd===6))return{status:'waiting'};
 const st=await transaction(s=>s.get('integrations','packing_closeout'));if(!force&&st?.date===t.date)return{status:'done'};
 const x=await load(),d=day({...x,t:at}),clear=allClear(d);
 await transaction(s=>s.put('integrations','packing_closeout',{id:'packing_closeout',date:t.date,at,clear,counts:{no_label:d.no_label.length,not_printed:d.not_printed.length,not_packed:d.not_packed.length,not_out:d.not_out.length,out_today:d.out_today}}));
 const lines=[...d.no_label.map(r=>'NO LABEL: '+r.name+' · '+r.id),...d.not_printed.map(r=>'LABEL NOT PRINTED: '+r.name+' · '+r.id),...d.not_packed.map(r=>'NOT PACKED: '+r.name+' · '+r.id),...d.not_out.filter(r=>!d.not_packed.some(p=>p.id===r.id)).map(r=>'NOT SCANNED OUT: '+r.name+' · '+r.id+(r.packed?' (packed)':''))];
 const title=clear?'✅ All out today · '+d.out_today+' box'+(d.out_today===1?'':'es'):'⛔ 4 PM: '+lines.length+' box'+(lines.length===1?'':'es')+' not out';
 try{await require('./web-push.cjs').sendAll({title,body:clear?'Every paid order has a label, printed, packed and scanned out.':lines.slice(0,4).join(' · ').slice(0,200),url:'/store-next/packing.html#day',tag:'closeout'})}catch{}
 if(!clear){const emails=require('./store-email.cjs');
  const jobs=await transaction(async s=>{const out=[];for(const to of emails.alertRecipients())out.push(await emails.enqueue(s,{id:'closeout-'+t.date+'-'+to.replace(/[^a-z0-9]/g,'').slice(0,20),kind:'staff_alert',to,related_id:'closeout',subject:title,content:emails.template('4 PM close-out',['Everything that should be out the door today and isn’t yet:',...lines.slice(0,40),'Open Packing Check: '+(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'')+'/store-next/packing.html#day'],null,null)}));return out.filter(Boolean)});
  for(const j of jobs)await emails.safeDispatch(j)}
 return{status:'sent',clear,lines:lines.length}}

async function route(path,body,h,method,{session}){
 if(!['/admin/packing/day','/admin/packing/out','/admin/packing/out-undo','/admin/packing/drop-check','/admin/packing/drop-keep'].includes(path))return null;
 const who=await transaction(async s=>{const sid=await session(s,h);return (await s.get('sessions',sid))?.staff_id||'owner'});
 const ok=b=>({status:200,headers:{'Cache-Control':'no-store'},body:b});
 if(path==='/admin/packing/day'&&method==='GET')return ok(await view());
 if(path==='/admin/packing/out'&&method==='POST')return ok(await scanOut(body.code,who,body.expect?String(body.expect).slice(0,20):''));
 if(path==='/admin/packing/out-undo'&&method==='POST')return ok(await undoOut(body.id,who));
 // Drop-off check now (drop-check.cjs): ask UPS about every unchecked box, check off the ones UPS has, return the day.
 if(path==='/admin/packing/drop-check'&&method==='POST'){await require('./drop-check.cjs').run({force:true});return ok(await view())}
 if(path==='/admin/packing/drop-keep'&&method==='POST'){await require('./drop-check.cjs').keep(body.id,{undo:body.undo===true});return ok(await view())}
 bad('Not found.',404)}

module.exports={route,scanOut,undoOut,day,successRate,closeout,boxes,match,notOut,toPack,carrierHas,get OUT_FROM(){return OUT_FROM},_from:t=>{OUT_FROM=t},_et:et};
