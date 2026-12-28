'use strict';
// Vision boards (Jonah and Heather, 27 Dec 2026). The customer designs a board on /store-next/board.html (Heather's studio),
// the page makes the 300 dpi print file, and the board goes through the normal Glow Lab bag and checkout.
//  - Three products, SKU board-11x17 / -18x24 / -24x36, category merch, made_to_order (no store count is kept for them).
//    They start switched OFF. The owner opens them in Management -> Resolutions.
//  - The print file is uploaded in parts before the order (boards/<id> + board_parts/<id>:<n>). Only staff can read it.
//  - Checkout sends the board ids. The server sets the price from the product and checks every board line has its design.
//  - A board line is held out of the packing box (waiting_id 'printer'): the printer ships it. Anything else on the order
//    packs and ships as usual. An order that is only boards never gets a label.
//  - Management -> Resolutions (app.js, renderResolutions): new → ordered from the printer → shipped (tracking number, one email
//    to the customer). The printer ships straight to the customer, one printer order per customer.
//  - The print file runs past the cut line by the printer's own amount for each size (VistaPrint foam board specs, 27 Dec 2026),
//    so a cut that drifts never shows a white edge.
//  - Files are deleted on a schedule: 7 days if never ordered, 60 days after the board shipped.
const crypto=require('node:crypto');
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000),DAY=86400;
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const clean=(v,n)=>String(v??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const MIGRATION='vision-boards-20261227-v1',PRINTER='printer';
const SIZES={'11x17':{w:11,h:17,label:'11 × 17 in',price:3900,bleed:.08},'18x24':{w:18,h:24,label:'18 × 24 in',price:5900,bleed:.12},'24x36':{w:24,h:36,label:'24 × 36 in',price:9900,bleed:.25}};
const PART=2400000,MAX_BYTES=40*1024*1024,MAX_OPEN=400,MAX_PREVIEW=90000,KEEP_UNUSED=7*DAY,KEEP_SHIPPED=60*DAY;
const CARRIERS={ups:['UPS',n=>'https://www.ups.com/track?loc=en_US&tracknum='+n],usps:['USPS',n=>'https://tools.usps.com/go/TrackConfirmAction?tLabels='+n],fedex:['FedEx',n=>'https://www.fedex.com/fedextrack/?trknbr='+n],other:['Carrier',()=>null]};

async function ensureBoards(s){
 if(await s.get('migrations',MIGRATION))return false;
 // An empty database is one waiting for a backup to be loaded: leave it empty.
 const all=await s.list('products');if(!all.length)return false;
 const skus=new Set(all.map(p=>p.sku));let id=Math.max(0,...all.map(p=>p.id)),created=0;
 for(const [size,z] of Object.entries(SIZES)){const sku='board-'+size;if(skus.has(sku))continue;id++;created++;
  await s.put('products',id,{id,brand:'glow',category:'merch',slug:'vision-board',name:'Vision Board · '+z.label,sku,size:z.label,price:z.price,stock:9999,active:0,made_to_order:true,board_size:size,image:'/img/board/product.jpg',source:'Vision board, printed to order'})}
 await s.put('migrations',MIGRATION,{applied:now(),created});return true;
}
const boardLines=o=>(o&&o.items||[]).filter(i=>i.board);
// Nothing on this order comes out of our own box.
const boardsOnly=o=>{const n=boardLines(o).length;return n>0&&n===(o.items||[]).length};
async function boardProducts(s){return (await s.list('products')).filter(p=>p.board_size&&SIZES[p.board_size]&&(p.brand||'glow')==='glow')}

// ---- upload ----
async function own(s,b){const r=await s.get('boards',String(b&&b.id||''));const a=Buffer.from(r?r.key_hash:hash('none')),k=Buffer.from(hash(b&&b.key||''));
 if(!r||a.length!==k.length||!crypto.timingSafeEqual(a,k))fail('We could not find that board. Please press Add to my bag again.',404);return r}
const b64=v=>typeof v==='string'&&v.length>0&&/^[A-Za-z0-9+/]+={0,2}$/.test(v);
async function start(s,b){
 const z=SIZES[b.size];if(!z)fail('Choose a board size.');
 const bytes=Number(b.bytes);if(!Number.isSafeInteger(bytes)||bytes<20000)fail('The print file did not come through. Please try again.');
 if(bytes>MAX_BYTES)fail('This board’s print file is too big to send. Try fewer or smaller photos.',413);
 if(!b64(b.preview)||b.preview.length>MAX_PREVIEW||Buffer.from(b.preview,'base64').subarray(0,3).toString('hex')!=='ffd8ff')fail('The board preview did not come through. Please try again.');
 const p=(await boardProducts(s)).find(x=>x.board_size===b.size);if(!p||!p.active)fail('Vision boards are not open yet. Check back soon.',503);
 if((await s.list('boards')).filter(x=>!x.used_at).length>=MAX_OPEN)fail('We are getting a lot of boards right now. Please try again in a little while.',503);
 const id='VB-'+crypto.randomBytes(6).toString('hex').toUpperCase(),key=crypto.randomBytes(24).toString('base64url'),parts=Math.ceil(bytes/PART);
 await s.put('boards',id,{id,key_hash:hash(key),size:b.size,land:b.land===true,bytes,parts,preview:b.preview,status:'uploading',created:now(),used_at:0});
 return{id,key,parts,part_bytes:PART,product_id:p.id};
}
async function part(s,b){const r=await own(s,b),n=Number(b.n);if(r.status!=='uploading')fail('This board was already saved.',409);
 if(!Number.isSafeInteger(n)||n<0||n>=r.parts||!b64(b.data))fail('Part of the print file did not come through. Please try again.');
 const raw=Buffer.from(b.data,'base64'),want=n===r.parts-1?r.bytes-PART*(r.parts-1):PART;if(raw.length!==want)fail('Part of the print file did not come through. Please try again.');
 await s.put('board_parts',r.id+':'+n,{id:r.id,n,data:b.data});return{ok:true,n}}
// Width and height as written in the JPEG itself.
function jpegSize(buf){if(buf.length<4||buf[0]!==255||buf[1]!==216)return null;let i=2;while(i+9<buf.length){if(buf[i]!==255)return null;const m=buf[i+1];if(m===255){i++;continue}
  if(m>=0xc0&&m<=0xcf&&![0xc4,0xc8,0xcc].includes(m))return{h:buf.readUInt16BE(i+5),w:buf.readUInt16BE(i+7)};i+=2+buf.readUInt16BE(i+2)}return null}
async function finish(s,b){const r=await own(s,b);if(r.status==='ready')return{ok:true,id:r.id,ppi:r.ppi};
 let first=null,last=null;for(let n=0;n<r.parts;n++){const p=await s.get('board_parts',r.id+':'+n);if(!p)fail('Part of the print file did not come through. Please try again.',409);if(n===0)first=p.data;if(n===r.parts-1)last=p.data}
 const d=jpegSize(Buffer.from(first,'base64')),z=SIZES[r.size],[W,H]=(r.land?[z.h,z.w]:[z.w,z.h]).map(n=>n+2*z.bleed),end=Buffer.from(last,'base64');
 const ppi=d?d.w/W:0;if(!d||Math.abs(d.h/H-ppi)>.5||ppi<100||ppi>400||end.subarray(-2).toString('hex')!=='ffd9')fail('The print file is not the right shape for this board. Please try again.');
 Object.assign(r,{status:'ready',width:d.w,height:d.h,ppi:Math.round(ppi),ready_at:now()});await s.put('boards',r.id,r);return{ok:true,id:r.id,ppi:r.ppi}}

// ---- checkout: inside the /orders transaction, before the order is saved ----
async function attach(s,o,list){const lines=boardLines(o);if(!lines.length)return;
 const got=[],seen=new Set();for(const b of Array.isArray(list)?list.slice(0,40):[]){if(!b||seen.has(b.id))continue;seen.add(b.id);const r=await own(s,b);if(r.status!=='ready'||r.deleted_at)fail('One of your vision boards was not saved. Please open the studio and add it again.',409);got.push(r)}
 for(const l of lines){const mine=got.filter(r=>r.size===l.board).length;if(mine!==l.quantity)fail(mine<l.quantity?'Your '+l.name+' needs its design. Open the vision board studio and add your board again.':'You have more '+l.name+' designs than boards in your bag. Remove one and try again.',409)}
 const used=got.filter(r=>lines.some(l=>l.board===r.size)),t=now();
 for(const r of used){r.used_at=t;r.order_id=o.id;await s.put('boards',r.id,r)}
 o.boards=used.map(r=>({id:r.id,size:r.size,land:r.land}));o.board_job={status:'new'};
 const h=o.hold||{lines:[],released:[],notices:{},arrivals:{},excluded:[]};for(const l of lines)h.lines.push({id:l.id,name:l.name,quantity:l.quantity,waiting_id:PRINTER,since:t});o.hold=h}

// ---- the order screen ----
// The customer's address in the boxes a printer's checkout has: first and last name, street, and the apartment by itself.
const STATES={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',PR:'Puerto Rico'};
const UNIT=/^(.*?\d.*?[a-z]{2,}.*?)[\s,]+((?:apt|apartment|unit|suite|ste|lot|bldg|building|room|rm)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)$/i;
function shipTo(o){const c=o.customer||{},name=clean(o.gift&&o.gift.to_name||c.name,100),words=name.split(' ');let street=clean(c.address,200),unit=clean(c.address2,100);
 if(!unit){const m=street.match(UNIT);if(m){street=m[1].replace(/[\s,]+$/,'');unit=m[2]}}
 const code=String(c.state||'').toUpperCase();
 return{name,first:words.length>1?words.slice(0,-1).join(' '):name,last:words.length>1?words[words.length-1]:'',street,unit,city:clean(c.city,100),state:code,state_name:STATES[code]||code,zip:clean(c.zip,12),phone:clean(c.phone,30).replace(/^\+1(?=\d{10}$)/,'')}}
// What the customer paid for the boards on this order, after its share of any discount (shipping not counted).
function boardSale(o){const n=boardLines(o).reduce((a,i)=>a+(i.amount??i.price*i.quantity),0),sub=Number(o.subtotal)||n;return Math.max(0,Math.round(n-(Number(o.discount)||0)*(sub?n/sub:0)))}
const isBoardOrder=o=>Array.isArray(o.boards)&&o.boards.length>0&&!!o.paid&&['paid','shipped'].includes(o.status);
async function listOrders(s){const boards=new Map((await s.list('boards')).map(b=>[b.id,b]));const orders=(await (s.listLite?s.listLite('orders'):s.list('orders'))).filter(isBoardOrder).sort((a,b)=>b.paid-a.paid).slice(0,300);
 const products=await boardProducts(s);
 return{at:now(),open:products.length>0&&products.every(p=>!!p.active),prices:products.map(p=>({size:p.board_size,price:p.price})),
  orders:orders.map(o=>{const j=o.board_job||{status:'new'};return{id:o.id,paid:o.paid,is_test:o.is_test!==false,balance_due:o.balance_due_cents||0,refund_due:o.refund_due_cents||0,only_boards:boardsOnly(o),
   ship_to:shipTo(o),sale:boardSale(o),job:j,
   other_items:(o.items||[]).filter(i=>!i.board).map(i=>i.name+' × '+i.quantity),
   boards:o.boards.map(x=>{const b=boards.get(x.id);return{id:x.id,size:x.size,label:SIZES[x.size].label,land:x.land,ppi:b?b.ppi:null,parts:b&&!b.deleted_at?b.parts:0,preview:b?b.preview:'',deleted:!b||!!b.deleted_at}})}})}}
function shippedEmail(o,j,emails){const c=o.customer||{},n=(o.boards||[]).length,[name,url]=CARRIERS[j.carrier],first=emails.greetName?emails.greetName(c.name):'there',link=url(encodeURIComponent(j.tracking));
 return{subject:'Your vision board is on the way · Glow Lab '+o.id,content:emails.template(n>1?'Your vision boards are on the way.':'Your vision board is on the way.',['Hi '+first+',',(n>1?'Your vision boards are':'Your vision board is')+' printed and on the way to you.',...(j.carrier==='other'?[]:['Carrier: '+name]),'Tracking number: '+j.tracking,...boardLines(o).map(i=>i.name+' × '+i.quantity),
  'Shipping to: '+[c.name,c.address,c.city,(c.state||'')+' '+(c.zip||'')].filter(Boolean).join(', '),...(boardsOnly(o)?[]:['Your board ships by itself. Anything else on your order comes in its own box.']),'If it arrives bent or damaged, reply to this email with a photo and we will help.'],link||emails.viewLink(o),link?'Track your board':'View your order',link?emails.viewLink(o):null,link?'View your order':null,{eyebrow:'Order '+o.id})}}
// "31.98" or "$31.98" -> 3198. Blank is fine: the cost can stay unknown.
function paidCents(v){const x=String(v??'').replace(/[$,\s]/g,'');if(!x)return null;if(!/^\d{1,4}(\.\d{1,2})?$/.test(x))fail('Check what you paid the printer, like 31.98.');return Math.round(Number(x)*100)}
async function setStatus(s,b,by){const o=await s.get('orders',String(b.order_id||''));if(!o||!isBoardOrder(o))fail('Board order not found.',404);const j=o.board_job||{status:'new'},t=now();let job=null;
 if(b.action==='sent'){if(j.status!=='new')fail('This one was already sent to the printer.',409);if(o.balance_due_cents>0||o.refund_due_cents>0)fail('Settle the balance or refund on this order first.',409);o.board_job={...j,status:'sent',sent_at:t,sent_by:by,printer_order:clean(b.printer_order,60),cost:paidCents(b.paid)}}
 else if(b.action==='undo'){if(j.status!=='sent')fail('Only a board marked sent to the printer can be set back.',409);o.board_job={status:'new',undone_at:t,undone_by:by}}
 else if(b.action==='shipped'){if(j.status!=='sent')fail(j.status==='shipped'?'This one already shipped.':'Mark it sent to the printer first.',409);
  const tracking=clean(b.tracking,40).replace(/\s/g,''),carrier=CARRIERS[b.carrier]?b.carrier:'';if(!carrier)fail('Choose the carrier.');if(!/^[A-Za-z0-9-]{8,40}$/.test(tracking))fail('Check the tracking number.');
  o.board_job={...j,status:'shipped',shipped_at:t,shipped_by:by,carrier,tracking};
  if(o.hold){const mine=o.hold.lines.filter(l=>l.waiting_id===PRINTER);o.hold.lines=o.hold.lines.filter(l=>l.waiting_id!==PRINTER);o.hold.released=[...(o.hold.released||[]),...mine.map(l=>({...l,released_at:t,how:PRINTER}))]}
  if(boardsOnly(o)){o.status='shipped';o.tracking=tracking;o.shipstation_status='not_applicable';o.shipment={carrier,carrier_name:CARRIERS[carrier][0],service:CARRIERS[carrier][0],tracking,tracking_url:CARRIERS[carrier][1](encodeURIComponent(tracking)),label_url:null,label_created_at:0,source:PRINTER}}
  for(const x of o.boards){const r=await s.get('boards',x.id);if(r){r.shipped_at=t;await s.put('boards',r.id,r)}}
  if(o.is_test===false){const emails=require('./store-email.cjs'),m=shippedEmail(o,o.board_job,emails);job=await emails.enqueue(s,{id:'board-shipped-'+o.id,kind:'board_shipped',brand:o.brand,to:o.customer.email,related_id:o.id,subject:m.subject,content:m.content})}}
 else fail('Unknown action.');
 await s.put('orders',o.id,o);const log=(await s.get('audit','log'))||[];log.push({created:t,action:'board_'+b.action,order_id:o.id});await s.put('audit','log',log.slice(-5000));return{ok:true,job:o.board_job,email:job}}
async function setOpen(s,on){const list=await boardProducts(s);if(list.length!==3)fail('The three board products are not set up yet.',503);for(const p of list){p.active=on?1:0;await s.put('products',p.id,p)}return{ok:true,open:on}}

const ipOf=h=>String(h['x-nf-client-connection-ip']||h['cf-connecting-ip']||h['x-forwarded-for']||'local').split(',')[0].trim();
async function route(path,body,h,method,{session}){const ok=b=>({status:200,headers:{'Cache-Control':'no-store'},body:b});
 if(path==='/boards/config'&&method==='GET')return ok(await transaction(async s=>{const list=await boardProducts(s);return{open:list.length===3&&list.every(p=>!!p.active),photos:require('./board-photos.cjs').ready(),sizes:Object.fromEntries(list.map(p=>[p.board_size,{id:p.id,price:p.price}]))}}));
 if(path==='/boards/start'&&method==='POST'){await require('./customer-accounts.cjs').rate('board-start',ipOf(h),20,3600);return ok(await transaction(s=>start(s,body)))}
 if(path==='/boards/part'&&method==='POST')return ok(await transaction(s=>part(s,body)));
 if(path==='/boards/finish'&&method==='POST')return ok(await transaction(s=>finish(s,body)));
 // Photo search in the studio (board-photos.cjs).
 if(path==='/boards/photos'&&method==='POST')return ok(await require('./board-photos.cjs').search(body,ipOf(h)));
 if(path==='/boards/photo'&&method==='POST')return ok(await require('./board-photos.cjs').pick(body,ipOf(h)));
 if(!path.startsWith('/admin/boards'))return null;
 const who=await transaction(async s=>{const sid=await session(s,h),rec=await s.get('sessions',sid),a=rec&&rec.staff_id?await s.get('staff',rec.staff_id):null;return{owner:!rec.staff_id,name:a?clean(a.name||a.email,40):'Owner'}});
 if(path==='/admin/boards'&&method==='GET')return ok({...await transaction(listOrders),owner:who.owner});
 if(path==='/admin/boards/part'&&method==='POST')return ok(await transaction(async s=>{const p=await s.get('board_parts',String(body.id||'')+':'+Number(body.n));if(!p)fail('That print file is gone.',404);return{data:p.data}}));
 if(path==='/admin/boards/status'&&method==='POST'){const r=await transaction(s=>setStatus(s,body,who.name));if(r.email)await require('./store-email.cjs').safeDispatch(r.email);return ok({ok:true,job:r.job})}
 if(path==='/admin/boards/open'&&method==='POST'){if(!who.owner)fail('Only the owner can open or close vision boards.',403);if(typeof body.on!=='boolean')fail('Choose open or closed.');return ok(await transaction(s=>setOpen(s,body.on)))}
 return null}

// ---- clean up: print files and previews hold customers' own photos, so they do not stay forever ----
let lastPurge=0;
async function purge(t=now()){return transaction(async s=>{let n=0;for(const r of await s.list('boards')){if(r.deleted_at)continue;
  const unused=!r.used_at&&r.created<t-KEEP_UNUSED;let done=!!r.shipped_at&&r.shipped_at<t-KEEP_SHIPPED;
  if(!done&&r.used_at&&!r.shipped_at&&r.used_at<t-14*DAY){const o=await s.get('orders',r.order_id);done=!o||['canceled','expired','refunded'].includes(o.status)}
  if(!unused&&!done)continue;for(let i=0;i<r.parts;i++)await s.remove('board_parts',r.id+':'+i);
  if(unused)await s.remove('boards',r.id);else await s.put('boards',r.id,{...r,preview:'',deleted_at:t});n++}return n})}
async function tick(){if(now()-lastPurge<6*3600)return;lastPurge=now();return purge()}
module.exports={SIZES,PART,PRINTER,ensureBoards,boardsOnly,boardLines,attach,shipTo,route,purge,tick,setStatus,setOpen,listOrders,jpegSize};
