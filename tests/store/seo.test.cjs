'use strict';
// SEO revamp (12 Dec 2026): crawlers get real content, one canonical per page, valid JSON-LD, sitemaps, llms.txt,
// and the research guides. Private pages stay out of search.
const {test}=require('node:test'),assert=require('node:assert/strict');
const seo=require('../../netlify/functions/lib/seo.cjs'),rg=require('../../netlify/functions/lib/research-guides.cjs');
const lds=html=>[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
const visible=html=>html.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<style[\s\S]*?<\/style>/g,'').replace(/<[^>]+>/g,' ');
const P=(id,name,size,price,extra={})=>({id,name,size,price,stock:5,active:true,brand:'glow',category:'peptides',...extra});
const products=[P(1,'KPV','10 mg',4500),P(2,'GHK-Cu','100 mg',5500),P(3,'Bacteriostatic Water','10 ml',900,{category:'supplies'}),P(4,'Zader KPV','10 mg',4000,{brand:'zader'})];
const SHELL='<!DOCTYPE html><html><head><title>x</title><link rel="canonical" href="https://old.example/"></head><body><main id="app"><p>Loading your store…</p></main></body></html>';

test('every research guide renders with one H1, a canonical on the live domain, valid Article JSON-LD and sources',()=>{
 assert.equal(rg.slugs().length,8);
 for(const slug of rg.slugs()){
  const h=rg.render(slug,{origin:'https://glowglps.com',products});
  assert.equal((h.match(/<h1/g)||[]).length,1,slug);
  assert.ok(h.includes(`<link rel="canonical" href="https://glowglps.com/research/${slug}">`),slug);
  const types=lds(h).map(o=>o['@type']);assert.deepEqual(types,['Article','BreadcrumbList'],slug);
  assert.ok(lds(h)[0].citation.length>=1,slug);
  assert.doesNotMatch(h,/pepguide/,slug);assert.match(h,/don’t give mixing or use instructions/,slug);
  assert.match(h,/research use only/i,slug);
 }
 assert.equal(rg.render('not-a-guide',{}),null);
 const hub=rg.render('',{origin:'https://glowglps.com',products});
 for(const slug of rg.slugs())assert.ok(hub.includes(`href="/research/${slug}"`),slug);
});

test('guides carry no dosing, injection or "family/small business" wording',()=>{
 for(const slug of ['',...rg.slugs()]){const t=visible(rg.render(slug,{products}));
  assert.doesNotMatch(t,/\b(dose|dosing|dosage|inject\w*|subcutaneous|family[- ]run|family business|small business)\b/i,slug||'hub')}
});

test('guides link to the matching product when it is in the catalog',()=>{
 const h=rg.render('kpv',{origin:'https://glowglps.com',products});
 assert.match(h,/href="\/store-next\/p\/kpv"/);
});

test('store home gets an H1, the product list and a canonical, replacing the old one',()=>{
 const h=seo.storeHome(SHELL,{products,brand:'glow'});
 assert.equal((h.match(/<link rel="canonical"/g)||[]).length,1);
 assert.ok(h.includes('href="https://glowglps.com/store-next/"'));
 assert.equal((h.match(/<h1/g)||[]).length,1);
 assert.match(h,/href="\/store-next\/p\/ghk-cu"/);
 assert.doesNotMatch(h,/Zader KPV/);
 assert.deepEqual(lds(h).map(o=>o['@type']).sort(),['ItemList','Organization','WebSite']);
});

test('Zader home only lists Zader products and uses the Zader domain',()=>{
 const h=seo.storeHome(SHELL,{products,brand:'zader'});
 assert.ok(h.includes('href="https://zaderhealth.com/store-next/"'));
 assert.doesNotMatch(visible(h),/GHK-Cu/);
});

test('private pages are marked noindex and matched by isPrivate',()=>{
 for(const p of ['/store-next/admin','/store-next/account','/store-next/packing.html','/checkout','/nasal'])assert.ok(seo.isPrivate(p),p);
 for(const p of ['/store-next/','/store-next/p/kpv','/research/kpv','/coa.html'])assert.ok(!seo.isPrivate(p),p);
 assert.match(seo.noindex(SHELL),/<meta name="robots" content="noindex, nofollow">/);
});

test('Glow sitemap lists the store, products, info pages and every guide',()=>{
 const x=seo.glowSitemap({products,origin:'https://glowglps.com',guides:rg.slugs()});
 for(const u of ['/store-next/','/store-next/p/kpv','/coa.html','/research/','/research/nad-plus'])assert.ok(x.includes(`<loc>https://glowglps.com${u}</loc>`),u);
 assert.doesNotMatch(x,/zader/i);
});

test('llms.txt uses live prices and the live domain, with no "family" wording',()=>{
 const t=seo.llms({products,brand:'glow',settings:{shipping_cents:1500,free_shipping_cents:25000}});
 assert.match(t,/https:\/\/glowglps\.com\/store-next\/p\/kpv/);assert.match(t,/\$45\.00/);
 assert.doesNotMatch(t,/family/i);
});
