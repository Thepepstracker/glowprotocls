'use strict';
// A nasal spray and its vial are one count (Jonah, 29 Dec 2026: "if that vial for the nasal spray is in, the nasal is in too …
// If quantity goes up, they go up for both, same if they go down"). Each nasal spray joins its vial's stock group, the same
// group the kits and the Zader copies already use, and takes the vial's count. Runs with the every-minute worker, so a nasal
// spray added later joins by itself. A pair that matches nothing, or more than one vial, is left alone.
const inventory=require('./inventory.cjs');
const OPEN=['order_received','awaiting_payment','payment_submitted'];
const isNasal=p=>/nasal spray/i.test(String(p.name||'')),brandOf=p=>p.brand||'glow',single=p=>!(Number(p.units)>1)&&!(Array.isArray(p.components)&&p.components.length);
const clean=v=>String(v||'').toLowerCase().replace(/\bnasal[ -]spray\b/g,' ').replace(/\bacetate\b/g,' ').replace(/\/\s*\d+\s*ml\b/g,' ').replace(/^\s*wolverine\s*\((.*?)\)/,'$1').replace(/[^a-z0-9+.]+/g,' ').replace(/\s*\+\s*/g,'+').trim();
// Glow Fuel's vial has its size in the SKU only.
const keysOf=p=>new Set([clean(p.name),/\d/.test(p.name)?'':clean(String(p.sku||'').replace(/(\d)\s*mg$/i,'$1 mg'))].filter(Boolean));
function vialFor(nasal,all){const want=clean(nasal.name),hits=all.filter(p=>p.id!==nasal.id&&brandOf(p)===brandOf(nasal)&&!isNasal(p)&&single(p)&&keysOf(p).has(want));return hits.length===1?hits[0]:null}
function plan(all){const out=[];for(const n of all){if(brandOf(n)!=='glow'||!isNasal(n)||!single(n))continue;const v=vialFor(n,all);if(!v||v.stock_pool&&v.stock_pool===n.stock_pool)continue;
 const group=all.filter(p=>p.id===n.id||n.stock_pool&&p.stock_pool===n.stock_pool);if(group.some(p=>!isNasal(p)))continue;out.push({nasal:n,vial:v,group})}return out}
async function sync(s){const all=await s.list('products'),todo=plan(all),linked=[],later=[];if(!todo.length)return{linked,later};
 const open=(s.listLite?await s.listLite('orders'):await s.list('orders')).filter(o=>OPEN.includes(o.status));
 for(const {nasal,vial,group} of todo){const ids=new Set(group.map(p=>p.id));
  // An unpaid order already took this spray off its old count; if it is canceled the spray goes back. Wait for it.
  if(open.some(o=>(o.items||[]).some(i=>ids.has(i.id)))){later.push(nasal.name);continue}
  const v=await s.get('products',vial.id);let pool=v.stock_pool;
  if(!pool){pool='shared-'+(clean(vial.sku).replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50)||vial.id);if(all.some(p=>p.stock_pool===pool))continue;v.stock_pool=pool;await s.put('products',v.id,v)}
  const stock=Number(v.stock)||0,first=await s.get('products',nasal.id);
  await inventory.run({path:'/nasal-links',reason:'Shares the vial count'},async()=>inventory.logMove(s,{...first,stock_pool:pool},Number(first.stock)||0,stock));
  for(const g of group){const cur=await s.get('products',g.id);cur.stock_pool=pool;cur.stock=stock;if(v.sold_out===true)cur.sold_out=true;else delete cur.sold_out;await s.put('products',cur.id,cur)}
  linked.push(nasal.name)}
 return{linked,later}}
module.exports={sync,plan,vialFor,clean};
