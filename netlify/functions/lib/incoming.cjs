'use strict';
// Incoming stock (Jonah, 27 Nov 2026: "where we are more confident on our inventory ... see what is coming in today and
// what is ordered ... then it relays it to packing.html so we can see what's coming in but also what can be packed and
// what can't"). A scheduled task reads the supplier's ERP every 2 hours (8 AM – 6 PM ET) and saves what it found here.
// Packing Check reads it back and works out, order by order, what can be packed now, what can be packed when today's
// delivery lands, what is waiting on a later delivery, and what is not on order at all.
//
//   GET  /admin/incoming  → the last saved list
//   POST /admin/incoming  {source, checked_at, shipments:[{ref, supplier (ERP / JKL — which warehouse), ordered_on, status, eta, carrier, tracking, note,
//                          lines:[{name, qty, product_id?}]}]}  → replaces it (staff or owner)
// qty is in single vials (a box of 10 = 10). product_id is the store product the line was matched to; a line the task
// could not match is kept with product_id null and shown as "not matched" so nothing is silently dropped.
const STATUSES=['ordered','processing','shipped','out_for_delivery','delivered','received'];
// Jonah, 28 Nov 2026: "the ones that are already delivered they are good. it needs to be new orders that are on the way and
// not delivered." Boxes delivered before Receiving Check started are already on the shelf: they count as received and are
// never offered for checking in (so they can't be added to stock twice). Only boxes delivered from this day on are checked in.
const RECEIVING_FROM='2026-11-29';
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const str=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
const day=v=>{const s=str(v,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))?s:''};
function clean(b,products,now){
 if(!b||!Array.isArray(b.shipments))fail('Send a shipments list.');if(b.shipments.length>60)fail('Too many shipments (60 at most).');
 const ids=new Set(products.map(p=>p.id));
 const shipments=b.shipments.map((x,i)=>{if(!x||typeof x!=='object')fail('Shipment '+(i+1)+' is not valid.');
  const status=STATUSES.includes(x.status)?x.status:fail('Shipment '+(i+1)+': status must be one of '+STATUSES.join(', ')+'.');
  const lines=(Array.isArray(x.lines)?x.lines:[]).slice(0,150).map((l,j)=>{const qty=Math.round(Number(l&&l.qty));if(!Number.isFinite(qty)||qty<1||qty>100000)fail('Shipment '+(i+1)+' line '+(j+1)+': qty must be a whole number of vials.');
   const pid=l.product_id==null||l.product_id===''?null:Number(l.product_id);return{name:str(l.name,120)||'Unnamed item',qty,product_id:pid!=null&&ids.has(pid)?pid:null}});
  if(!lines.length)fail('Shipment '+(i+1)+' has no items.');
  return{ref:str(x.ref,60),supplier:str(x.supplier,40),status,eta:day(x.eta),carrier:str(x.carrier,30),tracking:str(x.tracking,60),note:str(x.note,200),ordered_on:day(x.ordered_on),delivered_on:day(x.delivered_on),lines}});
 return{source:str(b.source,80)||'Supplier ERP',checked_at:Number.isFinite(Number(b.checked_at))?Math.floor(Number(b.checked_at)):now,saved_at:now,shipments}}
// One supplier order, several boxes (Jonah, 4 Dec 2026: "a massive order from erp … separated between 3 warehouses, and we got
// both western and eastern today"). Each box is checked in on its own (incoming_received refs "<order>#<n>", parent = order);
// the order shows what is still to come per item until the last box closes it. The ERP list itself is never changed, so the
// every-2-hours supplier check can't undo a box.
function boxesOf(done,ref){return Object.entries((done&&done.refs)||{}).filter(([,r])=>r&&r.parent===ref&&r.box).map(([key,r])=>({key,...r})).sort((a,b)=>(a.box.n||0)-(b.box.n||0))}
function receivedByLine(sh,boxes){const got=sh.lines.map(()=>0);for(const b of boxes)for(const l of b.lines||[]){const i=Number.isInteger(l.line)&&sh.lines[l.line]&&sh.lines[l.line].name===l.name?l.line:sh.lines.findIndex(x=>x.name===l.name);if(i>=0)got[i]+=Number(l.got)||0}return got}
const boxView=b=>({n:b.box.n,name:b.box.name,tracking:b.box.tracking||'',carrier:b.box.carrier||'',at:b.at,by_name:b.by_name||'',vials:[...(b.lines||[]),...(b.extra||[])].reduce((n,l)=>n+(Number(l.got)||0),0)});
// The incoming list as staff and Packing see it: an order with boxes checked in shows only what is still to come.
function view(inc,done){if(!inc)return{source:'',checked_at:0,saved_at:0,shipments:[]};
 return{...inc,shipments:(inc.shipments||[]).map(sh=>{const boxes=boxesOf(done,sh.ref);if(!boxes.length)return sh;if(sh.status==='received')return{...sh,boxes:boxes.map(boxView)};
  const got=receivedByLine(sh,boxes);return{...sh,boxes:boxes.map(boxView),lines:sh.lines.map((l,i)=>({...l,ordered:l.qty,received:got[i],qty:Math.max(0,l.qty-got[i])}))}})}}
async function route(s,path,body,method,actor,now=Math.floor(Date.now()/1000)){
 // "Already on the shelf": close a box without adding stock (it was put away before it was checked in here).
 if(path==='/admin/incoming/already-in'&&method==='POST'){const ref=str(body.ref,60);if(!ref)fail('Which box?');const inc=await s.get('integrations','incoming'),sh=inc&&(inc.shipments||[]).find(x=>x.ref===ref);if(!sh)fail('That box is not in the list. Refresh.',404);
  const done=(await s.get('integrations','incoming_received'))||{refs:{}};if(done.refs[ref])fail('This box is already done.',409);const staff=actor&&actor!=='owner'?await s.get('staff',actor):null;
  done.refs[ref]={at:now,by:actor,by_name:staff&&staff.name||'Owner',already_in:true,supplier_ref:ref,prev_status:sh.status,lines:[],extra:[],not_added:[],short:[],over:[],note:'Already on the shelf — nothing added',added:[]};await s.put('integrations','incoming_received',done);
  sh.status='received';sh.received_at=now;await s.put('integrations','incoming',inc);return{ok:true,ref}}
 // Reopen a box marked "already on the shelf" by mistake (Jonah, 18 Dec 2026: "when i hit already on the shelf, it said marked
 // done, nothing was added"). Only a box closed that way can be reopened: nothing was added for it, so nothing is taken back.
 // It goes back to Here now so it can be checked in and added to stock.
 if(path==='/admin/incoming/reopen'&&method==='POST'){const ref=str(body.ref,60);if(!ref)fail('Which box?');
  const done=(await s.get('integrations','incoming_received'))||{refs:{}},r=done.refs[ref];if(!r)fail('That box is not marked done.',404);if(!r.already_in||(r.added||[]).length)fail('That box was checked in and added to stock, so it can\'t be reopened here.',409);
  delete done.refs[ref];await s.put('integrations','incoming_received',done);
  const inc=await s.get('integrations','incoming'),sh=inc&&(inc.shipments||[]).find(x=>x.ref===ref);if(sh){sh.status=r.prev_status&&r.prev_status!=='received'?r.prev_status:'delivered';delete sh.received_at;await s.put('integrations','incoming',inc)}
  return{ok:true,ref,status:sh?sh.status:''}}
 if(path!=='/admin/incoming')return null;
 if(method==='GET')return view(await s.get('integrations','incoming'),await s.get('integrations','incoming_received'));
 if(method==='POST'){const rec=clean(body,await s.list('products'),now);{/* a delivery already added to stock (Received) stays received */const got=((await s.get('integrations','incoming_received'))||{}).refs||{};for(const x of rec.shipments){if(x.ref&&got[x.ref])x.status='received';else if(x.status==='delivered'&&x.delivered_on&&x.delivered_on<RECEIVING_FROM)x.status='received'}}rec.saved_by=actor;await s.put('integrations','incoming',rec);return{ok:true,shipments:rec.shipments.length,lines:rec.shipments.reduce((n,x)=>n+x.lines.length,0),unmatched:rec.shipments.reduce((n,x)=>n+x.lines.filter(l=>l.product_id===null).length,0)}}
 fail('Endpoint not found.',404)}
module.exports={route,clean,view,boxesOf,receivedByLine,STATUSES,RECEIVING_FROM};
