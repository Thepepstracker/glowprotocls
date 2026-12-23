'use strict';
// Supplier sites catalog (Jonah, 6 Dec 2026): shanghaipeptides.store, beijingpeptides.com and b2bpeptides.store sell the
// same kits as our two suppliers, ERP (emmy.erppeptide.shop) and JKL (mia.jklchemtech.com), at their price + 25%.
// The store server reads both suppliers' public warehouse pages every 6 hours (both run BeikeShop):
//   ERP  /warehouses/{2 China, 3 Portland, 4 Delaware, 5 Canada}: one <article class="catalog-card"> per product with
//        <h3> name and <select data-card-spec> options: text "5mg*10vials", value = SKU id, data-code, data-stock, data-price.
//   JKL  /warehouses/{2 China, 3 US West, 4 US East, 5 Canada}: cards link to a product page per warehouse whose script holds
//        source: { skus: [{id, sku, price, has_stock, is_sold_out, variants:["0"]}], variables: [{values:[{name}]}] }.
// Every kit is one "offer" (supplier + warehouse + option). Offers for the same peptide, strength and region (China = ships
// worldwide, US, Canada) are grouped; the cheapest one in stock is what the sites sell, and its supplier gets the order.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const MARKUP=1.25,SYNC_EVERY=6*3600,KEY='supply_catalog';
// Three warehouse areas on every site (Jonah, 10 Dec 2026: "a eastern and a western and a china warehouse area, that copies
// the inventory of JKL and ERP"): China, USA West and USA East. Both suppliers number their warehouses the same way
// (2 China, 3 U.S. West, 4 U.S. East, 5 Canada), so each area is exactly what the two suppliers hold in that warehouse.
// V marks the shape of the saved catalog: a catalog saved under an older shape is rebuilt on the next tick.
// ERP only (Jonah, 22 Dec 2026: "we only use ERP from now on … in terms of how you calculate the costs of everything").
// JKL stays in this file so an old order still reads, but nothing is read from JKL and no new kit is bought there.
const ONLY='ERP';
const V=3,REGION_IDS=['CN','USW','USE','CA'];
const SUPPLIERS={
 ERP:{origin:'https://emmy.erppeptide.shop',warehouses:{2:'CN',3:'USW',4:'USE',5:'CA'},names:{2:'China',3:'USA (Portland)',4:'USA (Delaware)',5:'Canada'}},
 JKL:{origin:'https://mia.jklchemtech.com',warehouses:{2:'CN',3:'USW',4:'USE',5:'CA'},names:{2:'China',3:'USA (West)',4:'USA (East)',5:'Canada'}}};
const REGIONS={CN:{name:'China',ships:'Ships worldwide from China',days:'7–15 business days'},USW:{name:'USA West',ships:'Ships from our U.S. West warehouse (U.S. addresses only)',days:'2–5 business days'},USE:{name:'USA East',ships:'Ships from our U.S. East warehouse (U.S. addresses only)',days:'2–5 business days'},
 US:{name:'USA',ships:'Ships from a U.S. warehouse (U.S. addresses only)',days:'2–5 business days',legacy:true}, // orders placed before the U.S. was split in two
 CA:{name:'Canada',ships:'Ships from a Canadian warehouse (Canadian addresses only)',days:'3–7 business days'}};
let fetchHook=null;const get=async url=>{const f=fetchHook||fetch;const r=await f(url,{headers:{'User-Agent':'Mozilla/5.0 (compatible; supply-sync/1.0)','Accept':'text/html'}});if(!r.ok)throw new Error(url+' answered '+r.status);return r.text()};

// ---- names ----
const ALIASES={tirz:'Tirzepatide',tirzepatide:'Tirzepatide',reta:'Retatrutide',retatrutide:'Retatrutide',sema:'Semaglutide',semaglutide:'Semaglutide',cagri:'Cagrilintide',cagrilintide:'Cagrilintide',
 pt141:'PT-141','pt-141':'PT-141','ghk-cu':'GHK-Cu',ghkcu:'GHK-Cu','ahk-cu':'AHK-Cu',bpc157:'BPC-157','bpc-157':'BPC-157','bpc 157':'BPC-157',tb500:'TB-500','tb-500':'TB-500','tb 500':'TB-500',
 mt2:'Melanotan 2','melanotan 2':'Melanotan 2','melanotan ii':'Melanotan 2',mt1:'Melanotan 1','melanotan 1':'Melanotan 1','5-amino-1mq':'5-Amino-1MQ','nad+':'NAD+',nad:'NAD+','igf-1 lr3':'IGF-1 LR3','igf-1lr3':'IGF-1 LR3',
 'mots-c':'MOTS-c',motsc:'MOTS-c','ss-31':'SS-31',ss31:'SS-31','aod9604':'AOD-9604','aod-9604':'AOD-9604','cjc-1295':'CJC-1295',kisspeptin:'Kisspeptin-10','kisspeptin-10':'Kisspeptin-10',
 'bac water':'Bacteriostatic Water','bacteriostatic water':'Bacteriostatic Water',ba:'Bacteriostatic Water',glutathione:'Glutathione',epithalon:'Epithalon',epitalon:'Epithalon',ipamorelin:'Ipamorelin',
 selank:'Selank',semax:'Semax',dsip:'DSIP',kpv:'KPV',tesamorelin:'Tesamorelin',sermorelin:'Sermorelin',oxytocin:'Oxytocin',pinealon:'Pinealon','thymosin alpha 1':'Thymosin Alpha-1','thymosin alpha-1':'Thymosin Alpha-1',ta1:'Thymosin Alpha-1'};
const clean=s=>String(s||'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();
function niceName(raw){const n=clean(raw);const k=n.toLowerCase();if(ALIASES[k])return ALIASES[k];const k2=k.replace(/\s+/g,'');if(ALIASES[k2])return ALIASES[k2];return n.length<=3?n.toUpperCase():n.replace(/\bBPC-?157\b/gi,'BPC-157').replace(/\bTB-?500\b/gi,'TB-500').replace(/\bGHK-?Cu\b/gi,'GHK-Cu')}
const canon=n=>niceName(n).toLowerCase().replace(/[^a-z0-9+]/g,'');
// "5mg*10vials", "111: 10mg*10vials · Promo", "10mg*vials", "3ml*10vials", "5mg+5mg*10vials"
function parseSpec(raw){let t=clean(raw).replace(/^\d+\s*:\s*/,'');const promo=/promo/i.test(t);t=t.replace(/\s*·.*$/,'').trim();
 // A note in brackets after the size ("600mg*10vials (CFDA certification)") used to hide the vial count (6-vial kits showed as 10) and print the raw text.
 let note='';const nb=t.match(/^(.*?\S)\s*\(([^()]{1,60})\)\s*$/);if(nb){t=nb[1];note=nb[2].trim()}
 // Other supplier text seen live: Chinese tags ("国标"), a stray "?", a repeated size after the count ("10mg*10vials: 10 mg"), and a strength per mL instead of a vial count ("10 ml*150.3 mg/ml/vial").
 t=t.replace(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]+/g,' ').replace(/\?+/g,'').replace(/(vials?)\s*:.*$/i,'$1').replace(/\s+/g,' ').trim();
 const conc=t.match(/^(.*?\d.*?)\s*\*\s*([\d.]+\s*(?:mg|mcg|iu|g)(?:\s*\/\s*ml)?)(?:\s*\/\s*vial)?\s*$/i);if(conc&&!note){t=conc[1]+'*10vials';note=conc[2].replace(/\s*\/\s*/g,'/').replace(/(\d)\s*(mg|mcg|iu|g)/i,(x,a,u)=>a+' '+u.toLowerCase())}
 const m=t.match(/^(.*?)\s*\*\s*(\d*)\s*(vials?|pcs|bottles?)?\s*$/i);let label=(m?m[1]:t).trim(),count=m&&m[2]?Number(m[2]):10;if(!count||count>200)count=10;
 label=label.replace(/^(.*?\d.*?)\s*\*\s*([\d.]+\s*(?:mg|mcg|iu|g)(?:\s*\/\s*ml)?)(?:\s*\/\s*vial)?$/i,(x,a,c)=>a+' ('+c.replace(/\s*\/\s*/g,'/')+')'); // "10ml*150.3mg/ml/vial*10vials"
 label=label.replace(/(\d)\s*(mg|mcg|ml|iu|g)\b/gi,(x,a,b)=>a+' '+b.toLowerCase()).replace(/\s*\+\s*/g,' + ');if(note)label+=' ('+note+')';return{label,count,promo,key:label.toLowerCase().replace(/\s+/g,'')}}
const cents=v=>{const n=parseFloat(String(v==null?'':v).replace(/[^0-9.]/g,''));return Number.isFinite(n)?Math.round(n*100):0};
const sell=c=>Math.round(c*MARKUP);

// ---- ERP ----
function parseErp(html,wh){const out=[];const cards=html.split(/<article\b/i).slice(1);
 for(const c of cards){const head=c.slice(0,c.indexOf('>'));const pid=(head.match(/data-product-id="(\d+)"/)||[])[1];const name=(c.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)||[])[1];if(!pid||!name)continue;
  const img=(c.match(/<img[^>]+src="([^"]+)"/i)||[])[1]||'';
  for(const o of c.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)){const a=o[1],attr=k=>(a.match(new RegExp(k+'="([^"]*)"'))||[])[1];const sku=attr('value');if(!sku)continue;const spec=parseSpec(o[2]);
   out.push({supplier:'ERP',warehouse:Number(wh),pid,name:clean(name.replace(/<[^>]+>/g,'')),spec,supplier_sku:sku,supplier_code:attr('data-code')||'',stock:Number(attr('data-stock'))||0,in_stock:(Number(attr('data-stock'))||0)>0,cost_cents:cents(attr('data-price')),img})}}
 return out}
// ---- JKL ----
function jklLinks(html){const out=[];for(const m of html.matchAll(/<a class="product-name[^"]*" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi))out.push({url:m[1],name:clean(m[2].replace(/<[^>]+>/g,''))});return out}
function grabArray(html,label){const i=html.indexOf(label);if(i<0)return null;let j=html.indexOf('[',i),d=0,str=false,esc=false;for(let k=j;k<html.length;k++){const ch=html[k];if(str){if(esc)esc=false;else if(ch==='\\')esc=true;else if(ch==='"')str=false;continue}if(ch==='"')str=true;else if(ch==='[')d++;else if(ch===']'){d--;if(!d){try{return JSON.parse(html.slice(j,k+1))}catch{return null}}}}return null}
function parseJklProduct(html,wh,name,url){const at=html.indexOf('source: {');if(at<0)return[];const part=html.slice(at);const skus=grabArray(part,'skus:')||[],vars=grabArray(part,'variables:')||[];const values=(vars[0]&&vars[0].values)||[];
 const img=(html.match(/<meta property="og:image" content="([^"]+)"/i)||[])[1]||'';const pid=(String(url).match(/\/products\/([^/?#]+)/)||[])[1]||url;
 return skus.map(s=>{const v=values[Number((s.variants||[])[0])];const spec=parseSpec(v?v.name:'');return{supplier:'JKL',warehouse:Number(wh),pid,name,spec,supplier_sku:String(s.id),supplier_code:s.sku||'',stock:s.has_stock&&!s.is_sold_out?1:0,in_stock:!!s.has_stock&&!s.is_sold_out,cost_cents:Math.round(Number(s.price)*100)||0,img,url:String(url||'')}}).filter(o=>o.spec.label&&o.cost_cents>0)}

// ---- one sync ----
async function pull({concurrency=4}={}){const offers=[],errors=[];
 for(const wh of Object.keys(SUPPLIERS.ERP.warehouses)){try{offers.push(...parseErp(await get(SUPPLIERS.ERP.origin+'/warehouses/'+wh),wh))}catch(e){errors.push('ERP '+SUPPLIERS.ERP.names[wh]+': '+String(e.message).slice(0,120))}}
 if(ONLY==='ERP')return{offers,errors};
 for(const wh of Object.keys(SUPPLIERS.JKL.warehouses)){let links=[];try{links=jklLinks(await get(SUPPLIERS.JKL.origin+'/warehouses/'+wh))}catch(e){errors.push('JKL '+SUPPLIERS.JKL.names[wh]+': '+String(e.message).slice(0,120));continue}
  for(let i=0;i<links.length;i+=concurrency)await Promise.all(links.slice(i,i+concurrency).map(async l=>{try{offers.push(...parseJklProduct(await get(l.url),wh,l.name,l.url))}catch(e){errors.push('JKL '+l.name+': '+String(e.message).slice(0,80))}}))}
 return{offers,errors}}
// Group offers into what the sites sell.
function build(offers){const groups=new Map();
 for(const o of offers){if(ONLY&&o.supplier!==ONLY)continue;const region=SUPPLIERS[o.supplier].warehouses[o.warehouse];if(!region||!o.cost_cents)continue;const key=(canon(o.name)+'-'+o.spec.key+'-'+o.spec.count+'-'+region.toLowerCase()).replace(/[^a-z0-9+.-]/g,'');
  const g=groups.get(key)||{key,name:niceName(o.name),spec:o.spec.label,count:o.spec.count,region,offers:[]};g.offers.push({supplier:o.supplier,warehouse:o.warehouse,warehouse_name:SUPPLIERS[o.supplier].names[o.warehouse],supplier_sku:o.supplier_sku,supplier_code:o.supplier_code,supplier_pid:o.pid,cost_cents:o.cost_cents,in_stock:o.in_stock,promo:!!o.spec.promo,img:o.img,...(o.url?{url:o.url}:{}),...(o.supplier==='ERP'?{stock:o.stock}:{})});groups.set(key,g)}
 const items=[];for(const g of groups.values()){const ok=g.offers.filter(o=>o.in_stock).sort((a,b)=>a.cost_cents-b.cost_cents);const best=ok[0]||g.offers.slice().sort((a,b)=>a.cost_cents-b.cost_cents)[0];
  items.push({key:g.key,name:g.name,spec:g.spec,count:g.count,region:g.region,in_stock:!!ok.length,promo:!!best.promo,price_cents:sell(best.cost_cents),best:{supplier:best.supplier,warehouse:best.warehouse,warehouse_name:best.warehouse_name,supplier_sku:best.supplier_sku,supplier_code:best.supplier_code,cost_cents:best.cost_cents},offers:g.offers.length,img:best.img||'',
   alts:[...ok,...g.offers.filter(o=>!o.in_stock).sort((a,b)=>a.cost_cents-b.cost_cents)].map(o=>({supplier:o.supplier,warehouse:o.warehouse,warehouse_name:o.warehouse_name,supplier_sku:o.supplier_sku,supplier_code:o.supplier_code,cost_cents:o.cost_cents,in_stock:o.in_stock,...(o.url?{url:o.url}:{})}))})}
 return items.sort((a,b)=>a.name.localeCompare(b.name)||mgOf(a.spec)-mgOf(b.spec)||a.region.localeCompare(b.region))}
const mgOf=s=>parseFloat(String(s).replace(/[^0-9.]/g,''))||0;

let running=null;
async function sync({force=false}={}){const last=await transaction(s=>s.get('integrations',KEY));if(!force&&last&&last.v===V&&last.at>now()-SYNC_EVERY)return{status:'fresh',items:(last.items||[]).length};
 if(running)return running;running=(async()=>{try{const {offers,errors}=await pull();
  if(offers.length<20){await transaction(async s=>{const l=await s.get('integrations',KEY)||{id:KEY,items:[]};l.last_error={at:now(),errors:errors.slice(0,20),offers:offers.length};await s.put('integrations',KEY,l)});return{status:'error',errors,offers:offers.length}} // keep the last good catalog
  const items=build(offers);await transaction(s=>s.put('integrations',KEY,{id:KEY,v:V,at:now(),markup:MARKUP,items,counts:{offers:offers.length,ERP:offers.filter(o=>o.supplier==='ERP').length,JKL:offers.filter(o=>o.supplier==='JKL').length},errors:errors.slice(0,30)}));
  return{status:'ok',items:items.length,offers:offers.length,errors:errors.length}}finally{running=null}})();return running}
async function current(){return transaction(s=>s.get('integrations',KEY))}

// ---- the live check at checkout (10 Dec 2026: "nearly exactly like dropshipping") ----
// The catalog is a copy that is up to 6 hours old. Right before a buyer is sent to pay, each kit in the cart is looked up on
// the supplier's own page: still in stock, and at what price. If the cheapest supplier ran out, the next one that has it in
// the same warehouse area takes the order by itself. If nobody has it the buyer is told before paying, and the saved catalog
// is corrected at once. If a supplier's site does not answer in time, the saved copy is trusted, so a
// slow supplier never stops a sale (the order is marked "not checked live").
const getFast=async url=>{const f=fetchHook||fetch;const r=await f(url,{headers:{'User-Agent':'Mozilla/5.0 (compatible; supply-sync/1.0)','Accept':'text/html'},signal:AbortSignal.timeout(7000)});if(!r.ok)throw new Error(url+' answered '+r.status);return r.text()};
async function freshOffer(alt,memo){
 if(alt.supplier==='ERP'){const k='ERP'+alt.warehouse;if(!memo.has(k))memo.set(k,getFast(SUPPLIERS.ERP.origin+'/warehouses/'+alt.warehouse).then(h=>parseErp(h,alt.warehouse)));const o=(await memo.get(k)).find(x=>x.supplier_sku===alt.supplier_sku);return o?{in_stock:o.in_stock,cost_cents:o.cost_cents}:{in_stock:false,cost_cents:alt.cost_cents}}
 if(!alt.url)return null;const k='JKL'+alt.url;if(!memo.has(k))memo.set(k,getFast(alt.url).then(h=>parseJklProduct(h,alt.warehouse,'',alt.url)));const o=(await memo.get(k)).find(x=>x.supplier_sku===alt.supplier_sku);return o?{in_stock:o.in_stock,cost_cents:o.cost_cents}:{in_stock:false,cost_cents:alt.cost_cents}}
// items: catalog items in the cart. Returns {offers: Map(key → offer to order from), live, switched, problems}.
async function verify(items){const memo=new Map(),offers=new Map(),switched=[],problems=[],fixes=[];let live=true;
 for(const it of items){const alts=(it.alts&&it.alts.length?it.alts:[{...it.best,in_stock:it.in_stock}]).filter(a=>!ONLY||a.supplier===ONLY);
  if(!alts.length){problems.push({key:it.key,kind:'out',message:it.name+' '+it.spec+' is no longer available. Remove it from your cart.'});continue}let chosen=null,reached=false,cheapestSeen=null;
  for(const a of alts){let f=null;try{f=await freshOffer(a,memo)}catch{f=null}
   if(f===null){live=false;if(a.in_stock&&!chosen&&!reached){chosen={...a,checked:false};break}continue}
   reached=true;if(f.in_stock){chosen={...a,cost_cents:f.cost_cents,in_stock:true,checked:true};break}cheapestSeen=cheapestSeen||a}
  if(!chosen){problems.push({key:it.key,kind:'out',message:it.name+' '+it.spec+' just sold out at the warehouse. Remove it or pick another warehouse.'});fixes.push({key:it.key,in_stock:false});continue}
  const price=sell(chosen.cost_cents),moved=chosen.supplier!==it.best.supplier||chosen.supplier_sku!==it.best.supplier_sku;
  // The buyer keeps the price they were shown as long as it still covers what the kit costs us; the saved catalog takes the
  // new price for the next visitor. Only a price that would now be below our cost stops the checkout.
  if(chosen.checked&&(price!==it.price_cents||moved))fixes.push({key:it.key,in_stock:true,best:chosen,price_cents:price});
  if(chosen.checked&&it.price_cents<chosen.cost_cents){problems.push({key:it.key,kind:'price',message:'The price of '+it.name+' '+it.spec+' just changed to $'+(price/100).toFixed(2)+'. Refresh the page to see it, then check out again.'});continue}
  if(moved)switched.push({key:it.key,from:it.best.supplier,to:chosen.supplier});
  offers.set(it.key,chosen)}
 if(fixes.length)await transaction(async s=>{const c=await s.get('integrations',KEY);if(!c||!Array.isArray(c.items))return;for(const fx of fixes){const i=c.items.find(x=>x.key===fx.key);if(!i)continue;i.in_stock=fx.in_stock;if(fx.best){i.best={supplier:fx.best.supplier,warehouse:fx.best.warehouse,warehouse_name:fx.best.warehouse_name,supplier_sku:fx.best.supplier_sku,supplier_code:fx.best.supplier_code,cost_cents:fx.best.cost_cents};i.price_cents=fx.price_cents}i.live_fix=now()}await s.put('integrations',KEY,c)});
 return{offers,live,switched,problems}}

module.exports={ONLY,verify,V,REGION_IDS,sync,current,build,parseErp,parseJklProduct,jklLinks,parseSpec,niceName,canon,sell,MARKUP,SUPPLIERS,REGIONS,KEY,_setFetch:f=>{fetchHook=f}};
