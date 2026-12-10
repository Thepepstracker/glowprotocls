'use strict';
// Zader's dashboard shows Zader's business and nothing of Glow's (Jonah, 10 Dec 2026: "making sure the dashboard is 100% off
// of glows"). Both stores share one database, one shelf and one back office, so until now the Zader view got Glow's rows
// from the server and the page hid most of them. These helpers cut each Management answer down to one store's rows before
// it leaves the server. Glow's own view is left exactly as it was: Packing and the Glow dashboard still need every box.
// What stays shared on purpose: the product shelf (same vials), staff, payment recipients, shipping accounts, Autopilot
// switches, and a customer's points balance (one balance works on both stores).
const brands=require('./brands.cjs');
const of=x=>(x&&x.brand)||'glow';
const prefix=b=>brands.get(b).order_prefix+'-';
const ownsId=(id,b)=>String(id||'').startsWith(prefix(b));
const scoped=b=>b&&b!=='glow';
// /admin/data
function adminData(d,b){if(!scoped(b))return d;
 const orders=(d.orders||[]).filter(o=>of(o)===b),ids=new Set(orders.map(o=>o.id));
 return{...d,orders,coupons:(d.coupons||[]).filter(c=>of(c)===b),affiliates:(d.affiliates||[]).filter(a=>of(a)===b),
  manual_shipments:(d.manual_shipments||[]).filter(m=>of(m)===b&&(!m.order_id||ownsId(m.order_id,b))||ids.has(m.order_id)),
  audit:(d.audit||[]).filter(a=>ownsId(a.order_id,b)||new RegExp(b,'i').test(String(a.action||'')+' '+String(a.order_id||''))),
  goaffpro:{},...(d.skool?{skool:undefined}:{})}}
// /admin/customers: only people who have ordered from this store; their history shows this store's orders only.
function customers(d,orders,b){if(!scoped(b))return d;
 const mine=orders.filter(o=>of(o)===b&&o.is_test===false),byId=new Set(mine.map(o=>o.customer_id).filter(Boolean)),byEmail=new Set(mine.map(o=>String(o.customer?.email||'').trim().toLowerCase()).filter(Boolean));
 const keep=(d.customers||[]).filter(c=>byId.has(c.id)||byEmail.has(String(c.email||'').trim().toLowerCase())),ids=new Set(keep.map(c=>c.id));
 return{...d,customers:keep,imports:[],ledger:(d.ledger||[]).filter(e=>ids.has(e.customer_id)).map(e=>!e.order_id||ownsId(e.order_id,b)?e:{...e,order_id:null,note:'From a past order'})}}
// /admin/waiting: the late product is the same vial on both shelves, so the row stays; the orders under it are this store's.
function waiting(d,b){if(!scoped(b))return d;return{...d,rows:(d.rows||[]).map(w=>({...w,orders:(w.orders||[]).filter(o=>ownsId(o.id,b))}))}}
module.exports={of,ownsId,scoped,adminData,customers,waiting};
