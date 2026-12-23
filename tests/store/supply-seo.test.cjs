'use strict';
// Search and AI search for the supplier sites (Jonah, 22 Dec 2026: "get the SEO, GEO and whatever the AI stuff uses for
// Beijing, Shanghai and B2B fully maxed"). Every kit has its own page with Product data; the three sites say different
// things; robots names the AI crawlers; llms.txt carries the whole shop.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const seo=require('../../netlify/functions/lib/seo.cjs'),S=require('../../netlify/functions/lib/supply-sites.cjs');
const HTML=fs.readFileSync(path.join(__dirname,'../../store-next/supply.html'),'utf8');
const item=(key,name,spec,region,price,stock=true,count=10)=>({key,name,spec,count,region,price_cents:price,in_stock:stock,promo:false});
const ITEMS=[item('tirzepatide-10mg-10-cn','Tirzepatide','10 mg','CN',7375),item('ghk-cu-50mg-10-usw','GHK-Cu','50 mg','USW',3500),
 item('ghk-cu-100mg-10-usw','GHK-Cu','100 mg','USW',4800),item('kpv-10mg-10-usw','KPV','10 mg','USW',6000,false),item('nad-500mg-10-ca','NAD+','500 mg','CA',9000)];
const view=id=>({site:{id,name:S.SITES[id].name,tagline:S.SITES[id].tagline,b2b:!!S.SITES[id].b2b},open:true,updated:1797508800,
 regions:[{id:'CN',name:'China',ships:'Ships worldwide from China',days:'7–15 business days',shipping_cents:6500},{id:'USW',name:'USA West',ships:'Ships from our U.S. West warehouse (U.S. addresses only)',days:'2–5 business days',shipping_cents:5500}],items:ITEMS});
const page=(id,p)=>seo.supplyPage(HTML,{view:id==='b2b'?view('b2b'):view(id),host:S.SITES[id].hosts[0],path:p});
const jsonld=h=>[...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
const head=(h,re)=>(h.match(re)||[])[1]||'';

test('only real addresses are pages: home, an open warehouse, an in-catalog kit; anything else is a 404 for the server to answer',()=>{
 const v=view('beijing');
 assert.equal(seo.supplyKnown(v,'/').kind,'home');assert.equal(seo.supplyKnown(v,'/warehouse/usa-west').region,'USW');
 assert.equal(seo.supplyKnown(v,'/warehouse/china/').kind,'warehouse','a trailing slash is the same page');
 assert.equal(seo.supplyKnown(v,'/kit/ghk-cu-50mg-10-usw').item.name,'GHK-Cu');assert.equal(seo.supplyKnown(v,'/cart').kind,'private');
 for(const p of ['/warehouse/canada','/warehouse/nope','/kit/not-a-kit','/kit/','/random','/kit/nad-500mg-10-ca'])assert.equal(seo.supplyKnown(v,p),null,p)});

test('a kit page: its own title, canonical and Product data with the price, stock and shipping',()=>{
 const h=page('beijing','/kit/ghk-cu-50mg-10-usw'),p=jsonld(h).find(x=>x['@type']==='Product');
 assert.match(head(h,/<title>([^<]*)<\/title>/),/^GHK-Cu 50 mg — kit of 10 · USA West warehouse · Beijing Peptides$/);
 assert.match(h,/<link rel="canonical" href="https:\/\/beijingpeptides\.com\/kit\/ghk-cu-50mg-10-usw">/);
 assert.equal((h.match(/<link rel="canonical"/g)||[]).length,1,'exactly one canonical');assert.equal((h.match(/<h1/g)||[]).length,1,'exactly one H1');
 assert.equal(p.sku,'ghk-cu-50mg-10-usw');assert.equal(p.offers.price,'35.00');assert.equal(p.offers.priceCurrency,'USD');
 assert.equal(p.offers.availability,'https://schema.org/InStock');assert.equal(p.offers.shippingDetails.shippingRate.value,'55.00');
 assert.equal(p.offers.acceptedPaymentMethod.name,'Bitcoin');assert.match(p.description,/research use only/i);
 const bc=jsonld(h).find(x=>x['@type']==='BreadcrumbList');assert.deepEqual(bc.itemListElement.map(x=>x.name),['Home','USA West warehouse','GHK-Cu 50 mg']);
 assert.match(h,/50 mg/);assert.match(h,/2–5 business days/);
 const out=page('beijing','/kit/kpv-10mg-10-usw');assert.match(out,/<meta name="robots" content="noindex, follow">/,'a sold-out kit is not offered to searchers');
 assert.match(jsonld(out).find(x=>x['@type']==='Product').offers.availability,/OutOfStock/)});

test('home and warehouse pages: one H1, the kits linked, a FAQ on home, breadcrumbs on a warehouse',()=>{
 const h=page('beijing','/');assert.equal((h.match(/<h1/g)||[]).length,1);
 assert.match(h,/href="\/kit\/tirzepatide-10mg-10-cn"/,'every kit is linked from the home page');
 const faq=jsonld(h).find(x=>x['@type']==='FAQPage');assert.ok(faq.mainEntity.length>=5);
 assert.match(faq.mainEntity.map(q=>q.acceptedAnswer.text).join(' '),/Bitcoin/);
 const list=jsonld(h).find(x=>x['@type']==='ItemList');assert.equal(list.numberOfItems,4,'only kits from an open warehouse');
 const w=page('beijing','/warehouse/usa-west');assert.match(head(w,/<title>([^<]*)<\/title>/),/USA West Warehouse/);
 assert.ok(!jsonld(w).some(x=>x['@type']==='FAQPage'),'the FAQ lives on one page, not every page');
 assert.deepEqual(jsonld(w).find(x=>x['@type']==='BreadcrumbList').itemListElement.map(x=>x.name),['Home','USA West warehouse']);
 assert.match(w,/GHK-Cu/);assert.ok(!/Tirzepatide/.test(w.split('<main')[1]),'a warehouse page lists only its own kits')});

test('the three sites do not read as copies of each other',()=>{
 const t=i=>head(page(i,'/'),/<title>([^<]*)<\/title>/),d=i=>head(page(i,'/'),/<meta name="description" content="([^"]*)"/);
 const ts=['beijing','shanghai','b2b'].map(t),ds=['beijing','shanghai','b2b'].map(d);
 assert.equal(new Set(ts).size,3);assert.equal(new Set(ds).size,3);
 for(const x of ds)assert.ok(x.length>80&&x.length<330,x.length);
 assert.match(d('b2b'),/case/i,'B2B sells by the case');assert.match(page('b2b','/kit/ghk-cu-50mg-10-usw'),/case of 10/);
 for(const id of ['beijing','shanghai','b2b']){const h=page(id,'/');assert.match(h,new RegExp(S.SITES[id].hosts[0]));
  assert.ok(!/family|small business|dosage|dose |treat |cure/i.test(h.split('<main')[1]),id+': no claims, no dosing')}});

test('robots names the AI crawlers and the sitemap; the cart is kept out',()=>{
 const r=seo.supplyRobots('beijingpeptides.com');
 for(const b of ['GPTBot','OAI-SearchBot','ClaudeBot','Claude-SearchBot','PerplexityBot','Google-Extended','Googlebot','Bingbot','Applebot'])assert.match(r,new RegExp('User-agent: '+b+'\\nAllow: /'),b);
 assert.match(r,/Disallow: \/cart/);assert.match(r,/^Sitemap: https:\/\/beijingpeptides\.com\/sitemap\.xml$/m);
 assert.equal((r.match(/^Sitemap:/gm)||[]).length,1)});

test('the sitemap lists every in-stock kit once, with the day the catalog was read',()=>{
 const x=seo.supplySitemap({view:view('beijing'),host:'beijingpeptides.com'}),locs=[...x.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m=>m[1]);
 assert.deepEqual(locs,['https://beijingpeptides.com/','https://beijingpeptides.com/warehouse/china','https://beijingpeptides.com/warehouse/usa-west',
  'https://beijingpeptides.com/kit/tirzepatide-10mg-10-cn','https://beijingpeptides.com/kit/ghk-cu-50mg-10-usw','https://beijingpeptides.com/kit/ghk-cu-100mg-10-usw']);
 assert.equal(new Set(locs).size,locs.length);assert.match(x,/<lastmod>2026-12-17<\/lastmod>/);
 assert.ok(!x.includes('kpv'),'a sold-out kit is not offered');assert.ok(!x.includes('/cart')&&!x.includes('nad-500'))});

test('llms.txt: what the site is, how it works, and every kit with its own address',()=>{
 const t=seo.supplyLlms({view:view('shanghai'),host:'shanghaipeptides.store'});
 assert.match(t,/^# Shanghai Peptides/);assert.match(t,/research use only/i);assert.match(t,/21\+/);
 assert.match(t,/## Questions/);assert.match(t,/### How do I pay\?/);
 assert.match(t,/- GHK-Cu 50 mg · kit of 10 · \$35\.00 · https:\/\/shanghaipeptides\.store\/kit\/ghk-cu-50mg-10-usw/);
 assert.match(t,/sold out/,'what is out of stock is said, not hidden');
 assert.ok(!/family|dosage|treat/i.test(t));assert.match(t,/Last updated: 2026-12-17/)});

test('the app has the same kit page, and the cards link to it',()=>{
 const js=fs.readFileSync(path.join(__dirname,'../../store-next/supply.js'),'utf8');
 assert.match(js,/\/\^\\\/kit\\\/\(\[a-z0-9\+\.-\]\{3,120\}\)\\\/\?\$\//,'the app routes /kit/<key>');
 assert.match(js,/href="\/kit\/\$\{esc\(first\.key\)\}" data-nav/,'product cards link to the kit page');
 assert.match(js,/href="\/kit\/\$\{esc\(i\.key\)\}" data-nav/,'so do the B2B table rows')});
