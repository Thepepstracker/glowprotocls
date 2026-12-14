'use strict';
// Pay first, then the order (Jonah, 3 Dec 2026: "can we make it to where we see they processed payment first, then they get
// their order?" … "keeping peptides out of the invoice"). In November 30 card checkouts expired and 14 card invoices were
// never paid, and every one of them sat in Orders.
//
// "Pay now" at checkout: the customer pays on Stripe's page (card, Cash App Pay, Apple Pay, Google Pay). Stripe shows ONE line,
// "Glow Lab", for the total — no product names anywhere. Until Stripe says paid, the checkout lives here (pay_first), NOT in
// orders: it is not in Orders, Packing, the live counts or reminders, and no order email or new-order alert goes out. Its
// stock, points and coupon use are held so nobody else buys the last vial while they pay.
//   paid    → it becomes a real order, marked paid exactly like a paid Stripe invoice (points, affiliate, alerts, "payment
//             received" email with the private order link).
//   canceled or the Stripe page expires (30 min) → stock, points and coupon go back; nothing is left in Orders.
// Checked when the customer comes back from Stripe, and once a minute by the Autopilot pass (no switch: it must always run).
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const COL='pay_first',HOLD=35*60,STRIPE_MIN=30*60;
const pay=()=>require('./auto-invoice.cjs');
const origin=()=>(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
const ID=/^[A-Z]{2,5}-[A-F0-9]{10}$/;
const COPY={open_failed:'We couldn’t open the secure payment page. Nothing was charged. Please try again in a moment.',not_found:'This checkout has ended. Nothing was charged. Your bag is still here.'};
function shopPath(o){return '/store-next/'+(o.affiliate&&/^[a-z0-9-]{1,60}$/.test(o.affiliate)?o.affiliate:'')}
// What Stripe charges: the whole total, or only the card part of a Zelle + card order (store-core splitCardPaid).
const due=o=>o.split&&Number.isSafeInteger(o.split.card_cents)&&o.split.card_cents>0?o.split.card_cents:o.total;
function sessionBody(o,methods){return{mode:'payment',payment_method_types:methods,submit_type:'pay',customer_email:o.customer.email,client_reference_id:o.id,
 line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:due(o),product_data:{name:'Glow Lab'}}}],
 payment_intent_data:{description:'Glow Lab',metadata:{order_id:o.id,kind:'pay_first'}},metadata:{order_id:o.id,kind:'pay_first'},
 expires_at:now()+STRIPE_MIN+60,
 success_url:origin()+shopPath(o)+'?paid='+o.id,cancel_url:origin()+shopPath(o)+'?pay_canceled='+o.id+'#bag'}}
// Inside the /orders transaction, instead of saving the order.
async function hold(s,o,{guest=false}={}){o.checkout_stage='paying';o.proof_required=false;o.submitted_at=null;o.expires=now()+HOLD;delete o.payment_window_days;
 await s.put(COL,o.id,{id:o.id,created:now(),expires:o.expires,status:'open',guest:!!guest,order:o,session:null,last_check:0})}
// After the transaction: open the Stripe page. Card + Cash App Pay; if Stripe refuses Cash App Pay, card alone (wallets ride on card).
async function open(id){const rec=await transaction(s=>s.get(COL,id));if(!rec||rec.status!=='open')bad(COPY.not_found,404);if(rec.session?.url)return{url:rec.session.url};
 const st=pay().stripe;let sess=null,err=null;
 for(const methods of [['card']]){try{sess=await st('/checkout/sessions',{method:'POST',idem:'glow-payfirst-'+id+'-'+methods.join('-'),body:sessionBody(rec.order,methods)});if(sess?.id&&sess.url)break}catch(e){err=e;sess=null}}
 if(!sess?.id||!sess.url){await close(id,'Stripe page could not be opened: '+String(err&&err.message||'no session').slice(0,140));bad(COPY.open_failed,502)}
 await transaction(async s=>{const r=await s.get(COL,id);if(r){r.session={id:sess.id,url:sess.url,expires:sess.expires_at||now()+STRIPE_MIN};await s.put(COL,id,r)}});return{url:sess.url}}
// Give everything back and mark the hold closed (kept for follow-up as an abandoned checkout; never shown as an order).
async function close(id,why){const core=require('./store-core.cjs');return transaction(async s=>{const r=await s.get(COL,id);if(!r||r.status!=='open')return false;
 await core.payFirstRelease(s,r.order);r.status='closed';r.closed_at=now();r.why=String(why||'').slice(0,200);await s.put(COL,id,r);return true})}
// Did they pay? Safe to call any number of times. close:true (they pressed back on Stripe) expires the Stripe page first.
async function settle(id,{close:closing=false}={}){
 const rec=await transaction(s=>s.get(COL,id));if(!rec)return{status:'gone'};
 if(rec.status==='paid')return{status:'paid'};if(rec.status!=='open')return{status:rec.status};
 if(!rec.session?.id){if(closing||now()>rec.expires){await close(id,'no Stripe page');return{status:'closed'}}return{status:'pending'}}
 const st=pay().stripe;let sess=await st('/checkout/sessions/'+encodeURIComponent(rec.session.id)+'?expand[]=payment_intent');
 if(closing&&sess.status==='open'){try{sess=await st('/checkout/sessions/'+encodeURIComponent(rec.session.id)+'/expire',{method:'POST'})}catch{sess=await st('/checkout/sessions/'+encodeURIComponent(rec.session.id)+'?expand[]=payment_intent')}}
 await transaction(async s=>{const r=await s.get(COL,id);if(r){r.last_check=now();await s.put(COL,id,r)}});
 if(sess.status==='expired'){await close(id,closing?'customer canceled on Stripe':'Stripe page expired unpaid');return{status:'closed'}}
 if(!(sess.status==='complete'&&sess.payment_status==='paid')){if(now()>rec.expires+3600){try{await st('/checkout/sessions/'+encodeURIComponent(rec.session.id)+'/expire',{method:'POST'})}catch{}await close(id,'still unpaid an hour after the hold ended')}return{status:'pending'}}
 const o=rec.order,pi=sess.payment_intent&&typeof sess.payment_intent==='object'?sess.payment_intent:sess.payment_intent?await st('/payment_intents/'+encodeURIComponent(sess.payment_intent)):null;
 const why=sess.metadata?.order_id!==id?'Stripe payment is for another checkout':sess.currency!=='usd'?'currency '+sess.currency:(sess.amount_total||0)<due(o)?'paid '+sess.amount_total+' of '+due(o):sess.livemode!==pay().stripeLive()?'test/live mismatch':!pi||pi.status!=='succeeded'?'payment not succeeded':(pi.amount_received||0)<due(o)?'received less than the total':'';
 const core=require('./store-core.cjs'),emails=require('./store-email.cjs');
 const done=await transaction(async s=>{const r=await s.get(COL,id);if(!r||r.status!=='open')return null;if(await s.get('orders',id)){r.status='paid';await s.put(COL,id,r);return null}
  const jobs=await core.payFirstPaid(s,r.order,pi||{id:''},sess,{guest:r.guest,review:why});r.status=why?'review':'paid';r.paid_at=now();r.why=why;await s.put(COL,id,r);return{jobs,order:r.order}});
 if(!done)return{status:'paid'};
 for(const j of done.jobs)await emails.safeDispatch(j);
 if(!why){try{if(done.order.affiliate&&done.order.commission_provider!=='native')await require('./goaffpro-orders.cjs').report(id)}catch{}try{await require('./shipstation.cjs').send(id)}catch{}}
 return{status:why?'review':'paid'}}
// Autopilot pass: settles customers who paid but never came back, and gives back stock for pages that expired.
async function sweep(limit=8){const t=now(),due=await transaction(async s=>(await s.list(COL)).filter(r=>r.status==='open'&&(t-r.created>=120)&&(t-(r.last_check||0)>=120)).sort((a,b)=>a.created-b.created).slice(0,limit).map(r=>r.id));
 let n=0;for(const id of due){try{await settle(id);n++}catch(e){console.error('Pay-first check failed.',{id,message:String(e&&e.message||e).slice(0,160)})}}return{checked:n}}
// Public: the customer's browser, with the private token from checkout.
async function route(path,body,h,method){const m=path.match(/^\/orders\/([A-Z0-9-]+)\/pay-(check|cancel)$/);if(!m||method!=='POST')return null;const id=m[1];if(!ID.test(id))bad('Order not found.',404);
 const core=require('./store-core.cjs'),tok=String(body?.token||'');
 const rec=await transaction(s=>s.get(COL,id));const known=rec?rec.order:await transaction(s=>s.get('orders',id));
 if(!known||!tok||core.tokenHash(tok)!==known.token_hash)bad('Order not found.',404);
 if(!rec)return{status:200,headers:{},body:{status:'paid',order:core.publicOrder(known)}};
 const r=await settle(id,{close:m[2]==='cancel'});
 if(r.status==='paid'||r.status==='review'){const o=await transaction(s=>s.get('orders',id));return{status:200,headers:{},body:{status:r.status,order:o?core.publicOrder(o):null}}}
 return{status:200,headers:{},body:{status:r.status}}}
module.exports={COL,hold,open,close,settle,sweep,route,due,_sessionBody:sessionBody};
