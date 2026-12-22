'use strict';
// Supplier sites dashboard (Jonah, 11 Dec 2026: "make a dashbard for the bejjing peptides website for us admins").
// One page in Management for all three sites with a switch: sales & profit, every order, top kits & buyers, visitors & carts.
//   Public  POST /supply/event  {kind:'view', page, vid, ref}  one page view on a supplier site (by Host)
//                               {kind:'cart', vid, cid, items:[{key,qty}]}  the buyer's cart as it is now
//   Admin   GET  /admin/supply/dashboard   everything the page needs, for every site and period at once
// Privacy: no IP address or user agent is kept. A visitor is a random id the browser makes (sp_vid), stored only as a
// short hash; an IP hash is kept for one day to cap how much one address can count. Carts hold kits, never names.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000),DAY=86400;
const STATS='supply_stats',CARTS='supply_carts',ORDERS='supply_orders';
const PAID=['paid','placed','shipped'],PAGES=['home','warehouse','search','cart','order'];
const hash=v=>crypto.createHash('sha256').update('supply-dash-v1:'+(process.env.STORE_SESSION_SECRET||'')+':'+String(v)).digest('hex');
const etDay=t=>{const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t*1000)).reduce((m,x)=>(m[x.type]=x.value,m),{});return p.year+'-'+p.month+'-'+p.day};
const BOT=/bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|monitor|curl|wget|python-requests|axios|go-http/i;
const MAX_VISITORS=5000,MAX_PER_IP=400,MAX_REFS=40,MAX_CARTS_PER_IP=25;
const idOk=v=>/^[A-Za-z0-9_-]{8,40}$/.test(String(v||''));
const refHost=(r,site)=>{try{const u=new URL(String(r||''));if(!/^https?:$/.test(u.protocol))return '';const h=u.hostname.toLowerCase().replace(/^www\./,'');if(site.hosts.some(x=>x.replace(/^www\./,'')===h))return '';return h.slice(0,60)}catch{return ''}};

async function event(site,b,h,catalog){const kind=String(b.kind||'');if(!['view','cart'].includes(kind))return{ok:true};
 const ua=String(h['user-agent']||'');if(BOT.test(ua))return{ok:true};
 const t=now(),day=etDay(t),ip=hash('ip:'+day+':'+String(h['cf-connecting-ip']||h['x-forwarded-for']||'').split(',')[0].trim()).slice(0,12);
 const vid=idOk(b.vid)?hash('v:'+b.vid).slice(0,12):'i'+ip.slice(0,11);
 let items=null;if(kind==='cart'){if(!idOk(b.cid))return{ok:true};const cat=await catalog.current();const by=new Map(((cat&&cat.items)||[]).map(i=>[i.key,i]));
  items=(Array.isArray(b.items)?b.items:[]).slice(0,60).map(x=>{const it=by.get(String(x&&x.key||''));const q=Math.round(Number(x&&x.qty));return it&&q>=1&&q<=500?{key:it.key,name:it.name,spec:it.spec,region:it.region,qty:q,unit_cents:it.price_cents}:null}).filter(Boolean)}
 return transaction(async s=>{const id=site.id+':'+day;const d=await s.get(STATS,id)||{id,site:site.id,day,views:0,pages:{},refs:{},v:{},c:{},ip:{},carts_by_ip:{}};
  d.ip[ip]=(d.ip[ip]||0)+1;if(d.ip[ip]>MAX_PER_IP){await s.put(STATS,id,d);return{ok:true}}
  if(kind==='view'){const page=PAGES.includes(b.page)?b.page:'home';d.views++;d.pages[page]=(d.pages[page]||0)+1;
   if(d.v[vid]||Object.keys(d.v).length<MAX_VISITORS)d.v[vid]=(d.v[vid]||0)+1;
   const r=refHost(b.ref,site);if(r&&(d.refs[r]||Object.keys(d.refs).length<MAX_REFS))d.refs[r]=(d.refs[r]||0)+1;
   await s.put(STATS,id,d);return{ok:true}}
  // a cart: remember who added something today, and the cart itself
  const key=site.id+':'+hash('c:'+b.cid).slice(0,16);const c=await s.get(CARTS,key);
  if(!c){if(!items.length){await s.put(STATS,id,d);return{ok:true}}d.carts_by_ip[ip]=(d.carts_by_ip[ip]||0)+1;if(d.carts_by_ip[ip]>MAX_CARTS_PER_IP){await s.put(STATS,id,d);return{ok:true}}}
  if(items.length&&(d.c[vid]||Object.keys(d.c).length<MAX_VISITORS))d.c[vid]=1;await s.put(STATS,id,d);
  if(c&&c.order)return{ok:true}; // already checked out; a new cart gets a new id
  const rec={id:key,site:site.id,vid,created:c?c.created:t,updated:t,items,value_cents:items.reduce((n,x)=>n+x.unit_cents*x.qty,0),kits:items.reduce((n,x)=>n+x.qty,0),peak_cents:Math.max(c&&c.peak_cents||0,items.reduce((n,x)=>n+x.unit_cents*x.qty,0))};
  await s.put(CARTS,key,rec);return{ok:true}})}

// The order page calls this with the cart id it came from, so that cart shows as checked out.
async function cartOrdered(site,cid,orderId){if(!idOk(cid))return;const key=site.id+':'+hash('c:'+cid).slice(0,16);
 await transaction(async s=>{const c=await s.get(CARTS,key);if(c&&!c.order){c.order=orderId;c.ordered=now();await s.put(CARTS,key,c)}})}

async function cleanup(t=now()){await transaction(async s=>{for(const c of await s.list(CARTS))if(c.updated<t-45*DAY)await s.remove(CARTS,c.id);
 for(const d of await s.list(STATS))if(d.day<etDay(t-400*DAY))await s.remove(STATS,d.id)})}

const PERIODS=[['today','Today',0],['d7','7 days',7],['d30','30 days',30],['d90','90 days',90],['all','All time',null]];
// a period starts at midnight Eastern: "7 days" is today and the 6 days before it
function periodStart(days,t){if(days==null)return 0;const k=etDay(t-(Math.max(days,1)-1)*DAY);return k}

async function view(SITES,t=now()){const [orders,stats,carts,cat]=await transaction(async s=>[await s.list(ORDERS),await s.list(STATS),await s.list(CARTS),await s.get('integrations',require('./supply-catalog.cjs').KEY)]);
 // The same kit at the other supplier, so an order can be bought all in one place (22 Dec 2026).
 const byKey=new Map((cat&&cat.items||[]).map(i=>[i.key,i])),swaps=(o,l)=>{if(!['paid','placed'].includes(o.status))return{};const out={};for(const a of (byKey.get(l.key)||{}).alts||[])if(a.supplier!==l.supplier&&a.in_stock&&!out[a.supplier])out[a.supplier]={sku:a.supplier_sku,code:a.supplier_code||a.supplier_sku,warehouse:a.warehouse,cost_cents:a.cost_cents};return out};
 const siteIds=Object.keys(SITES),// What the owner typed as really paid to a supplier (kits + its shipping) beats the kit list price (22 Dec 2026).
  real=(o,x)=>o.supplier_paid&&o.supplier_paid[x]!=null,cost=o=>[...new Set(o.lines.map(l=>l.supplier))].reduce((n,x)=>n+(real(o,x)?o.supplier_paid[x]:o.lines.filter(l=>l.supplier===x).reduce((m,l)=>m+(l.cost_cents||0)*l.qty,0)),0),kits=o=>o.lines.reduce((n,l)=>n+l.qty,0);
 const isPaid=o=>PAID.includes(o.status)&&o.paid;
 // one rollup per site per Eastern day: what the chart and the period totals are made of
 const days={};const slot=(site,day)=>{const k=site+'|'+day;return days[k]=days[k]||{site,day,views:0,visitors:0,cart_visitors:0,checkouts:0,paid:0,sales_cents:0,cost_cents:0,shipping_cents:0,kits:0}};
 for(const o of orders){slot(o.site,etDay(o.created)).checkouts++;if(isPaid(o)){const x=slot(o.site,etDay(o.paid));x.paid++;x.sales_cents+=o.total_cents;x.cost_cents+=cost(o);x.shipping_cents+=o.shipping_cents||0;x.kits+=kits(o)}}
 for(const d of stats){const x=slot(d.site,d.day);x.views+=d.views||0;x.visitors+=Object.keys(d.v||{}).length;x.cart_visitors+=Object.keys(d.c||{}).length}
 const daily=Object.values(days).sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:a.site<b.site?-1:1);
 // unique visitors over a period (a visitor who comes back on three days counts once)
 const funnel={};for(const sid of ['all',...siteIds]){funnel[sid]={};for(const [p,,n] of PERIODS){const from=periodStart(n,t),inP=d=>(sid==='all'||d.site===sid)&&d.day>=(from||'')&&(n!==0||d.day===etDay(t));
  const V=new Set(),Cv=new Set();let views=0;const pages={},refs={};for(const d of stats.filter(inP)){views+=d.views||0;for(const k of Object.keys(d.v||{}))V.add(d.site+k);for(const k of Object.keys(d.c||{}))Cv.add(d.site+k);for(const [k,v] of Object.entries(d.pages||{}))pages[k]=(pages[k]||0)+v;for(const [k,v] of Object.entries(d.refs||{}))refs[k]=(refs[k]||0)+v}
  const os=orders.filter(o=>(sid==='all'||o.site===sid)&&etDay(o.created)>=(from||'')&&(n!==0||etDay(o.created)===etDay(t)));
  funnel[sid][p]={visitors:V.size,views,cart_visitors:Cv.size,checkouts:os.length,paid:os.filter(o=>PAID.includes(o.status)).length,pages,refs:Object.entries(refs).sort((a,b)=>b[1]-a[1]).slice(0,12)}}}
 const slim=o=>({id:o.id,site:o.site,status:o.status,created:o.created,paid:o.paid||0,placed:o.placed||0,shipped:o.shipped||0,name:o.name,email:o.email,phone:o.phone||'',company:o.company||'',address:o.address,region:o.region,
  lines:o.lines.map(l=>({key:l.key,name:l.name,spec:l.spec,count:l.count,qty:l.qty,unit_cents:l.unit_cents,cost_cents:l.cost_cents||0,supplier:l.supplier,warehouse:l.warehouse,warehouse_name:l.warehouse_name,supplier_code:l.supplier_code||l.supplier_sku||'',supplier_sku:String(l.supplier_sku||''),swap:swaps(o,l)})),
  subtotal_cents:o.subtotal_cents,shipping_cents:o.shipping_cents||0,total_cents:o.total_cents,cost_cents:cost(o),cost_real:o.lines.every(l=>real(o,l.supplier)),profit_cents:PAID.includes(o.status)?o.total_cents-cost(o):0,kits:kits(o),
  tracking:o.tracking||null,trackings:o.trackings||{},supplier_orders:o.supplier_orders||{},checkout:o.status==='awaiting_payment'&&o.btcpay&&o.btcpay.checkout||''});
 const openCarts=carts.filter(c=>c.updated>t-14*DAY&&(c.items||[]).length).sort((a,b)=>b.updated-a.updated).slice(0,300).map(c=>({id:c.id,site:c.site,created:c.created,updated:c.updated,items:c.items,value_cents:c.value_cents,kits:c.kits,order:c.order||'',ordered:c.ordered||0}));
 return{at:t,today:etDay(t),periods:PERIODS.map(([id,label,n])=>({id,label,from:periodStart(n,t)})),
  sites:siteIds.map(id=>({id,name:SITES[id].name,url:'https://'+SITES[id].hosts[0],accent:SITES[id].accent})),
  daily,funnel,orders:orders.sort((a,b)=>b.created-a.created).slice(0,3000).map(slim),carts:openCarts}}

module.exports={event,cartOrdered,cleanup,view,etDay,PERIODS};
