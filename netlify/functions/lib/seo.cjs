'use strict';
// SEO for every site on this server (Jonah, 12 Dec 2026: "lets do a seo revamp of every website we have. HUGE i want it
// massive" — Glow store, Zader Health and the three supplier sites; technical fixes, keywords, content, AI search).
// The stores are apps that draw themselves in the browser, so a crawler that does not run scripts (most AI crawlers, and
// Google's first pass) saw "Loading your store…" and nothing else. This file writes the real content into the page on the
// server: one H1, the products with links and prices, breadcrumbs, structured data, a canonical, and a robots tag. The app
// replaces it as soon as it starts, so people see the same store as before.
// Copy rules: research use only, no dosing or use claims for peptides, never "small", "little" or "family" business.
const shop=require('./shop-extras.cjs');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ld=o=>`<script type="application/ld+json">${JSON.stringify(o).replace(/</g,'\\u003c')}</script>`;
const money=c=>'$'+(Number(c)/100).toFixed(2);
const BRANDS={
 glow:{name:'Glow Lab Protocols',short:'Glow Lab',origin:'https://glowglps.com',logo:'/img/glp-mark-23731985.png',image:'/img/og-glow.jpg',email:'support@glowglps.com',phone:'+1-844-456-9522',
  city:'Ball Ground',region:'GA',
  intro:'Research peptides and peptide skincare from Glow Lab Protocols in Ball Ground, Georgia. Every lot is third-party tested, the certificates are published, and orders ship from Georgia by UPS.',
  h1:'Research peptides, third-party tested and shipped from Georgia'},
 zader:{name:'Zader Health',short:'Zader Health',origin:'https://zaderhealth.com',logo:'/img/zader/logo.png',image:'/img/zader/og.jpg',email:null,phone:null,
  city:'Ball Ground',region:'GA',
  intro:'Zader Health supplies research peptides and compounds, third-party tested and shipped from Georgia.',
  h1:'Research peptides and compounds from Zader Health'}};

// ---- head: one title, description, canonical, robots and set of social tags ----
function setHead(html,{title,description,canonical,robots,image,type='website',siteName,blocks=[]}){if(!html.includes('</head>'))return html;
 let h=html;
 if(title)h=h.replace(/<title>[\s\S]*?<\/title>/,'').replace(/<meta property="og:title"[^>]*>/g,'').replace(/<meta name="twitter:title"[^>]*>/g,'');
 if(description)h=h.replace(/<meta name="description"[^>]*>/g,'').replace(/<meta property="og:description"[^>]*>/g,'').replace(/<meta name="twitter:description"[^>]*>/g,'');
 if(canonical)h=h.replace(/<link rel="canonical"[^>]*>/g,'').replace(/<meta property="og:url"[^>]*>/g,'');
 if(robots)h=h.replace(/<meta name="robots"[^>]*>/g,'');
 if(image)h=h.replace(/<meta property="og:image"[^>]*>/g,'').replace(/<meta name="twitter:image"[^>]*>/g,'');
 if(type)h=h.replace(/<meta property="og:type"[^>]*>/g,'');
 const tags=[title&&`<title>${esc(title)}</title><meta property="og:title" content="${esc(title)}">`,description&&`<meta name="description" content="${esc(description)}"><meta property="og:description" content="${esc(description)}">`,
  canonical&&`<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">`,robots&&`<meta name="robots" content="${esc(robots)}">`,
  image&&`<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(image)}">`,type&&`<meta property="og:type" content="${esc(type)}">`,
  siteName&&!/og:site_name/.test(h)&&`<meta property="og:site_name" content="${esc(siteName)}">`,...blocks.map(ld)].filter(Boolean).join('');
 return h.replace('</head>',tags+'</head>')}
// The app's first frame: what is inside <main id="app"> until the script draws the store.
function setMain(html,inner){return html.replace(/<main id="app">[\s\S]*?<\/main>/,`<main id="app">${inner}</main>`)}
// No flash of the plain list (Jonah, 14 Dec 2026: "it shows a link by link catalogue then the real store shows up").
// Browsers that run the app hide the server list (it stays in the HTML for search engines and AI crawlers) and see a quiet
// loading mark instead; if the app has not drawn the store after 8 seconds, the list shows so the page is never empty.
const SSR_GATE='<style>html.ssr-js .ssr{display:none}.ssr-wait{display:none}html.ssr-js .ssr-wait{display:flex;justify-content:center;align-items:center;min-height:60vh}.ssr-wait i{width:34px;height:34px;border-radius:50%;border:3px solid rgba(184,138,46,.25);border-top-color:#b88a2e;animation:ssrspin .9s linear infinite}@keyframes ssrspin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.ssr-wait i{animation:none}}</style><script>document.documentElement.classList.add("ssr-js");setTimeout(function(){var m=document.getElementById("app");if(m&&m.querySelector(".ssr"))document.documentElement.classList.remove("ssr-js")},8000)</script><div class="ssr-wait" role="status" aria-label="Loading"><i></i></div>';
const SSR_CSS='<style>.ssr{max-width:1100px;margin:0 auto;padding:8px 0 32px}.ssr h1{margin:0 0 8px}.ssr .crumbs{font-size:13px;margin:0 0 12px}.ssr ul.plist{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px 18px}.ssr ul.plist li{padding:6px 0;border-bottom:1px solid rgba(0,0,0,.08)}.ssr table{border-collapse:collapse;min-width:0}.ssr td,.ssr th{padding:6px 12px 6px 0;text-align:left}</style>';

// ---- groups and facts from the public catalog ----
const single=p=>!(Number(p.units)>1);
function families(products,brand){const by=new Map();for(const p of products){if(!p||p.active===false||!single(p))continue;if((p.brand||'glow')!==brand)continue;const k=shop.familySlug(p);const f=by.get(k)||{slug:k,name:shop.familyName(p),items:[]};f.items.push(p);by.set(k,f)}
 for(const f of by.values()){f.items.sort((a,b)=>Number(a.price)-Number(b.price));f.low=Number(f.items[0].price);f.inStock=f.items.some(p=>p.in_stock!==false&&(Number(p.stock)>0||p.ships_later));f.sizes=[...new Set(f.items.map(p=>p.size).filter(Boolean))];
  const p=f.items[0],sku=String(p.sku||'').toLowerCase();f.kind=/^gift-card-\d+$/.test(sku)?'gift':p.category==='merch'||p.merch_design||/^magnet-/.test(sku)?'merch':sku.startsWith('bundle-')||/^bundle/.test(f.slug)?'bundle':shop.isPeptide(p)?'peptide':/^(bac-water|acetic-acid)/.test(sku)?'supply':'topical'}
 return [...by.values()].sort((a,b)=>a.name.localeCompare(b.name))}
const KIND_LABEL={gift:'Gift cards',peptide:'Research peptides',topical:'Serums and topicals',supply:'Research supplies',bundle:'Bundles and kits',merch:'Merch'};
const kindPath={gift:'Gift cards',peptide:'Research peptides',topical:'Serums and topicals',supply:'Research supplies',bundle:'Bundles and kits',merch:'Merch'};

// ---- store home ----
function storeHome(html,{products,brand='glow',path='/store-next/'}){const B=BRANDS[brand],fams=families(products,brand).filter(f=>f.kind!=='merch'),canonical=B.origin+'/store-next/';
 const groups=['peptide','topical','supply','bundle'].map(k=>[k,fams.filter(f=>f.kind===k)]).filter(([,l])=>l.length);
 const li=f=>`<li><a href="/store-next/p/${esc(f.slug)}">${esc(f.name)}</a> · ${f.sizes.length?esc(f.sizes.join(', '))+' · ':''}from ${money(f.low)}${f.inStock?'':' · sold out'}</li>`;
 const inner=`${SSR_GATE}${SSR_CSS}<section class="ssr" aria-label="${esc(B.name)} catalog"><h1>${esc(B.h1)}</h1><p>${esc(B.intro)} For laboratory research use only; not for human consumption.</p>`+
  groups.map(([k,l])=>`<h2>${KIND_LABEL[k]}</h2><ul class="plist">${l.map(li).join('')}</ul>`).join('')+
  (brand==='glow'?`<h2>Testing and help</h2><ul><li><a href="/coa.html">Certificates of analysis</a></li><li><a href="/faq.html">Frequently asked questions</a></li><li><a href="/peptide-storage-and-handling.html">Peptide storage and handling</a></li><li><a href="/research/">Research guides</a></li><li><a href="/about.html">About Glow Lab Protocols</a></li><li><a href="/contact.html">Contact</a></li></ul>`:'')+`</section>`;
 const org={'@context':'https://schema.org','@type':'Organization','@id':B.origin+'/#org',name:B.name,url:B.origin+'/',logo:B.origin+B.logo,...(B.email?{email:B.email}:{}),...(B.phone?{telephone:B.phone}:{}),address:{'@type':'PostalAddress',addressLocality:B.city,addressRegion:B.region,addressCountry:'US'}};
 const site={'@context':'https://schema.org','@type':'WebSite','@id':B.origin+'/#site',name:B.name,url:B.origin+'/',publisher:{'@id':B.origin+'/#org'}};
 const list={'@context':'https://schema.org','@type':'ItemList',name:B.name+' products',itemListElement:fams.slice(0,100).map((f,i)=>({'@type':'ListItem',position:i+1,url:B.origin+'/store-next/p/'+f.slug,name:f.name}))};
 const title=brand==='glow'?'Research Peptides & Peptide Serums · Third-Party Tested · Glow Lab Protocols':'Research Peptides & Compounds · Zader Health';
 const description=brand==='glow'?'Shop '+fams.filter(f=>f.kind==='peptide').length+' research peptides plus copper peptide serums from Glow Lab Protocols. Third-party tested with published COAs, shipped from Georgia by UPS. For research use only.':'Research peptides and compounds from Zader Health, third-party tested and shipped from Georgia. For research use only.';
 return setMain(setHead(html,{title,description,canonical,image:B.origin+B.image,siteName:B.name,blocks:[org,site,list]}),inner)}

// ---- product page body (the head is shop.productHead) ----
function productBody(html,{products,slug,brand='glow',beauty}){const B=BRANDS[brand],f=families(products,brand).find(x=>x.slug===slug);if(!f)return html;
 const url=B.origin+'/store-next/p/'+slug,crumb=kindPath[f.kind]||'Products',b=beauty||null;
 const rows=f.items.map(p=>`<tr><td>${esc(p.size||'One size')}</td><td>${money(p.price)}</td><td>${p.in_stock!==false&&(Number(p.stock)>0||p.ships_later)?'In stock':'Sold out'}</td></tr>`).join('');
 const rel=families(products,brand).filter(x=>x.kind===f.kind&&x.slug!==slug).slice(0,8);
 const research=f.kind==='peptide'||f.kind==='supply'?`<p>${esc(f.name)} is sold for laboratory research use only. It is not a drug, food or cosmetic and is not for human or veterinary use.${brand==='glow'?' Each lot is third-party tested; see the <a href="/coa.html">certificates of analysis</a>.':''}</p>`:'';
 const about=b?`<h2>About ${esc(f.name)}</h2><p>${esc(b.description||'')}</p>${b.ingredients?`<p><strong>Key ingredients:</strong> ${esc(b.ingredients)}</p>`:''}${b.how_to_use?`<h2>How to use</h2><p>${esc(b.how_to_use)}</p>`:''}${b.storage?`<p><strong>Storage:</strong> ${esc(b.storage)}</p>`:''}`:'';
 const inner=`${SSR_GATE}${SSR_CSS}<article class="ssr"><nav class="crumbs" aria-label="Breadcrumb"><a href="/store-next/">Store</a> › ${esc(crumb)} › ${esc(f.name)}</nav><h1>${esc(f.name)}</h1>`+
  `<table><thead><tr><th>Size</th><th>Price</th><th>Availability</th></tr></thead><tbody>${rows}</tbody></table>${about}${research}`+
  `<p>Ships from Georgia by UPS.${brand==='glow'?' Questions: <a href="/contact.html">contact us</a> or read the <a href="/faq.html">FAQ</a>.':''}</p>`+
  (rel.length?`<h2>More ${esc((KIND_LABEL[f.kind]||'products').toLowerCase())}</h2><ul class="plist">${rel.map(x=>`<li><a href="/store-next/p/${esc(x.slug)}">${esc(x.name)}</a> · from ${money(x.low)}</li>`).join('')}</ul>`:'')+`</article>`;
 const crumbs={'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Store',item:B.origin+'/store-next/'},{'@type':'ListItem',position:2,name:crumb,item:B.origin+'/store-next/'},{'@type':'ListItem',position:3,name:f.name,item:url}]};
 return setMain(html.replace('</head>',ld(crumbs)+'</head>'),inner)}

// ---- llms.txt: what AI assistants read to describe and cite the store ----
function llms({products,brand='glow',settings={}}){const B=BRANDS[brand],fams=families(products,brand),line=f=>`- [${f.name}](${B.origin}/store-next/p/${f.slug}) — ${f.items.map(p=>(p.size?p.size+' ':'')+money(p.price)).join(' / ')}${f.inStock?'':' (sold out)'}`;
 const free=Number(settings.free_shipping_cents||settings.free_ship_cents||0),ship=Number(settings.shipping_cents||0);
 const out=[`# ${B.name}`,'',`> ${B.intro} For laboratory research use only. Not for human consumption.`,'',
  `- Store: ${B.origin}/store-next/`,...(brand==='glow'?[`- Certificates of analysis: ${B.origin}/coa.html`,`- FAQ: ${B.origin}/faq.html`,`- Research guides: ${B.origin}/research/`,`- About: ${B.origin}/about.html`,`- Contact: ${B.email} · (844) 456-9522, Mon–Fri 9 AM–5 PM Eastern`]:[`- Shipping: ${B.origin}/shipping`,`- Contact: ${B.origin}/contact`]),
  ...(ship?[`- Shipping: ${money(ship)} flat in the United States${free?', free on orders over '+money(free):''}. U.S. addresses only.`]:[]),'',
  `Prices are in USD and current as of ${new Date().toISOString().slice(0,10)}.`,''];
 for(const k of ['peptide','topical','supply','bundle','merch']){const l=fams.filter(f=>f.kind===k);if(!l.length)continue;out.push(`## ${KIND_LABEL[k]}`,...l.map(line),'')}
 out.push('## Policy','Peptides are sold for in-vitro laboratory research only. We do not give dosing, injection or medical advice.');return out.join('\n')+'\n'}

// ---- sitemap ----
function sitemap(urls){const day=new Date().toISOString().slice(0,10);return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u=>`  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod||day}</lastmod>${u.priority?`<priority>${u.priority}</priority>`:''}</url>`).join('\n')}\n</urlset>\n`}
const GLOW_PAGES=[['/about.html',0.6],['/coa.html',0.8],['/faq.html',0.7],['/contact.html',0.5],['/glow-loyalty.html',0.5],['/affiliate.html',0.5],['/bpc-157-research-guide.html',0.6],['/peptide-storage-and-handling.html',0.6],['/store-next/merch',0.5],['/terms.html',0.2],['/privacy.html',0.2]];
function glowSitemap({products,origin,guides=[]}){const fams=families(products,'glow').filter(f=>f.kind!=='merch');
 return sitemap([{loc:origin+'/store-next/',priority:'1.0'},...fams.map(f=>({loc:origin+'/store-next/p/'+f.slug,priority:'0.8'})),...(guides.length?[{loc:origin+'/research/',priority:'0.7'}]:[]),...guides.map(g=>({loc:origin+'/research/'+g,priority:'0.7'})),...GLOW_PAGES.map(([p,pr])=>({loc:origin+p,priority:String(pr)}))])}

// ---- pages nobody should find in search ----
const PRIVATE=/^\/store-next\/(admin|account|account-setup|staff-reset|affiliate|registry|unbox)(\/|$)|^\/store-next\/(packing|live|receiving|supplies|supply-admin|partners|serumsbuild|scan)\.html$|^\/(checkout|nasal)(\.html)?$/;
const isPrivate=p=>PRIVATE.test(p);
function noindex(html){return setHead(html,{robots:'noindex, nofollow',type:null})}

// ---- supplier sites ----
const HUBS={CN:{name:'China',slug:'china'},USW:{name:'USA West',slug:'usa-west'},USE:{name:'USA East',slug:'usa-east'},CA:{name:'Canada',slug:'canada'}};
function supplyGroups(items,region){const by=new Map();for(const i of items){if(region&&i.region!==region)continue;const g=by.get(i.name)||{name:i.name,specs:new Map()};const k=i.spec+'×'+i.count;const cur=g.specs.get(k);if(!cur||i.price_cents<cur.price_cents)g.specs.set(k,i);by.set(i.name,g)}return [...by.values()].sort((a,b)=>a.name.localeCompare(b.name))}
function supplyPage(html,{view,host,path}){const S=view.site,origin='https://'+host,m=path.match(/^\/warehouse\/([a-z-]+)\/?$/),regionId=m&&Object.keys(HUBS).find(k=>HUBS[k].slug===m[1]&&view.regions.some(r=>r.id===k));
 const isHome=path==='/'||path==='',known=isHome||regionId,priv=/^\/(cart|order)/.test(path);
 const region=regionId&&view.regions.find(r=>r.id===regionId),groups=supplyGroups(view.items||[],regionId),kit=S.b2b?'case':'kit';
 const title=isHome?`${S.name} · Research Peptides by the ${S.b2b?'Case':'Kit'} · Pay in Bitcoin`:region?`${S.name} · ${HUBS[regionId].name} Warehouse · Research Peptide ${S.b2b?'Cases':'Kits'}`:S.name;
 const description=isHome?`${S.tagline} ${groups.length} research peptides from warehouses in ${view.regions.map(r=>r.name).join(', ')}. Pay in Bitcoin. For research use only.`:region?`${groups.length} research peptides in ${S.name}'s ${region.name} warehouse. ${region.ships}, ${region.days}. Pay in Bitcoin. For research use only.`:S.tagline;
 let h=setHead(html,{title,description,canonical:known?origin+(isHome?'/':'/warehouse/'+HUBS[regionId].slug):null,robots:known?'index, follow':'noindex, follow',image:null,siteName:S.name,
  blocks:isHome?[{'@context':'https://schema.org','@type':'Organization','@id':origin+'/#org',name:S.name,url:origin+'/'},{'@context':'https://schema.org','@type':'WebSite',name:S.name,url:origin+'/'}]:[]});
 if(priv||!known)return h;
 const row=g=>`<li>${esc(g.name)} · ${[...g.specs.values()].map(i=>`${esc(i.spec)} × ${i.count} ${money(i.price_cents)}`).join(' / ')}</li>`;
 const hubs=view.regions.map(r=>`<li><a href="/warehouse/${HUBS[r.id].slug}">${esc(r.name)} warehouse</a> · ${esc(r.ships)} · ${esc(r.days)}</li>`).join('');
 const body=`<div class="ssr" style="max-width:1100px;margin:0 auto;padding:16px"><h1>${esc(isHome?S.name+': research peptides by the '+kit:S.name+' '+region.name+' warehouse')}</h1><p>${esc(S.tagline)}${/bitcoin/i.test(S.tagline)?'':' Paid in Bitcoin.'} For laboratory research use only; not for human consumption.</p>`+
  (isHome?`<h2>Warehouses</h2><ul>${hubs}</ul>`:'')+`<h2>${isHome?'Products':'In this warehouse'}</h2><ul>${groups.map(row).join('')}</ul></div>`;
 return h.replace(/(<main id="app"[^>]*>)[\s\S]*?<\/main>/,(m0,open)=>open+SSR_GATE+body+'</main>')}
function supplyRobots(host){return `User-agent: *\nAllow: /\nDisallow: /cart\nDisallow: /order\n\nSitemap: https://${host}/sitemap.xml\n`}
function supplySitemap({view,host}){return sitemap([{loc:'https://'+host+'/',priority:'1.0'},...view.regions.map(r=>({loc:'https://'+host+'/warehouse/'+HUBS[r.id].slug,priority:'0.8'}))])}
function supplyLlms({view,host}){const S=view.site,out=[`# ${S.name}`,'',`> ${S.tagline}${/bitcoin/i.test(S.tagline)?'':' Paid in Bitcoin.'} For laboratory research use only. Not for human consumption.`,'',`- Shop: https://${host}/`,''];
 for(const r of view.regions){out.push(`## ${r.name} warehouse — ${r.ships}, ${r.days}, shipping ${money(r.shipping_cents)} per order`,`https://${host}/warehouse/${HUBS[r.id].slug}`,'');for(const g of supplyGroups(view.items||[],r.id))out.push(`- ${g.name}: `+[...g.specs.values()].map(i=>`${i.spec} × ${i.count} ${money(i.price_cents)}`).join(' / '));out.push('')}
 return out.join('\n')}

module.exports={BRANDS,setHead,setMain,families,storeHome,productBody,llms,sitemap,glowSitemap,isPrivate,noindex,supplyPage,supplyRobots,supplySitemap,supplyLlms,HUBS};
