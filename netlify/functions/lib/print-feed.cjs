'use strict';
// Print feed (Jonah, 4 Dec 2026: "make the email responder be able to put in replacement orders and buy labels and print
// them … all that comes to me is the label printing"). A replacement label bought by the buyer email replier or the
// website chat goes straight to the label printer by itself, without anyone having Packing Check open:
//   the Mac helper (glow-helper/helper.py, every 15 s) asks POST /api/print-feed with the Order Bell key, gets each
//   waiting label as a PDF, prints it on the CTP800BD, and answers POST /api/print-feed/done. The label then shows
//   "🏷️ Label printed" on Packing Check like any other.
// A label already printed from Packing Check is never sent again. A label that would not print is tried again after
// 10 minutes, 5 times at most; then Jonah gets a phone alert.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const COL='print_feed',RESEND=600,MAX_TRIES=5,KEEP=2*86400;
let fetchImpl=(...a)=>fetch(...a);
const okHost=u=>u.protocol==='https:'&&(/(^|\.)goshippo\.com$/.test(u.hostname)||/^shippo-delivery[a-z0-9-]*\.s3[a-z0-9.-]*\.amazonaws\.com$/.test(u.hostname));
const fileName=card=>'glow-label-'+String(card).replace(/[^A-Za-z0-9-]/g,'')+'.pdf';

// Inside a transaction, right after a replacement label is bought.
async function add(s,{card,order_id,label_url,source,why}){if(!card||!label_url)return null;
 const old=await s.get(COL,card);if(old)return old;
 const rec={id:card,order_id:order_id||'',label_url:String(label_url),source:source||'',why:String(why||'').slice(0,140),created:now(),status:'waiting',tries:0};
 await s.put(COL,card,rec);return rec}

// Every new store label too (Jonah, 6 Dec 2026: "more dependability … so that we dont miss orders"). A label the 1–4 PM run
// bought used to wait until someone opened Packing Check on the printer computer (Donna P.'s, 6 Dec, sat 21 minutes). Now
// every label bought in the last 36 hours that was never printed goes to the Mac helper a minute after it is bought, with
// its packing slip (made on the server from Packing Check's own slip code). Packing Check stays the back-up: it prints a
// label only once it is 5 minutes old and the helper has not taken it.
const ORDER_AFTER=60,ORDER_WINDOW=36*3600;let FEED_FROM=1796590800; // 6 Dec 2026 4 PM ET: older labels are never printed by surprise
const labelOf=o=>o?.shipment?.label_url||o?.shippo_label_url||'';
// A print only counts if it is of THIS label. Nikki M., 23 Dec 2026: her UPS label was printed, voided and bought again as USPS,
// and the old print kept the new label from ever printing. Same rule as labelPrinted() on Packing Check.
const printedThis=(pl,made)=>!!(pl&&pl.label)&&(!made||(pl.label.at||0)>=made-60);
function wantsPrint(o,pl,t=now()){const made=o?.shipment?.label_created_at||0;
 return o?.is_test===false&&!o.legacy_import&&o.status==='shipped'&&!!labelOf(o)&&made>=FEED_FROM&&made>=t-ORDER_WINDOW&&made<=t-ORDER_AFTER&&!printedThis(pl,made)}
async function addOrders(s,t){const pls=new Map((await s.list('print_log')).map(r=>[r.id,r]));
 for(const o of await (s.listLite?s.listLite('orders'):s.list('orders'))){if(!wantsPrint(o,pls.get(o.id),t))continue;const old=await s.get(COL,o.id);
  // A label bought again (voided, new one) is a new job.
  if(old&&old.label_url===labelOf(o))continue;
  await s.put(COL,o.id,{id:o.id,kind:'order',order_id:o.id,label_url:labelOf(o),source:'store label',why:'',made:o.shipment.label_created_at||0,created:t,status:'waiting',tries:0})}}

async function jobs(limit=3){
 const due=await transaction(async s=>{const out=[];const t=now();await addOrders(s,t);
  for(const j of (await s.list(COL)).sort((a,b)=>a.created-b.created)){
   if(j.status==='printed'||j.status==='gave_up')continue;
   if(j.created<t-KEEP){j.status='gave_up';j.why_stopped='Too old';await s.put(COL,j.id,j);continue}
   const pl=await s.get('print_log',j.id);if(printedThis(pl,j.made)){j.status='printed';j.printed_at=pl.label.at;j.by='packing page';await s.put(COL,j.id,j);continue}
   if(j.status==='sent'&&(j.sent_at||0)>t-RESEND)continue;
   if((j.tries||0)>=MAX_TRIES){j.status='gave_up';j.why_stopped=j.last_error||'Did not print';await s.put(COL,j.id,j);await alert(j);continue}
   if(j.kind==='order'){const o=await s.get('orders',j.order_id);if(!o||o.status!=='shipped'||labelOf(o)!==j.label_url){j.status='gave_up';j.why_stopped='Label changed or voided';await s.put(COL,j.id,j);continue}
    // Packing Check sees "the helper has it" and waits instead of printing it a second time.
    const r=pl||{id:j.id};r.feed={at:t};r.updated=t;await s.put('print_log',j.id,r)}
   j.status='sent';j.sent_at=t;j.tries=(j.tries||0)+1;await s.put(COL,j.id,j);out.push(j);if(out.length>=limit)break}
  return out});
 const out=[];for(const j of due){try{let u;try{u=new URL(j.label_url)}catch{throw new Error('The saved label link is not valid.')}if(!okHost(u))throw new Error('The label is not on Shippo.');
   const r=await fetchImpl(u.toString(),{signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error('Shippo answered HTTP '+r.status);
   const buf=Buffer.from(await r.arrayBuffer());if(buf.subarray(0,5).toString()!=='%PDF-')throw new Error('Shippo did not send a PDF.');
   const job={id:j.id,name:fileName(j.id),pdf:buf.toString('base64')};
   if(j.kind==='order'){try{const x=await transaction(async s=>{const o=await s.get('orders',j.order_id),box=[];for(const id of (o&&o.box_orders)||[]){const b=await s.get('orders',id);if(b&&b.box_into===o.id)box.push(b)}return{o,box,p:await s.list('products'),prizes:o?require('./live-giveaway.cjs').boxPrizes(await s.get('live_giveaway','current'),[o.id,...box.map(b=>b.id)],o.customer&&o.customer.email):[]}});job.slip={name:'glow-slip-'+String(j.id).replace(/[^A-Za-z0-9-]/g,'')+'.html',html:require('./slip-render.cjs').render(x.o,{products:x.p,zaderLive:require('./unbox.cjs').zaderLive(),boxOrders:x.box,livePrizes:x.prizes})}}catch(e){job.slip_error=String(e.message).slice(0,160)}}
   out.push(job)}
  catch(e){await transaction(async s=>{const x=await s.get(COL,j.id);if(x){x.status='waiting';x.sent_at=0;x.last_error=String(e.message).slice(0,160);await s.put(COL,x.id,x)}})}}
 return out}

async function done(id,ok,msg,slipOk){id=String(id||'').toUpperCase().slice(0,60);
 return transaction(async s=>{const j=await s.get(COL,id);if(!j)bad('Not found.',404);
  if(ok){j.status='printed';j.printed_at=now();j.by='mac helper';const r=await s.get('print_log',id)||{id};const prev=r.label;r.label={at:now(),by:'mac-helper',via:'printer',count:(prev?.count||0)+1,first:prev?.first||now()};
   if(slipOk){const ps=r.slip;r.slip={at:now(),by:'mac-helper',via:'printer',count:(ps?.count||0)+1,first:ps?.first||now()}}else if(j.kind==='order')j.slip_missing=true;
   delete r.feed;r.updated=now();await s.put('print_log',id,r)}
  else{j.status='waiting';j.sent_at=0;j.last_error=String(msg||'The printer did not take it').slice(0,160);const r=await s.get('print_log',id);if(r?.feed){delete r.feed;await s.put('print_log',id,r)}}
  await s.put(COL,id,j);return{ok:true,status:j.status}})}

async function alert(j){try{await require('./web-push.cjs').sendAll({title:(j.kind==='order'?'Label':'Replacement label')+' did not print',body:j.id+': '+String(j.last_error||'the label printer did not take it').slice(0,120)+'. Print it from Packing Check.',url:'/store-next/packing.html',tag:'feed-'+j.id})}catch{}}

async function view(){return transaction(async s=>(await s.list(COL)).sort((a,b)=>b.created-a.created).slice(0,30))}

// Called from store-core after the Order Bell key was checked.
async function route(path,body){
 if(path==='/print-feed')return{status:200,headers:{'Cache-Control':'no-store'},body:{jobs:await jobs(Math.max(1,Math.min(5,Number(body.limit)||3)))}};
 if(path==='/print-feed/done')return{status:200,headers:{'Cache-Control':'no-store'},body:await done(body.id,body.ok===true,body.message,body.slip_ok===true)};
 bad('Not found.',404)}

module.exports={add,jobs,done,route,view,fileName,wantsPrint,_from:t=>{FEED_FROM=t},_setFetch:f=>{fetchImpl=f}};
