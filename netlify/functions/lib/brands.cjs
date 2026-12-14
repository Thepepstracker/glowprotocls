'use strict';
// One store, several brands. Each brand has its own domain, catalog rows (product.brand), coupons
// (coupon.brand) and order prefix; all brands share the database, payment recipients and the
// Management area. Rows without a brand field belong to Glow, so every existing record keeps working.
const BRANDS={
 glow:{id:'glow',name:'Glow Lab',legal_name:'Glow Lab Protocols',hosts:['glowglps.com','www.glowglps.com','glowlabprotocols.com','www.glowlabprotocols.com'],dev_hosts:[],origin:'',order_prefix:'GLP',rewards:true,affiliates:true,waitlist:false,accent:'#c9a24b',email_from_env:''},
 zader:{id:'zader',name:'Zader Health',legal_name:'Zader Health',hosts:['zaderhealth.com','www.zaderhealth.com'],dev_hosts:['zader.localhost'],origin:'https://zaderhealth.com',order_prefix:'ZDR',rewards:true,affiliates:true,waitlist:false,accent:'#03b9d5',email_from_env:'STORE_EMAIL_FROM_ZADER'},
 peppuppy:{id:'peppuppy',name:'Pep Puppy',legal_name:'Pep Puppy',hosts:['peppuppy.com','www.peppuppy.com'],dev_hosts:['peppuppy.localhost'],origin:'https://peppuppy.com',order_prefix:'PEP',rewards:false,affiliates:false,waitlist:true,accent:'#5d399d',email_from_env:'STORE_EMAIL_FROM_PEPPUPPY'}
};
const ids=Object.keys(BRANDS);
function get(id){return BRANDS[id]||BRANDS.glow}
function validId(id){if(id===undefined||id===null||id==='')return 'glow';if(typeof id!=='string'||!BRANDS[id])throw Object.assign(new Error('Choose a valid store brand.'),{status:400});return id}
function hostOf(value){const v=String(value||'').split(',')[0].trim().toLowerCase();if(!v)return '';try{return new URL(/^[a-z]+:\/\//.test(v)?v:'https://'+v).hostname}catch{return ''}}
function byHost(host){for(const b of Object.values(BRANDS)){if(b.hosts.includes(host))return b;if(process.env.STORE_LOCAL&&b.dev_hosts.includes(host))return b}return null}
// Netlify passes the visited domain as Host / x-forwarded-host. Unknown hosts (deploy previews,
// netlify.app, localhost) are Glow, so the existing site behaves exactly as before.
function fromHeaders(h={}){const x=Object.fromEntries(Object.entries(h||{}).map(([k,v])=>[k.toLowerCase(),v]));return byHost(hostOf(x['x-forwarded-host']))||byHost(hostOf(x.host))||BRANDS.glow}
function allHosts(){return new Set(Object.values(BRANDS).flatMap(b=>b.hosts))}
const productBrand=p=>(p&&p.brand)||'glow';
const couponBrand=c=>(c&&c.brand)||'glow';
const orderBrand=o=>get((o&&o.brand)||'glow');
function publicBrand(b){return{id:b.id,name:b.name,legal_name:b.legal_name,rewards:b.rewards,affiliates:b.affiliates,waitlist:b.waitlist}}
// Customers never see exact counts. The server still enforces real stock at checkout.
const PUBLIC_STOCK=99;
// Live stores hide exact counts; preview/test mode keeps them so staff can check reservations.
const units=p=>Math.max(1,Number.isSafeInteger(p&&p.units)?p.units:1);
// A kit's stock is how many whole kits its stock group can fill (e.g. 23 vials = 2 kits of 10).
function publicProduct(p,hide=true){const n=Math.floor((p.stock||0)/units(p));return hide?{...p,stock:n>0?PUBLIC_STOCK:0,in_stock:n>0}:{...p,stock:n,in_stock:n>0}}
// What a customer sees on Stripe for a payment (Jonah, 8 Nov 2026: Zader orders say "Zader Health"; money still lands in
// Glow's Stripe account). Card statements can only take a suffix after the account's own prefix, so Zader charges add one.
function paymentLabel(b){return b&&b.id!=='glow'?b.name:'Glow Lab'}
function statementSuffix(b){return b&&b.id==='zader'?'ZADER HEALTH':null}
function emailFrom(b,fallback){return (b.email_from_env&&process.env[b.email_from_env])||fallback}
// Where a customer's reply lands. A store uses its own reply address only when one is set for it (STORE_EMAIL_REPLY_TO_ZADER),
// because a reply to a domain with no mailbox would bounce; otherwise the shared address, as before.
function emailReply(b,fallback){return (b&&b.id!=='glow'&&process.env['STORE_EMAIL_REPLY_TO_'+String(b.id).toUpperCase()])||fallback}

// Zader Health catalog. Each row shares one stock count with its Glow counterpart (same vial),
// through the existing stock-group mechanism, so a sale on either store reduces the same number.
// Prices are Zader's own (read from the Zader WooCommerce store on 7 Oct 2026).
const ZADER_IMAGE='/img/zader/zader-vial.jpg';
const ZADER_CATALOG=[
 ['Acetic Acid 0.6% · 10 mL','acetic-acid-10-ml',1399,'10 mL'],
 ['Vitamin B-12 · 10 mL','vitamin-b12-10-ml',5699,'10 mL'],
 ['Lipo-C with B-12 · 10 mL','lipo-c-b12-10-ml',7499,'10 mL'],
 ['BAC Water · 3 mL','bac-water-3-ml',899,'3 mL'],
 ['BAC Water · 10 mL','bac-water-10-ml',1699,'10 mL'],
 ['BAC Water · 20 mL','bac-water-20-ml',3099,'20 mL'],
 ['5-Amino-1MQ · 5 mg','5-amino-1mq-5-mg',6199,'5 mg'],
 ['5-Amino-1MQ · 50 mg','5-amino-1mq-50-mg',11099,'50 mg'],
 ['AICAR · 50 mg','aicar-50-mg',8899,'50 mg'],
 ['AICAR · 100 mg','aicar-100-mg',13999,'100 mg'],
 ['GLP-3R · 10 mg','reta-10-mg',7699,'10 mg'],
 ['GLP-3R · 20 mg','reta-20-mg',13999,'20 mg'],
 ['GLP-2T · 10 mg','tirz-10-10-mg',7199,'10 mg'],
 ['GLP-2T · 15 mg','tirz-10-15-mg',11599,'15 mg'],
 ['GLP-2T · 20 mg','tirz-10-20-mg',13299,'20 mg'],
 ['GLP-2T · 30 mg','tirz-10-30-mg',16899,'30 mg'],
 ['FOX-04 DRI · 10 mg','fox-04-10-mg',13499,'10 mg'],
 ['ARA-290 · 10 mg','ara-290-10-mg',7699,'10 mg'],
 ['Thymosin Alpha-1 · 5 mg','thymosin-alpha-1-5-mg',7199,'5 mg'],
 ['Pinealon · 10 mg','pinealon-10-mg',9399,'10 mg','zdr-pinealon-10-mg'],
 ['Epithalon · 50 mg','epithalon-50-50-mg',16899,'50 mg'],
 ['PT-141 · 10 mg','pt-141-10-mg',5699,'10 mg'],
 ['DSIP · 5 mg','dsip-5-mg',5499,'5 mg'],
 ['Selank · 10 mg','selank-10-mg',5699,'10 mg'],
 ['Ipamorelin · 10 mg','ipamorelin-10-mg',10899,'10 mg'],
 ['KPV · 10 mg','kpv-10-mg',4299,'10 mg'],
 ['KLOW · 80 mg','klow-blend-80-mg',14799,'80 mg'],
 ['TB-500 · 10 mg','tb-500-10-mg',8399,'10 mg'],
 ['GHK-Cu · 100 mg','ghk-cu-100-mg',4999,'100 mg'],
 ['NAD+ · 500 mg','nad-500-mg',6999,'500 mg'],
 ['GLP-31 · 10 mg','ss-31-10-mg',6999,'10 mg'],
 ['MOTS-c · 10 mg','mots-c-10-mg',5999,'10 mg'],
 ['Adamax · 5 mg','adamax-5-mg',8199,'5 mg'],
 ['Adamax · 10 mg','adamax-10-mg',10099,'10 mg'],
 ['Glutathione · 750 mg','glutathione-750-mg',6499,'750 mg'],
 ['Glutathione · 1500 mg','glutathione-1500-mg',10099,'1500 mg'],
 ['BPC-157 · 5 mg','bpc-157-5-mg',4999,'5 mg','zdr-bpc-157-5-mg'],
 ['BPC-157 · 10 mg','bpc-157-10-mg',5499,'10 mg'],
 ['Tesamorelin · 5 mg','tesamorelin-5-mg',8399,'5 mg'],
 ['Tesamorelin · 10 mg','tesamorelin-10-mg',11799,'10 mg']
];
// Each Zader product has its own label photo (name and strength on the vial).
const ZADER_PHOTOS=new Set(["zdr-5-amino-1mq-5-mg", "zdr-5-amino-1mq-50-mg", "zdr-acetic-acid-10-ml", "zdr-adamax-10-mg", "zdr-adamax-5-mg", "zdr-aicar-100-mg", "zdr-aicar-50-mg", "zdr-ara-290-10-mg", "zdr-bac-water-10-ml", "zdr-bac-water-20-ml", "zdr-bac-water-3-ml", "zdr-bpc-157-10-mg", "zdr-bpc-157-5-mg", "zdr-dsip-5-mg", "zdr-epithalon-50-50-mg", "zdr-fox-04-10-mg", "zdr-ghk-cu-100-mg", "zdr-glutathione-1500-mg", "zdr-glutathione-750-mg", "zdr-ipamorelin-10-mg", "zdr-klow-blend-80-mg", "zdr-kpv-10-mg", "zdr-lipo-c-b12-10-ml", "zdr-mots-c-10-mg", "zdr-nad-500-mg", "zdr-pinealon-10-mg", "zdr-pt-141-10-mg", "zdr-reta-10-mg", "zdr-reta-20-mg", "zdr-selank-10-mg", "zdr-ss-31-10-mg", "zdr-tb-500-10-mg", "zdr-tesamorelin-10-mg", "zdr-tesamorelin-5-mg", "zdr-thymosin-alpha-1-5-mg", "zdr-tirz-10-10-mg", "zdr-tirz-10-15-mg", "zdr-tirz-10-20-mg", "zdr-tirz-10-30-mg", "zdr-vitamin-b12-10-ml"]);
const zaderPhoto=sku=>ZADER_PHOTOS.has(sku)?'/img/zader/products/'+sku+'.jpg':ZADER_IMAGE;
const ZADER_MIGRATION='zader-catalog-v1',ZADER_PHOTO_MIGRATION='zader-photos-v1';
// Runs once, inside the normal store transaction. Idempotent: guarded by a migration record and by SKU.
// Once: swap the shared stand-in vial for each product's own photo. Photos staff changed are kept.
async function ensureZaderPhotos(s){
 if(await s.get('migrations',ZADER_PHOTO_MIGRATION))return false;
 let changed=0;for(const p of await s.list('products')){if(p.brand==='zader'&&p.image===ZADER_IMAGE&&ZADER_PHOTOS.has(p.sku)){p.image=zaderPhoto(p.sku);await s.put('products',p.id,p);changed++}}
 await s.put('migrations',ZADER_PHOTO_MIGRATION,{applied:Math.floor(Date.now()/1000),changed});return true;
}
async function ensureZaderCatalog(s,validSlug){
 if(await s.get('migrations',ZADER_MIGRATION)){const a=await ensureZaderPhotos(s),b=await ensureZaderTwins(s,validSlug),c=await ensureZaderCatchUp(s,validSlug);return a||b||c}
 const all=await s.list('products');if(!all.length)return false;
 const bySku=new Map(all.map(p=>[String(p.sku).toLowerCase(),p]));let nextId=Math.max(0,...all.map(p=>p.id));let created=0,linked=0;
 for(const [name,glowSku,price,size,ownSku] of ZADER_CATALOG){
  const sku=ownSku||'zdr-'+glowSku;if(bySku.has(sku))continue;
  const glow=glowSku?bySku.get(glowSku):null;let pool='',stock=0;
  if(glow){
   pool=glow.stock_pool||('shared-'+glowSku).slice(0,60);
   if(!validSlug(pool))pool=('shared-'+String(glow.id)).slice(0,60);
   if(!glow.stock_pool){glow.stock_pool=pool;await s.put('products',glow.id,glow);linked++}
   stock=glow.stock;
  }
  const p={id:++nextId,brand:'zader',name,sku,slug:sku,size,price,stock,stock_pool:pool,active:1,image:zaderPhoto(sku),source:glow?'zader catalog; shares stock with Glow '+glow.sku:'zader catalog; own stock',...(glow?{twin_of:glow.sku}:{})};
  await s.put('products',p.id,p);bySku.set(sku,p);created++;
 }
 await s.put('migrations',ZADER_MIGRATION,{applied:Math.floor(Date.now()/1000),created,linked});
 await ensureZaderPhotos(s);
 await ensureZaderTwins(s,validSlug);
 await ensureZaderCatchUp(s,validSlug);
 return true;
}
// Everything Glow sells, Zader sells too (Jonah, 8 Nov 2026: "everything weve done for glowgls.com we need to do to zader
// health"). Runs once after the catalog above: every Glow product and kit without a Zader version gets one, at Zader's own
// price level (Zader's prices are 1.71x Glow's, the median of the 38 products both stores carried; rounded to $x.99),
// sharing Glow's stock group, so one sale on either store takes from the same shelf. Glow-branded goods stay Glow-only:
// the clothing, magnets, Glow's own serums and skincare, and Glow Fuel. A Glow product that is switched off is copied
// switched off. Prices and anything else can be changed per product in Management afterwards.
const ZADER_TWINS='zader-catalog-v2',ZADER_RATIO=1.71;
const ZADER_SKIP=/^(gift-card-|merch-|magnet-|protocol-0|glow-eyes|rose-recovery|cu-hair|plump-protocol|glow-fuel)/i;
const zaderPrice=c=>Math.max(99,Math.round(Number(c||0)*ZADER_RATIO/100)*100-1);
function twinImage(glow){const base=String(glow.stock_pool||'').replace(/^shared-/,'')||String(glow.sku).toLowerCase();const own='zdr-'+String(glow.sku).toLowerCase(),vial='zdr-'+base;return ZADER_PHOTOS.has(own)?zaderPhoto(own):ZADER_PHOTOS.has(vial)?zaderPhoto(vial):ZADER_IMAGE}
async function ensureZaderTwins(s,validSlug){
 if(await s.get('migrations',ZADER_TWINS))return false;
 const all=await s.list('products');if(!all.length)return false;
 const bySku=new Map(all.map(p=>[String(p.sku).toLowerCase(),p]));
 const covered=new Set(all.filter(p=>p.brand==='zader'&&p.twin_of).map(p=>String(p.twin_of).toLowerCase()));
 for(const [, glowSku] of ZADER_CATALOG)if(glowSku)covered.add(glowSku);
 let nextId=Math.max(0,...all.map(p=>p.id)),created=0,linked=0;const skipped=[];
 for(const glow of all.filter(p=>productBrand(p)==='glow').sort((a,b)=>a.id-b.id)){
  const gs=String(glow.sku||'').toLowerCase();if(!gs||covered.has(gs))continue;
  if(ZADER_SKIP.test(gs)||Array.isArray(glow.components)&&glow.components.length){skipped.push(gs);continue}
  const sku=('zdr-'+gs).slice(0,60);if(bySku.has(sku))continue;
  let pool=glow.stock_pool||('shared-'+gs).slice(0,60);if(!validSlug(pool))pool=('shared-'+String(glow.id)).slice(0,60);
  if(!glow.stock_pool){glow.stock_pool=pool;await s.put('products',glow.id,glow);linked++}
  const p={id:++nextId,brand:'zader',name:glow.name,sku,slug:sku,size:glow.size||'',price:zaderPrice(glow.regular_price||glow.price),stock:glow.stock||0,stock_pool:pool,active:glow.active?1:0,image:twinImage(glow),
   ...(units(glow)>1?{units:units(glow)}:{}),...(glow.promo_excluded?{promo_excluded:true}:{}),twin_of:gs,source:'zader twin of Glow '+gs};
  await s.put('products',p.id,p);bySku.set(sku,p);covered.add(gs);created++;
 }
 await s.put('migrations',ZADER_TWINS,{applied:Math.floor(Date.now()/1000),created,linked,skipped:skipped.length});
 return true;
}
// Keeping Zader level with Glow after that first copy (Jonah, 10 Dec 2026: "if we were to launch everything on glow except
// its serums and stuff we could"). The copy above ran once on 9 Nov, so anything added to Glow later never reached Zader
// (found 10 Dec: the two 15 mL nasal sprays added 8 Dec). Two things fix that:
//  - a second one-time pass that gives every ACTIVE Glow product still without a Zader version one (ensureZaderCatchUp);
//  - twinFor(), called when a new Glow product is saved in Management, so it never drifts again.
// Still Glow-only: clothing, magnets, Glow's serums and skincare (incl. the minis and gift sets made of them), Glow Fuel,
// Black Friday items and any bundle. Same price rule as before: 1.71x Glow's regular price, rounded to $x.99.
const ZADER_CATCHUP='zader-catalog-v3';
const GLOW_ONLY_SKU=/^(gift-card-|merch-|magnet-|protocol-0|glow-eyes|rose-recovery|cu-hair|plump-protocol|glow-fuel|cosmetic-|bf-)/i,GLOW_ONLY_NAME=/protocol[- ]0|glow eyes|rose recovery|cu-hair|plump protocol|glow fuel|\btee\b|magnet|hoodie|tote/i;
function glowOnly(p){return GLOW_ONLY_SKU.test(String(p&&p.sku||''))||GLOW_ONLY_NAME.test(String(p&&p.name||''))||Array.isArray(p&&p.components)&&p.components.length>0}
// Makes the Zader version of one Glow product, sharing its shelf. Returns the new product, or null when it is Glow-only,
// switched off, or already has one. `all` is the product list (kept up to date so ids never collide).
async function twinFor(s,glow,all,validSlug){
 if(!glow||productBrand(glow)!=='glow'||!glow.active||glowOnly(glow))return null;const gs=String(glow.sku||'').toLowerCase();if(!gs)return null;
 const sku=('zdr-'+gs).slice(0,60);if(all.some(p=>p.brand==='zader'&&(String(p.twin_of||'').toLowerCase()===gs||String(p.sku).toLowerCase()===sku)))return null;
 if(ZADER_CATALOG.some(([, g])=>g===gs))return null;
 let pool=glow.stock_pool||('shared-'+gs).slice(0,60);if(!validSlug(pool))pool=('shared-'+String(glow.id)).slice(0,60);
 if(!glow.stock_pool){glow.stock_pool=pool;await s.put('products',glow.id,glow)}
 const p={id:Math.max(0,...all.map(x=>x.id))+1,brand:'zader',name:glow.name,sku,slug:sku,size:glow.size||'',price:zaderPrice(glow.regular_price||glow.price),stock:glow.stock||0,stock_pool:pool,active:1,image:twinImage(glow),
  ...(units(glow)>1?{units:units(glow)}:{}),...(glow.promo_excluded?{promo_excluded:true}:{}),twin_of:gs,source:'zader twin of Glow '+gs};
 await s.put('products',p.id,p);all.push(p);return p}
async function ensureZaderCatchUp(s,validSlug){
 if(await s.get('migrations',ZADER_CATCHUP))return false;
 const all=await s.list('products');if(!all.length)return false;const made=[];
 for(const glow of all.filter(p=>productBrand(p)==='glow').sort((a,b)=>a.id-b.id)){const t=await twinFor(s,glow,all,validSlug);if(t)made.push(t.sku)}
 await s.put('migrations',ZADER_CATCHUP,{applied:Math.floor(Date.now()/1000),created:made.length,skus:made.slice(0,50)});return true}
module.exports={emailReply,twinFor,glowOnly,ensureZaderCatchUp,zaderPrice,ZADER_SKIP,paymentLabel,statementSuffix,BRANDS,ids,get,validId,fromHeaders,allHosts,productBrand,couponBrand,orderBrand,publicBrand,publicProduct,units,emailFrom,PUBLIC_STOCK,ZADER_CATALOG,ZADER_PHOTOS,ensureZaderCatalog,ensureZaderPhotos,hostOf};

