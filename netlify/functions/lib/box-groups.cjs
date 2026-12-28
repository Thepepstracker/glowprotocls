'use strict';
// One box, one label (Jonah, 12 Dec 2026: "sort out orders that only need 1 label then put it in the packing area").
// Paid orders not yet labelled, for the same customer (email) and the same address, go in one box:
//   - the first one (earliest placed) is the main order: it gets the only label;
//   - the others get box_into = main id: Shippo and the 4 PM label run skip them, Packing Check shows them right under the
//     main box with "📦 goes in the box with …", and when the main label is bought they are marked shipped with the same
//     tracking number (same_box_as), and the customer gets the usual shipped email with that tracking.
// Different addresses are never grouped. Staff can undo a group.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{const e=new Error(m);e.status=status;throw e};
const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const door=c=>[c?.address,c?.address2,c?.city,c?.state,String(c?.zip||'').slice(0,5)].map(norm).join('|');
const hasLabel=o=>!!(o.tracking||o.shipment?.tracking||o.shippo_transaction_id&&!o.label_refund);
const open=o=>o&&!require('./boards.cjs').boardsOnly(o)&&o.is_test===false&&o.status==='paid'&&!!o.paid&&!hasLabel(o)&&!o.manual&&!o.replacement;

function suggest(orders){
 const by=new Map();
 for(const o of orders){if(!open(o)||o.box_into)continue;const e=norm(o.customer?.email);if(!e)continue;const k=(o.brand||'glow')+'#'+e+'#'+door(o.customer);(by.get(k)||by.set(k,[]).get(k)).push(o)}
 const groups=[];for(const list of by.values()){if(list.length<2)continue;list.sort((a,b)=>(a.created||0)-(b.created||0));groups.push({main:list[0].id,others:list.slice(1).map(o=>o.id),name:list[0].customer?.name||'',orders:list.length})}
 // Same email, different address: shown so staff can decide, never grouped automatically.
 const byEmail=new Map();for(const o of orders){if(!open(o))continue;const e=norm(o.customer?.email);if(!e)continue;(byEmail.get(e)||byEmail.set(e,[]).get(e)).push(o)}
 const split=[];for(const list of byEmail.values()){const doors=new Set(list.map(o=>door(o.customer)));if(list.length>1&&doors.size>1)split.push({name:list[0].customer?.name||'',orders:list.map(o=>o.id),addresses:doors.size})}
 return{groups,split};
}

function link(main,other,actor){other.box_into=main.id;other.ships_with=main.id;other.box_linked={at:now(),by:actor||'staff'};main.box_orders=[...new Set([...(main.box_orders||[]),other.id])];if(!main.ships_with)main.ships_with=other.id}

async function route(path,body,method,actor){
 if(path==='/admin/box-groups'&&method==='GET')return transaction(async s=>{const orders=await s.list('orders');const sug=suggest(orders);const linked=orders.filter(o=>o.box_into&&o.status==='paid').map(o=>({id:o.id,into:o.box_into,name:o.customer?.name||''}));return{...sug,linked}});
 if(method!=='POST')return null;
 if(path==='/admin/box-groups/apply')return transaction(async s=>{const orders=await s.list('orders'),byId=new Map(orders.map(o=>[o.id,o]));const {groups}=suggest(orders);let boxes=0,joined=0;
  for(const g of groups){if(body.main&&g.main!==body.main)continue;const main=byId.get(g.main);for(const id of g.others){const o=byId.get(id);link(main,o,actor);await s.put('orders',o.id,o);joined++}await s.put('orders',main.id,main);boxes++}
  return{ok:true,boxes,orders_joined:joined,labels_saved:joined}});
 if(path==='/admin/box-groups/unlink')return transaction(async s=>{const o=await s.get('orders',String(body.id||''));if(!o||!o.box_into)bad('That order is not in another box.',404);if(o.status!=='paid')bad('It already shipped with the other box.',409);
  const main=await s.get('orders',o.box_into);delete o.box_into;delete o.box_linked;if(o.ships_with===main?.id)delete o.ships_with;await s.put('orders',o.id,o);
  if(main){main.box_orders=(main.box_orders||[]).filter(x=>x!==o.id);if(main.ships_with===o.id)main.ships_with=main.box_orders[0]||undefined;if(!main.ships_with)delete main.ships_with;if(!main.box_orders.length)delete main.box_orders;await s.put('orders',main.id,main)}return{ok:true}});
 return null;
}

// Called right after the main order's label is bought (inside the same transaction store): the orders in its box ship with it.
async function follow(s,main){const out=[];if(!main||!(main.box_orders||[]).length)return out;
 for(const id of main.box_orders){const o=await s.get('orders',id);if(!o||o.box_into!==main.id||o.status!=='paid')continue;
  o.status='shipped';o.tracking=main.tracking;o.shipment={...(main.shipment||{}),label_url:null,same_box_as:main.id};o.shippo_status='same_box';o.shippo_message='';await s.put('orders',o.id,o);out.push(o)}
 return out}

module.exports={suggest,route,follow,door,open};
