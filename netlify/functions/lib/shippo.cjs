'use strict';
// Shippo: buys the UPS label for every live, staff-verified paid order, saves the tracking number
// and sends the customer's "label created" email. One label per order, never two:
//  - every attempt holds a lease in the outbox and records when the purchase request started;
//  - before buying, recent Shippo labels are searched for this order's tag (metadata "GLOW:<order>");
//  - if a purchase may have reached Shippo but the answer was lost, the order stops for review.
// Secrets live only in Netlify: SHIPPO_API_TOKEN and the ship-from address SHIPPO_FROM_*.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),emails=require('./store-email.cjs'),tracker=require('./order-tracking.cjs'),guard=require('./box-protect.cjs'),{lines:addressLines}=require('./address-lines.cjs');
const now=()=>Math.floor(Date.now()/1000),fail=(m,extra={})=>{throw Object.assign(new Error(m),{status:502},extra)}; // status: show the reason to staff instead of a generic error
const API='https://api.goshippo.com';
// soft_cap_cents: Jonah's price check (24 Oct 2026: $15; 23 Nov 2026: "anything to 15.99 can be bought", so $15.99). A label over it is never bought unless the owner signs off (override).
const DEFAULTS={servicelevel:'ups_second_day_air',parcel:{length:8,width:6,height:4,weight_lb:1},max_label_cents:6000,daily_limit:60,soft_cap_cents:1599};
// The saved value may have extra text pasted around the token; use only the token itself.
const token=()=>{const v=process.env.SHIPPO_API_TOKEN||'';const m=v.match(/shippo_(?:live|test)_[A-Za-z0-9]{20,}/);if(m)return m[0];const t=v.trim();return /^[\x21-\x7e]{8,300}$/.test(t)?t:''};
const tokenProblem=()=>{const v=process.env.SHIPPO_API_TOKEN||'';if(!v)return '';if(token())return '';return 'SHIPPO_API_TOKEN in Netlify does not hold a Shippo token (it is '+v.length+' characters and has no shippo_live_ key in it). Replace its value with only the API token from Shippo > Settings > API.'};
const configured=()=>!!token()&&!!fromAddress();
const fingerprint=()=>crypto.createHash('sha256').update(token()).digest('hex');
const testToken=()=>/^shippo_test_/.test(token());
const tag=id=>'GLOW:'+id;
// After a label is voided (4 Dec 2026, Carrie Woolever), the next one gets its own tag so the voided one is never picked up again.
const voided=o=>!!(o?.label_refund&&(!o.shippo_transaction_id||o.label_refund.transaction===o.shippo_transaction_id)); // label voided, refund asked
const labelGen=o=>o.label_gen||(o.label_refund?2:1),labelTag=o=>tag(o.id)+(labelGen(o)>1?':G'+labelGen(o):'');
const money=c=>'$'+(c/100).toFixed(2);
const svcName=r=>((r?.provider||'')+' '+(r?.servicelevel?.name||r?.servicelevel?.token||'')).trim();
function priceCheck(cents,cfg,override,rate,o=null){const g=guard.on(o),fee=g?guard.feeCents(rate):0;if(cents>cfg.soft_cap_cents&&!override)fail('Price check: this label costs '+money(cents)+' ('+svcName(rate)+')'+(g?' with a signature'+(fee?' and '+guard.money(o.protect.insure_cents)+' of insurance ('+money(fee)+' of the price)':''):'')+', over the '+money(cfg.soft_cap_cents)+' limit. Nothing was bought. The owner can override.',{definite:true,price_check:true,cents,service:svcName(rate)})}
function fromAddress(){const e=process.env;if(!e.SHIPPO_FROM_STREET1||!e.SHIPPO_FROM_CITY||!e.SHIPPO_FROM_STATE||!e.SHIPPO_FROM_ZIP)return null;return{name:e.SHIPPO_FROM_NAME||'Glow Lab',...(e.SHIPPO_FROM_COMPANY?{company:e.SHIPPO_FROM_COMPANY}:{}),street1:e.SHIPPO_FROM_STREET1,...(e.SHIPPO_FROM_STREET2?{street2:e.SHIPPO_FROM_STREET2}:{}),city:e.SHIPPO_FROM_CITY,state:e.SHIPPO_FROM_STATE,zip:e.SHIPPO_FROM_ZIP,country:'US',phone:e.SHIPPO_FROM_PHONE||'',email:fromEmail()}}
// USPS refuses a label without a sender email; fall back to the store's reply-to / from address (24 Oct 2026).
function fromEmail(){const e=process.env;for(const v of [e.SHIPPO_FROM_EMAIL,e.STORE_EMAIL_REPLY_TO,e.STORE_EMAIL_FROM]){const m=String(v||'').match(/[^\s<>@"]+@[^\s<>@"]+\.[^\s<>@"]+/);if(m)return m[0]}return ''}
function settings(r){const p=r?.parcel||{};return{servicelevel:r?.servicelevel||DEFAULTS.servicelevel,carrier_account:r?.carrier_account||'',parcel:{length:p.length||DEFAULTS.parcel.length,width:p.width||DEFAULTS.parcel.width,height:p.height||DEFAULTS.parcel.height,weight_lb:p.weight_lb||DEFAULTS.parcel.weight_lb},max_label_cents:r?.max_label_cents||DEFAULTS.max_label_cents,daily_limit:r?.daily_limit||DEFAULTS.daily_limit,soft_cap_cents:r?.soft_cap_cents||DEFAULTS.soft_cap_cents}}
function status(r){const ok=configured(),same=ok&&r?.fingerprint===fingerprint();return{configured:ok,token_saved:!!process.env.SHIPPO_API_TOKEN,token_problem:tokenProblem(),from_saved:!!fromAddress(),test_mode:testToken(),connected:same,enabled:same&&r?.enabled===true&&!!r?.carrier_account&&(r.accounts||[]).some(a=>a.id===r.carrier_account),accounts:same?r.accounts||[]:[],checked_at:r?.checked_at||null,...settings(r)}}
async function request(route,body){
 if(!process.env.SHIPPO_API_TOKEN)fail('Save SHIPPO_API_TOKEN privately in Netlify first.');if(tokenProblem())fail(tokenProblem());
 let r;try{r=await fetch(API+route,{method:body?'POST':'GET',headers:{Authorization:'ShippoToken '+token(),'Content-Type':'application/json','Shippo-API-Version':'2018-02-08'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)})}catch(e){fail('Shippo could not be reached ('+String(e?.cause?.code||e?.name||'error')+': '+String(e?.cause?.message||e?.message||'').slice(0,120)+'). Check status before retrying.',{uncertain:true})}
 let data=null;try{data=await r.json()}catch{}
 if(!r.ok){const detail=data&&(data.detail||data.message||JSON.stringify(data).slice(0,200));fail('Shippo returned HTTP '+r.status+(detail?': '+detail:''),{definite:r.status>=400&&r.status<500})}
 if(!data)fail('Shippo returned an unexpected response.',{uncertain:true});return data;
}
async function check(){
 if(!fromAddress())fail('Save the ship-from address (SHIPPO_FROM_STREET1, CITY, STATE, ZIP, NAME, PHONE) privately in Netlify first.');
 const r=await request('/carrier_accounts/?results=100');if(!Array.isArray(r.results))fail('Shippo returned an unexpected carrier list.');
 return{fingerprint:fingerprint(),checked_at:now(),accounts:r.results.filter(a=>a.active!==false&&String(a.carrier||'').toLowerCase()==='ups').map(a=>({id:String(a.object_id),name:'UPS'+(a.account_id?' · '+String(a.account_id).slice(-6):'')+(a.carrier_name&&a.carrier_name!=='UPS'?' · '+String(a.carrier_name).slice(0,40):'')}))};
}
const eligible=o=>!o?.box_into&&o?.is_test===false&&o.status==='paid'&&!!o.paid&&!o.balance_due_cents&&!o.refund_due_cents&&!o.shipstation_needs_review&&!o.shippo_needs_review&&!o.shippo_transaction_id;
// A voided label (refund asked) can be replaced by a staff click, never by the automatic buyers (4 Dec 2026).
const eligibleByHand=o=>eligible({...o,shippo_transaction_id:voided(o)?'':o?.shippo_transaction_id});
function toAddress(o){const c=o.customer,[line1,line2,...more]=addressLines(c.address,c.address2);if(more.length>1)fail('This address is too long for a label ('+[c.address,c.address2].filter(Boolean).join(', ')+'). Shorten it first. Nothing was bought.',{definite:true});return{name:String(o.gift?.to_name||c.name||'').slice(0,100),street1:line1,...(line2?{street2:line2}:{}),...(more[0]?{street3:more[0]}:{}),city:String(c.city||'').slice(0,60),state:String(c.state||'').slice(0,30),zip:String(c.zip||'').slice(0,20),country:'US',...(c.phone?{phone:String(c.phone).slice(0,30)}:{}),email:String(c.email||'').slice(0,120)}}
function shipmentBody(o,cfg){const p=cfg.parcel;return{address_from:fromAddress(),address_to:toAddress(o),parcels:[{length:String(p.length),width:String(p.width),height:String(p.height),distance_unit:'in',weight:String(p.weight_lb),mass_unit:'lb'}],metadata:tag(o.id),async:false,...guard.extra(o)}}
// Labels already bought for this order (searched by tag in the most recent Shippo labels).
async function existingLabels(id,meta=tag(id)){const found=[];for(let page=1;page<=3;page++){const r=await request('/transactions/?results=100&page='+page);if(!Array.isArray(r.results))fail('Shippo label list needs review.',{uncertain:true});for(const t of r.results)if(t.metadata===meta&&t.status==='SUCCESS')found.push(t);if(!r.next)break}return found}
// USPS (manual only, e.g. P.O. boxes UPS cannot reach) uses Shippo's USPS account, not the chosen UPS account.
const isUsps=t=>/^usps_/.test(String(t||''));
const pickRate=(rates,cfg)=>rates.find(r=>r.servicelevel?.token===cfg.servicelevel&&(isUsps(cfg.servicelevel)?/usps/i.test(String(r.provider||'usps')):(!r.carrier_account||r.carrier_account===cfg.carrier_account)));
function record(o,t,rate){const amount=Math.round(Number(rate?.amount||0)*100),svc=rate?.servicelevel?.token||rate?.servicelevel_token||'ups_second_day_air';return tracker.fromShippo(isUsps(svc)?'usps':'ups',svc,t.tracking_number,{ship_date:new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),source:'shippo',shippo_transaction_id:t.object_id,label_url:t.label_url||'',label_cost_cents:amount||null})}
async function finish(id,t,rate,protection=null){let job=null;const more=[];await transaction(async s=>{const stored=await s.get('orders',id);if(!stored||stored.status!=='paid')return;stored.status='shipped';stored.tracking=String(t.tracking_number).trim();stored.shipment=record(stored,t,rate);if(protection)stored.shipment.protection=protection;stored.shippo_status='label_bought';stored.shippo_message='';stored.shippo_transaction_id=t.object_id;stored.shippo_label_url=t.label_url||'';await s.put('orders',id,stored);job=await emails.queueUpdate(s,stored);for(const x of await require('./box-groups.cjs').follow(s,stored)){const j=await emails.queueUpdate(s,x);if(j)more.push(j)}});if(job)await emails.safeDispatch(job);for(const j of more)await emails.safeDispatch(j);return{status:'label_bought',tracking:t.tracking_number,label_url:t.label_url}}
// manual:true is a staff click on one order. It works while automatic buying is paused, so staff can
// pick which orders get labels; the every-minute worker still only buys when Shippo is turned on.
const MANUAL_SERVICES=['ups_second_day_air','ups_ground','ups_ground_saver','ups_3_day_select','ups_next_day_air_saver','ups_next_day_air','usps_priority','usps_ground_advantage'];
// servicelevel (manual only): buy this one label at another UPS service, e.g. Ground for nearby states.
// cap_cents (4 Dec 2026, Jonah: "if nothing can be done under 15, extend it to be under 20"): a higher price check for this
// one label, up to $19.99. Only the 4 PM label run uses it, after every service failed the normal $15.99 check.
async function buy(id,{manual=false,servicelevel='',override=false,cap_cents=0,auto=false}={}){
 const claim=await transaction(async s=>{
  const integration=await s.get('integrations','shippo'),st=status(integration);if(!st.enabled&&!(manual&&st.connected&&st.carrier_account&&st.accounts.some(a=>a.id===st.carrier_account)))return{status:'not_connected',message:manual?'Check the Shippo connection and choose the UPS account first.':'Connect and turn on Shippo in Shipping first.'};
  const o=await s.get('orders',id);if(!(eligible(o)||manual&&!auto&&eligibleByHand(o)))return{status:'blocked',message:'Only live, staff-verified paid orders without a label can get one.'};
  if(guard.on(o)&&(!manual||auto))return{status:'blocked',message:'Signature required is on for this order. Buy its label by hand on Packing Check.'};
  const own=require('./own-contact.cjs').match(o.customer);if(own){o.shippo_status='needs_review';o.shippo_message='Not bought: the ship-to '+own+' is Glow Lab’s own. Fix the customer’s '+own+' first.';await s.put('orders',id,o);return{status:'needs_review',message:o.shippo_message}}
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),count=await s.get('integrations','shippo-count-'+today)||{n:0};if(count.n>=st.daily_limit)return{status:'paused',message:'Daily label limit reached ('+st.daily_limit+'). Raise it in Shipping to buy more today.'};
  const key='shippo-'+id,q=await s.get('outbox',key)||{id:key,provider:'shippo',order_id:id,attempts:0};
  if(q.status==='synced'&&voided(o)&&!(q.after_void>=(o.label_refund.requested_at||0))){Object.assign(q,{status:'',attempts:0,purchase_started:false,after_void:now()})}
  if(q.status==='synced')return{status:'synced'};if(q.lease_until>now())return{status:'sending'};
  if(q.purchase_started&&q.status!=='failed')return{status:'needs_review',message:'A label purchase may have reached Shippo. Nothing more is bought until it is checked.'};
  q.lease=crypto.randomBytes(16).toString('hex');q.lease_until=now()+120;q.status='sending';q.attempts++;q.account_fingerprint=fingerprint();await s.put('outbox',key,q);
  const base=manual&&MANUAL_SERVICES.includes(servicelevel)?{...st,servicelevel}:st;return{o,q,key,cfg:manual&&Number.isInteger(cap_cents)&&cap_cents>base.soft_cap_cents&&cap_cents<=1999?{...base,soft_cap_cents:cap_cents}:base,today};
 });
 if(!claim.o)return claim;const{o,q,key,cfg,today}=claim;let outcome,started=false;
 const save=async patch=>transaction(async s=>{const c=await s.get('outbox',key);if(c?.lease!==q.lease)fail('Label attempt no longer active.');Object.assign(c,patch);await s.put('outbox',key,c)});
 try{
  const already=await existingLabels(id,labelTag(o));
  if(already.length>1)outcome={status:'needs_review',message:'Shippo already has '+already.length+' labels for this order. Void the extra one in Shippo.'};
  else if(already.length===1){outcome=await finish(id,already[0],already[0].rate&&typeof already[0].rate==='object'?already[0].rate:null);outcome.status='synced'}
  else{
   const shipment=await request('/shipments/',shipmentBody(o,withParcel(cfg,o.protect)));
   const rates=Array.isArray(shipment.rates)?shipment.rates:[];
   const rate=pickRate(rates,cfg);
   if(!rate){const why=(shipment.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300);fail('No '+cfg.servicelevel.replace(/_/g,' ')+' rate for this address.'+(why?' Shippo: '+why:''),{definite:true,review:true})}
   const missing=guard.problem(o,shipment,rate);if(missing)fail(missing+' Nothing was bought.',{definite:true,review:true});
   const cents=Math.round(Number(rate.amount)*100);if(!(cents>0)||cents-(guard.on(o)?guard.feeCents(rate):0)>cfg.max_label_cents)fail('Label price $'+(cents/100).toFixed(2)+' is over the $'+(cfg.max_label_cents/100).toFixed(2)+' limit. Raise the limit in Shipping or buy this one by hand.',{definite:true,review:true});
   priceCheck(cents,cfg,manual&&override,rate,o);
   await save({purchase_started:true,rate_id:rate.object_id,rate_cents:cents});started=true;
   const t=await request('/transactions/',{rate:rate.object_id,label_file_type:'PDF_4x6',metadata:labelTag(o),async:false});
   if(t.status==='SUCCESS'&&t.tracking_number){outcome=await finish(id,t,rate,guard.on(o)?guard.summary(o,rate):null);outcome.status='synced';await transaction(async s=>{const k='shippo-count-'+today,c=await s.get('integrations',k)||{id:k,n:0};c.n++;await s.put('integrations',k,c)})}
   else if(t.status==='ERROR'){await save({purchase_started:false});started=false;fail('Shippo could not buy the label: '+((t.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300)||'no reason given'),{definite:true,review:true})}
   else fail('Shippo has not finished the label yet ('+(t.status||'unknown')+'). It will be checked again.',{uncertain:true});
  }
 }catch(e){const pc=!!e.price_check,review=(pc&&!manual)||!!e.review||(started&&!e.definite);outcome={status:pc&&manual?'price_check':review?'needs_review':'failed',message:e.message,...(pc?{cents:e.cents,service:e.service,limit_cents:cfg.soft_cap_cents}:{})}}
 await transaction(async s=>{const c=await s.get('outbox',key);if(c?.lease!==q.lease)return;Object.assign(c,{status:outcome.status,message:outcome.message||'',lease_until:0,checked_at:now(),next_attempt:now()+Math.min(3600,60*2**Math.min(c.attempts,6))});await s.put('outbox',key,c);const stored=await s.get('orders',id);if(stored&&stored.status==='paid'){stored.shippo_status=outcome.status;stored.shippo_message=outcome.message||'';if(outcome.status==='needs_review')stored.shippo_needs_review=true;await s.put('orders',id,stored)}});
 return outcome;
}
// Dry run: everything up to the purchase, for every waiting paid order. Rates only; nothing is bought and no order changes.
async function dryRun(limit=25){
 const{cfg,orders}=await transaction(async s=>{const st=status(await s.get('integrations','shippo'));if(!st.connected)fail('Check the Shippo connection first.',409);if(!st.carrier_account)fail('Choose the UPS account first.',409);return{cfg:st,orders:(await s.list('orders')).filter(eligible).sort((a,b)=>(a.paid||0)-(b.paid||0)).slice(0,limit)}});
 let labels=[];for(let page=1;page<=3;page++){const r=await request('/transactions/?results=100&page='+page);if(!Array.isArray(r.results))break;labels=labels.concat(r.results);if(!r.next)break}
 const out=[];
 for(const o of orders){const row={id:o.id,name:o.customer?.name||'',city:o.customer?.city||'',state:o.customer?.state||'',zip:o.customer?.zip||''};
  try{const own=require('./own-contact.cjs').match(o.customer);if(own){row.result='would_stop';row.message='Ship-to '+own+' is Glow Lab’s own.';out.push(row);continue}
   const have=labels.filter(t=>t.metadata===labelTag(o)&&t.status==='SUCCESS');if(have.length){row.result='label_exists';row.message='Shippo already has '+have.length+' label(s); the store would reuse it, not buy.';row.tracking=have[0].tracking_number;out.push(row);continue}
   const shipment=await request('/shipments/',shipmentBody(o,withParcel(cfg,o.protect)));const rates=Array.isArray(shipment.rates)?shipment.rates:[];
   const rate=rates.find(r=>r.servicelevel?.token===cfg.servicelevel&&(!r.carrier_account||r.carrier_account===cfg.carrier_account));
   const why=(shipment.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300);
   if(!rate){row.result='would_stop';row.message='No '+cfg.servicelevel.replace(/_/g,' ')+' rate.'+(why?' Shippo: '+why:'');row.services=rates.map(r=>r.servicelevel?.token).filter(Boolean);row.ups=rates.filter(r=>/^ups_/.test(r.servicelevel?.token||'')).map(r=>({service:r.servicelevel.token,cents:Math.round(Number(r.amount)*100),days:r.estimated_days??r.days??null})).sort((a,b)=>a.cents-b.cents);out.push(row);continue}
   const cents=Math.round(Number(rate.amount)*100);row.cents=cents;row.days=rate.estimated_days??rate.days??null;row.service=(rate.provider||'UPS')+' '+(rate.servicelevel?.name||'');
   row.ups=rates.filter(r=>/^ups_/.test(r.servicelevel?.token||'')).map(r=>({service:r.servicelevel.token,cents:Math.round(Number(r.amount)*100),days:r.estimated_days??r.days??null})).sort((a,b)=>a.cents-b.cents);
   row.result=cents>0&&cents<=cfg.max_label_cents?'would_buy':'would_stop';if(row.result==='would_stop')row.message='$'+(cents/100).toFixed(2)+' is over the $'+(cfg.max_label_cents/100).toFixed(2)+' limit.';
   else if(cents>cfg.soft_cap_cents){row.result='price_check';row.message=money(cents)+' is over the '+money(cfg.soft_cap_cents)+' price check. Needs the owner to override.'}if(why)row.note=why;
  }catch(e){row.result='error';row.message=e.message}
  out.push(row)}
 const buy=out.filter(r=>r.result==='would_buy');
 return{checked_at:now(),enabled:cfg.enabled,servicelevel:cfg.servicelevel,parcel:cfg.parcel,from:{city:fromAddress()?.city,state:fromAddress()?.state,zip:fromAddress()?.zip},orders:out,would_buy:buy.length,total_cents:buy.reduce((n,r)=>n+r.cents,0)};
}
// Replacement label: one extra UPS label to the order's ship-to, for a missing or damaged item.
// Staff only. It never changes the order's status or emails the customer. The click key makes a
// double click buy one label, not two. Works while automatic buying is paused (connection must be checked).
async function replacement(id,{note='',key='',override=false}={}){
 note=String(note||'').trim().slice(0,140);key=String(key||'').replace(/[^A-Za-z0-9-]/g,'').slice(0,64);
 if(!note)fail('Say what is being replaced (for example "1 AICAR missing").',400);if(key.length<8)fail('Missing click key.',400);
 const okey='shippo-repl-'+key;
 const claim=await transaction(async s=>{
  const st=status(await s.get('integrations','shippo'));if(!st.connected||!st.carrier_account)fail('Check the Shippo connection and choose the UPS account first.',409);
  const o=await s.get('orders',id);if(!o)fail('Order not found.',404);if(o.is_test!==false)fail('Test orders cannot get a replacement label.',409);
  const own=require('./own-contact.cjs').match(o.customer);if(own)fail('The ship-to '+own+' is Glow Lab’s own. Fix the customer’s '+own+' first.',409);
  const prior=await s.get('outbox',okey);if(prior){if(prior.status==='synced')return{done:prior.result};fail('This replacement is already being bought or needs a check in Shippo. Nothing more was bought.',409)}
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),count=await s.get('integrations','shippo-count-'+today)||{n:0};if(count.n>=st.daily_limit)fail('Daily label limit reached ('+st.daily_limit+').',409);
  const n=(o.replacements||[]).length+1;await s.put('outbox',okey,{id:okey,provider:'shippo',order_id:id,status:'sending',started:now(),n});
  return{o,cfg:st,n,today};
 });
 if(claim.done)return{...claim.done,status:'already_bought'};
 const{o,cfg,n,today}=claim,meta=tag(id)+':R'+n;let started=false;
 try{
  const body=shipmentBody({...o,protect:null},cfg);body.metadata=meta;
  const shipment=await request('/shipments/',body);const rates=Array.isArray(shipment.rates)?shipment.rates:[];
  const rate=rates.find(r=>r.servicelevel?.token===cfg.servicelevel&&(!r.carrier_account||r.carrier_account===cfg.carrier_account));
  if(!rate)fail('No '+cfg.servicelevel.replace(/_/g,' ')+' rate for this address.',{definite:true});
  const cents=Math.round(Number(rate.amount)*100);if(!(cents>0)||cents>cfg.max_label_cents)fail('Label price $'+(cents/100).toFixed(2)+' is over the $'+(cfg.max_label_cents/100).toFixed(2)+' limit.',{definite:true});
  priceCheck(cents,cfg,override,rate);
  started=true;const t=await request('/transactions/',{rate:rate.object_id,label_file_type:'PDF_4x6',metadata:meta,async:false});
  if(t.status!=='SUCCESS'||!t.tracking_number)fail('Shippo could not buy the label: '+((t.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300)||t.status||'no reason given'),{definite:t.status==='ERROR'});
  const result={order_id:id,n,note,tracking:String(t.tracking_number),label_url:t.label_url||'',label_cost_cents:cents,service:'UPS '+(rate.servicelevel?.name||''),shippo_transaction_id:t.object_id,created:now()};
  await transaction(async s=>{const stored=await s.get('orders',id);stored.replacements=[...(stored.replacements||[]),result];await s.put('orders',id,stored);const q=await s.get('outbox',okey);q.status='synced';q.result=result;await s.put('outbox',okey,q);const k='shippo-count-'+today,c=await s.get('integrations',k)||{id:k,n:0};c.n++;await s.put('integrations',k,c)});
  return{...result,status:'label_bought'};
 }catch(e){await transaction(async s=>{const q=await s.get('outbox',okey);if(!q)return;if(!started||e.definite){await s.remove('outbox',okey)}else{q.status='needs_review';q.message=e.message;await s.put('outbox',okey,q)}});throw e}
}
// Staff checked the order (address fixed, or the label confirmed in Shippo): look for a label once more, then allow a new purchase.
async function retry(id,opts={}){await transaction(async s=>{const o=await s.get('orders',id);if(!o)fail('Order not found.');o.shippo_needs_review=false;o.shippo_message='';o.shippo_status='queued';await s.put('orders',id,o);const q=await s.get('outbox','shippo-'+id);if(q){q.purchase_started=false;q.status='failed';q.next_attempt=0;q.lease_until=0;await s.put('outbox',q.id,q)}});return buy(id,opts)}
async function enabled(){return transaction(async s=>status(await s.get('integrations','shippo')).enabled)}
async function pending(limit=3){
 const batch=await transaction(async s=>{if(!status(await s.get('integrations','shippo')).enabled)return[];const outbox=await s.list('outbox');return(await (s.listLite?s.listLite('orders'):s.list('orders'))).filter(eligible).filter(o=>!require('./waiting-on.cjs').fullyHeld(o)).filter(o=>!guard.on(o)).filter(o=>{const q=outbox.find(x=>x.id==='shippo-'+o.id);return !(q?.purchase_started&&q.status!=='failed')&&(q?.next_attempt||0)<=now()}).sort((a,b)=>(a.paid||0)-(b.paid||0)).slice(0,limit).map(o=>o.id)});
 const results=[];for(const id of batch)results.push(await buy(id));return{processed:batch.length,results};
}
// Manual shipments (Jonah, 6 Nov 2026): a box that is not a store order (a missing item, a resend, a gift), made on the
// Packing page and stored in 'manual_shipments'. Same Shippo account, ship-from, $15 price check and daily limit as orders.
// Rates first (nothing is bought), then one label per shipment: the record holds the purchase claim and the label is
// tagged GLOW:<SHIP-id> in Shippo, so a lost answer stops for review instead of buying twice.
// A shipment can carry its own box size and weight (Packing page "Box"); otherwise the Shipping setting's parcel is used.
function withParcel(cfg,rec){const p=rec&&rec.parcel;return p?{...cfg,parcel:{length:p.length,width:p.width,height:p.height,weight_lb:p.weight_lb}}:cfg}
// Address check (Packing page button). Shippo charges 2¢ per US validation (goshippo.com/pricing/api, checked 6 Nov 2026),
// so it only runs when staff press the button. Returns Shippo's verdict and its cleaned-up version of the address.
async function validateAddress(to){const a=toAddress({customer:to});const r=await request('/addresses/',{...a,validate:true});const v=r.validation_results||{};
 const sug={address:String(r.street1||''),address2:[r.street2,r.street3].filter(Boolean).join(', '),city:String(r.city||''),state:String(r.state||''),zip:String(r.zip||'')};
 const norm=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,''),changed=['address','address2','city','state','zip'].some(k=>norm(sug[k])!==norm(to[k]));
 return{valid:v.is_valid===true,messages:(Array.isArray(v.messages)?v.messages:[]).map(m=>String(m.text||'').slice(0,200)).filter(Boolean).slice(0,4),suggestion:sug.address?sug:null,changed:!!sug.address&&changed}}
async function manualRates(id){
 const{rec,cfg}=await transaction(async s=>{const st=status(await s.get('integrations','shippo'));if(!st.connected||!st.carrier_account)fail('Check the Shippo connection and choose the UPS account first.',{definite:true});const rec=await s.get('manual_shipments',id);if(!rec)fail('Shipment not found.',{definite:true});return{rec,cfg:st}});
 const shipment=await request('/shipments/',{...shipmentBody({id,customer:rec.to},withParcel(cfg,rec)),metadata:tag(id)+':rates'});const rates=Array.isArray(shipment.rates)?shipment.rates:[];
 const out=[];for(const svc of MANUAL_SERVICES){const r=pickRate(rates,{...cfg,servicelevel:svc});if(r)out.push({service:svc,name:svcName(r),cents:Math.round(Number(r.amount)*100),days:r.estimated_days??r.days??null})}
 const why=(shipment.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300);
 return{rates:out.sort((a,b)=>a.cents-b.cents),soft_cap_cents:cfg.soft_cap_cents,...(why&&!out.length?{message:'Shippo: '+why}:{})};
}
async function manualBuy(id,{servicelevel='',override=false}={}){
 const svc=MANUAL_SERVICES.includes(servicelevel)?servicelevel:'';if(!svc)fail('Choose a shipping service.',{definite:true});
 const claim=await transaction(async s=>{
  if(require('./waiting-on.cjs').unsure(await s.get('manual_shipments',id)))fail('Answer first at the top of Packing: did this already go in the main box? No label was bought.',{definite:true});
  const st=status(await s.get('integrations','shippo'));if(!st.connected||!st.carrier_account||!st.accounts.some(a=>a.id===st.carrier_account))fail('Check the Shippo connection and choose the UPS account first.',{definite:true});
  const rec=await s.get('manual_shipments',id);if(!rec)fail('Shipment not found.',{definite:true});if(rec.status==='canceled')fail('This shipment was canceled.',{definite:true});
  if(rec.tracking)return{done:rec};
  if(rec.label_status==='buying'&&(rec.label_lease_until||0)>now())fail('This label is already being bought. Refresh in a minute.',{definite:true});
  if(rec.label_status==='needs_review')fail('A label purchase may have reached Shippo. Check Shippo for '+tag(id)+' before buying again.',{definite:true});
  const own=require('./own-contact.cjs').match(rec.to);if(own)fail('The ship-to '+own+' is Glow Lab’s own. Fix the '+own+' first.',{definite:true});
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),count=await s.get('integrations','shippo-count-'+today)||{n:0};if(count.n>=st.daily_limit)fail('Daily label limit reached ('+st.daily_limit+').',{definite:true});
  rec.label_status='buying';rec.label_lease_until=now()+120;rec.label_message='';await s.put('manual_shipments',id,rec);
  return{rec,cfg:{...st,servicelevel:svc},today};
 });
 if(claim.done)return{status:'already_bought',tracking:claim.done.tracking,label_url:claim.done.label_url};
 const{rec,cfg,today}=claim;let started=false;
 const settle=async patch=>transaction(async s=>{const c=await s.get('manual_shipments',id);if(!c)return;Object.assign(c,patch,{label_lease_until:0});await s.put('manual_shipments',id,c)});
 try{
  const already=await existingLabels(id);if(already.length)fail('Shippo already has a label tagged '+tag(id)+' (tracking '+already[0].tracking_number+'). Nothing more was bought.',{review:true});
  const shipment=await request('/shipments/',shipmentBody({id,customer:rec.to},withParcel(cfg,rec)));const rates=Array.isArray(shipment.rates)?shipment.rates:[];
  const rate=pickRate(rates,cfg);if(!rate){const why=(shipment.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300);fail('No '+svc.replace(/_/g,' ')+' rate for this address.'+(why?' Shippo: '+why:''),{definite:true})}
  const cents=Math.round(Number(rate.amount)*100);if(!(cents>0)||cents>cfg.max_label_cents)fail('Label price '+money(cents)+' is over the '+money(cfg.max_label_cents)+' limit.',{definite:true});
  priceCheck(cents,cfg,override,rate);
  await settle({label_status:'buying',label_lease_until:now()+120,purchase_started:true});started=true;
  const t=await request('/transactions/',{rate:rate.object_id,label_file_type:'PDF_4x6',metadata:tag(id),async:false});
  if(t.status==='ERROR'){started=false;fail('Shippo could not buy the label: '+((t.messages||[]).map(m=>m.text).filter(Boolean).join(' ').slice(0,300)||'no reason given'),{definite:true})}
  if(t.status!=='SUCCESS'||!t.tracking_number)fail('Shippo has not finished the label yet ('+(t.status||'unknown')+'). Check Shippo for '+tag(id)+' before buying again.',{review:true});
  const usps=isUsps(svc),label={label_status:'bought',purchase_started:false,tracking:String(t.tracking_number).trim(),label_url:t.label_url||'',label_cost_cents:cents,service:svcName(rate),carrier:usps?'usps':'ups',servicelevel:svc,shippo_transaction_id:t.object_id,label_created_at:now(),price_override:!!(override&&cents>cfg.soft_cap_cents)};
  await transaction(async s=>{const c=await s.get('manual_shipments',id);Object.assign(c,label,{label_lease_until:0,label_message:''});await s.put('manual_shipments',id,c);const k='shippo-count-'+today,n=await s.get('integrations',k)||{id:k,n:0};n.n++;await s.put('integrations',k,n)});
  return{status:'label_bought',tracking:label.tracking,label_url:label.label_url,cents,service:label.service};
 }catch(e){
  const review=!!e.review||(started&&!e.definite);await settle({label_status:review?'needs_review':'',label_message:String(e.message||'').slice(0,300),purchase_started:review});
  if(e.price_check)return{status:'price_check',message:e.message,cents:e.cents,service:e.service,limit_cents:cfg.soft_cap_cents};
  throw e;
 }
}
// Refund (void) an unused label. Shippo answers QUEUED/PENDING and settles the refund within days.
async function voidLabel(transactionId){const t=String(transactionId||'').replace(/[^A-Za-z0-9_]/g,'').slice(0,64);if(t.length<4)fail('No Shippo label on this order.',{definite:true});const r=await request('/refunds/',{transaction:t,async:false});return{status:String(r.status||'').toUpperCase(),object_id:String(r.object_id||''),transaction:t}}
// Delivery status from Shippo's tracking API (24 Oct 2026, for the Calls tab). Read-only: it never emails customers.
// Shippo statuses: PRE_TRANSIT, TRANSIT, DELIVERED, RETURNED, FAILURE, UNKNOWN.
const notPhysical=h=>/request|my choice|redirect|preference|will be held|label created|information received|shipper created|has not received/i.test(String(h&&h.status_details||''));
const toEpoch=v=>{const t=Date.parse(v||'');return Number.isFinite(t)?Math.floor(t/1000):null};
function where(l){if(!l)return '';return [l.city,l.state].filter(Boolean).join(', ')}
async function track(carrier,number){const c=String(carrier||'').toLowerCase(),n=String(number||'').replace(/\s+/g,'').toUpperCase();
 if(!['ups','usps'].includes(c)||!/^[A-Z0-9]{8,40}$/.test(n))fail('Not a UPS or USPS tracking number.',{definite:true});
 const r=await request('/tracks/'+c+'/'+encodeURIComponent(n));const st=r.tracking_status||{},raw=String(st.status||'UNKNOWN').toUpperCase();
 const state={DELIVERED:'delivered',TRANSIT:'in_transit',PRE_TRANSIT:'pre_transit',RETURNED:'exception',FAILURE:'exception'}[raw]||'unknown';
 const hist=Array.isArray(r.tracking_history)?r.tracking_history:[];const scanned=hist.find(h=>String(h.status||'').toUpperCase()!=='PRE_TRANSIT'&&String(h.status||'').toUpperCase()!=='UNKNOWN'&&!notPhysical(h));
 // A customer's UPS My Choice request ("Hold at UPS Access Point Requested") arrives as TRANSIT before UPS has the box
 // (Maria Coronado, 13 Dec 2026): Packing Check took it as scanned and dropped the box. Not a scan until UPS really has it.
 if(state==='in_transit'&&!scanned&&notPhysical(st))return{state:'pre_transit',status:raw,sub:String(st.substatus?.code||'').toLowerCase().slice(0,40),details:String(st.status_details||'').slice(0,160),last_at:toEpoch(st.status_date),location:where(st.location),delivered_at:null,first_scan_at:null,eta:toEpoch(r.eta),carrier:c,tracking:n,source:'shippo',checked_at:now()};
 return{state,status:raw,sub:String(st.substatus?.code||'').toLowerCase().slice(0,40),details:String(st.status_details||'').slice(0,160),last_at:toEpoch(st.status_date),location:where(st.location),delivered_at:state==='delivered'?toEpoch(st.status_date):null,
  first_scan_at:scanned?toEpoch(scanned.status_date):null,eta:toEpoch(r.eta),carrier:c,tracking:n,source:'shippo',checked_at:now()}}
// Read only, never buys: find labels Shippo already has, by tracking number (boxes labeled on the old site).
async function labelsByTracking(trackings){const want=new Set(trackings),found={};for(let page=1;page<=15&&Object.keys(found).length<want.size;page++){const r=await request('/transactions/?results=100&page='+page);if(!Array.isArray(r.results))fail('Shippo label list needs review.',{uncertain:true});for(const t of r.results)if(want.has(t.tracking_number)&&t.status==='SUCCESS'&&t.label_url&&!found[t.tracking_number])found[t.tracking_number]=t;if(!r.next)break}return found}
// What each label actually cost, for the P&L (3 Nov 2026). Read-only: looks up the purchased rate for each tracking number.
async function labelCostsByTracking(trackings){const found=await labelsByTracking(trackings),out={};for(const [trk,t] of Object.entries(found)){const rateId=typeof t.rate==='string'?t.rate:t.rate?.object_id;if(!rateId)continue;const r=await request('/rates/'+encodeURIComponent(rateId));const c=Math.round(Number(r.amount)*100);if(Number.isSafeInteger(c)&&c>0)out[trk]={cents:c,service:String(r.servicelevel?.name||r.servicelevel?.token||'').slice(0,60),provider:String(r.provider||'').slice(0,20)}}return out}
// A label that was bought but whose PDF link never reached the store (seen 15/17 Nov 2026: Andrea Carey, tfredlund88 — the
// label existed in Shippo, the store had only the transaction id, so nothing ever printed it). Read the link back from Shippo.
async function labelUrlFor(txId){const id=String(txId||'').trim();if(!/^[a-f0-9]{32}$/i.test(id))fail('Not a Shippo label id.',{definite:true});
 const t=await request('/transactions/'+id);if(String(t.status||'').toUpperCase()!=='SUCCESS'||!t.label_url)fail('Shippo has no label file for this purchase ('+(t.status||'no status')+').',{definite:true});
 return{label_url:String(t.label_url),tracking:String(t.tracking_number||'')}}
module.exports={labelUrlFor,validateAddress,manualRates,manualBuy,MANUAL_SERVICES,labelCostsByTracking,labelsByTracking,track,voidLabel,configured,status,check,dryRun,replacement,buy,retry,pending,enabled,eligible,shipmentBody,fromAddress,settings,DEFAULTS,tag};
