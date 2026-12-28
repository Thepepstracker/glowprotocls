'use strict';
// Inventory you can trust (Jonah, 27 Nov 2026: "i need you to know whats going in and out and i want to be more focused
// and confident about what we have"; "build now").
//   1. In / out log: every change to a store count is written to stock_log with before, after, why and who.
//      The reason comes from the request that changed it (an order, a cancel, a count, a delivery, a product edit…).
//   2. Count sheet: staff type what is physically on the shelf. The store count = shelf − what the waiting boxes still
//      need (the store takes stock off when an order is placed, so those vials are on the shelf but already counted out).
//   3. Received: a supplier delivery from the incoming list is added to the counts in one tap, once.
//
//   GET  /admin/inventory              → pools: name, store count, waiting in boxes, should be on the shelf
//   GET  /admin/inventory/log          → the last 30 days of moves (newest first, at most 1,500)
//   POST /admin/inventory/count        {counts:[{product_id, shelf}], note}
//   POST /admin/inventory/receive      {ref} or {ref, counted, extra, note} or {manual, extra, note}  (see Receiving Check below)
//   GET  /admin/inventory/received     → deliveries checked in over the last 60 days
//   GET  /admin/inventory/sources      → per peptide, how many vials came from each warehouse and when
const {AsyncLocalStorage}=require('node:async_hooks');
const ctx=new AsyncLocalStorage();
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const now=()=>Math.floor(Date.now()/1000);
const str=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
const lineUnits=l=>Math.max(1,Number.isSafeInteger(l&&l.units)?l.units:1);
const lineDraws=l=>Array.isArray(l&&l.draws)&&l.draws.length?l.draws:[{id:l.id,qty:lineUnits(l)}];
const poolKey=p=>p.stock_pool||('p'+p.id);

// What a move is called in the log, by the request that made it.
const SOURCES=[[/^\/orders(\/|$)|^\/checkout|^\/quote/,'Order placed'],[/^\/admin\/inventory\/count/,'Shelf count'],[/^\/admin\/inventory\/receive/,'Delivery received'],
 [/^\/admin\/manual-shipment/,'Free / replacement box'],[/^\/admin\/product/,'Product edited'],[/^\/admin\/(status|order)/,'Order changed or canceled'],
 [/refund/,'Refund'],[/subscri/,'Subscription box'],[/^\/admin\/live/,'Live show'],[/expire|autopilot|cron|sweep/,'Unpaid order closed']];
function reasonOf(path){const p=String(path||'');for(const [re,name] of SOURCES)if(re.test(p))return name;return p?'Store: '+p.slice(0,40):'Automatic (store)'}
function run(meta,fn){return ctx.run({...meta},fn)}
function current(){return ctx.getStore()||{}}
// Called by store-core's setStock (one entry per pool change).
async function logMove(s,p,from,to){if(from===to)return;const c=current(),t=now(),id=t+'-'+Math.random().toString(36).slice(2,8);
 await s.put('stock_log',id,{id,at:t,product_id:p.id,name:p.name,pool:poolKey(p),from,to,delta:to-from,reason:c.reason||reasonOf(c.path),ref:c.ref||'',by:c.actor||'',note:c.note||''})}

function poolsOf(products){const pools=new Map();for(const p of products){if(p.made_to_order)continue;const k=poolKey(p);let x=pools.get(k);if(!x){x={key:k,name:p.name,stock:Number(p.stock)||0,ids:[],active:false,single:null};pools.set(k,x)}
 x.ids.push(p.id);if(p.active)x.active=true;if(p.brand!=='zader'&&!(Number(p.units)>1)&&!(p.components||[]).length&&!x.single){x.single=p.id;x.name=p.name;x.stock=Number(p.stock)||0}}return pools}
// Vials still on the shelf that the store has already taken off the count: orders placed but not sent yet.
function waiting(orders,manuals,t=now()){const need=new Map(),add=(id,q)=>need.set(id,(need.get(id)||0)+q);
 const open=['order_received','awaiting_payment','payment_submitted','paid'];
 for(const o of orders){if(o.is_test!==false)continue;let take=open.includes(o.status);
  if(o.status==='shipped'){const sh=o.shipment||{},d=o.delivery||{},tr=o.track||{};take=!(o.packed&&o.packed.at)&&(sh.label_created_at||0)>t-7*86400&&!d.first_scan_at&&!tr.first_scan_at&&!d.delivered&&tr.state!=='delivered'&&tr.state!=='in_transit'}
  if(!take)continue;const mine=new Map();for(const l of o.items||[])for(const d of lineDraws(l))mine.set(d.id,(mine.get(d.id)||0)+(l.quantity||0)*(d.qty||1));
  // A checked box already holds some vials (Packing Check box check): those are off the shelf, so only the rest is still waiting.
  const bc=o.box_check,fpNow=(o.items||[]).map(i=>i.id+':'+i.quantity).join(',');if(bc&&bc.have_ids&&String(bc.fp||'').split('|')[0]===fpNow)for(const [id,q] of Object.entries(bc.have_ids)){const k=Number(id);if(mine.has(k))mine.set(k,Math.max(0,mine.get(k)-(Number(q)||0)))}
  for(const [id,q] of mine)add(id,q)}
 for(const m of manuals||[]){if(m.status!=='open'||!m.stock_taken||(m.packed&&m.packed.at)||m.label_created_at&&m.label_created_at<t-7*86400)continue;for(const l of m.items||[])for(const d of lineDraws(l))add(d.id,(l.quantity||0)*(d.qty||1))}
 return need}
async function overview(s){const [products,orders,manuals]=await Promise.all([s.list('products'),s.listLite?s.listLite('orders'):s.list('orders'),s.list('manual_shipments')]);
 const pools=poolsOf(products),need=waiting(orders,manuals),byId=new Map(products.map(p=>[p.id,p]));
 const out=[];for(const x of pools.values()){let w=0;for(const id of x.ids)w+=need.get(id)||0;out.push({key:x.key,product_id:x.single||x.ids[0],name:x.name,active:x.active,store:x.stock,waiting:w,shelf:x.stock+w})}
 out.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));return{pools:out,at:now()}}

// Per peptide, how many vials came from each warehouse and when (also read by smart-dash.cjs for who to order from).
async function sourcesOf(s){
  const done=(await s.get('integrations','incoming_received'))||{refs:{}};
  const inc=await s.get('integrations','incoming'),byRef=new Map(((inc&&inc.shipments)||[]).map(x=>[x.ref,x]));
  const products=await s.list('products'),byId=new Map(products.map(p=>[p.id,p]));
  const rows=new Map();
  for(const [ref,r] of Object.entries(done.refs)){if(r&&r.summary)continue; // a split order's close-out repeats its boxes
   const who=str(r.supplier,40)||str(byRef.get(r.supplier_ref||ref)&&byRef.get(r.supplier_ref||ref).supplier,40)||'Unknown';
   for(const l of [...(r.lines||[]),...(r.extra||[])]){
    const pid=l.product_id,qty=Number(l.got)||0;if(pid==null||qty<1)continue;
    let row=rows.get(pid);if(!row){const p=byId.get(pid);row={product_id:pid,name:p?p.name:(l.product||l.name||'Product '+pid),total:0,by:{}};rows.set(pid,row)}
    row.total+=qty;const b=row.by[who]||(row.by[who]={supplier:who,qty:0,last:0,deliveries:0});
    b.qty+=qty;b.deliveries++;if((r.at||0)>b.last)b.last=r.at||0;
   }
  }
  const out=[...rows.values()].map(r=>{const by=Object.values(r.by).sort((a,b)=>b.last-a.last||b.qty-a.qty);
   return{...r,by,last_supplier:by.length?by[0].supplier:'',suppliers:by.length}});
  out.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  return{products:out,at:now()}}
async function route(s,path,body,method,actor,setStock){
 if(path==='/admin/inventory'&&method==='GET')return overview(s);
 // Run the back-in-stock step again for a delivery that was checked in before it existed (18 Dec 2026). Safe to repeat:
 // a group that is no longer sold out or pre-order is left alone.
 if(path==='/admin/inventory/back-in-stock'&&method==='POST'){const ref=String(body.ref||'').trim().slice(0,60),r=(((await s.get('integrations','incoming_received'))||{}).refs||{})[ref];if(!r)fail('That delivery is not checked in.',404);
  const plan=[...(r.lines||[]).filter(l=>l.product_id!=null&&l.got>0).map(l=>({pid:Number(l.product_id),qty:l.got})),...(r.extra||[]).map(e=>({pid:Number(e.product_id),qty:e.got}))];
  return{ok:true,ref,back:await backInStock(s,plan,{ref,actor,note:'Back-in-stock step run after check-in'})}}
 if(path==='/admin/inventory/log'&&method==='GET'){const cut=now()-30*86400;const rows=(await s.list('stock_log')).filter(r=>r.at>=cut).sort((a,b)=>b.at-a.at||(b.id>a.id?1:-1)).slice(0,1500);return{log:rows}}
 if(path==='/admin/inventory/count'&&method==='POST'){const counts=Array.isArray(body.counts)?body.counts:fail('Send the counts.');if(!counts.length)fail('Type at least one count.');if(counts.length>400)fail('Too many lines.');
  const note=String(body.note||'').replace(/\s+/g,' ').trim().slice(0,200);const ov=await overview(s),byPool=new Map(ov.pools.map(p=>[p.key,p])),products=await s.list('products'),byId=new Map(products.map(p=>[p.id,p]));const done=[],seen=new Set();
  const plan=[];for(const c of counts){const p=byId.get(Number(c.product_id));if(!p)fail('A product was not found. Refresh and try again.');const shelf=Number(c.shelf);if(!Number.isInteger(shelf)||shelf<0||shelf>100000)fail('Counts must be whole numbers, 0 or more ('+p.name+').');
   const k=poolKey(p);if(seen.has(k))fail(p.name+' is listed twice (same shelf pile).');seen.add(k);plan.push({p,shelf,x:byPool.get(k)})}
  // everything is checked first, so a bad line never leaves half the counts saved
  for(const {p,shelf,x} of plan){const owed=x?x.waiting:0,stock=shelf-owed;const fresh=await s.get('products',p.id);
   await ctx.run({...current(),reason:'Shelf count',note,actor},()=>setStock(s,fresh,stock,{allowShort:true}));done.push({name:x?x.name:p.name,shelf,waiting:owed,before:x?x.store:p.stock,after:stock,...(owed>shelf?{short:owed-shelf}:{})})}
  // More owed than on the shelf: the store count goes below 0 (sold out on the site, and the gap shows how short the open boxes are).
  return{ok:true,changed:done.filter(d=>d.before!==d.after).length,counted:done,short:done.filter(d=>d.short)}}
 // Receiving Check (Jonah, 28 Nov 2026: "for when we recieve orders so that then mom can basiccaly like click through each
 // individual kit to make sure we have it and then add it to inventory"). The page sends what was actually counted:
 //   {ref, counted:[{line, got, product_id?}], extra:[{product_id, qty}], note}   counted = one entry per list line, in vials
 //   {manual:true, extra:[...], note}                                              a box that is not on the incoming list
 // Without `counted` (Packing Check's one-tap button) everything on the list is added, as before.

 // Per peptide, which warehouse it has come from. Derived from the receipts, so there is one source of truth and no
 // migration: a receipt saved before the supplier was stamped falls back to the warehouse on its box, while that box is
 // still on the incoming list.
 if(path==='/admin/inventory/sources'&&method==='GET')return sourcesOf(s);
 if(path==='/admin/inventory/received'&&method==='GET'){const done=(await s.get('integrations','incoming_received'))||{refs:{}},cut=now()-60*86400;return{records:Object.entries(done.refs).map(([ref,r])=>({ref,...r})).filter(r=>(r.at||0)>=cut).sort((a,b)=>b.at-a.at)}}
 if(path==='/admin/inventory/receive'&&method==='POST'){const manual=body.manual===true,checked=Array.isArray(body.counted);let ref=manual?'box-'+now()+'-'+Math.random().toString(36).slice(2,6):String(body.ref||'').trim().slice(0,60);if(!ref)fail('Which delivery?');
  const inc=await s.get('integrations','incoming'),sh=manual?null:inc&&(inc.shipments||[]).find(x=>x.ref===ref);if(!manual&&!sh)fail('That delivery is not in the incoming list. Refresh.',404);
  const done=(await s.get('integrations','incoming_received'))||{refs:{}};if(done.refs[ref])fail('This delivery was already added to stock on '+new Date(done.refs[ref].at*1000).toLocaleDateString('en-US',{timeZone:'America/New_York'})+'.',409);
  // One box of a bigger order (4 Dec 2026): counts only this box; the rest stays open for the next box. close:true ends the order.
  const incoming=require('./incoming.cjs'),boxMode=!manual&&!!(body.box&&typeof body.box==='object'),closeOnly=!manual&&body.close===true&&!checked;
  const boxes=sh?incoming.boxesOf(done,ref):[];
  if(boxMode&&!checked)fail('Count what is in this box.');
  if(closeOnly){if(!boxes.length)fail('Nothing was checked in from this order yet.');closeSplit(s,done,sh,boxes,actor,body.note);await s.put('integrations','incoming_received',done);sh.status='received';sh.received_at=now();await s.put('integrations','incoming',inc);return{ok:true,ref,closed:true,added:[],short:done.refs[ref].short,over:[],not_added:[]}}
  if(!boxMode&&boxes.length)fail('Boxes from this order were already checked in. Check in the next box, or close the order.',409);
  const byId=new Map((await s.list('products')).map(p=>[p.id,p])),note=String(body.note||'').replace(/\s+/g,' ').trim().slice(0,300),staff=actor&&actor!=='owner'?await s.get('staff',actor):null,by_name=staff&&staff.name||'Owner';
  const plan=[],lines=[],extra=[],not_added=[];
  if(checked){if(body.counted.length!==sh.lines.length)fail('Count every item on the list (use 0 if it did not come).');const seen=new Set();
   for(const c of body.counted){const i=Number(c&&c.line);if(!Number.isInteger(i)||i<0||i>=sh.lines.length||seen.has(i))fail('The list changed while you were counting. Refresh and count again.',409);seen.add(i);
    const got=Number(c.got);if(!Number.isInteger(got)||got<0||got>100000)fail('Counts must be whole numbers, 0 or more.');const l=sh.lines[i];let pid=l.product_id;
    if(pid==null&&c.product_id!=null&&c.product_id!==''){pid=Number(c.product_id);if(!byId.has(pid))fail('Pick '+l.name+' from the product list again.')}
    lines.push({line:i,name:l.name,product_id:pid,product:pid!=null&&byId.get(pid)?byId.get(pid).name:'',expected:l.qty,got});if(got>0){if(pid==null)not_added.push(l.name+' ×'+got);else plan.push({pid,qty:got})}}}
  else if(!manual){for(const l of sh.lines){lines.push({name:l.name,product_id:l.product_id,product:l.product_id!=null&&byId.get(l.product_id)?byId.get(l.product_id).name:'',expected:l.qty,got:l.qty});if(l.product_id!=null)plan.push({pid:l.product_id,qty:l.qty})}
   if(!plan.length)fail('None of the items in this delivery are matched to a product.')}
  const ex=Array.isArray(body.extra)?body.extra:[];if(ex.length>40)fail('Too many extra items.');
  for(const e of ex){const pid=Number(e&&e.product_id),qty=Number(e&&e.qty);if(!byId.has(pid))fail('Pick the extra item from the product list.');if(!Number.isInteger(qty)||qty<1||qty>100000)fail('Extra items need a count of 1 or more.');extra.push({product_id:pid,product:byId.get(pid).name,got:qty});plan.push({pid,qty})}
  if(manual&&!plan.length)fail('Add at least one item that came in the box.');
  // Sell when out lets a count sit below 0 (vials owed). A delivery smaller than what is owed still adds, so the count can stay
  // below 0 (Jonah, 30 Nov 2026: adding everything to inventory said "Enter a valid whole number").
  const added=[];for(const x of plan){const p=await s.get('products',x.pid);if(!p)continue;await ctx.run({...current(),reason:'Delivery received',ref,actor,note},()=>setStock(s,p,(Number(p.stock)||0)+x.qty,{allowShort:true}));added.push({name:p.name,qty:x.qty})}
  const back=await backInStock(s,plan,{ref,actor,note});
  const short=lines.filter(l=>l.got<l.expected).map(l=>({name:l.product||l.name,missing:l.expected-l.got})),over=lines.filter(l=>l.got>l.expected).map(l=>({name:l.product||l.name,extra:l.got-l.expected}));
  // Where it came from (Jonah, 1 Dec 2026: "i want us to keep track of where we get each individual peptide from so for coa
  // testing we know where to buy from"). The incoming list is replaced on every supplier check, so the warehouse has to be
  // copied onto the receipt here or it is lost. Receiving only — none of this is shown to a customer.
  const supplier=str(manual?body.supplier:sh&&sh.supplier,40);
  for(const l of lines)l.supplier=supplier;for(const e of extra)e.supplier=supplier;
  if(boxMode){ // this box only: what is "missing" here is still to come in another box
   const before=incoming.receivedByLine(sh,boxes);for(const l of lines)l.expected=Math.max(0,sh.lines[l.line].qty-before[l.line]);
   const n=boxes.length+1,bx={n,name:str(body.box.name,40)||'Box '+n,tracking:str(body.box.tracking,60),carrier:str(body.box.carrier,30)};const key=ref+'#'+n;
   done.refs[key]={at:now(),by:actor,by_name,checked:true,manual:false,parent:ref,box:bx,supplier,supplier_ref:sh.ref,ordered_on:sh.ordered_on||'',carrier:bx.carrier||sh.carrier||'',tracking:bx.tracking,delivered_on:sh.delivered_on||'',lines:lines.filter(l=>l.got>0||l.expected>0),extra,not_added,short:[],over:[],note,added};
   const all=[...boxes,{key,...done.refs[key]}],left=incoming.receivedByLine(sh,all).map((g,i)=>sh.lines[i].qty-g);let closed=false;
   if(body.last===true||left.every(x=>x<=0)){closeSplit(s,done,sh,all,actor,'');sh.status='received';sh.received_at=now();closed=true}
   await s.put('integrations','incoming_received',done);await s.put('integrations','incoming',inc);
   return{ok:true,ref,box:bx,added,back,short:closed?done.refs[ref].short:[],over:[],not_added,closed,left:sh.lines.map((l,i)=>({name:l.name,qty:Math.max(0,left[i])})).filter(x=>x.qty>0)}}
  done.refs[ref]={at:now(),by:actor,by_name,checked:checked||manual,manual,supplier,supplier_ref:sh?sh.ref:'',ordered_on:sh?sh.ordered_on||'':'',carrier:sh?sh.carrier||'':'',tracking:sh?sh.tracking||'':'',delivered_on:sh?sh.delivered_on||'':'',lines,extra,not_added,short,over,note,added};await s.put('integrations','incoming_received',done);
  if(sh){sh.status='received';sh.received_at=now();await s.put('integrations','incoming',inc)}
  return{ok:true,ref,added,back,short,over,not_added,unmatched:sh&&!checked?sh.lines.filter(l=>l.product_id==null).map(l=>l.name+' ×'+l.qty):[]}}
 return null}
// Back in stock when it is checked in (Jonah, 18 Dec 2026: "when they do get added to inventory the out of stock areas get in
// stock"). MOTS-C 20 mg got 20 vials but stayed marked sold out, and the Glutathione 1500 mg / Ellie 5 mg that arrived stayed
// pre-order. For every stock group that just got vials:
//  - sold out comes off (every size and kit in the group, and the Zader copy);
//  - a pre-order group stops being a pre-order, and its count becomes what arrived minus what is still owed to held pre-orders
//    (the pre-order count was only how many we would take, not vials on the shelf). The held orders stay held until "It's
//    here" in Waiting on, which ships them and emails the customers.
async function backInStock(s,plan,{ref,actor,note}={}){const all=await s.list('products'),byId=new Map(all.map(p=>[p.id,p])),got=new Map();
 for(const x of plan){const p=byId.get(x.pid);if(!p)continue;const k=poolKey(p);got.set(k,(got.get(k)||0)+x.qty*1)}
 const out=[];let orders=null;
 for(const [k,qty] of got){const members=all.filter(p=>poolKey(p)===k).map(p=>byId.get(p.id));if(!members.length)continue;
  const pre=members.some(p=>p.preorder===true),so=members.some(p=>p.sold_out===true);if(!pre&&!so)continue;
  const ids=new Set(members.map(p=>p.id));let stock=null,owed=0;
  if(pre){orders=orders||(s.listLite?await s.listLite('orders'):await s.list('orders'));
   for(const o of orders){if(!o||o.is_test!==false||['canceled','refunded'].includes(o.status))continue;for(const l of (o.hold&&o.hold.lines)||[]){if(l.together)continue;const it=(o.items||[]).find(i=>Number(i.id)===Number(l.id))||{id:l.id};for(const d of lineDraws(it))if(ids.has(Number(d.id)))owed+=(Number(l.quantity)||0)*(Number(d.qty)||1)}}
   stock=qty-owed}
  const before=Number(members[0].stock)||0;
  for(const m of members){const cur=await s.get('products',m.id);if(!cur)continue;delete cur.sold_out;if(pre){delete cur.preorder;cur.stock=stock}await s.put('products',cur.id,cur)}
  if(pre&&before!==stock)await ctx.run({...current(),reason:'Pre-order arrived',ref,actor,note:'Was a pre-order count of '+before+'; '+qty+' arrived, '+owed+' owed to held pre-orders'},()=>logMove(s,members[0],before,stock));
  out.push({name:members[0].name.replace(/ · Kit of \d+$/,''),was:pre?'pre-order':'sold out',stock:pre?stock:before,owed})}
 return out}
// A split order is done: one close-out record (summary:true, nothing added) with ordered vs got per item across its boxes.
function closeSplit(s,done,sh,boxes,actor,note){const incoming=require('./incoming.cjs'),got=incoming.receivedByLine(sh,boxes);
 const lines=sh.lines.map((l,i)=>({line:i,name:l.name,product_id:l.product_id,product:'',expected:l.qty,got:got[i]}));
 done.refs[sh.ref]={at:now(),by:actor,by_name:'',checked:true,manual:false,summary:true,split:true,boxes:boxes.map(b=>b.key),supplier:str(sh.supplier,40),supplier_ref:sh.ref,ordered_on:sh.ordered_on||'',carrier:sh.carrier||'',tracking:sh.tracking||'',delivered_on:sh.delivered_on||'',
  lines,extra:[],not_added:[],short:lines.filter(l=>l.got<l.expected).map(l=>({name:l.name,missing:l.expected-l.got})),over:lines.filter(l=>l.got>l.expected).map(l=>({name:l.name,extra:l.got-l.expected})),note:str(note,300)||'Checked in as '+boxes.length+' box'+(boxes.length===1?'':'es'),added:[]}}
module.exports={sourcesOf,run,current,logMove,route,overview,waiting,reasonOf};
