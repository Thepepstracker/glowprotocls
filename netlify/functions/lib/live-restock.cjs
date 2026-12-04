'use strict';
// Live restock (Jonah, 1 Dec 2026): "make a report in the live tracker area that logs and compares to inventory so then when
// it logs and compares it makes the cart in either JKL's or ERP's cart of what is necessary during the live".
// His choices: the carts are topped up every 30 minutes while a live is on, and each product is ordered up to 3 weeks of
// stock at its normal selling rate, counting what is already on order, in boxes of 10.
//
// The store cannot sign in to ERP or JKL, so it only works out the list. A scheduled task (Claude in Chrome on Jonah's Mac)
// reads this list, sets the ERP and JKL carts to match, and logs what it did here. It never checks out: Jonah places and
// pays for the order himself.
//
//   GET  /admin/live/restock        → for the live that is on (else the last one): one row per stock pile sold during it
//   POST /admin/live/restock/log    {supplier:'ERP'|'JKL', items:[{product_id, boxes, name?}], note?, cart_total?}
//                                   → saves a cart top-up on that live (newest first, 200 kept)
const DAY=86400,RATE_DAYS=28,TARGET_DAYS=21,BOX=10,SUPPLIERS=['ERP','JKL'],MAX_LOG=200;
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const str=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
const poolKey=p=>p.stock_pool?String(p.stock_pool):'id:'+p.id;
const isBundle=p=>Array.isArray(p&&p.components)&&p.components.length>0;
const isMerch=p=>!!(p&&(p.merch_kind||p.merch_design||p.category==='merch'));
// Orders that took stock: not a test, not a draft that never went anywhere, not canceled or expired.
const TOOK=['order_received','awaiting_payment','payment_submitted','paid','shipped'];
const took=o=>o&&o.is_test!==true&&TOOK.includes(o.status);
const placed=o=>o.submitted_at||o.created||0;
// Vials a line takes from each product: a bundle draws from its parts, a kit takes its units, anything else 1 per item.
function draws(line,byId){
 if(Array.isArray(line.draws)&&line.draws.length)return line.draws.map(d=>({id:d.id,qty:Number(d.qty)||1}));
 const p=byId.get(line.id);if(p&&isBundle(p))return p.components.map(c=>({id:c.id,qty:Number(c.qty)||1}));
 return[{id:line.id,qty:Math.max(1,Number.isSafeInteger(line.units)?line.units:(p&&p.units>1?p.units:1))}];
}
function soldByPool(orders,byId,from,to){
 const out=new Map();
 for(const o of orders){if(!took(o))continue;const t=placed(o);if(t<from||t>=to)continue;
  for(const l of o.items||[])for(const d of draws(l,byId)){const p=byId.get(d.id);if(!p)continue;const k=poolKey(p);out.set(k,(out.get(k)||0)+(Number(l.quantity)||0)*d.qty)}}
 return out;
}
// Where each product was last bought from, out of the checked-in deliveries (the same receipts as "Where we buy each peptide").
function lastSupplier(received,incoming,byId){
 const byRef=new Map(((incoming&&incoming.shipments)||[]).map(x=>[x.ref,x])),last=new Map();
 for(const [ref,r] of Object.entries((received&&received.refs)||{})){
  const sh=byRef.get(r.supplier_ref||ref),who=str(r.supplier,40)||str(sh&&sh.supplier,40);if(!SUPPLIERS.includes(who))continue;
  for(const l of [...(r.lines||[]),...(r.extra||[])]){const p=byId.get(l.product_id);if(!p||!(Number(l.got)>0))continue;const k=poolKey(p),at=r.at||0,cur=last.get(k);if(!cur||at>cur.at)last.set(k,{supplier:who,at})}}
 return last;
}
// Vials already ordered and not yet checked in.
function onOrder(incoming,received,byId){
 const done=(received&&received.refs)||{},out=new Map();
 for(const sh of (incoming&&incoming.shipments)||[]){if(sh.status==='received'||(sh.ref&&done[sh.ref]))continue;
  for(const l of sh.lines||[]){const p=byId.get(l.product_id);if(!p)continue;const k=poolKey(p);out.set(k,(out.get(k)||0)+(Number(l.qty)||0))}}
 return out;
}
// The name a person knows the pile by: the single vial, not the kit, in the Glow catalog when there is one.
function pileName(members){
 const pick=members.find(p=>!(p.units>1)&&(p.brand||'glow')==='glow')||members.find(p=>!(p.units>1))||members[0];
 return String(pick.name||'').replace(/\s*·\s*Kit of \d+$/i,'');
}
function plan({orders,products,incoming,received,live,now}){
 const byId=new Map(products.map(p=>[p.id,p])),piles=new Map();
 for(const p of products){if(isBundle(p)||isMerch(p))continue;const k=poolKey(p);(piles.get(k)||piles.set(k,[]).get(k)).push(p)}
 const from=live.started_at,to=live.ended_at||now;
 const tonight=soldByPool(orders,byId,from,to),recent=soldByPool(orders,byId,now-RATE_DAYS*DAY,now);
 const coming=onOrder(incoming,received,byId),last=lastSupplier(received,incoming,byId);
 const rows=[];
 for(const [k,sold] of tonight){const members=piles.get(k);if(!members||!sold)continue;
  const stock=Number(members[0].stock)||0,on_order=coming.get(k)||0,per_day=(recent.get(k)||0)/RATE_DAYS;
  const target=Math.ceil(per_day*TARGET_DAYS),need=Math.max(0,target-stock-on_order),boxes=need?Math.ceil(need/BOX):0;
  const sup=last.get(k);
  rows.push({pile:k,product_id:(members.find(p=>!(p.units>1))||members[0]).id,name:pileName(members),sold_live:sold,stock,on_order,
   per_day:Math.round(per_day*10)/10,target,need,boxes,supplier:sup?sup.supplier:''});
 }
 rows.sort((a,b)=>b.boxes-a.boxes||b.sold_live-a.sold_live||a.name.localeCompare(b.name,'en',{numeric:true}));
 const carts={};for(const s of SUPPLIERS)carts[s]=rows.filter(r=>r.boxes>0&&r.supplier===s).map(r=>({product_id:r.product_id,name:r.name,boxes:r.boxes}));
 return{live:{id:live.id,started_at:live.started_at,ended_at:live.ended_at||null,running:!live.ended_at},rule:{rate_days:RATE_DAYS,target_days:TARGET_DAYS,box:BOX},
  rows,carts,no_supplier:rows.filter(r=>r.boxes>0&&!r.supplier).map(r=>({product_id:r.product_id,name:r.name,boxes:r.boxes})),log:(live.restock_log||[]).slice(0,MAX_LOG),at:now};
}
async function pickLive(s,active){const L=await active(s);if(L)return L;
 const all=(await s.list('live_sessions')).filter(x=>x.id!=='active'&&x.started_at);all.sort((a,b)=>b.started_at-a.started_at);return all[0]||null}
async function route(s,path,body,method,who,{active,now}){
 if(path==='/admin/live/restock'&&method==='GET'){const L=await pickLive(s,active);if(!L)return{live:null,rows:[],carts:{ERP:[],JKL:[]},no_supplier:[],log:[],at:now};
  const orders=s.listLite?await s.listLite('orders'):await s.list('orders');
  return plan({orders,products:await s.list('products'),incoming:require('./incoming.cjs').view(await s.get('integrations','incoming'),await s.get('integrations','incoming_received')),received:await s.get('integrations','incoming_received'),live:L,now})}
 if(path==='/admin/live/restock/log'&&method==='POST'){const L=await pickLive(s,active);if(!L)bad('There is no live to log this on.',404);
  const supplier=str(body&&body.supplier,10).toUpperCase();if(!SUPPLIERS.includes(supplier))bad('Supplier must be ERP or JKL.');
  const items=Array.isArray(body&&body.items)?body.items:bad('Send the items that are in the cart.');if(items.length>80)bad('Too many items.');
  const byId=new Map((await s.list('products')).map(p=>[p.id,p]));
  const clean=items.map((x,i)=>{const p=byId.get(Number(x&&x.product_id));if(!p)bad('Item '+(i+1)+' is not a store product.');const boxes=Number(x.boxes);if(!Number.isInteger(boxes)||boxes<0||boxes>500)bad('Item '+(i+1)+': boxes must be a whole number.');return{product_id:p.id,name:str(x.name,120)||pileName([p]),boxes}});
  const total=body.cart_total==null||body.cart_total===''?null:Math.round(Number(body.cart_total)*100);if(total!=null&&!(total>=0&&total<1e9))bad('Cart total must be a dollar amount.');
  const entry={at:now,supplier,items:clean,boxes:clean.reduce((n,x)=>n+x.boxes,0),...(total!=null?{cart_total_cents:total}:{}),note:str(body.note,300),by:who};
  const fresh=await s.get('live_sessions',L.id);fresh.restock_log=[entry,...(fresh.restock_log||[])].slice(0,MAX_LOG);await s.put('live_sessions',fresh.id,fresh);return{ok:true,entry}}
 return null;
}
module.exports={route,plan,RATE_DAYS,TARGET_DAYS,BOX};
