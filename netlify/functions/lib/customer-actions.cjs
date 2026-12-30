'use strict';
// Things the buyer email replier and the website chat can do by themselves (Jonah, 4 Dec 2026: missing, broken or wrong
// items → "Fix it + tell them"; handled fully alone: Skool, points, where's my order, add-on to an order).
//
//   shipReplacement  A missing, broken or wrong item from a shipped order. Buys the replacement label in Shippo (same
//                    account, price check and daily limit as the Packing page), takes the items from stock, and the
//                    Packing page shows the box and sends the label to the printer by itself. Ships today (before 4 PM
//                    Eastern on a weekday) or the next weekday.
//   addToOrder       More products on an order that has not been packed or labeled yet.
//                      unpaid → the order is changed and a new card invoice goes out (old one voided).
//                      paid   → the order is changed and held, and the customer gets a secure Stripe page for the
//                               difference (one line "Glow Lab"). Paid within the hour → it ships in the same box.
//                               Not paid → the add-on comes back off by itself and the order ships as it was.
//   accountFacts     Their Glow Points and Glow Level, by email.
//
// Every limit below is checked first; anything outside them is NOT done and comes back as {ok:false, needs_jonah:true,
// why}: the customer is told Jonah is on it personally and Jonah gets the alert. `dry:true` (previews) only checks.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const lower=v=>String(v||'').trim().toLowerCase();
const money=c=>'$'+((Number(c)||0)/100).toFixed(2);
const LIMIT={units:3,value_cents:15000,days:45,per_email:2,per_email_days:60,addon_lines:5,addon_qty:5,addon_cents:50000,label_cap_cents:1999};
const LOG='customer_actions',ADDONS='order_addons',ADDON_MIN=60;
const lineUnits=l=>Math.max(1,Number.isSafeInteger(l&&l.units)?l.units:1);
const lineDraws=l=>Array.isArray(l&&l.draws)&&l.draws.length?l.draws:[{id:l.id,qty:lineUnits(l)}];
const isBundle=p=>Array.isArray(p&&p.components)&&p.components.length>0;
const draftsOf=p=>isBundle(p)?p.components.map(c=>({id:c.id,qty:c.qty||1})):[{id:p.id,qty:Number.isInteger(p.units)&&p.units>0?p.units:1}];
const no=(why,extra={})=>({ok:false,needs_jonah:true,why,...extra});
const owns=(o,email)=>!!o&&o.is_test===false&&!!email&&lower(o.customer?.email||o.email)===lower(email);
const labelAt=o=>Number(o.shipment?.label_created_at||o.shipped_at||0);
const delivered=o=>{const d=o.delivery||{},t=o.track||{};return !!(d.delivered||d.state==='delivered'||t.state==='delivered')};
const hasLabel=o=>!!(o.tracking||o.shipment?.tracking||(o.shippo_transaction_id&&!o.label_refund));
const etNow=t=>{const f=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000));const g=k=>f.find(x=>x.type===k)?.value;return{day:g('weekday'),h:Number(g('hour')),m:Number(g('minute'))}};
const etDay=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
// When a label bought now leaves: today before 4 PM Eastern on a weekday, otherwise the next weekday.
function shipsWhen(t=now()){const e=etNow(t),wk=!['Sat','Sun'].includes(e.day);if(wk&&e.h<16)return 'today';
 const next={Fri:'Monday',Sat:'Monday',Sun:'Monday'}[e.day];return next||'tomorrow'}
const upsLink=n=>/^(9\d{15,25}|[A-Z]{2}\d{9}US)$/.test(n)?'https://tools.usps.com/go/TrackConfirmAction?tLabels='+n:'https://www.ups.com/track?loc=en_US&tracknum='+encodeURIComponent(n);
async function log(rec){try{await transaction(async s=>{const id=rec.kind+'-'+now()+'-'+Math.random().toString(36).slice(2,7);await s.put(LOG,id,{id,at:now(),day:etDay(now()),...rec})})}catch{}}

// ---------- replacement box ----------
// items: [{product_id, quantity}] — what was missing, broken or wrong. Each must be a product on that order (or inside a kit
// on it), no more than ordered, 3 vials/items at most, $150 at most, in stock.
async function planReplacement(s,{email,order_id,items}){
 const id=String(order_id||'').toUpperCase().replace(/[^A-Z0-9-]/g,'');const o=id&&await s.get('orders',id);
 if(!owns(o,email))return no('Order '+(id||'(none)')+' is not on this customer\'s email.');
 if(o.status!=='shipped'||!hasLabel(o))return no('Order '+id+' has not shipped yet, so nothing can be missing from it: pack it right instead.');
 if(o.shipment?.carrier==='in_person')return no('Order '+id+' was handed over in person.');
 const t=now(),at=labelAt(o);if(at&&at<t-LIMIT.days*86400)return no('Order '+id+' shipped over '+LIMIT.days+' days ago.');
 if(!delivered(o)&&!(at&&at<t-4*86400))return no('Order '+id+' does not show delivered yet.');
 // Asked again (the chat replays the conversation, or the customer writes twice): the same answer, nothing new bought.
 const mine=(o.replacements||[]).find(r=>r.auto&&(r.created||0)>t-3*86400);if(mine)return{ok:true,already:true,o,r:mine};
 if((o.replacements||[]).length)return no('Order '+id+' already has a replacement box ('+(o.replacements||[]).map(r=>r.note||'replacement').join('; ').slice(0,80)+').');
 const manual=(await s.list('manual_shipments')).find(m=>m.order_id===id&&m.status!=='canceled');if(manual)return no('Order '+id+' already had a box sent again by hand.');
 const recent=(await s.list(LOG)).filter(r=>r.kind==='replacement'&&r.ok&&lower(r.email)===lower(email)&&r.at>t-LIMIT.per_email_days*86400);
 if(recent.length>=LIMIT.per_email)return no('This customer already got '+recent.length+' automatic replacements lately.');
 if(!Array.isArray(items)||!items.length||items.length>LIMIT.units)return no('Say which item and how many.');
 const allowed=new Map();for(const l of o.items||[]){const q=Number(l.quantity)||1;allowed.set(l.id,(allowed.get(l.id)||0)+q);for(const d of lineDraws(l))if(d.id!==l.id)allowed.set(d.id,(allowed.get(d.id)||0)+q*(d.qty||1))}
 const lines=[];let unitsN=0,value=0;const need=new Map();
 for(const it of items){const pid=Number(it.product_id),q=Number(it.quantity)||1;if(!Number.isSafeInteger(pid)||!(q>=1))return no('The item is not clear.');
  if(!allowed.has(pid))return no('That item is not on order '+id+'.');
  if(q>allowed.get(pid))return no('They asked for more than order '+id+' had.');
  const p=await s.get('products',pid);if(!p)return no('A product on order '+id+' is missing from the store.');
  const line=(o.items||[]).find(l=>l.id===pid);const price=line?Number(line.price)||0:Number(p.price)||0;
  unitsN+=q;value+=q*price;lines.push({id:p.id,name:p.name,quantity:q});
  for(const d of draftsOf(p)){const x=d.id===p.id?p:await s.get('products',d.id);if(!x)return no('A product inside '+p.name+' is missing.');const key=x.stock_pool?'pool:'+x.stock_pool:'p:'+x.id;const g=need.get(key)||{p:x,n:0};g.n+=q*d.qty;need.set(key,g)}}
 if(unitsN>LIMIT.units)return no('More than '+LIMIT.units+' items to replace.');
 if(value>LIMIT.value_cents)return no('The replacement is worth '+money(value)+', over '+money(LIMIT.value_cents)+'.');
 // Not refused on the store count (Jonah, 7 Dec 2026: nothing is out of stock; the count runs behind the shelf). Only a product
 // taken off sale stops it.
 for(const {p} of need.values())if(p.active===0||p.active===false)return no(p.name+' is not for sale right now, so the replacement needs Jonah.');
 return{ok:true,o,lines,value}}

// The store's delivery record can lag a day behind the carrier (Dana Bayless, 5 Dec 2026: UPS delivered her box on the 4th, the
// replier still said "not delivered yet" and nothing went to Packing). Before saying no for that reason, ask the carrier now.
async function carrierDelivered(order_id){
 const id=String(order_id||'').toUpperCase().replace(/[^A-Z0-9-]/g,'');if(!id)return false;
 const o=await transaction(s=>s.get('orders',id));if(!o||delivered(o))return !!o;
 const num=String(o.tracking||o.shipment?.tracking||'').replace(/\s+/g,'');if(!num)return false;
 const carrier=o.shipment?.carrier&&o.shipment.carrier!=='in_person'?o.shipment.carrier:/^1Z/i.test(num)?'ups':/^9\d{15,}/.test(num)?'usps':'';if(!carrier)return false;
 let t;try{t=await require('./shippo.cjs').track(carrier,num)}catch{return false}
 if(!t||t.state!=='delivered')return false;
 await transaction(async s=>{const x=await s.get('orders',id);if(x){x.track=t;await s.put('orders',id,x)}});return true}

async function shipReplacement({email,order_id,items,why='',source='email',dry=false}={}){
 let plan=await transaction(s=>planReplacement(s,{email,order_id,items}));
 if(!plan.ok&&/does not show delivered yet/.test(plan.why||'')&&await carrierDelivered(order_id))plan=await transaction(s=>planReplacement(s,{email,order_id,items}));
 if(!plan.ok){if(!dry)await log({kind:'replacement',ok:false,source,email:lower(email),order_id:String(order_id||''),why:plan.why});return plan}
 if(plan.already){const r=plan.r;return{ok:true,already_sent:true,order_id:plan.o.id,items:(r.items||[]).map(l=>l.quantity+' × '+l.name),service:r.service||'UPS',tracking:r.tracking,tracking_link:upsLink(r.tracking),ships:etDay(r.created)===etDay(now())?shipsWhen(r.created):'already on its way',note:'This replacement was already sent earlier; nothing new was bought.'}}
 const {o,lines}=plan,names=lines.map(l=>l.quantity+' × '+l.name);
 if(dry)return{ok:true,preview:true,order_id:o.id,items:names,ships:shipsWhen(),tracking:'(preview: no label was bought)'};
 const shippo=require('./shippo.cjs'),note=(String(why||'').trim()||'Replacement').slice(0,60)+': '+names.join(', ').slice(0,70),key='auto-'+o.id.replace(/[^A-Za-z0-9]/g,'');
 let r;try{r=await shippo.replacement(o.id,{note,key})}catch(e){
  if(e.price_check&&Number(e.cents)<=LIMIT.label_cap_cents){try{r=await shippo.replacement(o.id,{note,key,override:true})}catch(e2){e=e2}}
  if(!r){await log({kind:'replacement',ok:false,source,email:lower(email),order_id:o.id,why:'Label not bought: '+String(e.message).slice(0,160),items:names});return no('The replacement label could not be bought: '+String(e.message).slice(0,160))}}
 const n=r.n;let stockNote='';
 try{await require('./inventory.cjs').run({path:'/admin/manual-shipment/auto-replacement'},()=>transaction(async s=>{await require('./store-core.cjs').replacementItems(s,o.id,n,lines.map(l=>({id:l.id,quantity:l.quantity})))}))}
 catch(e){stockNote=' Items were NOT taken from stock: '+String(e.message).slice(0,100)}
 // The label goes straight to the label printer (print-feed.cjs → the Mac helper). The chat also emails the tracking;
 // an email customer gets it in the reply itself.
 let mailId=null;
 await transaction(async s=>{const x=await s.get('orders',o.id);const rep=(x.replacements||[]).find(y=>y.n===n);if(rep){rep.auto={source,why:String(why||'').slice(0,200),at:now()};if(!rep.items||!rep.items.length)rep.items=lines.map(l=>({...l,units:1}));await s.put('orders',o.id,x);
   await require('./print-feed.cjs').add(s,{card:o.id+'-R'+n,order_id:o.id,label_url:rep.label_url||r.label_url,source,why});
   if(source==='chat'||source==='report'){try{const em=require('./store-email.cjs'),c=x.customer||{};mailId=await em.queueManualTracking(s,{id:'REP-'+o.id.replace(/^[A-Z]+-/,'')+'-R'+n,brand:x.brand||'glow',reason:/broke|crack|leak|damag|cap|seal/i.test(why)?'damaged':/wrong/i.test(why)?'wrong':'missing',to:{name:c.name,email:c.email,address:c.address,address2:c.address2,city:c.city,state:c.state,zip:c.zip},service:r.service||'UPS',tracking:r.tracking,carrier:'ups',order_id:o.id,items:lines.map(l=>({name:l.name,quantity:l.quantity}))})}catch(e){console.error('Replacement tracking email failed.',{message:String(e.message).slice(0,120)})}}}});
 if(mailId){try{await require('./store-email.cjs').safeDispatch(mailId)}catch{}}
 const out={ok:true,order_id:o.id,items:names,service:r.service||'UPS',tracking:r.tracking,tracking_link:upsLink(r.tracking),ships:shipsWhen(),label_cost:money(r.label_cost_cents)};
 await log({kind:'replacement',ok:true,source,email:lower(email),order_id:o.id,why:String(why||'').slice(0,200),items:names,tracking:r.tracking,label_cents:r.label_cost_cents||0,note:stockNote.trim()});
 if(stockNote)out.staff_note=stockNote.trim();return out}

// ---------- add to an order ----------
let cutoffOn=true;
function cutoff(t=now()){if(!cutoffOn)return false;const e=etNow(t),mins=e.h*60+e.m;return !['Sat','Sun'].includes(e.day)&&mins>=15*60+15&&mins<16*60}
async function planAddOn(s,{email,order_id,items}){
 const id=String(order_id||'').toUpperCase().replace(/[^A-Z0-9-]/g,'');const o=id&&await s.get('orders',id);
 if(!owns(o,email))return no('Order '+(id||'(none)')+' is not on this customer\'s email.');
 if(o.addon_pending&&o.addon_pending.until>now())return{ok:true,already:true,o};
 const unpaid=['order_received','awaiting_payment'].includes(o.status)&&!o.paid;
 if(o.status==='payment_submitted')return no('Order '+id+' has a payment being checked; add it once that is confirmed.');
 if(!unpaid&&o.status!=='paid')return no('Order '+id+' has already '+(o.status==='shipped'?'shipped':'closed')+'.');
 if(!unpaid&&(hasLabel(o)||o.packed||o.shippo_transaction_id))return no('Order '+id+' is already packed or has its label.');
 if(o.balance_due_cents||o.refund_due_cents)return no('Order '+id+' already has a balance or refund to settle.');
 if(o.brand&&o.brand!=='glow')return no('Order '+id+' is not a Glow Lab order.');
 if(!unpaid&&cutoff())return no('Today\'s labels are being made right now (3:15–4 PM Eastern).');
 if(!Array.isArray(items)||!items.length||items.length>LIMIT.addon_lines)return no('Say what to add (up to '+LIMIT.addon_lines+' products).');
 const sellsOut=(await s.get('settings','main')||{}).sell_when_out===true;const brands=require('./brands.cjs');const next=(o.items||[]).map(l=>({id:l.id,quantity:l.quantity,price:l.price}));const added=[];let extra=0;
 for(const it of items){const pid=Number(it.product_id),q=Number(it.quantity)||1;if(!Number.isSafeInteger(pid)||!(q>=1&&q<=LIMIT.addon_qty))return no('The product or quantity is not clear.');
  const p=await s.get('products',pid);if(!p||!p.active||brands.productBrand(p)!=='glow'||p.members_only)return no('That product is not available to add.');
  for(const d of draftsOf(p)){const x=d.id===p.id?p:await s.get('products',d.id);if(!x||x.sold_out===true||!sellsOut&&(Number(x.stock)||0)<q*d.qty)return no(p.name+' is sold out right now.')}
  const ex=next.find(l=>l.id===pid);if(ex){ex.quantity+=q;extra+=q*(Number(ex.price)||0)}else{next.push({id:pid,quantity:q,price:Number(p.price)||0});extra+=q*(Number(p.price)||0)}
  added.push({id:pid,name:p.name,quantity:q})}
 if(extra>LIMIT.addon_cents)return no('The add-on is '+money(extra)+', over '+money(LIMIT.addon_cents)+'.');
 return{ok:true,o,unpaid,next,added}}
const editBody=(o,items,reason)=>({items,coupon_discount:Number(o.coupon_discount)||0,shipping:Number(o.shipping)||0,tax:Number(o.tax)||0,expected_revision:o.revision||0,reason});
async function editOrder(id,items,reason,check){const adj=require('./order-adjustments.cjs'),core=require('./store-core.cjs');
 return require('./inventory.cjs').run({path:'/admin/order/adjust'},()=>transaction(async s=>{const o=await s.get('orders',id);if(check)check(o);await adj.edit(s,o,editBody(o,items,reason),'auto',core.setStock);return o}))}

async function addToOrder({email,order_id,items,source='email',dry=false}={}){
 const plan=await transaction(s=>planAddOn(s,{email,order_id,items}));
 if(!plan.ok){if(!dry)await log({kind:'addon',ok:false,source,email:lower(email),order_id:String(order_id||''),why:plan.why});return plan}
 if(plan.already){const a=plan.o.addon_pending;return{ok:true,already_waiting:true,order_id:plan.o.id,pay_link:a.url,amount_to_pay:money(a.amount),pay_within:Math.max(1,Math.round((a.until-now())/60))+' minutes',note:'An add-on for this order is already waiting for payment; nothing new was added.'}}
 const {o,unpaid,next,added}=plan,names=added.map(a=>a.quantity+' × '+a.name),reason='Customer asked to add '+names.join(', ')+' ('+source+')';
 if(dry)return{ok:true,preview:true,order_id:o.id,added:names,paid_order:!unpaid};
 let after;try{after=await editOrder(o.id,next,reason,x=>{if((x.revision||0)!==(o.revision||0))throw new Error('The order changed just now.')})}
 catch(e){return no('The order could not be changed: '+String(e.message).slice(0,140))}
 if(unpaid){let invoice='';try{const inv=require('./auto-invoice.cjs');if(inv.METHODS.includes(after.payment_method)){await inv.sendFor(o.id,{force:true});const x=await transaction(s=>s.get('orders',o.id));if(x?.stripe_invoice?.url&&x.stripe_invoice.status!=='void')invoice=x.stripe_invoice.url}}catch(e){console.error('Add-on invoice failed.',{message:String(e.message).slice(0,120)})}
  let page='';try{page=require('./store-email.cjs').viewLink(after)||''}catch{}
  await log({kind:'addon',ok:true,source,email:lower(email),order_id:o.id,items:names,new_total:after.total,paid_order:false});
  return{ok:true,order_id:o.id,added:names,new_total:money(after.total),...(invoice?{card_invoice_link:invoice,note:'A new card invoice for the new total was emailed; the old one no longer works.'}:{}),...(page?{order_page_link:page}:{})}}
 // Paid: the difference is paid on a Stripe page before it ships. The order is held (balance due) until then.
 const due=after.balance_due_cents||0;if(!(due>=50)){await log({kind:'addon',ok:true,source,email:lower(email),order_id:o.id,items:names,new_total:after.total,paid_order:true});return{ok:true,order_id:o.id,added:names,new_total:money(after.total),nothing_to_pay:true}}
 const st=require('./auto-invoice.cjs').stripe,aid='AO-'+o.id+'-'+(after.revision||0),origin=String(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
 const body=methods=>({mode:'payment',payment_method_types:methods,submit_type:'pay',customer_email:o.customer?.email,client_reference_id:o.id,
  line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:due,product_data:{name:'Glow Lab'}}}],payment_intent_data:{description:'Glow Lab',metadata:{order_id:o.id,kind:'addon',addon:aid}},metadata:{order_id:o.id,kind:'addon',addon:aid},
  expires_at:now()+ADDON_MIN*60,success_url:origin+'/store-next/?addon_paid='+o.id,cancel_url:origin+'/store-next/'});
 let sess=null,err=null;for(const m of [['card']]){try{sess=await st('/checkout/sessions',{method:'POST',idem:'glow-addon-'+aid+'-'+m.join('-'),body:body(m)});if(sess?.id&&sess.url)break}catch(e){err=e;sess=null}}
 if(!sess?.url){await undo({order_id:o.id,before:o.items,revision:after.revision,why:'payment page could not be opened'}).catch(()=>{});
  return no('The payment page could not be opened: '+String(err&&err.message||'no page').slice(0,120))}
 const until=now()+ADDON_MIN*60;
 await transaction(async s=>{await s.put(ADDONS,aid,{id:aid,order_id:o.id,email:lower(email),source,created:now(),until,status:'open',amount:due,session:{id:sess.id,url:sess.url},before:(o.items||[]).map(l=>({id:l.id,quantity:l.quantity,price:l.price})),revision:after.revision,added:names});
  const x=await s.get('orders',o.id);x.addon_pending={id:aid,until,url:sess.url,amount:due};x.staff_notes=[...(x.staff_notes||[]),{author:'Glow (automatic)',created:now(),text:'Add-on waiting for payment ('+money(due)+'): '+names.join(', ')+'. It ships once paid; if not paid in an hour it comes off by itself.'}].slice(-30);await s.put('orders',o.id,x)});
 await log({kind:'addon',ok:true,source,email:lower(email),order_id:o.id,items:names,amount:due,paid_order:true,status:'waiting'});
 return{ok:true,order_id:o.id,added:names,pay_link:sess.url,amount_to_pay:money(due),pay_within:'1 hour',new_total:money(after.total),note:'Once paid it ships in the same box. If it is not paid within the hour, the order ships as it was and nothing is charged.'}}
async function undo({order_id,before,revision,why}){return editOrder(order_id,before,'Add-on taken back off: '+why,x=>{if((x.revision||0)!==revision)throw new Error('changed by someone since')})}

// Autopilot (every minute): paid add-ons are recorded; unpaid ones come back off after the hour.
async function sweep(){const open=await transaction(async s=>(await s.list(ADDONS)).filter(a=>a.status==='open'));if(!open.length)return{checked:0};
 const st=require('./auto-invoice.cjs').stripe,adj=require('./order-adjustments.cjs');let n=0;
 for(const a of open){let sess;try{sess=await st('/checkout/sessions/'+encodeURIComponent(a.session.id))}catch{continue}
  const paid=sess.status==='complete'&&sess.payment_status==='paid';
  if(!paid&&now()<a.until+120&&sess.status==='open')continue;
  if(!paid&&sess.status==='open'){try{sess=await st('/checkout/sessions/'+encodeURIComponent(a.session.id)+'/expire',{method:'POST'})}catch{try{sess=await st('/checkout/sessions/'+encodeURIComponent(a.session.id))}catch{continue}}}
  const nowPaid=sess.status==='complete'&&sess.payment_status==='paid';n++;
  if(nowPaid){const r=await transaction(async s=>{const o=await s.get('orders',a.order_id),x=await s.get(ADDONS,a.id);if(!o||!x||x.status!=='open')return 'gone';
    const pay=Math.min(Number(sess.amount_total)||a.amount,o.balance_due_cents||0);
    if(pay>0)await adj.recordPayment(s,o,{expected_revision:o.revision||0,verified:true,payment_cents:pay,refund_cents:0,reason:'Add-on paid on Stripe ('+String(sess.payment_intent||sess.id).slice(0,40)+')'},'auto');
    const o2=await s.get('orders',a.order_id);delete o2.addon_pending;await s.put('orders',o2.id,o2);x.status='paid';x.paid_at=now();await s.put(ADDONS,x.id,x);return pay>0?'paid':'nothing due'});
   await log({kind:'addon',ok:true,source:a.source,email:a.email,order_id:a.order_id,items:a.added,amount:a.amount,status:'paid',result:r});continue}
  let why='';try{await undo({order_id:a.order_id,before:a.before,revision:a.revision,why:'not paid within the hour'})}catch(e){why=String(e.message).slice(0,120)}
  await transaction(async s=>{const x=await s.get(ADDONS,a.id);if(x){x.status=why?'needs_jonah':'removed';x.closed_at=now();x.why=why;await s.put(ADDONS,x.id,x)}const o=await s.get('orders',a.order_id);if(o&&o.addon_pending?.id===a.id){delete o.addon_pending;await s.put('orders',o.id,o)}});
  await log({kind:'addon',ok:!why,source:a.source,email:a.email,order_id:a.order_id,items:a.added,status:why?'needs_jonah':'removed',why:why?'Add-on not paid, and it could not be taken back off: '+why:'Not paid within the hour: taken back off.'})}
 return{checked:n}}

// ---------- points & level ----------
async function accountFacts(s,email){const e=lower(email);if(!e)return null;const a=(await s.list('customers')).find(x=>lower(x.email)===e);
 if(!a)return{has_account:false,note:'No Glow account with this email yet. A free account at glowglps.com/store-next/account earns Glow Points on every order.'};
 const acc=require('./customer-accounts.cjs'),w=acc.publicWallet(await acc.wallet(s,a.id));let level=null;
 try{const L=await require('./glow-levels.cjs').levelOf(s,a.id);level={name:L.tier.name,...(L.next?{next_level:L.next.name,points_to_next_level:L.next.needed_points}:{})}}catch{}
 return{has_account:true,points_available:w.available,points_worth:money(w.value_cents),...(w.reserved?{points_held_on_unpaid_orders:w.reserved}:{}),glow_level:level,how_to_use:'Points come off at checkout when signed in (100 points = $5 off).'}}

async function today(t=now()){const d=etDay(t);return transaction(async s=>(await s.list(LOG)).filter(r=>r.day===d).sort((a,b)=>a.at-b.at))}
async function prune(t=now()){await transaction(async s=>{for(const r of await s.list(LOG))if(r.at<t-90*86400)await s.remove(LOG,r.id);for(const a of await s.list(ADDONS))if(a.status!=='open'&&(a.closed_at||a.paid_at||a.created)<t-30*86400)await s.remove(ADDONS,a.id)})}

module.exports={_cutoff:v=>{cutoffOn=v},shipReplacement,addToOrder,sweep,accountFacts,today,prune,shipsWhen,LIMIT,_plan:{planReplacement,planAddOn}};
