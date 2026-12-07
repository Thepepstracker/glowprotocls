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
const SUPPLIERS={
 ERP:{origin:'https://emmy.erppeptide.shop',warehouses:{2:'CN',3:'US',4:'US',5:'CA'},names:{2:'China',3:'USA (Portland)',4:'USA (Delaware)',5:'Canada'}},
 JKL:{origin:'https://mia.jklchemtech.com',warehouses:{2:'CN',3:'US',4:'US',5:'CA'},names:{2:'China',3:'USA (West)',4:'USA (East)',5:'Canada'}}};
const REGIONS={CN:{name:'China',ships:'Ships worldwide from China',days:'7–15 business days'},US:{name:'USA',ships:'Ships from a U.S. warehouse (U.S. addresses only)',days:'2–5 business days'},CA:{name:'Canada',ships:'Ships from a Canadian warehouse (Canadian addresses only)',days:'3–7 business days'}};
let fetchHook=null;const get=async url=>{const f=fetchHook||fetch;const r=await f(url,{headers:{'User-Agent':'Mozilla/5.0 (compatible; supply-sync/1.0)','Accept':'text/html'}});if(!r.ok)throw new Error(url+' answered '+r.status);return r.text()};

// ---- names ----
const ALIASES={tirz:'Tirzepatide',tirzepatide:'Tirzepatide',reta:'Retatrutide',retatrutide:'Retatrutide',sema:'Semaglutide',semaglutide:'Semaglutide',cagri:'Cagrilintide',cagrilintide:'Cagrilintide',
 pt141:'PT-141','pt-141':'PT-141','ghk-cu':'GHK-Cu',ghkcu:'GHK-Cu','ahk-cu':'AHK-Cu',bpc157:'BPC-157','bpc-157':'BPC-157','bpc 157':'BPC-157',tb500:'TB-500','tb-500':'TB-500','tb 500':'TB-500',
 mt2:'Melanotan 2','melanotan 2':'Melanotan 2','melanotan ii':'Melanotan 2',mt1:'Melanotan 1','melanotan 1':'Melanotan 1','5-amino-1mq':'5-Amino-1MQ','nad+':'NAD+',nad:'NAD+','igf-1 lr3':'IGF-1 LR3','igf-1lr3':'IGF-1 LR3',
 'mots-c':'MOTS-c',motsc:'MOTS-c','ss-31':'SS-31',ss31:'SS-31','aod9604':'AOD-9604','aod-9604':'AOD-9604','cjc-1295':'CJC-1295',kisspeptin:'Kisspeptin-10','kisspeptin-10':'Kisspeptin-10',
 'bac water':'Bacteriostatic Water','bacteriostatic water':'Bacteriostatic Water',ba:'Bacteriostatic Water',glutathione:'Glutathione',epithalon:'Epithalon',epitalon:'Epithalon',ipamorelin:'Ipamorelin',
 selank:'Selank',semax:'Semax',dsip:'DSIP',kpv:'KPV',tesamorelin:'Tesamorelin',sermorelin:'Sermorelin',oxytocin:'Oxytocin',pinealon:'Pinealon','thymosin alpha 1':'Thymosin Alpha-1','thymosin alpha-1':'Thymosin Alpha-1',ta1:'Thymosin Alpha-1'};
const clean=s=>String(s||'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();
function niceName(raw){const n=clean(raw);const k=n.toLowerCase();if(ALIASES[k])return ALIASES[k];const k2=k.replace(/\s+/g,'');if(ALIASES[k2])return ALIASES[k2];return n.length<=3?n.toUpperCase():n}
const canon=n=>niceName(n).toLowerCase().replace(/[^a-z0-9+]/g,'');
// "5mg*10vials", "111: 10mg*10vials · Promo", "10mg*vials", "3ml*10vials", "5mg+5mg*10vials"
function parseSpec(raw){let t=clean(raw).replace(/^\d+\s*:\s*/,'');const promo=/promo/i.test(t);t=t.replace(/\s*·.*$/,'').trim();
 const m=t.match(/^(.*?)\s*\*\s*(\d*)\s*(vials?|pcs|bottles?)?\s*$/i);let label=(m?m[1]:t).trim(),count=m&&m[2]?Number(m[2]):10;if(!count||count>200)count=10;
 label=label.replace(/(\d)\s*(mg|mcg|ml|iu|g)\b/gi,(x,a,b)=>a+' '+b.toLowerCase()).replace(/\s*\+\s*/g,' + ');return{label,count,promo,key:label.toLowerCase().replace(/\s+/g,'')}}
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
 return skus.map(s=>{const v=values[Number((s.variants||[])[0])];const spec=parseSpec(v?v.name:'');return{supplier:'JKL',warehouse:Number(wh),pid,name,spec,supplier_sku:String(s.id),supplier_code:s.sku||'',stock:s.has_stock&&!s.is_sold_out?1:0,in_stock:!!s.has_stock&&!s.is_sold_out,cost_cents:Math.round(Number(s.price)*100)||0,img}}).filter(o=>o.spec.label&&o.cost_cents>0)}

// ---- one sync ----
async function pull({concurrency=4}={}){const offers=[],errors=[];
 for(const wh of Object.keys(SUPPLIERS.ERP.warehouses)){try{offers.push(...parseErp(await get(SUPPLIERS.ERP.origin+'/warehouses/'+wh),wh))}catch(e){errors.push('ERP '+SUPPLIERS.ERP.names[wh]+': '+String(e.message).slice(0,120))}}
 for(const wh of Object.keys(SUPPLIERS.JKL.warehouses)){let links=[];try{links=jklLinks(await get(SUPPLIERS.JKL.origin+'/warehouses/'+wh))}catch(e){errors.push('JKL '+SUPPLIERS.JKL.names[wh]+': '+String(e.message).slice(0,120));continue}
  for(let i=0;i<links.length;i+=concurrency)await Promise.all(links.slice(i,i+concurrency).map(async l=>{try{offers.push(...parseJklProduct(await get(l.url),wh,l.name,l.url))}catch(e){errors.push('JKL '+l.name+': '+String(e.message).slice(0,80))}}))}
 return{offers,errors}}
// Group offers into what the sites sell.
function build(offers){const groups=new Map();
 for(const o of offers){const region=SUPPLIERS[o.supplier].warehouses[o.warehouse];if(!region||!o.cost_cents)continue;const key=(canon(o.name)+'-'+o.spec.key+'-'+o.spec.count+'-'+region.toLowerCase()).replace(/[^a-z0-9+.-]/g,'');
  const g=groups.get(key)||{key,name:niceName(o.name),spec:o.spec.label,count:o.spec.count,region,offers:[]};g.offers.push({supplier:o.supplier,warehouse:o.warehouse,warehouse_name:SUPPLIERS[o.supplier].names[o.warehouse],supplier_sku:o.supplier_sku,supplier_code:o.supplier_code,supplier_pid:o.pid,cost_cents:o.cost_cents,in_stock:o.in_stock,promo:!!o.spec.promo,img:o.img});groups.set(key,g)}
 const items=[];for(const g of groups.values()){const ok=g.offers.filter(o=>o.in_stock).sort((a,b)=>a.cost_cents-b.cost_cents);const best=ok[0]||g.offers.slice().sort((a,b)=>a.cost_cents-b.cost_cents)[0];
  items.push({key:g.key,name:g.name,spec:g.spec,count:g.count,region:g.region,in_stock:!!ok.length,promo:!!best.promo,price_cents:sell(best.cost_cents),best:{supplier:best.supplier,warehouse:best.warehouse,warehouse_name:best.warehouse_name,supplier_sku:best.supplier_sku,supplier_code:best.supplier_code,cost_cents:best.cost_cents},offers:g.offers.length,img:best.img||''})}
 return items.sort((a,b)=>a.name.localeCompare(b.name)||mgOf(a.spec)-mgOf(b.spec)||a.region.localeCompare(b.region))}
const mgOf=s=>parseFloat(String(s).replace(/[^0-9.]/g,''))||0;

let running=null;
async function sync({force=false}={}){const last=await transaction(s=>s.get('integrations',KEY));if(!force&&last&&last.at>now()-SYNC_EVERY)return{status:'fresh',items:(last.items||[]).length};
 if(running)return running;running=(async()=>{try{const {offers,errors}=await pull();
  if(offers.length<20){await transaction(async s=>{const l=await s.get('integrations',KEY)||{id:KEY,items:[]};l.last_error={at:now(),errors:errors.slice(0,20),offers:offers.length};await s.put('integrations',KEY,l)});return{status:'error',errors,offers:offers.length}} // keep the last good catalog
  const items=build(offers);await transaction(s=>s.put('integrations',KEY,{id:KEY,at:now(),markup:MARKUP,items,counts:{offers:offers.length,ERP:offers.filter(o=>o.supplier==='ERP').length,JKL:offers.filter(o=>o.supplier==='JKL').length},errors:errors.slice(0,30)}));
  return{status:'ok',items:items.length,offers:offers.length,errors:errors.length}}finally{running=null}})();return running}
async function current(){return transaction(s=>s.get('integrations',KEY))}

module.exports={sync,current,build,parseErp,parseJklProduct,jklLinks,parseSpec,niceName,canon,sell,MARKUP,SUPPLIERS,REGIONS,KEY,_setFetch:f=>{fetchHook=f}};
