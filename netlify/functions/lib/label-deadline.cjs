'use strict';
// Every label bought before 4 PM (Jonah, 3 Dec 2026: "100% guarantee that all labels are bought before 4pm every single day.
// no if's but's or coconuts. you have my full permission"). On 4 Dec, 12 paid orders had no label, some paid on 2 Dec, and
// the automatic label switch was off.
//
// Every day, 1:00–3:55 PM Eastern, every 5 minutes: every paid order without a label gets one. It runs on the server inside
// the Autopilot pass and needs no switch and no open browser. Your shipping rule picks the service (Ground for GA, FL and AL,
// USPS Priority for P.O. boxes, UPS 2nd Day Air everywhere else). Over the $15.99 price check → UPS Ground → USPS Priority.
// Still nothing under $15.99 → the cheapest of those, up to $19.99 (Jonah, 4 Dec 2026). Over $20 → sent to Jonah at once.
// Out of stock never stops a label (Jonah, 4 Dec 2026: "everything … should not be held because of out of stock").
// Only orders the team deliberately stopped are skipped: money owed, a review flag, or a staff note saying DO NOT SHIP
// (cleared by a later note saying OK TO SHIP), or signature required being on (box-protect.cjs). The label prints from Packing Check as it lands, like any label. At 3:00 and 3:45 PM anything still without a label is
// sent to the team (email + phone alert) with the reason.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const START_MIN=13*60,END_MIN=16*60,EVERY=300,PER_RUN=20,ALERTS=[15*60,15*60+45];
const NEXT={ups_second_day_air:'ups_ground',ups_3_day_select:'ups_ground',ups_next_day_air_saver:'ups_ground',ups_ground:'usps_priority',ups_ground_saver:'usps_priority',usps_ground_advantage:'usps_priority'};
const NAME={ups_second_day_air:'UPS 2nd Day Air',ups_ground:'UPS Ground',ups_ground_saver:'UPS Ground Saver',ups_3_day_select:'UPS 3 Day Select',ups_next_day_air_saver:'UPS Next Day Air Saver',usps_priority:'USPS Priority',usps_ground_advantage:'USPS Ground Advantage'};
function et(t=now()){const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000)).forEach(x=>p[x.type]=x.value);return{date:p.year+'-'+p.month+'-'+p.day,min:Number(p.hour)*60+Number(p.minute)}}
const isPoBox=c=>/\b(p\.?\s*o\.?\s*box|post\s+office\s+box)\b/i.test([c?.address,c?.address2].join(' '));
function defaultService(o){const c=o.customer||{},st=String(c.state||'').toUpperCase().trim();if(isPoBox(c))return 'usps_priority';if(['GA','FL','AL','GEORGIA','FLORIDA','ALABAMA'].includes(st))return 'ups_ground';return 'ups_second_day_air'}
// A Shippo billing refusal means no label was made (Shippo said ERROR), so the 4 PM run may safely try again (4 Dec 2026).
// Shippo words it two ways: "a billing issue" and "Your payment method was declined" (28 Dec 2026).
const BILLING=/billing issue|payment method/i;
const billingStop=o=>BILLING.test(String(o?.shippo_message||''));
// A carrier that will not take the box (no rate for the address, or Shippo said ERROR) made no label, so another carrier can be
// tried by itself (Jonah, 4 Dec 2026: "the problems need to be able to fix themselves"). Kritzia Liz, Puerto Rico: UPS had no rate.
const refused=m=>/^(No [a-z0-9 ]+ rate for this address|Shippo could not buy the label:)/i.test(String(m||''))&&!BILLING.test(String(m||''));
const carrierStop=o=>refused(o?.shippo_message);
const REFUSED_NEXT={ups_second_day_air:'ups_ground',ups_3_day_select:'ups_ground',ups_next_day_air_saver:'ups_ground',ups_ground:'usps_priority',ups_ground_saver:'usps_priority',usps_priority:'usps_ground_advantage'};
// A voided label keeps its old Shippo id on the order, but it is not a label (Carrie Woolever, 4 Dec 2026: she fell off every list).
const hasLabel=o=>!!(o.tracking||o.shipment?.tracking||o.shippo_transaction_id&&!o.label_refund);
// A DO NOT SHIP staff note stops the label until a later note says OK TO SHIP (Aretha Knowles, 3 Dec 2026).
function doNotShip(o){let stop=false;for(const n of (o.staff_notes||[]).slice().sort((a,b)=>(a.created||0)-(b.created||0))){const t=String(n.text||'');if(/\b(ok|okay|clear(ed)?)\s+to\s+ship\b/i.test(t))stop=false;else if(/\b(do\s*not|don'?t|dont)\s+ship\b/i.test(t))stop=true}return stop}
// Which paid orders need a label, and which ones the team stopped on purpose (with why).
function sort(orders){const todo=[],stopped=[];
 for(const o of orders){if(o?.is_test!==false||o.status!=='paid'||!o.paid||hasLabel(o)||o.replacement||o.manual||o.box_into)continue;
  const why=o.label_refund?'Its label was voided: tap Buy label on its card if it still ships':o.balance_due_cents>0||o.refund_due_cents>0?'Balance or refund due: settle it first':o.shipstation_needs_review?'Changed after it went to ShipStation: confirm the review in Management':doNotShip(o)?'Staff note says DO NOT SHIP':require('./box-protect.cjs').on(o)?'Signature required is on: buy its label by hand on its card':(o.shippo_needs_review||o.shippo_status==='needs_review')&&!billingStop(o)&&!carrierStop(o)?'Needs a look in Shippo first'+(o.shippo_message?': '+String(o.shippo_message).slice(0,120):''):'';
  (why?stopped:todo).push(why?{o,why}:o)}
 todo.sort((a,b)=>(a.paid||0)-(b.paid||0));return{todo,stopped}}
const SECOND_CAP=1999;
// A declined card fails every label the same way. Trying each order every 5 minutes left 2,428 failed rows in Shippo by
// 28 Dec 2026. Now the first refusal ends the run, Jonah is told at once, and one order is tried every 30 minutes until it
// goes through. "Buy them now" on Packing tries straight away.
const BILLING_WAIT=1800;
// byHand: a staff click (Packing question "Buy new label" / "Can't find it"): may replace a voided label, same price rules.
async function buyOne(o,shippo,{byHand=false}={}){let svc=defaultService(o),last=null;const quotes=[],tried=[];let again=(o.shippo_needs_review||o.shippo_status==='needs_review')&&(billingStop(o)||carrierStop(o));const auto=!byHand;
 for(let i=0;i<6;i++){const r=again&&shippo.retry?await shippo.retry(o.id,{manual:true,auto,servicelevel:svc}):await shippo.buy(o.id,{manual:true,auto,servicelevel:svc});again=false;last=r;
  if(r.status==='needs_review'&&BILLING.test(String(r.message||'')))break; // Shippo billing: stop here, the alert says so
  if(r.status==='synced')return{ok:true,svc,refused:tried};
  if(r.status==='price_check'){if(r.cents)quotes.push({svc,cents:r.cents});if(NEXT[svc]){svc=NEXT[svc];continue}}
  // This carrier will not take it (nothing was bought): the next one, by itself.
  else if((r.status==='needs_review'||r.status==='failed')&&refused(r.message)&&REFUSED_NEXT[svc]){tried.push({svc,why:String(r.message||'').slice(0,160)});svc=REFUSED_NEXT[svc];again=true;continue}
  else if((r.status==='needs_review'||r.status==='failed')&&refused(r.message))tried.push({svc,why:String(r.message||'').slice(0,160)});
  break}
 // Nothing under $15.99: the cheapest service, if it is under $20.
 if(last?.status==='price_check'&&quotes.length){const best=quotes.slice().sort((a,b)=>a.cents-b.cents)[0];
  if(best.cents<=SECOND_CAP){const r=await shippo.buy(o.id,{manual:true,auto,servicelevel:best.svc,cap_cents:SECOND_CAP});if(r.status==='synced')return{ok:true,svc:best.svc,over16:best.cents,refused:tried};last=r}
  else return{ok:false,svc:best.svc,cents:best.cents,over20:true,why:'Cheapest label is '+NAME[best.svc]+' $'+(best.cents/100).toFixed(2)+', over $20: needs you'}}
 if(tried.length&&refused(last?.message))return{ok:false,svc,nocarrier:true,refused:tried,why:'No carrier would take it: '+tried.map(t=>NAME[t.svc]||t.svc).join(', ')+'. '+String(tried.at(-1).why).replace(/^Shippo could not buy the label: /,'').slice(0,140)};
 return{ok:false,svc,why:last?.message||'Shippo did not buy it',status:last?.status||'failed'}}
async function state(){return await transaction(s=>s.get('integrations','label_deadline'))||{}}
async function run({force=false,at=now(),shippo=require('./shippo.cjs')}={}){
 const t=et(at);if(!force&&(t.min<START_MIN||t.min>=END_MIN))return{status:'waiting',opens:'1:00 PM'};
 const st=await transaction(async s=>{const x=await s.get('integrations','label_deadline')||{};if(x.date!==t.date)Object.assign(x,{id:'label_deadline',date:t.date,bought:[],failed:{},alerts:[],runs:0,fixes:[],quotes:{},gaveup:{},told:[],billing:null});if(!force&&(x.last_run||0)>at-EVERY+5)return null;x.last_run=at;x.runs=(x.runs||0)+1;await s.put('integrations','label_deadline',x);return x});
 if(!st)return{status:'recent'};
 const {todo,stopped}=sort(await transaction(s=>s.list('orders')));const bought=[],failed={};
 const fixes=[],quotes={},gaveup=[];let declined=null;const resting=!force&&st.billing?.at>at-BILLING_WAIT+5;
 for(const o of resting?[]:todo.filter(o=>!(st.gaveup||{})[o.id]).slice(0,PER_RUN)){let r;try{r=await buyOne(o,shippo)}catch(e){r={ok:false,why:String(e&&e.message||e).slice(0,200)}}
  if(r.ok){bought.push({id:o.id,svc:r.svc,cents:r.cents,at:now()});if(r.refused?.length)fixes.push({id:o.id,name:o.customer?.name||'',at:now(),text:r.refused.map(t=>NAME[t.svc]||t.svc).join(' and ')+' would not take it, so it bought '+(NAME[r.svc]||r.svc)});if(r.over16)fixes.push({id:o.id,name:o.customer?.name||'',at:now(),text:'Nothing under $15.99, so it bought '+(NAME[r.svc]||r.svc)+' at $'+(r.over16/100).toFixed(2)})}
  else{failed[o.id]=r.why;if(BILLING.test(r.why)){declined={at,why:r.why};for(const x of todo)failed[x.id]=failed[x.id]||r.why;break}if(r.over20)quotes[o.id]={svc:r.svc,cents:r.cents};if(r.nocarrier)gaveup.push(o.id)}}
 const over20=Object.keys(failed).filter(id=>/over \$20/.test(failed[id]));
 const left=sort(await transaction(s=>s.list('orders')));
 const out=await transaction(async s=>{const x=await s.get('integrations','label_deadline')||st;x.bought=[...(x.bought||[]),...bought];x.fixes=[...(x.fixes||[]),...fixes].slice(-60);x.quotes={...(x.quotes||{}),...quotes};x.gaveup={...(x.gaveup||{})};for(const id of gaveup)x.gaveup[id]=now();for(const id of Object.keys(x.failed||{}))if(!left.todo.some(o=>o.id===id))delete x.failed[id];Object.assign(x.failed,failed);if(declined)x.billing=declined;else if(!resting)x.billing=null;
  x.left=left.todo.map(o=>({id:o.id,name:o.customer?.name||'',why:x.failed[o.id]||'Not bought yet'}));x.stopped=left.stopped.map(r=>({id:r.o.id,name:r.o.customer?.name||'',why:r.why}));x.checked_at=now();await s.put('integrations','label_deadline',x);return x});
 // The card was declined: told once a day, right away.
 if(declined&&!(out.told||[]).includes('billing')){await alert({left:out.left,stopped:[]},t,t.min,'billing');await transaction(async s=>{const x=await s.get('integrations','label_deadline');x.told=[...new Set([...(x.told||[]),'billing'])];await s.put('integrations','label_deadline',x)})}
 // Over $20 even at the cheapest service: sent to Jonah right away (once per order per day).
 const fresh=over20.filter(id=>!(out.told||[]).includes(id));if(fresh.length){await alert({left:out.left.filter(r=>fresh.includes(r.id)),stopped:[]},t,t.min,'over20');await transaction(async s=>{const x=await s.get('integrations','label_deadline');x.told=[...new Set([...(x.told||[]),...fresh])];await s.put('integrations','label_deadline',x)})}
 // 3:00 and 3:45 PM: anything still without a label goes to the team, once each.
 const due=ALERTS.filter(m=>t.min>=m&&!(out.alerts||[]).includes(m));
 if(due.length&&(out.left.length||out.stopped.length)){await alert(out,t,due.at(-1));await transaction(async s=>{const x=await s.get('integrations','label_deadline');x.alerts=[...new Set([...(x.alerts||[]),...due])];await s.put('integrations','label_deadline',x)})}
 else if(due.length)await transaction(async s=>{const x=await s.get('integrations','label_deadline');x.alerts=[...new Set([...(x.alerts||[]),...due])];await s.put('integrations','label_deadline',x)});
 return{status:'ok',bought:bought.length,failed:Object.keys(failed).length,left:out.left.length,stopped:out.stopped.length}}
async function alert(x,t,m,kind=''){const emails=require('./store-email.cjs'),when=kind==='billing'?'card declined':kind==='over20'?'over $20':m>=15*60+45?'3:45 PM':'3:00 PM',lines=[...x.left.map(r=>'NO LABEL: '+(r.name||r.id)+' · '+r.id+' · '+r.why),...x.stopped.map(r=>'STOPPED ON PURPOSE: '+(r.name||r.id)+' · '+r.id+' · '+r.why)];
 const jobs=await transaction(async s=>{const out=[];for(const to of emails.alertRecipients())out.push(await emails.enqueue(s,{id:'label-deadline-'+t.date+'-'+(kind==='billing'?'billing':m)+'-'+to.replace(/[^a-z0-9]/g,'').slice(0,20),kind:'staff_alert',to,related_id:'label-deadline',subject:kind==='billing'?'💳 Shippo card declined: '+x.left.length+' label'+(x.left.length===1?'':'s')+' waiting':kind==='over20'?'⛔ Label over $20 needs you: '+x.left.map(r=>r.name||r.id).join(', ').slice(0,80):(x.left.length?'⛔ '+x.left.length+' paid order'+(x.left.length===1?'':'s')+' still need a label':'🏷️ All labels bought · '+x.stopped.length+' stopped on purpose')+' · '+when,content:emails.template('Label check · '+when,[kind==='billing'?'Shippo could not charge the card, so no labels can be bought. Fix the card in Shippo under Settings, Billing. Then tap Buy them now on Packing Check.':'Every paid order must have a label by 4 PM.',...lines,'Open Packing Check to fix them: '+(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'')+'/store-next/packing.html'],null,null)}));return out.filter(Boolean)});
 for(const j of jobs)await emails.safeDispatch(j);
 if(x.left.length){try{await require('./web-push.cjs').sendAll({title:kind==='billing'?'💳 Shippo card declined':kind==='over20'?'⛔ Label over $20 needs you':'⛔ '+x.left.length+' order'+(x.left.length===1?'':'s')+' still need a label',body:x.left.slice(0,4).map(r=>(r.name||r.id)+': '+r.why).join(' · ').slice(0,180),url:'/store-next/packing.html'})}catch{}}}
// For Packing Check: today's status.
async function route(path,body,h,method,{session}){if(path!=='/admin/label-deadline')return null;await transaction(s=>session(s,h));
 if(method==='POST'&&body?.run===true){const r=await run({force:true});return{status:200,headers:{},body:{...r,state:await state()}}}
 const x=await state(),t=et(),{todo,stopped}=sort(await transaction(s=>s.list('orders')));
 return{status:200,headers:{},body:{today:t.date,minute:t.min,opens:START_MIN,deadline:END_MIN,state:x.date===t.date?x:null,need:todo.map(o=>({id:o.id,name:o.customer?.name||'',state:o.customer?.state||'',paid:o.paid,svc:defaultService(o),why:x.date===t.date&&x.failed?.[o.id]||''})),stopped:stopped.map(r=>({id:r.o.id,name:r.o.customer?.name||'',why:r.why}))}}}
const refusedOrBilling=o=>billingStop(o)||carrierStop(o);
module.exports={BILLING,run,route,sort,doNotShip,defaultService,buyOne,refused,refusedOrBilling,state,NAME,_et:et};
