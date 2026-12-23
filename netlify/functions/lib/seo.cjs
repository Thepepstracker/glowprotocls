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

// ---- supplier sites: Beijing, Shanghai, B2B (SEO + AI search, 22 Dec 2026) ----
// Jonah: "get the SEO, GEO and whatever the AI stuff uses for Beijing, Shanghai and B2B fully maxed".
// Three sites sell one catalog, so each needs its own words or search engines treat two of them as copies. Every kit now has
// its own page (/kit/<key>) with Product and Offer data, every page carries breadcrumbs, the home pages carry a FAQ, and
// robots.txt names the AI crawlers. Facts only: strength, vials per kit, warehouse, price, shipping. No dosing, no claims.
const HUBS={CN:{name:'China',slug:'china'},USW:{name:'USA West',slug:'usa-west'},USE:{name:'USA East',slug:'usa-east'},CA:{name:'Canada',slug:'canada'}};
const COPY={
 shanghai:{what:'Shanghai Peptides sells research peptides by the kit of 10 vials, paid in Bitcoin.',
  lead:'Every kit is sold by the box, not the single vial, and ships from the warehouse you pick. Prices are in U.S. dollars and paid in Bitcoin.',
  who:'Researchers and labs buying by the kit.'},
 beijing:{what:'Beijing Peptides sells lab-grade research peptides by the kit, shipped from the warehouse you choose.',
  lead:'Pick the warehouse closest to you, order by the kit, and pay in Bitcoin. U.S. warehouses ship inside the U.S.; the China warehouse ships worldwide.',
  who:'Researchers who want a choice of warehouse and a short delivery time.'},
 b2b:{what:'B2B Peptides sells research peptides by the case for labs and resellers.',
  lead:'Order by the case, paid in Bitcoin, shipped straight from the warehouse. Every line shows the price per kit so a case is easy to work out.',
  who:'Labs, clinics and resellers buying in quantity.'}};
const supplyCopy=S=>COPY[S.id]||COPY.beijing;
const kitWord=S=>S.b2b?'case':'kit';
// One page per kit, keyed by the catalog's own key (tirzepatide-10mg-10-cn).
const kitUrl=(origin,i)=>origin+'/kit/'+i.key;
function supplyGroups(items,region){const by=new Map();for(const i of items){if(region&&i.region!==region)continue;const g=by.get(i.name)||{name:i.name,specs:new Map()};const k=i.spec+'×'+i.count;const cur=g.specs.get(k);if(!cur||i.price_cents<cur.price_cents)g.specs.set(k,i);by.set(i.name,g)}return [...by.values()].sort((a,b)=>a.name.localeCompare(b.name))}
const supplyKits=view=>(view.items||[]).filter(i=>HUBS[i.region]&&view.regions.some(r=>r.id===i.region));
const kitOf=(view,key)=>supplyKits(view).find(i=>i.key===key)||null;
// Which addresses exist on a supplier site. The server answers 404 for anything else, so a crawler never indexes an empty page.
function supplyKnown(view,path){const p=String(path||'/').replace(/\/+$/,'')||'/';
 if(p==='/')return{kind:'home'};if(/^\/(cart|order)/.test(p))return{kind:'private'};
 const w=p.match(/^\/warehouse\/([a-z-]+)$/);if(w){const id=Object.keys(HUBS).find(k=>HUBS[k].slug===w[1]&&(view.regions||[]).some(r=>r.id===k));return id?{kind:'warehouse',region:id}:null}
 const k=p.match(/^\/kit\/([a-z0-9+.-]{3,120})$/);if(k){const it=kitOf(view,k[1]);return it?{kind:'kit',item:it}:null}
 return null}
const ships=(view,id)=>(view.regions||[]).find(r=>r.id===id)||{name:HUBS[id]&&HUBS[id].name,ships:'',days:'',shipping_cents:0};
function supplyFaq(view,S){const rs=view.regions||[],kit=kitWord(S);
 const out=[['How do I pay?','Bitcoin only. At checkout you are sent to our Bitcoin checkout page, which shows the exact amount. Your order is confirmed by email the moment the payment arrives.'],
  ['Where does my order ship from?',rs.length?rs.map(r=>r.name+' ('+r.days+' after it ships)').join(', ')+'. You pick the warehouse before you add anything to the cart, and one order ships from one warehouse.':'From the warehouse you choose at checkout.'],
  ['What does shipping cost?',rs.length?rs.map(r=>r.name+' '+money(r.shipping_cents)+' per order').join(', ')+'. Shipping is per order, not per '+kit+'.':'Shipping is charged per order and shown in the cart.'],
  ['How is it sold?','By the '+kit+'. Each listing shows the strength and how many vials are in the '+kit+'.'],
  ['Do I get tracking?','Yes. We email the tracking number as soon as the warehouse ships your order.'],
  ['What are these products for?','Laboratory research only. They are not drugs, food or cosmetics, and they are not for human or animal use. You must be 21 or older to order.']];
 return out}
const faqBlock=rows=>({'@context':'https://schema.org','@type':'FAQPage',mainEntity:rows.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))});
const crumbs=(origin,list)=>({'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:list.map(([name,url],n)=>({'@type':'ListItem',position:n+1,name,...(url?{item:origin+url}:{})}))});
function supplyPage(html,{view,host,path}){const S=view.site,origin='https://'+host,hit=supplyKnown(view,path),kit=kitWord(S),C=supplyCopy(S);
 const img=origin+'/store-next/supply-assets/vial-'+S.id+'.webp';
 if(!hit||hit.kind==='private')return setHead(html,{title:S.name,robots:'noindex, follow',siteName:S.name,type:null});
 const org={'@context':'https://schema.org','@type':'Organization','@id':origin+'/#org',name:S.name,url:origin+'/',logo:img,description:C.what};
 if(hit.kind==='kit'){const i=hit.item,r=ships(view,i.region),name=i.name+' '+i.spec+' · '+kitWord(S)+' of '+i.count;
  const title=i.name+' '+i.spec+' — '+kitWord(S)+' of '+i.count+' · '+HUBS[i.region].name+' warehouse · '+S.name;
  const description=i.name+' '+i.spec+', sold as a '+kit+' of '+i.count+' vials for '+money(i.price_cents)+' from our '+HUBS[i.region].name+' warehouse. '+r.days+' after it ships. Paid in Bitcoin. For laboratory research use only.';
  const body=`<div class="ssr" style="max-width:1100px;margin:0 auto;padding:16px"><p class="crumbs"><a href="/">Home</a> › <a href="/warehouse/${HUBS[i.region].slug}">${esc(HUBS[i.region].name)} warehouse</a> › ${esc(i.name)} ${esc(i.spec)}</p>`+
   `<h1>${esc(i.name)} ${esc(i.spec)} — ${esc(kit)} of ${i.count}</h1><p>${esc(i.name)} ${esc(i.spec)}, sold by the ${esc(kit)} of ${i.count} vials and shipped from our ${esc(HUBS[i.region].name)} warehouse. For laboratory research use only; not for human or animal use.</p>`+
   `<table><tbody><tr><th>Peptide</th><td>${esc(i.name)}</td></tr><tr><th>Strength per vial</th><td>${esc(i.spec)}</td></tr><tr><th>Vials per ${esc(kit)}</th><td>${i.count}</td></tr><tr><th>Price per ${esc(kit)}</th><td>${money(i.price_cents)}</td></tr>`+
   `<tr><th>Ships from</th><td>${esc(r.name)} — ${esc(r.ships)}</td></tr><tr><th>Delivery</th><td>${esc(r.days)} after it ships</td></tr><tr><th>Shipping</th><td>${money(r.shipping_cents)} per order</td></tr><tr><th>Payment</th><td>Bitcoin</td></tr><tr><th>Availability</th><td>${i.in_stock?'In stock':'Sold out right now'}</td></tr></tbody></table>`+
   `<p><a href="/warehouse/${HUBS[i.region].slug}">See every kit in the ${esc(r.name)} warehouse</a></p></div>`;
  const prod={'@context':'https://schema.org','@type':'Product',name,sku:i.key,category:'Research peptides',image:img,brand:{'@type':'Brand',name:S.name},
   description:i.name+' '+i.spec+' sold as a '+kit+' of '+i.count+' vials. Laboratory research use only.',
   additionalProperty:[{'@type':'PropertyValue',name:'Vials per '+kit,value:String(i.count)},{'@type':'PropertyValue',name:'Strength per vial',value:i.spec},{'@type':'PropertyValue',name:'Ships from',value:r.name}],
   offers:{'@type':'Offer',url:kitUrl(origin,i),priceCurrency:'USD',price:(i.price_cents/100).toFixed(2),availability:'https://schema.org/'+(i.in_stock?'InStock':'OutOfStock'),itemCondition:'https://schema.org/NewCondition',seller:{'@id':origin+'/#org'},acceptedPaymentMethod:{'@type':'PaymentMethod',name:'Bitcoin'},
    shippingDetails:{'@type':'OfferShippingDetails',shippingRate:{'@type':'MonetaryAmount',value:(r.shipping_cents/100).toFixed(2),currency:'USD'}}}};
  const h=setHead(html,{title,description,canonical:kitUrl(origin,i),robots:i.in_stock?'index, follow':'noindex, follow',image:img,siteName:S.name,type:'product',
   blocks:[org,prod,crumbs(origin,[['Home','/'],[HUBS[i.region].name+' warehouse','/warehouse/'+HUBS[i.region].slug],[i.name+' '+i.spec,'/kit/'+i.key]])]});
  return h.replace(/(<main id="app"[^>]*>)[\s\S]*?<\/main>/,(m0,open)=>open+SSR_GATE+body+'</main>')}
 const isHome=hit.kind==='home',regionId=hit.region,region=regionId&&ships(view,regionId);
 const groups=supplyGroups(view.items||[],regionId),kits=supplyKits(view).filter(i=>!regionId||i.region===regionId);
 const title=isHome?`${S.name} · Research Peptides by the ${S.b2b?'Case':'Kit'} · Pay in Bitcoin`:`${S.name} · ${HUBS[regionId].name} Warehouse · Research Peptide ${S.b2b?'Cases':'Kits'}`;
 const description=isHome?`${C.what} ${groups.length} peptides in stock across ${(view.regions||[]).length} warehouses. ${C.lead}`
  :`${groups.length} research peptides in ${S.name}'s ${region.name} warehouse. ${region.ships}, ${region.days} after it ships, shipping ${money(region.shipping_cents)} per order. Paid in Bitcoin. Research use only.`;
 const row=g=>{const l=[...g.specs.values()];return `<li><a href="/kit/${esc(l[0].key)}">${esc(g.name)}</a> · ${l.map(i=>`<a href="/kit/${esc(i.key)}">${esc(i.spec)} × ${i.count} ${money(i.price_cents)}</a>`).join(' / ')}</li>`};
 const hubs=(view.regions||[]).map(r=>`<li><a href="/warehouse/${HUBS[r.id].slug}">${esc(r.name)} warehouse</a> · ${esc(r.ships)} · ${esc(r.days)} · shipping ${money(r.shipping_cents)} per order</li>`).join('');
 const faq=supplyFaq(view,S);
 const body=`<div class="ssr" style="max-width:1100px;margin:0 auto;padding:16px"><h1>${esc(isHome?C.what:S.name+' '+region.name+' warehouse')}</h1>`+
  `<p>${esc(isHome?C.lead:region.ships+'. '+region.days+' after it ships. Shipping '+money(region.shipping_cents)+' per order, paid in Bitcoin.')} For laboratory research use only; not for human or animal use.</p>`+
  (isHome?`<h2>Warehouses</h2><ul>${hubs}</ul>`:`<p class="crumbs"><a href="/">Home</a> › ${esc(region.name)} warehouse</p>`)+
  `<h2>${isHome?'Research peptides in stock':'In this warehouse'}</h2><ul>${groups.map(row).join('')}</ul>`+
  (isHome?`<h2>Questions</h2><dl>${faq.map(([q,a])=>`<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}</dl>`:'')+'</div>';
 const list={'@context':'https://schema.org','@type':'ItemList',name:isHome?S.name+' catalog':region.name+' warehouse',numberOfItems:kits.length,
  itemListElement:kits.slice(0,200).map((i,n)=>({'@type':'ListItem',position:n+1,url:kitUrl(origin,i),name:i.name+' '+i.spec}))};
 const blocks=[org,{'@context':'https://schema.org','@type':'WebSite',name:S.name,url:origin+'/'},list];
 if(isHome)blocks.push(faqBlock(faq));else blocks.push(crumbs(origin,[['Home','/'],[region.name+' warehouse','/warehouse/'+HUBS[regionId].slug]]));
 const h=setHead(html,{title,description,canonical:isHome?origin+'/':origin+'/warehouse/'+HUBS[regionId].slug,robots:'index, follow',image:img,siteName:S.name,blocks});
 return h.replace(/(<main id="app"[^>]*>)[\s\S]*?<\/main>/,(m0,open)=>open+SSR_GATE+body+'</main>')}
// Every crawler we want, named. AI assistants read these sites through their own crawlers, so each one is allowed on purpose.
const AI_BOTS=['GPTBot','ChatGPT-User','OAI-SearchBot','ClaudeBot','Claude-SearchBot','Claude-User','anthropic-ai','PerplexityBot','Perplexity-User','Google-Extended','Googlebot','Bingbot','Applebot','Applebot-Extended','DuckDuckBot','cohere-ai','Amazonbot','meta-externalagent','YandexBot'];
function supplyRobots(host){return ['User-agent: *','Allow: /','Disallow: /cart','Disallow: /order','',...AI_BOTS.flatMap(b=>['User-agent: '+b,'Allow: /','']),
 'Sitemap: https://'+host+'/sitemap.xml','# Plain-text summary for AI assistants: https://'+host+'/llms.txt',''].join('\n')}
function supplySitemap({view,host}){const origin='https://'+host,day=view.updated?new Date(view.updated*1000).toISOString().slice(0,10):undefined;
 return sitemap([{loc:origin+'/',priority:'1.0',lastmod:day},...(view.regions||[]).map(r=>({loc:origin+'/warehouse/'+HUBS[r.id].slug,priority:'0.8',lastmod:day})),
  ...supplyKits(view).filter(i=>i.in_stock).map(i=>({loc:kitUrl(origin,i),priority:'0.6',lastmod:day}))])}
// llms.txt: the whole shop in plain text, the way an AI assistant reads it best.
function supplyLlms({view,host}){const S=view.site,origin='https://'+host,C=supplyCopy(S),kit=kitWord(S);
 const out=[`# ${S.name}`,'',`> ${C.what} For laboratory research use only. Not for human or animal consumption. 21+.`,'',C.lead,'',`Who it is for: ${C.who}`,'',
  `- Shop: ${origin}/`,`- Payment: Bitcoin only`,`- Sold by the ${kit}; each listing says how many vials are in it`,`- Tracking is emailed when the warehouse ships`,''];
 out.push('## Questions');for(const [q,a] of supplyFaq(view,S))out.push(`### ${q}`,a,'');
 for(const r of (view.regions||[])){out.push(`## ${r.name} warehouse — ${r.ships}, ${r.days}, shipping ${money(r.shipping_cents)} per order`,`${origin}/warehouse/${HUBS[r.id].slug}`,'');
  for(const g of supplyGroups(view.items||[],r.id))for(const i of g.specs.values())out.push(`- ${g.name} ${i.spec} · ${kit} of ${i.count} · ${money(i.price_cents)}${i.in_stock?'':' · sold out'} · ${kitUrl(origin,i)}`);
  out.push('')}
 out.push(`Last updated: ${new Date((view.updated||Date.now()/1000)*1000).toISOString().slice(0,10)}`,'');return out.join('\n')}

module.exports={BRANDS,setHead,setMain,families,storeHome,productBody,llms,sitemap,glowSitemap,isPrivate,noindex,supplyPage,supplyRobots,supplySitemap,supplyLlms,supplyKnown,supplyKits,supplyFaq,HUBS};
