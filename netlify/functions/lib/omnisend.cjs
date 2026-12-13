'use strict';
// Omnisend connection (Heather, 9 Dec 2026: "How can we connect GlowGLPS.com to Omnisend?").
// Sends Glow Lab orders to Omnisend so buyers appear there with what they bought and email revenue can be measured.
//   placed order      once, when a live Glow order is submitted (awaiting payment, or already paid)
//   paid for order    once, when an order that was reported unpaid is later verified as paid
//   started checkout  once, for a checkout saved but not submitted. OFF unless OMNISEND_CHECKOUT_EVENTS=1,
//                     because the store already has its own bag-recovery email (growth.cjs); do not run both.
// Rules: runs only from the scheduled worker, never inside checkout. Nothing is sent without OMNISEND_API_KEY.
// Test orders, Zader orders, canceled and expired orders are never sent. Only the order email, first and last name,
// items and totals leave the store: no street address, phone, payment screenshot or payment reference.
// It never sets or changes anyone's email subscription status; buyers arrive as non-subscribed contacts.
// Progress is kept in its own 'omnisend_sync' records and it never saves an order record.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const ENDPOINT='https://api.omnisend.com/api/events',VERSION='2026-03-15';
const DAY=86400,DRAFT_AFTER=30*60,MAX_ATTEMPTS=6;
const key=()=>String(process.env.OMNISEND_API_KEY||'').trim();
const configured=()=>key().length>=20;
const checkoutEvents=()=>process.env.OMNISEND_CHECKOUT_EVENTS==='1';
const windowDays=()=>{const n=Number(process.env.OMNISEND_SYNC_DAYS);return Number.isFinite(n)&&n>=1&&n<=30?Math.floor(n):3};
const origin=()=>String(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
const dollars=c=>Math.round(Number(c)||0)/100;
const iso=ts=>new Date((Number(ts)||now())*1000).toISOString().replace(/\.\d{3}Z$/,'Z');
const validEmail=e=>/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/.test(String(e||''));
// Same event id on every retry, so a repeated send can never count an order twice.
function eventId(kind,id){const h=crypto.createHash('sha256').update('glow-omnisend:'+kind+':'+id).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32)}
function names(o){const parts=String(o.customer?.name||'').trim().split(/\s+/).filter(Boolean);return{firstName:(parts[0]||'').slice(0,60),lastName:parts.slice(1).join(' ').slice(0,60)}}
function lineItems(o){return(o.items||[]).filter(i=>i&&i.name&&Number(i.quantity)>0).map(i=>({productID:'glow-store-product-'+i.id,productSKU:String(i.sku||''),productTitle:String(i.name).slice(0,200),productQuantity:Number(i.quantity),productPrice:dollars(i.price),productURL:origin()+'/store-next/'}))}
function stage(o){
 if(!o||o.is_test!==false||(o.brand||'glow')!=='glow'||!validEmail(o.customer?.email))return'';
 if(['canceled','expired'].includes(o.status)||o.checkout_stage==='paying')return'';
 if(o.checkout_stage==='draft'&&o.status==='order_received')return'draft';
 return o.paid&&['paid','shipped'].includes(o.status)?'paid':'placed';
}
function orderEvent(o,name){
 const paid=!!o.paid&&['paid','shipped'].includes(o.status);
 return{eventName:name,origin:'api',eventVersion:'v2',eventID:eventId(name,o.id),eventTime:iso(name==='paid for order'?o.paid:(o.submitted_at||o.created)),contact:{email:String(o.customer.email).trim().toLowerCase()},
  properties:{orderID:'glow-store-'+o.id,orderNumber:String(o.id),createdAt:iso(o.submitted_at||o.created),currency:'USD',paymentStatus:paid?'paid':'awaitingPayment',fulfillmentStatus:o.status==='shipped'?'fulfilled':'unfulfilled',
   subTotalPrice:dollars(o.subtotal),totalDiscount:dollars(o.discount),shippingPrice:dollars(o.shipping),totalTax:dollars(o.tax),totalPrice:dollars(o.total),billingAddress:names(o),lineItems:lineItems(o)}};
}
function checkoutEvent(o){
 return{eventName:'started checkout',origin:'api',eventVersion:'',eventID:eventId('started checkout',o.id),eventTime:iso(o.created),contact:{email:String(o.customer.email).trim().toLowerCase()},
  properties:{abandonedCheckoutURL:origin()+'/store-next/',cartID:String(o.id),currency:'USD',value:dollars(o.total),lineItems:lineItems(o)}};
}
// What, if anything, this order still owes Omnisend. `done` is its omnisend_sync record.
function due(o,done,t=now()){
 const st=stage(o),out=[];if(!st)return out;
 if(st==='draft'){if(checkoutEvents()&&!done?.checkout&&t-(o.created||0)>=DRAFT_AFTER)out.push('checkout');return out}
 if(!done?.placed)out.push('placed');
 else if(st==='paid'&&done.placed_status!=='paid'&&!done.paid)out.push('paid');
 return out;
}
function build(o,what){return what==='checkout'?checkoutEvent(o):orderEvent(o,what==='paid'?'paid for order':'placed order')}
async function post(event){
 const r=await fetch(ENDPOINT,{method:'POST',headers:{Authorization:'Omnisend-API-Key '+key(),'Omnisend-Version':VERSION,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(event),signal:AbortSignal.timeout(8000)});
 if(r.ok)return{ok:true};
 return{ok:false,status:r.status,retry:r.status===429||r.status>=500};
}
// One pass: pick a few orders, send outside the database transaction, then record the result.
async function sync(limit=20,send=post){
 if(!configured())return{status:'not_configured',sent:0};
 const t=now(),since=t-windowDays()*DAY;
 const batch=await transaction(async s=>{
  const orders=(await(s.listLite?s.listLite('orders'):s.list('orders'))).filter(o=>(o.created||0)>=since||(o.paid||0)>=since);
  const done=new Map((await s.list('omnisend_sync')).map(r=>[r.id,r])),out=[];
  for(const o of orders){const d=done.get(o.id);if(d&&(d.attempts||0)>=MAX_ATTEMPTS&&!d.placed)continue;for(const what of due(o,d,t)){out.push({id:o.id,what,event:build(o,what),status:stage(o)});if(out.length>=limit)return out}}
  return out;
 });
 let sent=0,failed=0;const results=[];
 for(const job of batch){let r;try{r=await send(job.event)}catch{r={ok:false,retry:true}}results.push({...job,r});if(r.ok)sent++;else failed++}
 if(results.length)await transaction(async s=>{
  for(const {id,what,status,r} of results){
   const d=await s.get('omnisend_sync',id)||{id,attempts:0};
   if(r.ok){if(what==='checkout')d.checkout=t;else if(what==='placed'){d.placed=t;d.placed_status=status==='paid'?'paid':'unpaid';d.attempts=0}else d.paid=t;delete d.last_error}
   else{d.attempts=(d.attempts||0)+(r.retry?1:MAX_ATTEMPTS);d.last_error=r.status?'HTTP '+r.status:'network';d.last_error_at=t}
   await s.put('omnisend_sync',id,d);
  }
 });
 return{status:'ok',sent,failed};
}
module.exports={sync,due,stage,orderEvent,checkoutEvent,eventId,configured};
