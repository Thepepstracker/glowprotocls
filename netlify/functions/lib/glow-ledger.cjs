'use strict';
// Glow's own commission ledger (Jonah, 10 Dec 2026: "i need the whole influncer swithc to our own dashboard to be done soon").
// Replaces GoAffPro as the place where influencer commission is counted. Nothing changes until the owner presses
// "Switch to our own commission" (POST /admin/influencer-admin/switch, type SWITCH). At that moment:
//   • every influencer starts with what they earned after the last payout (from our GoAffPro copy: sales and rewards),
//     one "opening_balance" line each, so nothing is lost and nothing is counted twice;
//   • from then on, each paid Glow order with an influencer earns commission here: (products − discount) × their rate
//     (15% unless the shop link has its own rate). Canceled, refunded, unpaid, test and self-bought orders earn nothing, and
//     a change later (refund, cancel) is taken back with an adjustment line;
//   • orders already sent to GoAffPro before the switch are never counted again here;
//   • the store stops sending orders to GoAffPro (goaffpro-orders.cjs), payouts read this ledger instead of GoAffPro
//     (affiliate-payouts.cjs), and the Partners app / Affiliates / Influencer Admin show these sales.
// Money is integer cents. Lines are never edited: a correction is a new line. "gid" is the influencer's GoAffPro id, kept as
// the key because payouts, the Partners app and re-applications already use it.
const crypto=require('node:crypto');
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const META='glow_ledger';
const DEFAULT_BPS=1500;
const cents=v=>{const n=Number(v);return Number.isFinite(n)?Math.round(n*100):0};
const brandOf=o=>o&&o.brand||'glow';

async function meta(s){return s?s.get('integrations',META):transaction(x=>x.get('integrations',META))}
const isOn=m=>!!(m&&m.cutover_at);
// New affiliates are ours from day one (Heather, 23 Dec 2026: "the new affiliate applications are not connected to goaffpro.
// They are autonomous to our system"). Anyone approved from our own form is local: their sales are counted here and paid from
// here, before or after the full switch. Everyone who was already in GoAffPro stays there until the owner presses the switch.
const isLocal=a=>!!(a&&a.local===true&&(a.brand||'glow')==='glow');
const isLocalId=id=>/^9\d{9}$/.test(String(id||''));
async function on(){try{return isOn(await meta())}catch{return false}}

// What this order should have earned, in cents, and for whom.
function target(o,a,m){
 const gid=String(o.goaffpro_affiliate_id||a&&a.goaffpro_id||'');
 if((!isOn(m)&&!isLocal(a))||!gid||brandOf(o)!=='glow'||o.commission_provider==='native'||o.is_test!==false)return{gid,cents:0};
 if(!o.paid||(!isLocal(a)&&!o.ledger_carry&&o.paid<m.cutover_at)||o.goaffpro_status==='synced')return{gid,cents:0};
 if(!['paid','shipped'].includes(o.status)||o.balance_due_cents||o.refund_due_cents)return{gid,cents:0};
 const buyer=String(o.customer&&o.customer.email||'').trim().toLowerCase();if(a&&a.email&&!a.self_commission&&buyer&&buyer===String(a.email).trim().toLowerCase())return{gid,cents:0};
 const bps=Number.isSafeInteger(o.commission_bps)?o.commission_bps:Number.isSafeInteger(a&&a.commission_bps)?a.commission_bps:DEFAULT_BPS;
 return{gid,cents:Math.max(0,Math.floor(Math.max(0,(o.subtotal||0)-(o.discount||0))*bps/10000))}}

async function line(s,gid,kind,c,extra={}){const id=crypto.randomUUID();await s.put('glow_ledger',id,{id,gid:String(gid),kind,cents:c,created:now(),...extra});return id}

async function reconcileOrder(s,o,m){
 m=m||await meta(s);if(brandOf(o)!=='glow')return;
 const prev=await s.get('glow_ledger_orders',o.id);const a=o.affiliate?await s.get('affiliates',o.affiliate):null;if(!isOn(m)&&!isLocal(a)&&!prev)return;const t=target(o,a,m);
 if(!prev&&!t.cents)return;
 if(prev&&prev.gid!==t.gid&&prev.cents)await line(s,prev.gid,'commission_adjustment',-prev.cents,{order_id:o.id,note:'Order moved to another influencer'});
 const old=prev&&prev.gid===t.gid?prev.cents:0;
 if(t.gid&&t.cents!==old)await line(s,t.gid,old===0&&t.cents>0?'commission_earned':'commission_adjustment',t.cents-old,{order_id:o.id,note:t.cents<old?'Order canceled, refunded or changed':'Commission on order '+o.id});
 await s.put('glow_ledger_orders',o.id,{order_id:o.id,gid:t.gid,cents:t.cents,affiliate:o.affiliate||'',paid:o.paid||0,updated:now()})}
async function reconcile(){const m=await meta(),full=isOn(m);
 const [mine,had]=await transaction(async s=>[new Set((await s.list('affiliates')).filter(isLocal).map(a=>a.slug)),new Set((await s.list('glow_ledger_orders')).map(r=>r.order_id))]);if(!full&&!mine.size&&!had.size)return{on:false};
 const orders=await transaction(s=>s.list('orders'));let n=0;
 for(const o of orders)if(brandOf(o)==='glow'&&((full&&(o.affiliate||o.goaffpro_affiliate_id)&&((o.paid||0)>=m.cutover_at||o.ledger_carry))||mine.has(o.affiliate)||had.has(o.id))){await transaction(s=>reconcileOrder(s,o,m));n++}
 if(full)await transaction(async s=>{const x=await s.get('integrations',META);if(x){x.reconciled_at=now();await s.put('integrations',META,x)}});return{on:full,checked:n}}

// Everything earned up to the end of 1 December 2026 (Eastern) was already paid.
let PAID_THROUGH=Math.floor(Date.parse('2026-12-02T00:00:00-05:00')/1000);
// Heather: Tiffany Blount earns commission on her own orders too. Everyone else's own orders earn nothing.
const OWN_ORDERS_EARN=new Set(['tiffany-blount']);
// Every affiliate email we hold ourselves: their own record, then their app login, then their application, then GoAffPro's copy.
async function contacts(s){const out=new Map(),add=(gid,e)=>{const k=String(gid||''),v=String(e||'').trim().toLowerCase();if(k&&v.includes('@')&&!out.has(k))out.set(k,v)};
 for(const a of await s.list('affiliates'))if((a.brand||'glow')==='glow'&&a.provider!=='native')add(a.goaffpro_id,a.email);
 for(const a of await s.list('partner_accounts'))if(a.program!=='zader')add(a.id,a.email);
 for(const a of await s.list('partner_applications'))if(a.status==='approved')add(a.goaffpro_id,a.email);
 for(const a of await s.list('ga_archive_affiliates'))add(a.id,a.email);
 return out}
// The switch. Owner only, once. Needs a GoAffPro copy from the last hour so the opening balances are today's.
async function start(by){
 const paidThrough=PAID_THROUGH;
 const m=await meta();if(isOn(m))fail('Commission is already counted here (switched '+new Date(m.cutover_at*1000).toLocaleDateString('en-US')+').',409);
 const arch=await transaction(s=>s.get('integrations','goaffpro_archive'));
 if(!arch||!arch.finished_at||arch.finished_at<now()-3600)fail('Refresh from GoAffPro first, so the starting balances are from the last hour.',409);
 // Everyone was paid through 1 December 2026 (Heather, 23 Dec), outside GoAffPro, so GoAffPro's own "pending" totals are too
 // high. What moves over is exactly what was earned after that day: approved sales plus approved rewards.
 if(arch.errors&&(arch.errors.orders||arch.errors.rewards||arch.errors.affiliates))fail('The last copy is missing sales or rewards. Refresh from GoAffPro and try again.',409);
 const [gaOrders,gaRewards,profiles]=await transaction(async s=>[await s.list('ga_archive_orders'),await s.list('ga_archive_rewards'),await s.list('ga_archive_affiliates')]);
 const when=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?(n>1e11?Math.floor(n/1000):n):Math.floor(Date.parse(v)/1000)||0},nameOf=new Map(profiles.map(a=>[String(a.id),a.name]));
 const inGa=new Set(gaOrders.map(o=>String(o.number))),sums=new Map(),add=(gid,c)=>{gid=String(gid||'');if(gid&&c)sums.set(gid,(sums.get(gid)||0)+c)};
 for(const o of gaOrders)if(String(o.status)==='approved'&&when(o.created)>=paidThrough)add(o.affiliate_id,cents(o.commission));
 for(const r of gaRewards)if(String(r.status)==='approved'&&when(r.created_at)>=paidThrough)add(r.affiliate_id,cents(r.amount));
 const t=now(),opening=[...sums].map(([gid,c])=>({gid,name:String(nameOf.get(gid)||'').slice(0,120),cents:c})).filter(x=>x.cents>0);
 await transaction(async s=>{if(isOn(await meta(s)))fail('Already switched.',409);const was=await meta(s);
  // Sales GoAffPro never got (its key was refusing) would otherwise be lost: they earn here. Self-purchases stay at nothing.
  for(const o of await s.list('orders'))if(brandOf(o)==='glow'&&o.is_test===false&&o.paid>=paidThrough&&o.paid<t&&['paid','shipped'].includes(o.status)&&o.affiliate&&o.commission_provider!=='native'&&['failed','queued','sending'].includes(o.goaffpro_status)&&!inGa.has(String(o.id))&&!/^Self-purchase/.test(String(o.goaffpro_message||''))){o.ledger_carry=true;await s.put('orders',o.id,o)}
  // Keep everyone's email on our own record: payouts, app invites and the self-purchase check need it once GoAffPro is gone.
  const who=await contacts(s);for(const a of await s.list('affiliates')){if((a.brand||'glow')!=='glow'||a.provider==='native'||!a.goaffpro_id)continue;const email=who.get(String(a.goaffpro_id)),own=OWN_ORDERS_EARN.has(a.slug);
   if((email&&!a.email)||(own&&!a.self_commission))await s.put('affiliates',a.slug,{...a,...(a.email||!email?{}:{email}),...(own?{self_commission:true}:{})})}
  for(const x of opening){const id='open:'+x.gid;if(!await s.get('glow_ledger',id))await s.put('glow_ledger',id,{id,gid:x.gid,kind:'opening_balance',cents:x.cents,created:t,note:'Earned in GoAffPro since the last payout, moved '+new Date(t*1000).toISOString().slice(0,10)+' ('+x.name+')'})}
  await s.put('integrations',META,{...(was&&was.next_local?{next_local:was.next_local}:{}),id:META,cutover_at:t,by:String(by||'Owner').slice(0,80),opening_cents:opening.reduce((a,x)=>a+x.cents,0),opening_people:opening.length,archive_at:arch.finished_at})});
 await reconcile();return status()}

// Lines payouts can pay. Lines already on a payout (aff_payouts.tx_ids) are left out by affiliate-payouts.cjs itself.
async function payoutLines(){const all=await transaction(s=>s.list('glow_ledger'));
 return all.map(e=>({tx_id:e.id,gid:String(e.gid),cents:e.cents,event:e.kind==='opening_balance'?'opening balance':e.order_id?'order':String(e.kind),entity:e.order_id?'order':'balance',entity_id:e.order_id?String(e.order_id):'',number:e.order_id?String(e.order_id):'',created:e.created}))}

// Owed per influencer = every line not yet on a payout.
async function owed(){const [all,pays]=await transaction(async s=>[await s.list('glow_ledger'),await s.list('aff_payouts')]);const taken=new Set();for(const r of pays)if(r.status!=='failed')for(const id of r.tx_ids||[])taken.add(id);
 const by=new Map();for(const e of all){if(taken.has(e.id))continue;by.set(e.gid,(by.get(e.gid)||0)+e.cents)}return by}

// Store orders counted here, in the same shape as GoAffPro orders in the Partners cache (partners.cjs cleanOrder).
async function cacheOrders(){
 const [rows,orders]=await transaction(async s=>[await s.list('glow_ledger_orders'),await s.list('orders')]);const byId=new Map(orders.map(o=>[o.id,o]));
 return rows.filter(r=>r.gid&&r.cents>0).map(r=>{const o=byId.get(r.order_id)||{};return{id:'store-'+r.order_id,affiliate_id:r.gid,number:String(r.order_id),total:o.total||0,subtotal:Math.max(0,(o.subtotal||0)-(o.discount||0)),commission:r.cents,status:'approved',created:o.paid||o.created||r.paid||0,
  buyer:String(o.customer&&o.customer.name||'').slice(0,120),email:String(o.customer&&o.customer.email||'').toLowerCase().slice(0,160),items:(o.items||[]).slice(0,30).map(i=>({name:String(i.name||'Item').slice(0,120),qty:Math.max(1,i.quantity||1)})),source:'store'}})}

// A new influencer's id after the switch: 10 digits starting with 9 (GoAffPro ids are 8 digits), so every screen that keys on
// the GoAffPro id keeps working.
async function localId(){return transaction(async s=>{const m=await s.get('integrations',META)||{id:META};m.next_local=(m.next_local||9000000000)+1;await s.put('integrations',META,m);return String(m.next_local)})}
// Influencers approved here (our own ids), in the Partners cache's shape.
async function localAffiliates(){return(await transaction(s=>s.list('affiliates'))).filter(a=>isLocal(a)&&a.goaffpro_id).map(a=>({id:String(a.goaffpro_id),name:a.name,first_name:String(a.name||'').split(' ')[0],email:String(a.email||'').toLowerCase(),phone:a.phone||'',instagram:a.instagram||'',facebook:'',website:'',ref_code:a.slug,coupon:'',status:a.active?'approved':'blocked',created_at:a.joined||0,approved_at:a.joined||0,birthday:'',earned:0,paid:0,pending:0,orders:0,note:''}))}
// The same orders in our GoAffPro copy's shape (dollars, GoAffPro field names), for the Influencer Admin and the book.
async function archiveOrders(){return(await cacheOrders()).map(o=>({id:o.id,affiliate_id:o.affiliate_id,number:o.number,total:o.total/100,subtotal:o.subtotal/100,commission:o.commission/100,status:'approved',created:o.created,customer:{name:o.buyer},customer_email:o.email,is_paid:true,line_items:o.items.map(i=>({name:i.name,quantity:i.qty})),source:'store'}))}
// The same people in our GoAffPro copy's shape, so the Influencer Admin and the book list them too.
async function archiveAffiliates(){return(await localAffiliates()).map(a=>({id:a.id,name:a.name,first_name:a.first_name,email:a.email,phone:a.phone,instagram:a.instagram,ref_code:a.ref_code,status:a.status,created_at:a.created_at,approved_at:a.approved_at,signup_page:'glowglps.com'}))}
async function status(){const m=await meta();if(!isOn(m))return{on:false};const o=await owed();const lines=await transaction(s=>s.list('glow_ledger'));
 return{on:true,cutover_at:m.cutover_at,by:m.by,opening_cents:m.opening_cents,opening_people:m.opening_people,reconciled_at:m.reconciled_at||null,owed_cents:[...o.values()].reduce((a,c)=>a+c,0),owed_people:[...o.values()].filter(c=>c>0).length,
  earned_since_cents:lines.filter(e=>e.kind!=='opening_balance').reduce((a,e)=>a+e.cents,0),orders_since:lines.filter(e=>e.kind==='commission_earned').length}}
module.exports={_setPaidThrough:v=>{PAID_THROUGH=v},contacts,isLocal,isLocalId,archiveAffiliates,localId,localAffiliates,on,meta,isOn,target,reconcileOrder,reconcile,start,payoutLines,owed,cacheOrders,archiveOrders,status,DEFAULT_BPS};
