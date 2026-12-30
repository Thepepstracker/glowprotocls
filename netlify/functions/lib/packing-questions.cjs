'use strict';
// Packing questions (Jonah, 4 Dec 2026: "this packing area is getting out of hand … the problems need to be able to fix
// themselves or ask questions to fix the problem").
//
// The label run fixes what it can by itself (another carrier when one will not take the box; the cheapest label up to $19.99)
// and logs it. Everything it cannot decide becomes ONE question with answer buttons, at the top of Packing Check. A new
// question also goes to every staff phone and computer that has alerts on (and a text, once Twilio is set up), once.
//
// Kinds:
//   over20        the cheapest label is over $20          → Buy it · Hold it
//   no_carrier    no carrier would take the box           → Try again · Hold (fix the address)
//   no_label      the label run could not buy it          → Try again · Hold
//   shippo_check  Shippo may already have a label         → I checked, go ahead · Hold
//   billing       Shippo refused for billing (one card)   → I fixed it, try now
//   voided        old label voided, no label now          → Buy new label · Hold
//   never_scanned label made, UPS never got the box       → It's here, ships today · Already dropped off · Can't find it (new label)
//   missing_email a customer emailed about a missing, broken or wrong item and the email helper could not send the
//                 replacement itself (or left it for Jonah)    → Sent it · Not needed (Jonah, 5 Dec 2026: "make sure the missing
//                 item and stuff like that gets sent over to the packing area")
//   held_item     a box left while something in it was still on hold (Waiting on) → Yes, it went in · No, still owed
//   held_box      an extra box for a held item, not confirmed as owed            → Yes, it went in · No, still owed (Jonah, 28 Dec 2026)
//   ups_problem   UPS says something is wrong (bad address, damaged, held, returning) → Open tracking · On it · Not a problem
// "Hold" adds a DO NOT SHIP staff note, which the label run already respects (a later "OK TO SHIP" note clears it).
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const NOSCAN_UNTIL=30*86400;
// 6 PM Eastern on the first weekday after the day the label was made (the page's red "never scanned" box uses the same).
function etParts(ts){const o={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hour12:false}).formatToParts(new Date(ts*1000)).forEach(p=>o[p.type]=p.value);return o}
function noScanDeadline(ts){const p=etParts(ts);let d=new Date(Date.UTC(+p.year,+p.month-1,+p.day,12));do{d=new Date(d.getTime()+86400000)}while(d.getUTCDay()===0||d.getUTCDay()===6);
 const guess=Math.floor(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),23)/1000);return guess-((+etParts(guess).hour%24)-18)*3600}
const first=n=>{const p=String(n||'').trim().split(/\s+/);return p.length>1?p[0]+' '+p.at(-1)[0].toUpperCase()+'.':p[0]||'Customer'};
const where=c=>[c?.city,c?.state].filter(Boolean).join(', ');
const money=c=>'$'+(c/100).toFixed(2);
const isLive=o=>o&&o.is_test===false&&!o.legacy_import&&!o.replacement&&!o.manual;
const days=t=>Math.max(1,Math.round((now()-t)/86400));

// Every question that should be open right now, from the label run and the orders themselves.
function wanted(orders,dl,manuals=[],inbox=[],offIds=new Set()){
 const out=[],by=new Map(orders.map(o=>[o.id,o])),ld=require('./label-deadline.cjs');
 const {todo,stopped}=ld.sort(orders);
 const today=dl&&dl.date===ld._et().date?dl:null;
 let billing=[];
 for(const o of todo){const why=today?.failed?.[o.id]||'';if(!why)continue;const c=o.customer||{},who=first(c.name),at=where(c);
  if(/billing issue|payment method/i.test(why)){billing.push(o);continue}
  if(/over \$20/.test(why)){const q=today.quotes?.[o.id];out.push({kind:'over20',order_id:o.id,name:c.name||'',title:who+' · '+at,body:'Cheapest label is '+(q?(ld.NAME[q.svc]||q.svc)+' '+money(q.cents):why.replace(/, over \$20: needs you/,''))+'. Buy it anyway?',options:[{key:'buy',label:'Buy it'+(q?' '+money(q.cents):''),style:'go'},{key:'hold',label:'Hold it'}],key:'over20:'+o.id+':'+(q?.cents||'')});continue}
  if(/^No carrier would take it/.test(why)){out.push({kind:'no_carrier',order_id:o.id,name:c.name||'',title:who+' · '+at,body:why+' Check the address, then try again.',options:[{key:'retry',label:'Try again',style:'go'},{key:'hold',label:'Hold — fix address'}],key:'no_carrier:'+o.id});continue}
  out.push({kind:'no_label',order_id:o.id,name:c.name||'',title:who+' · '+at,body:'No label yet: '+why.slice(0,160),options:[{key:'retry',label:'Try again',style:'go'},{key:'hold',label:'Hold it'}],key:'no_label:'+o.id})}
 if(billing.length)out.push({kind:'billing',order_id:'',name:'',title:'Shippo won’t buy labels: billing',body:billing.length+' label'+(billing.length===1?'':'s')+' waiting ('+billing.slice(0,4).map(o=>first(o.customer?.name)).join(', ')+(billing.length>4?'…':'')+'). Fix the card in Shippo → Settings → Billing. They buy by themselves after.',options:[{key:'shippo',label:'Open Shippo',href:'https://apps.goshippo.com/settings/billing'},{key:'retry',label:'I fixed it — try now',style:'go'}],key:'billing:'+(today?.date||'')});
 for(const r of stopped){if(!/^Needs a look in Shippo first/.test(r.why))continue;const c=r.o.customer||{};
  out.push({kind:'shippo_check',order_id:r.o.id,name:c.name||'',title:first(c.name)+' · '+where(c),body:r.why.replace(/^Needs a look in Shippo first: ?/,'').slice(0,180)+' Look in Shippo for '+r.o.id+' first.',options:[{key:'retry',label:'Checked — go ahead',style:'go'},{key:'hold',label:'Hold it'}],key:'shippo_check:'+r.o.id})}
 // A voided label is never bought again by itself (so a void can't loop): ask once (Carrie Woolever, 4 Dec 2026).
 for(const r of stopped){if(!/^Its label was voided/.test(r.why))continue;const c=r.o.customer||{};
  out.push({kind:'voided',order_id:r.o.id,name:c.name||'',title:first(c.name)+' · '+where(c),body:'Its old label was voided and it has no label now. Buy a new one?',options:[{key:'buynew',label:'Buy new label',style:'go'},{key:'hold',label:'Hold it'}],key:'voided:'+r.o.id+':'+(r.o.label_gen||2)})}
 // Labels UPS never received: past 6 PM Eastern the next weekday after the label, no scan, not delivered. Same rules as the
 // red box on Packing Check: a box already sent again by hand, or a packed USPS box (USPS often never scans), is not asked about.
 for(const o of orders){if(!isLive(o)||o.status!=='shipped')continue;const sh=o.shipment||{},d=o.delivery||{},t=o.track||{},made=sh.label_created_at||0;
  if(!made||now()<=noScanDeadline(made)||made<now()-NOSCAN_UNTIL)continue;
  if(manuals.some(m=>m.order_id===o.id&&m.status!=='canceled'&&(m.label_url||m.tracking)&&(m.created||0)>=made))continue;
  // Not packed yet and its label is under 7 days old: it is still on the packing list, so pack it; don't ask where it is.
  if(!o.packed&&made>now()-7*86400)continue;
  if(/usps/i.test(String(sh.carrier||sh.carrier_name||sh.service||''))&&o.packed)continue;if(d.first_scan_at||d.delivered||t.first_scan_at||['in_transit','delivered','out_for_delivery'].includes(t.state)||['in_transit','delivered','out_for_delivery'].includes(d.state))continue;
  const c=o.customer||{};out.push({kind:'never_scanned',order_id:o.id,name:c.name||'',title:first(c.name)+' · '+where(c),body:'Label made '+days(made)+' day'+(days(made)===1?'':'s')+' ago and '+(sh.carrier_name||'UPS')+' never got the box. Where is it?',options:[{key:'here',label:'It’s here — ships today',style:'go'},{key:'dropped',label:'Already dropped off'},{key:'lost',label:'Can’t find it — new label',style:'warn'}],key:'never_scanned:'+o.id+':'+(o.label_gen||1)})}
 // Missing / broken / wrong items from email that no replacement box covers yet: the email helper tried and was refused, or
 // left it for Jonah. A replacement made since (by hand or by the helper) for that order closes it by itself.
 const ITEM=/\b(missing|broke|broken|crack|cracked|leak|leaking|wrong (item|product|one)|did ?n[o']?t (get|receive|come)|never (got|received|came)|was ?n[o']?t in|not in (the|my) (box|package)|damaged|shattered)\b/i;
 // 14 days, not 4 (Jonah, 7 Dec 2026: missing-item emails must reach Packing and get sent): it stays until someone taps Sent it /
 // Not needed, or a replacement box or hand-sent box for that order shows up.
 for(const r of inbox){if((r.at||0)<now()-14*86400)continue;const acts=r.actions||[];
  if(acts.some(a=>a.tool==='ship_replacement'&&a.ok))continue;
  const tried=acts.find(a=>a.tool==='ship_replacement'&&!a.ok);
  if(!tried&&!(r.needs_jonah&&ITEM.test(String(r.question||'')+' '+String(r.reason||''))))continue;
  const oid=String(tried?.order_id||named(r,by)||(r.orders||[])[0]||'');const o=oid&&by.get(oid);
  if(o&&(o.replacements||[]).some(x=>(x.created||0)>=(r.at||0)-600))continue;
  if(oid&&manuals.some(m=>m.order_id===oid&&m.status!=='canceled'&&(m.created||0)>=(r.at||0)-600))continue;
  const c=o?.customer||{},nm=r.name||c.name||r.to||'Customer';
  out.push({kind:'missing_email',at:r.at||0,order_id:oid,name:nm,title:first(nm)+(where(c)?' · '+where(c):'')+(oid?' · '+oid:''),
   body:'Emailed: “'+String(r.question||r.subject||'').replace(/\s+/g,' ').slice(0,150)+'” '+(tried?'Not sent by itself: '+String(tried.said||'').slice(0,110):'Left for you to decide.')+' Pack what is missing and send it.',
   options:[{key:'sent',label:'Sent it',style:'go'},{key:'notneeded',label:'Not needed'}],key:'missing_email:'+String(r.id||r.in_reply_to||'').slice(0,60)})}
 // Did it go in the box? See waiting-on.cjs. No extra box and no label until this is answered.
 const W=require('./waiting-on.cjs'),YN=[{key:'went',label:'Yes, it went in',style:'go'},{key:'owed',label:'No, still owed'}],itemsText=l=>l.map(i=>i.quantity+'× '+String(i.name||'').replace(' · ',' ')).join(', ');
 const left=o=>{const d=o.delivery||{};return d.state==='delivered'||d.delivered?'box was delivered':(d.first_scan_at||(o.track||{}).first_scan_at)?'box is with '+((o.shipment||{}).carrier_name||'UPS'):'box is packed'};
 for(const a of W.askList(orders,offIds)){const o=a.order,c=o.customer||{};
  out.push({kind:'held_item',order_id:o.id,name:c.name||'',waiting_id:a.waiting_id,title:first(c.name)+' · '+where(c),body:itemsText(a.lines)+' was on hold and this '+left(o)+'. Did it go in the box anyway?'+(a.here?' It is in stock now, so No makes its own box.':''),options:YN,key:'held_item:'+o.id+':'+a.waiting_id+(a.here?':here':'')})}
 for(const m of manuals){if(!W.unsure(m))continue;const o=by.get(m.order_id),c=m.to||{};
  out.push({kind:'held_box',order_id:m.order_id||m.id,box_id:m.id,name:c.name||'',title:first(c.name)+' · '+where(c),body:'There is an extra box for '+itemsText(m.items||[])+(o?', and the main '+left(o):'')+'. Did it already go in the main box?',options:[YN[0],{key:'owed',label:'No, send it'}],key:'held_box:'+m.id})}
 // UPS problems (Jonah, 6 Dec 2026: "UPS problem alerts"): UPS (or USPS) says something is wrong with a box on its way — a bad
 // address, damaged, held, returning to us, a missed delivery. Same day, as a question with UPS's own words.
 for(const o of orders){if(!isLive(o)||o.status!=='shipped')continue;const p=upsProblem(o);if(!p)continue;const c=o.customer||{},tr=o.shipment?.tracking||o.tracking||'';
  out.push({kind:'ups_problem',order_id:o.id,name:c.name||'',title:first(c.name)+' · '+where(c),body:(o.shipment?.carrier_name||'UPS')+' says: “'+p.text+'”'+(p.at?' ('+days(p.at)+' day'+(days(p.at)===1?'':'s')+' ago)':'')+'. Call or check the tracking, fix it, then tap On it.',
   options:[{key:'ups',label:'Open tracking',href:trackUrl(tr)},{key:'onit',label:'On it',style:'go'},{key:'fine',label:'Not a problem'}],key:'ups_problem:'+o.id+':'+p.sig})}
 return dedupe(out)}
// The order the customer wrote in the email ("GLP – F987805483", "glp-f987805483") when it is a real order. Their newest
// order under that email is only a guess: Esperanza wrote about F987805483 from the email on Briana's order (7 Dec 2026).
function named(r,by){const m=String(r.question||'').toUpperCase().match(/\b(GLP|ZDR|PEP)\s*[-–—]?\s*([0-9A-F]{10})\b/);if(!m)return '';const id=m[1]+'-'+m[2];return by.has(id)?id:''}
// Several emails about the same order (or from the same person) are one question: the newest, with how many came in.
function dedupe(list){const seen=new Map(),out=[];
 for(const q of [...list.filter(q=>q.kind!=='missing_email'),...list.filter(q=>q.kind==='missing_email').sort((a,b)=>(b.at||0)-(a.at||0))]){if(q.kind!=='missing_email'){out.push(q);continue}const k=q.order_id||q.name;const was=seen.get(k);
  if(!was){seen.set(k,q);out.push(q);continue}was.more=(was.more||1)+1}
 for(const q of out)if(q.more){q.body=q.body.replace(/^Emailed: /,'Emailed '+q.more+' times. Newest: ')}
 return out}
const PROBLEM_SUB=new Set(['address_issue','contact_carrier','delivery_attempted','location_inaccessible','notice_left','package_damaged','package_held','pickup_available','return_to_sender','package_disposed','package_undeliverable','package_lost','reschedule_delivery']);
const PROBLEM_TEXT=/(exception|address (could not|cannot|can.t|is incorrect|issue)|incorrect address|damaged|returned? to (the )?sender|returning to (the )?sender|refused|undeliverable|delivery attempt|missed delivery|held (at|for)|action required|lost)/i;
function upsProblem(o){for(const t of [o.delivery,o.track]){if(!t||t.state==='delivered'||t.delivered)continue;const text=String(t.status_text||t.details||'').trim(),sub=String(t.sub||'');
  if(t.state==='exception'||PROBLEM_SUB.has(sub)||PROBLEM_TEXT.test(text))return{text:(text||sub.replace(/_/g,' ')||'There is a problem with this package').slice(0,160),at:t.last_at||t.checked_at||0,sig:(sub||t.state||'x').replace(/[^a-z_]/g,'').slice(0,30)}}
 return null}
const trackUrl=n=>{const t=String(n||'').replace(/\s+/g,'').toUpperCase();return /^(9[0-9]{15,25}|[A-Z]{2}[0-9]{9}US)$/.test(t)?'https://tools.usps.com/go/TrackConfirmAction?tLabels='+encodeURIComponent(t):'https://www.ups.com/track?loc=en_US&tracknum='+encodeURIComponent(t)};

// Sync the stored questions with what is true now. New ones are announced once. Answered ones stay answered (snoozed)
// until their "until"; one that is no longer true closes by itself.
async function scan({notify=true}={}){
 const {orders,dl,manuals,inbox,offIds}=await transaction(async s=>({offIds:new Set((await s.list('products')).filter(p=>p.sold_out===true||p.active===0||p.active===false).map(p=>Number(p.id))),orders:await (s.listLite?s.listLite('orders'):s.list('orders')),dl:await s.get('integrations','label_deadline'),manuals:await s.list('manual_shipments'),inbox:await s.list('inbox_replies').catch(()=>[])}));
 const want=wanted(orders,dl,manuals,inbox,offIds);
 const fresh=await transaction(async s=>{const have=await s.list('packing_questions'),keys=new Set(want.map(w=>w.key)),out=[];
  for(const q of have){if(q.status==='open'&&!keys.has(q.key)){q.status='gone';q.closed_at=now();await s.put('packing_questions',q.id,q)}
   if(q.status!=='open'&&(q.closed_at||q.answered_at||0)<now()-14*86400)await s.remove('packing_questions',q.id)}
  for(const w of want){const id=w.key.replace(/[^A-Za-z0-9:_-]/g,'').slice(0,80);const q=await s.get('packing_questions',id);
   if(q&&q.status==='open'){Object.assign(q,{title:w.title,body:w.body,options:w.options});await s.put('packing_questions',id,q);continue}
   if(q&&q.status==='answered'&&(q.until||0)>now())continue;
   const n={id,...w,status:'open',created:now(),notified:0};await s.put('packing_questions',id,n);out.push(n)}
  return out});
 // "UPS never got the box" waits quietly on Packing Check; only questions that stop a label are announced (4 Dec 2026).
 const loud=fresh.filter(q=>q.kind!=='never_scanned');if(notify&&loud.length)await announce(loud);
 return{open:want.length,new:fresh.length}}

async function announce(qs){
 const title='❓ Packing needs you'+(qs.length>1?' ('+qs.length+')':''),body=qs.slice(0,3).map(q=>q.title+': '+q.body).join('\n').slice(0,220);
 try{await require('./web-push.cjs').sendAll({title,body,url:'/store-next/packing.html#needs',tag:'packing-q'})}catch{}
 // Text to Jonah's phone once Twilio is set up (TWILIO_* and PACKING_TEXT_TO in the host's settings).
 const to=String(process.env.PACKING_TEXT_TO||'').trim();
 if(to){try{await require('./auto-invoice.cjs').sendText(to,title+'\n'+body+'\n'+(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'')+'/store-next/packing.html#needs')}catch{}}
 await transaction(async s=>{for(const q of qs){const x=await s.get('packing_questions',q.id);if(x){x.notified=now();await s.put('packing_questions',q.id,x)}}})}

async function holdNote(s,id,who,why){const o=await s.get('orders',id);if(!o)bad('Order not found.',404);
 o.staff_notes=[...(o.staff_notes||[]),{text:'DO NOT SHIP — held from Packing ('+why+')',author:who,created:now()}];await s.put('orders',id,o)}

// A staff buy that found only a label over $20 (or no carrier): put it on today's label-run list, so the usual question
// ("Buy it $21.40 · Hold it") shows instead of a dead end.
async function keepQuote(id,r){const ld=require('./label-deadline.cjs'),d=ld._et().date;
 await transaction(async s=>{const x=await s.get('integrations','label_deadline')||{id:'label_deadline'};if(x.date!==d)Object.assign(x,{date:d,bought:[],failed:{},alerts:[],runs:0,fixes:[],quotes:{},gaveup:{},told:[]});
  x.failed={...(x.failed||{}),[id]:r.why};if(r.over20)x.quotes={...(x.quotes||{}),[id]:{svc:r.svc,cents:r.cents}};await s.put('integrations','label_deadline',x)})}

// One answer. Returns what happened, in plain words, for the toast.
async function answer(id,key,who,h={}){
 const q=await transaction(s=>s.get('packing_questions',String(id||'')));if(!q)bad('That question is already gone.',404);
 if(q.status!=='open')return{ok:true,already:true,said:'Already answered.'};
 if(!q.options.some(o=>o.key===key))bad('Unknown answer.');
 const ld=require('./label-deadline.cjs'),shippo=require('./shippo.cjs');let said='',until=now()+86400;
 if(key==='hold'){await transaction(s=>holdNote(s,q.order_id,who,q.kind==='no_carrier'?'fix the address':q.kind==='over20'?'label over $20':'needs a look'));said='Held. It gets no label until a note says OK TO SHIP.';until=now()+30*86400}
 else if(key==='buy'&&q.kind==='over20'){const dl=await ld.state(),qt=dl.quotes?.[q.order_id];if(!qt)bad('The price is gone. Tap Try again on its card.',409);
  const r=await shippo.buy(q.order_id,{manual:true,servicelevel:qt.svc,override:true});if(r.status!=='synced')bad('Not bought: '+(r.message||r.status),409);said='Bought '+(ld.NAME[qt.svc]||qt.svc)+' '+money(qt.cents)+'. It prints by itself.'}
 else if(key==='retry'&&q.kind==='billing'){const r=await ld.run({force:true});said=r.bought?'Bought '+r.bought+' label'+(r.bought===1?'':'s')+'.':'Still not bought: '+(r.left?'Shippo is still refusing.':'nothing waiting.');if(!r.bought&&r.left)bad(said,409)}
 else if(key==='retry'){await transaction(async s=>{const x=await s.get('integrations','label_deadline');if(x?.gaveup)delete x.gaveup[q.order_id];if(x?.failed)delete x.failed[q.order_id];if(x)await s.put('integrations','label_deadline',x)});
  const o=await transaction(s=>s.get('orders',q.order_id));const r=await ld.buyOne(o,shippo);if(!r.ok)bad('Still no label: '+r.why,409);said='Label bought ('+(ld.NAME[r.svc]||r.svc)+'). It prints by itself.'}
 else if(key==='buynew'&&q.kind==='voided'){const o=await transaction(s=>s.get('orders',q.order_id));const r=await ld.buyOne(o,shippo,{byHand:true});
  if(!r.ok){await keepQuote(q.order_id,r);bad('Not bought: '+r.why+(r.over20?' It is now a question with a Buy it button.':''),409)}
  said='New '+(ld.NAME[r.svc]||r.svc)+' label bought'+(r.over16?' ($'+(r.over16/100).toFixed(2)+', nothing under $15.99)':'')+'. It prints by itself.'}
 else if(key==='here'){said='OK. Pack it and drop it off today. Asking again tomorrow if UPS still has not scanned it.';until=now()+30*3600}
 else if(key==='dropped'){said='OK. Asking again in 3 days if UPS still has not scanned it.';until=now()+3*86400}
 else if(key==='lost'){ // Void the old label (Shippo refunds it) and buy a new one at the shipping rule's service.
  const v=await require('./store-core.cjs').handle({path:'/admin/shippo/void-label',method:'POST',headers:h,body:{id:q.order_id,confirm:q.order_id}});if(v.status!==200)bad('Not voided: '+(v.body?.error||v.status),409);
  const o=await transaction(s=>s.get('orders',q.order_id)),r=await ld.buyOne(o,shippo,{byHand:true});if(!r.ok)await keepQuote(q.order_id,r);
  said=r.ok?'Old label voided (Shippo refunds it). New '+(ld.NAME[r.svc]||r.svc)+' label bought; it prints by itself.':'Old label voided. New label not bought yet: '+r.why;until=now()+3*86400}
 else if(q.kind==='held_item'&&(key==='went'||key==='owed')){const r=await transaction(s=>require('./waiting-on.cjs').wentIn(s,q.order_id,q.waiting_id,key==='went',who));said=r.already?'Already answered.':key==='went'?'Got it. Nothing more is owed on it.':r.box?'OK. Its own box is on Packing, ready for a label.':'OK. It stays owed, and its own box is made when it is here.';until=now()+60}
 else if(q.kind==='held_box'&&(key==='went'||key==='owed')){const r=await transaction(s=>require('./waiting-on.cjs').boxAnswer(s,q.box_id,key==='went',who));said=r.already?'Already answered.':key==='went'?'Got it. The extra box is canceled.':'OK. The box is ready for a label.';until=now()+60}
 else if(key==='sent'&&q.kind==='missing_email'){said='OK, marked as sent.';until=now()+30*86400}
 else if(key==='notneeded'&&q.kind==='missing_email'){said='OK, cleared.';until=now()+30*86400}
 else if(key==='onit'&&q.kind==='ups_problem'){said='OK. Asking again in 2 days if UPS still shows a problem.';until=now()+2*86400}
 else if(key==='fine'&&q.kind==='ups_problem'){said='OK, cleared.';until=now()+30*86400}
 else if(key==='shippo'||key==='ups')return{ok:true,said:''};
 await transaction(async s=>{const x=await s.get('packing_questions',q.id);if(!x)return;Object.assign(x,{status:'answered',answer:key,by:who,answered_at:now(),until});await s.put('packing_questions',x.id,x)});
 return{ok:true,said}}

async function view(){const dl=await require('./label-deadline.cjs').state(),today=require('./label-deadline.cjs')._et().date;
 return transaction(async s=>{const all=await s.list('packing_questions');return{
  questions:all.filter(q=>q.status==='open').sort((a,b)=>(a.created||0)-(b.created||0)).map(q=>({id:q.id,kind:q.kind,order_id:q.order_id,title:q.title,body:q.body,options:q.options,created:q.created})),
  fixed:(dl.date===today?dl.fixes||[]:[]).slice(-20).reverse(),
  answered:all.filter(q=>q.status==='answered'&&(q.answered_at||0)>now()-86400).map(q=>({id:q.id,title:q.title,answer:(q.options.find(o=>o.key===q.answer)||{}).label||q.answer,by:q.by,at:q.answered_at})),
  texting:!!String(process.env.PACKING_TEXT_TO||'').trim()&&require('./auto-invoice.cjs').status({}).texting}})}

async function route(path,body,h,method,{session}){
 if(path!=='/admin/packing/questions'&&path!=='/admin/packing/answer')return null;
 const who=await transaction(async s=>{const sid=await session(s,h);return (await s.get('sessions',sid))?.staff_id||'owner'});
 const ok=b=>({status:200,headers:{},body:b});
 if(path==='/admin/packing/questions'&&method==='GET')return ok(await view());
 if(path==='/admin/packing/questions'&&method==='POST'){await scan({notify:false});return ok(await view())}
 if(path==='/admin/packing/answer'&&method==='POST'){const r=await answer(String(body.id||''),String(body.key||''),who,h);await scan({notify:false});return ok({...r,...await view()})}
 bad('Not found.',404)}

module.exports={wanted,scan,answer,view,route,upsProblem};
