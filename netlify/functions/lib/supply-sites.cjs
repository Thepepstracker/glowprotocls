'use strict';
// Supplier sites (Jonah, 6 Dec 2026): shanghaipeptides.store, beijingpeptides.com and b2bpeptides.store. Our own brands, the
// JKL + ERP catalog at +25% (supply-catalog.cjs), Bitcoin only through BTCPay Server, and the supplier ships to the buyer.
// "this should be fully automated … fully autonomous": the catalog, prices and stock refresh themselves; a buyer pays in
// Bitcoin and BTCPay tells us (webhook, with a poll as a backup); the buyer gets every email by itself; each morning the
// owner gets one list per supplier to place and pay (Claude never pays anyone); a tracking number entered on that list emails
// the buyer. BTCPay is connected once from Management: BTCPay hands us a key after the owner approves it there (no key is
// ever typed), and we register our own webhook with a secret we make.
//   Public  GET  /supply/site                 the site, its catalog, regions, readiness           (by Host)
//           POST /supply/order                cart + address → order + BTCPay invoice → checkoutLink
//           POST /supply/status {id, token}   the buyer's order page
//           POST /supply/event                page views and carts for the dashboard (supply-dashboard.cjs)
//   BTCPay  POST /api/btcpay-webhook          raw body, BTCPay-Sig: sha256=HMAC (tools/sevalla/server.cjs)
//           POST /api/btcpay-authorized?state= BTCPay's key hand-back (form post)
//   Admin   GET  /admin/supply                 settings, catalog status, the batch, recent orders
//           GET  /admin/supply/dashboard       sales & profit, orders, kits & buyers, visitors & carts (supply-dashboard.cjs)
//           POST /admin/supply/settings · /connect · /sync · /placed · /tracking · /cancel
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),emails=require('./store-email.cjs'),catalog=require('./supply-catalog.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const eq=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const line=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const money=c=>'$'+((c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const DAY=86400,COL='supply_orders',SET='supply_settings';

const SITES={
 shanghai:{id:'shanghai',name:'Shanghai Peptides',hosts:['shanghaipeptides.store','www.shanghaipeptides.store'],dev:['shanghai.localhost'],prefix:'SHP',
  tagline:'Research peptides by the kit. Paid in Bitcoin.',accent:'#c8102e',accent2:'#f3c969',bg:'#fbf7f2',ink:'#1d1b1a',email_env:'SUPPLY_EMAIL_FROM_SHANGHAI'},
 beijing:{id:'beijing',name:'Beijing Peptides',hosts:['beijingpeptides.com','www.beijingpeptides.com'],dev:['beijing.localhost'],prefix:'BJP',
  tagline:'Lab-grade research peptides, shipped from the warehouse you choose.',accent:'#0d6e6e',accent2:'#e3b448',bg:'#f6f8f7',ink:'#102222',email_env:'SUPPLY_EMAIL_FROM_BEIJING'},
 b2b:{id:'b2b',name:'B2B Peptides',hosts:['b2bpeptides.store','www.b2bpeptides.store'],dev:['b2b.localhost'],prefix:'B2B',b2b:true,
  tagline:'Wholesale research peptides for labs and resellers. Order by the case.',accent:'#2b4cc8',accent2:'#7fd1c7',bg:'#f5f6fa',ink:'#141a2e',email_env:'SUPPLY_EMAIL_FROM_B2B'}};
const hostOf=v=>String(v||'').split(',')[0].trim().toLowerCase().replace(/:\d+$/,'');
function siteFor(h={}){const x=Object.fromEntries(Object.entries(h||{}).map(([k,v])=>[k.toLowerCase(),v]));for(const host of [hostOf(x['x-forwarded-host']),hostOf(x.host)])for(const s of Object.values(SITES))if(s.hosts.includes(host)||(process.env.STORE_LOCAL&&s.dev.includes(host)))return s;
 if(process.env.STORE_LOCAL&&x['x-supply-site']&&SITES[x['x-supply-site']])return SITES[x['x-supply-site']];return null}
const allHosts=()=>Object.values(SITES).flatMap(s=>s.hosts);
const originOf=s=>process.env.STORE_LOCAL&&process.env.SUPPLY_LOCAL_ORIGIN?process.env.SUPPLY_LOCAL_ORIGIN:'https://'+s.hosts[0];
// Each site's emails come from its own address (SUPPLY_EMAIL_FROM_BEIJING …). Replies go to that same address unless a reply
// inbox is set for the site (SUPPLY_EMAIL_REPLY_TO_BEIJING, or SUPPLY_EMAIL_REPLY_TO for all three): a sending address on a
// domain with no mailbox would bounce every reply, and the site tells buyers "reply to any order email" (10 Dec 2026).
const sender=s=>{const e=process.env[s.email_env]||process.env.SUPPLY_EMAIL_FROM||'',r=process.env[String(s.email_env).replace('_FROM_','_REPLY_TO_')]||process.env.SUPPLY_EMAIL_REPLY_TO||'';return{name:s.name,...(e?{email:e,reply:r||e}:r?{reply:r}:{})}};

// ---- secrets at rest (BTCPay key, webhook secret) ----
function sk(){return crypto.createHash('sha256').update('supply-secret-v1:'+(process.env.STORE_SESSION_SECRET||'')).digest()}
function seal(v){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',sk(),iv),d=Buffer.concat([c.update(String(v),'utf8'),c.final()]);return{iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),d:d.toString('base64')}}
function unseal(v){if(!v)return '';const c=crypto.createDecipheriv('aes-256-gcm',sk(),Buffer.from(v.iv,'base64'));c.setAuthTag(Buffer.from(v.tag,'base64'));return Buffer.concat([c.update(Buffer.from(v.d,'base64')),c.final()]).toString()}
async function settings(s){return await s.get('settings',SET)||{id:SET,btcpay:{},shipping:{},sites:{},open:false}}
const btcReady=st=>!!(st.btcpay&&st.btcpay.url&&st.btcpay.store_id&&st.btcpay.key&&st.btcpay.webhook_secret);
// The U.S. is two areas now (USA West, USA East). A price saved for "US" before the split covers both until each has its own.
const US_AREAS=['USW','USE'],isUS=r=>r==='US'||US_AREAS.includes(r);
const shipFor=(st,region)=>{const sh=st.shipping||{};let v=sh[region];if(v==null&&US_AREAS.includes(region))v=sh.US;return Number.isInteger(v)&&v>=0?v:null};

// ---- BTCPay (Greenfield API) ----
let fetchHook=null;const http=(url,opt)=>(fetchHook||fetch)(url,opt);
async function btc(st,method,path,body){const b=st.btcpay;const r=await http(b.url.replace(/\/$/,'')+path,{method,headers:{'Authorization':'token '+unseal(b.key),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const t=await r.text();let j=null;try{j=t?JSON.parse(t):null}catch{}if(!r.ok)throw Object.assign(new Error('BTCPay answered '+r.status+(j&&j.message?': '+j.message:'')),{status:502});return j}
const PERMS=['btcpay.store.canviewinvoices','btcpay.store.cancreateinvoice','btcpay.store.canmodifyinvoices','btcpay.store.webhooks.canmodifywebhooks','btcpay.store.canviewstoresettings'];
// Step 1 (owner, Management): we send them to BTCPay's own "Authorize application" page.
async function connectStart({url},who){let u;try{u=new URL(String(url||'').trim())}catch{fail('Enter your BTCPay Server address, like https://btcpay.example.com')}if(u.protocol!=='https:'&&!process.env.STORE_LOCAL)fail('The BTCPay address must start with https://');
 const base=u.origin,state=crypto.randomBytes(18).toString('base64url');await transaction(async s=>{const st=await settings(s);st.btcpay={...(st.btcpay||{}),pending:{url:base,state_hash:hash(state),expires:now()+1800,by:who}};await s.put('settings',SET,st)});
 const back=(emails.configuration().origin||process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'')+'/api/btcpay-authorized?state='+state;
 const q=new URLSearchParams({applicationName:'Supplier sites',applicationIdentifier:'glow-supply-sites',strict:'true',selectiveStores:'true',redirect:back});for(const p of PERMS)q.append('permissions',p);
 return{ok:true,authorize:base+'/api-keys/authorize?'+q.toString()}}
// Step 2 (BTCPay posts the new key back): save it, find the store, register our webhook with a fresh secret.
async function authorized(state,form){const st0=await transaction(s=>settings(s));const p=st0.btcpay&&st0.btcpay.pending;if(!p||p.expires<now()||!eq(hash(String(state||'')),p.state_hash))return{ok:false,message:'This BTCPay link expired. Start again from Management → Supplier sites.'};
 const key=String(form.apiKey||'').trim();if(!/^[A-Za-z0-9]{20,100}$/.test(key))return{ok:false,message:'BTCPay did not send a key. Try again and press Authorize app.'};
 const st={...st0,btcpay:{url:p.url,key:seal(key)}};let stores;try{stores=await btc(st,'GET','/api/v1/stores')}catch(e){return{ok:false,message:'BTCPay key did not work: '+e.message}}
 const store=(Array.isArray(stores)?stores:[])[0];if(!store)return{ok:false,message:'No BTCPay store was shared. Pick your store on the BTCPay page.'};
 const secret=crypto.randomBytes(24).toString('base64url'),hook=(emails.configuration().origin||process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'')+'/api/btcpay-webhook';
 st.btcpay.store_id=store.id;let wh;try{wh=await btc(st,'POST','/api/v1/stores/'+encodeURIComponent(store.id)+'/webhooks',{url:hook,secret,enabled:true,automaticRedelivery:true,authorizedEvents:{everything:false,specificEvents:['InvoiceSettled','InvoiceProcessing','InvoiceExpired','InvoiceInvalid','InvoicePaymentSettled']}})}catch(e){return{ok:false,message:'Could not add the webhook: '+e.message}}
 await transaction(async s=>{const cur=await settings(s);cur.btcpay={url:p.url,key:seal(key),store_id:store.id,store_name:line(store.name,80),webhook_id:wh&&wh.id||'',webhook_secret:seal(secret),connected:now(),by:p.by};await s.put('settings',SET,cur)});
 return{ok:true,message:'BTCPay is connected to the store “'+line(store.name,80)+'”. You can close this page.'}}
function verifySig(st,raw,sig){if(!st.btcpay||!st.btcpay.webhook_secret)return false;const want='sha256='+crypto.createHmac('sha256',unseal(st.btcpay.webhook_secret)).update(raw).digest('hex');return typeof sig==='string'&&eq(sig.trim().toLowerCase(),want)}

// ---- public: the site ----
async function siteView(site){const [c,st]=await Promise.all([catalog.current(),transaction(s=>settings(s))]);const items=((c&&c.items)||[]);
 return{site:{id:site.id,name:site.name,tagline:site.tagline,accent:site.accent,accent2:site.accent2,bg:site.bg,ink:site.ink,b2b:!!site.b2b},
  open:!!st.open&&btcReady(st)&&catalog.REGION_IDS.some(r=>shipFor(st,r)!=null),updated:c&&c.at||0,
  regions:catalog.REGION_IDS.filter(k=>shipFor(st,k)!=null).map(k=>({id:k,...catalog.REGIONS[k],shipping_cents:shipFor(st,k)})),
  // only kits from a warehouse area that is open (has a shipping price) are listed; before any price is set, all are previewed
  items:items.filter(i=>catalog.REGION_IDS.includes(i.region)&&(shipFor(st,i.region)!=null||!catalog.REGION_IDS.some(r=>shipFor(st,r)!=null))).map(i=>({key:i.key,name:i.name,spec:i.spec,count:i.count,region:i.region,price_cents:i.price_cents,in_stock:i.in_stock,promo:!!i.promo}))}}
const COUNTRY=/^[A-Z]{2}$/;
async function order(site,b,h){const st=await transaction(s=>settings(s));if(!st.open||!btcReady(st))fail(site.name+' is not taking orders yet.',503);
 if(b.website)return{ok:true,checkout:''}; // bot field
 const region=String(b.region||'');if(!catalog.REGION_IDS.includes(region))fail('Choose where it ships from.');const ship=shipFor(st,region);if(ship==null)fail('That warehouse is not open yet.');
 const name=line(b.name,120),email=line(b.email,160).toLowerCase(),a=b.address||{},addr={line1:line(a.line1,160),line2:line(a.line2,160),city:line(a.city,80),state:line(a.state,60),zip:line(a.zip,20),country:line(a.country,2).toUpperCase()},phone=line(b.phone,40),company=line(b.company,120);
 if(name.length<2)fail('Enter the name to ship to.');if(!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(email))fail('Enter a valid email for your receipt and tracking.');
 if(!addr.line1||!addr.city||!addr.zip||!COUNTRY.test(addr.country))fail('Enter the full shipping address.');
 if(isUS(region)&&addr.country!=='US')fail('The U.S. warehouses ship to U.S. addresses only. Choose China (worldwide) for other countries.');if(region==='CA'&&addr.country!=='CA')fail('The Canadian warehouse ships to Canadian addresses only.');
 if(b.adult!==true)fail('Confirm you are 21 or older.');if(b.research!==true)fail('Confirm these products are for research use only, not for human or animal use.');
 const cat=await catalog.current();const by=new Map(((cat&&cat.items)||[]).map(i=>[i.key,i]));const lines=[],picked=[];
 for(const x of (Array.isArray(b.items)?b.items:[]).slice(0,60)){const it=by.get(String(x.key||''));const qty=Math.round(Number(x.qty));if(!it)fail('Something in your cart is no longer listed. Refresh the page.');if(!(qty>=1&&qty<=500))fail('Choose a quantity between 1 and 500.');if(it.region!==region)fail(it.name+' '+it.spec+' does not ship from '+catalog.REGIONS[region].name+'.');if(!it.in_stock)fail(it.name+' '+it.spec+' is out of stock right now.');
  const l=lines.find(y=>y.key===it.key);if(l){l.qty+=qty;continue}picked.push(it);lines.push({key:it.key,name:it.name,spec:it.spec,count:it.count,qty,unit_cents:it.price_cents,supplier:it.best.supplier,warehouse:it.best.warehouse,warehouse_name:it.best.warehouse_name,supplier_sku:it.best.supplier_sku,supplier_code:it.best.supplier_code,cost_cents:it.best.cost_cents})}
 if(!lines.length)fail('Your cart is empty.');
 // Look each kit up on the supplier's own page right now (see supply-catalog.verify): in stock, same price, right supplier.
 let check={live:false,switched:[],problems:[],offers:new Map()};try{check=await catalog.verify(picked)}catch(e){console.error('Supply live check failed.',{message:String(e.message).slice(0,160)})}
 if(check.problems.length)fail(check.problems[0].message,409);
 for(const l of lines){const o=check.offers.get(l.key);if(o){l.supplier=o.supplier;l.warehouse=o.warehouse;l.warehouse_name=o.warehouse_name;l.supplier_sku=o.supplier_sku;l.supplier_code=o.supplier_code;l.cost_cents=o.cost_cents}}
 const subtotal=lines.reduce((n,l)=>n+l.unit_cents*l.qty,0),total=subtotal+ship;if(total>5000000)fail('Orders over $50,000 need a quote. Email us.');
 const token=crypto.randomBytes(18).toString('base64url'),id=site.prefix+'-'+crypto.randomBytes(5).toString('hex').toUpperCase();
 const rec={id,site:site.id,created:now(),status:'awaiting_payment',name,email,phone,company,address:addr,region,lines,subtotal_cents:subtotal,shipping_cents:ship,total_cents:total,stock_check:{at:now(),live:!!check.live,switched:check.switched},token_hash:hash(token),ip_hash:hash('ip:'+String(h['cf-connecting-ip']||h['x-forwarded-for']||'')).slice(0,16)};
 await transaction(s=>s.put(COL,id,rec));
 let inv;try{inv=await btc(st,'POST','/api/v1/stores/'+encodeURIComponent(st.btcpay.store_id)+'/invoices',{amount:(total/100).toFixed(2),currency:'USD',metadata:{orderId:id,buyerEmail:email,itemDesc:site.name+' order '+id},checkout:{redirectURL:originOf(site)+'/order#'+id+'.'+token,redirectAutomatically:true}})}
 catch(e){await transaction(async s=>{const o=await s.get(COL,id);o.status='canceled';o.error=String(e.message).slice(0,160);await s.put(COL,id,o)});fail('Bitcoin checkout is not answering right now. Please try again in a minute.',502)}
 await transaction(async s=>{const o=await s.get(COL,id);o.btcpay={invoice_id:String(inv.id),checkout:String(inv.checkoutLink||'')};await s.put(COL,id,o)});
 try{await require('./supply-dashboard.cjs').cartOrdered(site,b.cid,id)}catch{}
 return{ok:true,id,token,checkout:String(inv.checkoutLink||'')}}
async function status(site,b){const m=String(b.id||'').match(/^[A-Z0-9]{3}-[A-F0-9]{10}$/);const o=m&&await transaction(s=>s.get(COL,m[0]));if(!o||o.site!==site.id||!eq(hash(String(b.token||'')),o.token_hash))fail('Order not found.',404);
 if(o.status==='awaiting_payment'||o.status==='confirming')await refreshInvoice(o.id).catch(()=>{});const x=await transaction(s=>s.get(COL,o.id));
 return{id:x.id,status:x.status,created:x.created,total_cents:x.total_cents,shipping_cents:x.shipping_cents,region:catalog.REGIONS[x.region].name,lines:x.lines.map(l=>({key:l.key,name:l.name,spec:l.spec,qty:l.qty,unit_cents:l.unit_cents})),tracking:x.tracking||null,packages:[...new Map(Object.values(x.trackings||{}).map(p=>[p.number,p])).values()],checkout:x.status==='awaiting_payment'&&x.btcpay?x.btcpay.checkout:''}}

// ---- payment ----
async function setPaid(id,state,why){const r=await transaction(async s=>{const o=await s.get(COL,id);if(!o)return null;const before=o.status;
 if(state==='paid'&&['awaiting_payment','confirming','expired'].includes(o.status)){o.status='paid';o.paid=now();o.paid_how=why}
 else if(state==='confirming'&&o.status==='awaiting_payment'){o.status='confirming';o.confirming=now()}
 else if(state==='expired'&&['awaiting_payment'].includes(o.status)){o.status='expired';o.expired=now()}
 else if(state==='invalid'&&['awaiting_payment','confirming'].includes(o.status)){o.status='invalid';o.invalid=now()}
 else return{o,changed:false};await s.put(COL,id,o);return{o,changed:before!==o.status}});
 if(r&&r.changed&&r.o.status==='paid'){await tell(r.o,'paid');try{await require('./web-push.cjs').sendAll({kind:'orders',title:'₿ '+SITES[r.o.site].name+': '+money(r.o.total_cents)+' paid',body:r.o.lines.length+' item'+(r.o.lines.length>1?'s':'')+' · ready to buy',url:'/store-next/admin?view=supplier-sites',tag:'supply-'+r.o.id,total:r.o.total_cents})}catch{}}
 return r}
// The webhook (verified) and the backup poll both end here; BTCPay's own invoice is always checked before an order counts as paid.
async function refreshInvoice(id){const o=await transaction(s=>s.get(COL,id));if(!o||!o.btcpay||!o.btcpay.invoice_id)return null;const st=await transaction(s=>settings(s));if(!btcReady(st))return null;
 const inv=await btc(st,'GET','/api/v1/stores/'+encodeURIComponent(st.btcpay.store_id)+'/invoices/'+encodeURIComponent(o.btcpay.invoice_id));if(!inv||String(inv.metadata&&inv.metadata.orderId||'')!==o.id)return null;
 const S=String(inv.status||''),A=String(inv.additionalStatus||'');if(S==='Settled'&&A!=='PaidPartial')return setPaid(o.id,'paid','BTCPay settled'+(A&&A!=='None'?' ('+A+')':''));if(S==='Processing')return setPaid(o.id,'confirming');if(S==='Expired'&&A!=='PaidLate'&&A!=='PaidPartial')return setPaid(o.id,'expired');if(S==='Invalid')return setPaid(o.id,'invalid');return null}
async function webhook(raw,headers){const st=await transaction(s=>settings(s));const sig=headers['btcpay-sig']||headers['BTCPay-Sig'];if(!verifySig(st,raw,sig))return{status:400,body:JSON.stringify({error:'Bad signature'})};
 let ev;try{ev=JSON.parse(raw)}catch{return{status:400,body:JSON.stringify({error:'Bad JSON'})}}const invoiceId=String(ev.invoiceId||'');
 const o=await transaction(async s=>(await s.list(COL)).find(x=>x.btcpay&&x.btcpay.invoice_id===invoiceId));
 if(!o){let r=null;try{r=await require('./store-core.cjs').btcpayInvoiceEvent(invoiceId)}catch(e){return{status:502,body:JSON.stringify({error:'Could not check the invoice yet'})}}
  return{status:200,body:JSON.stringify({received:true,...(r&&r.status?{store:r.status}:{ignored:true})})}}
 try{await refreshInvoice(o.id)}catch(e){return{status:502,body:JSON.stringify({error:'Could not check the invoice yet'})}}return{status:200,body:JSON.stringify({received:true})}}

// ---- emails to the buyer (in the site's own name) ----
function mail(site,title,lines,link,label){const esc=v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const text=[title,...lines,...(link?[label+': '+link]:[]),site.name].join('\n\n');
 const html=`<div style="background:${site.bg};padding:24px 12px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${site.ink}"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e7e3dc"><div style="background:${site.ink};color:#fff;padding:18px 24px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;border-bottom:3px solid ${site.accent}">${esc(site.name)}</div><div style="padding:24px"><h1 style="font-size:22px;margin:0 0 14px">${esc(title)}</h1>${lines.map(l=>`<p style="margin:0 0 12px;line-height:1.55;white-space:pre-line">${esc(l)}</p>`).join('')}${link?`<p style="margin:20px 0 0"><a href="${esc(link)}" style="display:inline-block;background:${site.accent};color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px">${esc(label)}</a></p>`:''}<p style="margin:22px 0 0;font-size:12px;color:#8a857d">For research use only. Not for human or animal use.</p></div></div></div>`;return{text,html}}
// sup: only that supplier's package shipped (an order from two suppliers comes in two packages, one email each).
// A supplier site with no address of its own never borrows Glow Lab's: the email is held, the owner is told, and it goes out by
// itself once the site has its address (29 Dec 2026: a Beijing buyer got "Beijing Peptides <support@glowglps.com>").
async function holdMail(o,kind,sup){const added=await transaction(async s=>{const x=await s.get(COL,o.id);if(!x)return false;x.mail_held=x.mail_held||[];if(x.mail_held.some(m=>m.kind===kind&&m.sup===sup))return false;x.mail_held.push({kind,sup,at:now()});await s.put(COL,x.id,x);return true});
 if(added)try{await require('./web-push.cjs').sendAll({kind:'orders',title:'Email NOT sent: '+SITES[o.site].name+' has no address',body:'The '+(kind==='paid'?'payment':'tracking')+' email for '+o.id+' is on hold, so it does not go out from Glow Lab.',url:'/store-next/admin?view=supplier-sites',tag:'supply-held-'+o.id})}catch{}}
async function sendHeld(){const list=(await transaction(s=>s.list(COL))).filter(o=>(o.mail_held||[]).length&&SITES[o.site]&&sender(SITES[o.site]).email);
 for(const o of list){for(const m of o.mail_held){if(o.status==='canceled'||m.kind==='paid'&&o.status==='shipped')continue;const t=m.kind==='shipped'&&m.sup&&o.trackings&&o.trackings[m.sup]||o.tracking;await tell({...o,tracking:t},m.kind,m.sup)}
  await transaction(async s=>{const x=await s.get(COL,o.id);if(x){delete x.mail_held;await s.put(COL,x.id,x)}})}}
async function tell(o,kind,sup=''){const site=SITES[o.site];if(!site||!emails.configuration().ready)return;if(!sender(site).email)return holdMail(o,kind,sup);const items=o.lines.filter(l=>!sup||l.supplier===sup).map(l=>l.qty+' × '+l.name+' '+l.spec+' (kit of '+l.count+')').join('\n');
 const c=kind==='paid'?mail(site,'Payment received. Thank you!',['Hi '+o.name.split(' ')[0]+',','We received your Bitcoin payment for order '+o.id+'. Your kits ship from our '+catalog.REGIONS[o.region].name+' warehouse; '+catalog.REGIONS[o.region].days+' after they ship.',items,'Total paid: '+money(o.total_cents)+' (shipping '+money(o.shipping_cents)+')','We email your tracking number the moment it ships.'],null,null)
  :mail(site,sup?'A package is on its way':'Your order is on its way',['Hi '+o.name.split(' ')[0]+',',sup?'Your order '+o.id+' comes in '+suppliersOf(o).length+' packages. This one has shipped; each package gets its own email.':'Order '+o.id+' has shipped.','Tracking: '+o.tracking.number+(o.tracking.carrier?' ('+o.tracking.carrier+')':''),items],o.tracking.url||null,'Track your package');
 const job=await transaction(s=>emails.enqueue(s,{id:'supply-'+kind+'-'+o.id+(sup?'-p'+(suppliersOf(o).indexOf(sup)+1):''),kind:'supply_'+kind,to:o.email,related_id:o.id,subject:kind==='paid'?site.name+': payment received ('+o.id+')':site.name+': your order shipped ('+o.id+')',content:c,sender:{...sender(site),key_env:site.email_env.replace('SUPPLY_EMAIL_FROM_','SUPPLY_RESEND_KEY_')},expires:now()+3*DAY}));
 if(!job)return;const r=await emails.safeDispatch(job);if(r&&r.status==='rejected')try{await require('./web-push.cjs').sendAll({kind:'orders',title:'Email refused: '+site.name,body:'The '+(kind==='paid'?'payment':'tracking')+' email for '+o.id+' did not go out. Ask Claude to check its email key.',url:'/store-next/admin?view=supplier-sites',tag:'supply-refused-'+o.id})}catch{}}

// Glow's sales totals count these sites too (Jonah, 22 Dec 2026: "the amount sold is added to the total sales today in the glow
// dashboard"). Shaped like a paid store order, dated by when the Bitcoin payment settled. Money only: no buyer, never packed.
const PAID=['paid','placed','shipped'];
async function salesRows(s){return(await s.list(COL)).filter(o=>PAID.includes(o.status)&&o.paid).map(o=>({id:o.id,created:o.paid,status:'paid',is_test:false,total:o.total_cents,supply:true,site:o.site}))}

// ---- the daily supplier list ----
// One order can hold kits from both suppliers (22 Dec 2026): each supplier is bought, and tracked, on its own. The order is
// "placed" once every supplier is bought and "shipped" once every supplier's package has a tracking number.
const suppliersOf=o=>[...new Set(o.lines.map(l=>l.supplier))];
const bought=(o,sup)=>!!((o.supplier_orders||{})[sup]||(o.trackings||{})[sup])||(['placed','shipped'].includes(o.status)&&!Object.keys(o.supplier_orders||{}).length);
const toBuy=o=>['paid','placed'].includes(o.status)?suppliersOf(o).filter(x=>!bought(o,x)):[];
function settle(o){if(toBuy(o).length)o.status='paid';else{o.status='placed';o.placed=o.placed||now()}
 if(o.trackings&&suppliersOf(o).every(x=>o.trackings[x])){o.status='shipped';o.shipped=now()}}
function batch(orders){const out={};for(const o of orders)for(const l of o.lines.filter(l=>toBuy(o).includes(l.supplier))){const k=l.supplier+' · '+l.warehouse_name;(out[k]=out[k]||{supplier:l.supplier,warehouse:l.warehouse,warehouse_name:l.warehouse_name,orders:{},cost_cents:0,kits:0});const g=out[k];
 const x=g.orders[o.id]=g.orders[o.id]||{id:o.id,site:SITES[o.site].name,paid:o.paid,name:o.name,phone:o.phone,company:o.company,address:o.address,lines:[]};x.lines.push({name:l.name,spec:l.spec,qty:l.qty,supplier_code:l.supplier_code,supplier_sku:l.supplier_sku,cost_cents:l.cost_cents});g.cost_cents+=l.cost_cents*l.qty;g.kits+=l.qty}
 return Object.values(out).map(g=>({...g,orders:Object.values(g.orders)}))}
async function adminView(){const [st,c,orders]=await transaction(async s=>[await settings(s),await s.get('integrations',catalog.KEY),await s.list(COL)]);const t=now();
 const sum=(f)=>orders.filter(f).reduce((n,o)=>n+o.total_cents,0);
 return{settings:{open:!!st.open,shipping:Object.fromEntries(catalog.REGION_IDS.map(r=>[r,shipFor(st,r)]).filter(([,v])=>v!=null)),btcpay:{connected:btcReady(st),url:st.btcpay&&st.btcpay.url||'',store_name:st.btcpay&&st.btcpay.store_name||'',connected_at:st.btcpay&&st.btcpay.connected||0}},
  sites:Object.values(SITES).map(s=>({id:s.id,name:s.name,url:'https://'+s.hosts[0],orders:orders.filter(o=>o.site===s.id&&['paid','placed','shipped'].includes(o.status)).length})),
  catalog:{at:c&&c.at||0,items:c&&c.items?c.items.length:0,in_stock:c&&c.items?c.items.filter(i=>i.in_stock).length:0,counts:c&&c.counts||{},errors:c&&c.errors||[],last_error:c&&c.last_error||null},
  money:{paid_30:sum(o=>['paid','placed','shipped'].includes(o.status)&&o.paid>t-30*DAY),cost_30:orders.filter(o=>['paid','placed','shipped'].includes(o.status)&&o.paid>t-30*DAY).reduce((n,o)=>n+o.lines.reduce((m,l)=>m+l.cost_cents*l.qty,0),0)},
  batch:batch(orders),placed:orders.filter(o=>o.status==='placed').sort((a,b)=>a.placed-b.placed).map(o=>({id:o.id,site:SITES[o.site].name,name:o.name,placed:o.placed,supplier_orders:o.supplier_orders||{},lines:o.lines.map(l=>l.qty+' × '+l.name+' '+l.spec)})),
  recent:orders.sort((a,b)=>b.created-a.created).slice(0,60).map(o=>({id:o.id,site:SITES[o.site].name,status:o.status,total_cents:o.total_cents,name:o.name,email:o.email,created:o.created,tracking:o.tracking&&o.tracking.number||'',region:o.region,checked_live:o.stock_check?!!o.stock_check.live:null,switched:o.stock_check&&o.stock_check.switched&&o.stock_check.switched.length?o.stock_check.switched.map(x=>x.from+' → '+x.to).join(', '):''}))}}
const CARRIER_URL={UPS:n=>'https://www.ups.com/track?tracknum='+n,USPS:n=>'https://tools.usps.com/go/TrackConfirmAction?tLabels='+n,FedEx:n=>'https://www.fedex.com/fedextrack/?trknbr='+n,DHL:n=>'https://www.dhl.com/us-en/home/tracking.html?tracking-id='+n,'Canada Post':n=>'https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor='+n};
async function adminRoute(path,body,method,who,isOwner){
 if(path==='/admin/supply'&&method==='GET')return adminView();if(path==='/admin/supply/dashboard'&&method==='GET')return require('./supply-dashboard.cjs').view(SITES);if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/admin/supply/sync'){return catalog.sync({force:true})}
 if(path==='/admin/supply/settings'){if(!isOwner)fail('Only the owner can change this.',403);return transaction(async s=>{const st=await settings(s);
  if(body.shipping&&typeof body.shipping==='object')for(const r of ['CN','USW','USE','CA']){const v=body.shipping[r];if(v===null||v==='')delete st.shipping[r];else if(v!==undefined){const c=Math.round(Number(v)*100);if(!(c>=0&&c<=50000))fail('Shipping must be between $0 and $500.');st.shipping[r]=c}}
  if(typeof body.open==='boolean'){if(body.open&&!btcReady(st))fail('Connect BTCPay first.',409);if(body.open&&!catalog.REGION_IDS.some(r=>shipFor(st,r)!=null))fail('Set shipping for at least one warehouse first.',409);st.open=body.open}
  if(body.disconnect===true){st.btcpay={};st.open=false}
  st.by=who;st.at=now();await s.put('settings',SET,st);return{ok:true}})}
 if(path==='/admin/supply/connect'){if(!isOwner)fail('Only the owner can connect BTCPay.',403);return connectStart(body,who)}
 const ids=(Array.isArray(body.ids)?body.ids:[body.id]).map(x=>line(x,20)).filter(x=>/^[A-Z0-9]{3}-[A-F0-9]{10}$/.test(x)).slice(0,100);if(!ids.length)fail('Which order?');
 if(path==='/admin/supply/placed'){let paid=null;if(body.paid!==undefined&&body.paid!==''&&body.paid!==null){paid=Math.round(Number(String(body.paid).replace(/[$,\s]/g,''))*100);if(!(paid>=0&&paid<=5000000))fail('Enter what you paid in dollars, like 353.20.')}const ref=line(body.supplier_order,60),sup=['ERP','JKL'].includes(body.supplier)?body.supplier:'';return transaction(async s=>{for(const id of ids){const o=await s.get(COL,id);if(!o||!['paid','placed'].includes(o.status))fail(id+' is not waiting to be placed.',409);
   // "I bought it all from ERP": the kits listed under the other supplier came from this one too, so it is one package.
   if(body.everything===true){if(!sup)fail('Which supplier?');if(Object.keys(o.trackings||{}).length)fail('That order already has a tracking number.',409);for(const l of o.lines)if(l.supplier!==sup){l.planned_supplier=l.planned_supplier||l.supplier;l.supplier=sup}
    const had=(o.supplier_orders||{})[sup];o.supplier_orders={[sup]:ref||had||'placed'};delete o.supplier_paid}
   const all=suppliersOf(o);if(sup&&!all.includes(sup))fail(id+' has nothing from '+sup+'.',409);
   if(body.undo===true){if(!sup)fail('Which supplier?');if((o.trackings||{})[sup])fail('That package already has a tracking number.',409);if(!Object.keys(o.supplier_orders||{}).length)o.supplier_orders=Object.fromEntries(all.map(x=>[x,'placed']));delete o.supplier_orders[sup];if(o.supplier_paid)delete o.supplier_paid[sup];o.status='paid';if(!Object.keys(o.supplier_orders).length)delete o.placed;await s.put(COL,id,o);continue}
   o.placed_by=who;o.supplier_orders=o.supplier_orders||{};for(const x of sup?[sup]:all)o.supplier_orders[x]=ref||o.supplier_orders[x]||'placed';if(paid!=null&&(sup||all.length===1)){o.supplier_paid=o.supplier_paid||{};o.supplier_paid[sup||all[0]]=paid}settle(o);await s.put(COL,id,o)}return{ok:true,placed:ids.length}})}
 if(path==='/admin/supply/tracking'){const n=line(body.number,40).replace(/\s/g,''),carrier=['UPS','USPS','FedEx','DHL','Canada Post','Other'].includes(body.carrier)?body.carrier:'';if(!/^[A-Za-z0-9]{8,40}$/.test(n))fail('Enter the tracking number.');if(ids.length!==1)fail('One order at a time.');const sup=['ERP','JKL'].includes(body.supplier)?body.supplier:'';
  const o=await transaction(async s=>{const o=await s.get(COL,ids[0]);if(!o||!['paid','placed','shipped'].includes(o.status))fail('That order is not paid.',409);const all=suppliersOf(o);if(sup&&!all.includes(sup))fail('That order has nothing from '+sup+'.',409);
   if(o.status==='shipped'&&!o.trackings&&o.tracking)o.trackings=Object.fromEntries(all.map(x=>[x,o.tracking]));
   o.tracking={number:n,carrier,url:CARRIER_URL[carrier]?CARRIER_URL[carrier](encodeURIComponent(n)):''};o.trackings=o.trackings||{};for(const x of sup?[sup]:all)o.trackings[x]=o.tracking;settle(o);await s.put(COL,o.id,o);return o});await tell(o,'shipped',sup&&suppliersOf(o).length>1?sup:'');return{ok:true,status:o.status}}
 if(path==='/admin/supply/cancel'){if(!isOwner)fail('Only the owner can cancel a paid order.',403);return transaction(async s=>{const o=await s.get(COL,ids[0]);if(!o)fail('Not found.',404);o.status='canceled';o.canceled=now();o.canceled_by=who;o.cancel_note=line(body.note,200);await s.put(COL,o.id,o);return{ok:true}})}
 fail('Endpoint not found.',404)}

// ---- public route (by Host) ----
async function publicRoute(path,body,h,method){const site=siteFor(h);if(!site)return null;
 if(path==='/supply/site'&&method==='GET')return{status:200,headers:{'Cache-Control':'no-store'},body:await siteView(site)};
 if(method!=='POST')return null;if(h['x-store-request']!=='1')fail('Request protection header required.',403);
 if(path==='/supply/order')return{status:200,headers:{},body:await order(site,body,h)};
 if(path==='/supply/status')return{status:200,headers:{'Cache-Control':'no-store'},body:await status(site,body)};
 if(path==='/supply/event')return{status:200,headers:{'Cache-Control':'no-store'},body:await require('./supply-dashboard.cjs').event(site,body,h,catalog)};return null}

// ---- autopilot: catalog every 6 h, unpaid invoices every few minutes, the morning list at 9 AM Eastern ----
let lastPoll=0;
async function tick(t=now()){try{await sendHeld()}catch(e){console.error('Held supplier email failed.',{message:String(e.message).slice(0,160)})}
 try{await catalog.sync()}catch(e){console.error('Supply catalog sync failed.',{message:String(e.message).slice(0,160)})}
 if(Date.now()-lastPoll>4*60*1000){lastPoll=Date.now();const open=await transaction(async s=>(await s.list(COL)).filter(o=>['awaiting_payment','confirming'].includes(o.status)&&o.btcpay&&o.created>t-3*DAY));for(const o of open.slice(0,40)){try{await refreshInvoice(o.id)}catch{}}
  try{await require('./store-core.cjs').btcpayPoll(t)}catch(e){console.error('Store Bitcoin check failed.',{message:String(e.message).slice(0,160)})}}
 const e=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t*1000)).reduce((m,p)=>(m[p.type]=p.value,m),{});const day=e.year+'-'+e.month+'-'+e.day;
 if(Number(e.hour)>=9){const sent=await transaction(s=>s.get('integrations','supply_morning'));if(!sent||sent.day!==day){const orders=await transaction(s=>s.list(COL));const b=batch(orders);await transaction(s=>s.put('integrations','supply_morning',{id:'supply_morning',day,at:now(),groups:b.length}));try{await require('./supply-dashboard.cjs').cleanup(t)}catch{}
  if(b.length){try{await require('./web-push.cjs').sendAll({kind:'orders',title:'₿ Supplier list: '+b.reduce((n,g)=>n+g.orders.length,0)+' orders to place',body:b.map(g=>g.supplier+' '+g.warehouse_name+': '+g.kits+' kits · '+money(g.cost_cents)).join(' · ').slice(0,180),url:'/store-next/admin?view=supplier-sites',tag:'supply-morning-'+day})}catch{}}}}}

// The main store (glowglps.com) takes Bitcoin through the same BTCPay connection (Jonah, 8 Dec 2026: "lets add bitcoin
// payments to glowglps.com"). One BTCPay store, one webhook: invoices carry metadata.source so each side picks its own.
async function connection(s){const st=s?await settings(s):await transaction(x=>settings(x));return btcReady(st)?st:null}
async function btcApi(st,method,path,body){return btc(st,method,path,body)}
module.exports={salesRows,_sender:sender,_tell:tell,sendHeld,connection,btcApi,SITES,siteFor,siteView,allHosts,publicRoute,adminRoute,adminView,webhook,authorized,refreshInvoice,setPaid,tick,batch,verifySig,seal,unseal,connectStart,_setFetch:f=>{fetchHook=f}};
