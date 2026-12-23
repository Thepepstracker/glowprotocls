'use strict';
// Supplier sites front end (6–7 Dec 2026). Wholesale-style: warehouse hubs, product cards (strength picker + quantity
// stepper), a cart page with the ship-to form, Bitcoin checkout through BTCPay. Our own names, colors and vial artwork.
(function(){
const $=s=>document.querySelector(s),app=$('#app');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'$'+((c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const store={get:k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
async function api(path,body){const r=await fetch('/api'+path,{method:body?'POST':'GET',headers:{'X-Store-Request':'1',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'same-origin'});let d={};try{d=await r.json()}catch{}if(!r.ok)throw new Error(d.error||'Something went wrong. Please try again.');return d}
let D=null,q='',filter='all',cart=store.get('sp_cart')||{};
const HUBS={CN:{flag:'🇨🇳',name:'China Hub',where:'Ships worldwide',slug:'china'},USW:{flag:'🇺🇸',name:'USA West Hub',where:'U.S. addresses only',slug:'usa-west'},USE:{flag:'🇺🇸',name:'USA East Hub',where:'U.S. addresses only',slug:'usa-east'},CA:{flag:'🇨🇦',name:'Canada Hub',where:'Canadian addresses only',slug:'canada'}};
const bySlug=s=>Object.keys(HUBS).find(k=>HUBS[k].slug===s);
const COUNTRIES=[['US','United States'],['CA','Canada'],['GB','United Kingdom'],['AU','Australia'],['DE','Germany'],['FR','France'],['NL','Netherlands'],['IE','Ireland'],['NZ','New Zealand'],['MX','Mexico'],['ES','Spain'],['IT','Italy'],['SE','Sweden'],['NO','Norway'],['DK','Denmark'],['CH','Switzerland'],['BE','Belgium'],['AT','Austria'],['PL','Poland'],['PT','Portugal'],['JP','Japan'],['SG','Singapore'],['AE','United Arab Emirates'],['ZA','South Africa'],['BR','Brazil']];

// Product photo (7 Dec 2026, Jonah: "look at our own website, why can't we take that look"): our own Glow vial photo with
// its label replaced by each site's label and the box behind it wiped (supply-assets/vial-<site>.webp, made by a script
// from img/bpc-157-5-mg.jpg). The page prints the peptide and strength on the label, so any product gets its own vial.
function vial(name,spec,small){const n=String(name).replace(/^Bacteriostatic Water$/,'BAC Water');
 return `<div class="vial${small?' sm':''}"><img src="/store-next/supply-assets/vial-${esc(D.site.id)}.webp" alt="" loading="lazy" decoding="async">${small?'':`<span class="vn" style="font-size:${Math.min(6.1,46/Math.max(n.length,1)).toFixed(2)}cqw">${esc(n)}</span><span class="vm">${esc(spec||'')}</span>`}</div>`}
function logo(s){return `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="${s.accent}"/><path d="M17 6l2.6 7.4L27 16l-7.4 2.6L17 26l-2.6-7.4L7 16l7.4-2.6z" fill="${s.accent2}"/></svg>`}
function theme(s){const r=document.documentElement.style;r.setProperty('--accent',s.accent);r.setProperty('--accent2',s.accent2);r.setProperty('--ink',s.ink);document.title=s.name+' · Research peptides by the kit';$('#bname').textContent=s.name;$('#fname').textContent=s.name;$('#logoMark').innerHTML=logo(s)}
const regions=()=>D.regions.length?D.regions:[];
const regionInfo=id=>D.regions.find(r=>r.id===id);
// Visitors & carts for the admin dashboard (11 Dec 2026). A random id for this browser and one for the cart, nothing else.
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return Array.from(a,b=>b.toString(36).padStart(2,'0')).join('').slice(0,20)};
function vid(){let v=store.get('sp_vid');if(!v||!/^[A-Za-z0-9_-]{8,40}$/.test(v)){v=rid();store.set('sp_vid',v)}return v}
function cid(){let v=store.get('sp_cid');if(!v||!/^[A-Za-z0-9_-]{8,40}$/.test(v)){v=rid();store.set('sp_cid',v)}return v}
function track(b){try{fetch('/api/supply/event',{method:'POST',keepalive:true,headers:{'X-Store-Request':'1','Content-Type':'application/json'},body:JSON.stringify({...b,vid:vid()}),credentials:'same-origin'}).catch(()=>{})}catch{}}
let lastView='',cartTimer=0,cartSent=null;
function trackView(page){const k=page+location.pathname;if(k===lastView)return;lastView=k;track({kind:'view',page,ref:document.referrer&&!sessionStorage.getItem('sp_ref')?document.referrer:''});try{sessionStorage.setItem('sp_ref','1')}catch{}}
function trackCart(){clearTimeout(cartTimer);cartTimer=setTimeout(()=>{const items=Object.entries(cart).map(([key,qty])=>({key,qty}));const k=JSON.stringify(items);if(k===cartSent)return;if(cartSent===null&&!items.length){cartSent=k;return}cartSent=k;track({kind:'cart',cid:cid(),items})},1200)}
function save(){store.set('sp_cart',cart);trackCart();const lines=cartLines();$('#cartN').textContent=lines.reduce((n,x)=>n+x.qty,0);$('#cartT').textContent=lines.length?money(lines.reduce((n,x)=>n+x.it.price_cents*x.qty,0)):''}
const cartLines=()=>Object.entries(cart).map(([k,qty])=>({it:D.items.find(i=>i.key===k),qty})).filter(x=>x.it);
let tt;function toast(m){let t=$('#toast');if(!t){t=document.createElement('div');t.id='toast';t.className='toast';document.body.appendChild(t)}t.textContent=m;t.classList.remove('hide');clearTimeout(tt);tt=setTimeout(()=>t.classList.add('hide'),2200)}
function add(key,qty){qty=Math.max(1,Math.min(500,Math.round(qty)||1));const it=D.items.find(i=>i.key===key);if(!it||!it.in_stock)return;const first=cartLines()[0];
 if(first&&first.it.region!==it.region){if(!confirm('Your cart has kits from the '+HUBS[first.it.region].name+'. One order ships from one warehouse. Empty the cart and add this?'))return;cart={}}
 cart[key]=(cart[key]||0)+qty;save();toast(qty+' × '+it.name+' '+it.spec+' added to cart')}

// ---- router ----
function go(path){history.pushState(null,'',path);route();scrollTo(0,0)}
function nav(active){$('#hubnav').innerHTML=`<a href="/" data-nav="/" ${active==='home'?'aria-current="page"':''}>All warehouses</a>`+regions().map(r=>`<a href="/warehouse/${HUBS[r.id].slug}" data-nav="/warehouse/${HUBS[r.id].slug}" ${active===r.id?'aria-current="page"':''}>${HUBS[r.id].flag} ${HUBS[r.id].name}</a>`).join('')}
function route(){const p=location.pathname;const m=p.match(/^\/warehouse\/([a-z-]+)\/?$/);
 trackView(p.startsWith('/order')?'order':p==='/cart'||p==='/cart/'?'cart':/^\/kit\//.test(p)?'kit':m&&bySlug(m[1])?'warehouse':q?'search':'home');
 if(p.startsWith('/order'))return orderRoute();if(p==='/cart'||p==='/cart/')return cartPage();const k=p.match(/^\/kit\/([a-z0-9+.-]{3,120})\/?$/);if(k)return kitPage(k[1]);if(m&&bySlug(m[1]))return hub(bySlug(m[1]));if(q)return results();return home()}
document.addEventListener('click',e=>{const a=e.target.closest('[data-nav]');if(a&&!e.metaKey&&!e.ctrlKey){e.preventDefault();go(a.dataset.nav)}});
addEventListener('popstate',route);
$('#hq').addEventListener('input',e=>{q=e.target.value.trim().toLowerCase();if(location.pathname.startsWith('/warehouse/'))route();else{history.replaceState(null,'','/');route()}});

// ---- pages ----
function closedNote(){return D.open?'':'<div class="closed">Checkout opens very soon. Browse the catalog and fill your cart; it is saved on this device.</div>'}
function home(){nav('home');const s=D.site;
 app.innerHTML=`<section class="banner"><h1>${esc(s.name)}</h1><p>${esc(s.tagline)}</p><div class="tags"><span>₿ Pay in Bitcoin</span><span>Sold by the kit</span><span>${D.items.filter(i=>i.in_stock).length} kits in stock</span></div><svg class="deco" viewBox="0 0 34 34">${logo(s).replace(/^<svg[^>]*>|<\/svg>$/g,'')}</svg></section>${closedNote()}
 <h2 class="sec">Choose your warehouse</h2><div class="hubgrid">${regions().map(r=>{const n=D.items.filter(i=>i.region===r.id&&i.in_stock).length;return `<a class="hub" href="/warehouse/${HUBS[r.id].slug}" data-nav="/warehouse/${HUBS[r.id].slug}"><span class="flag">${HUBS[r.id].flag}</span><b>${HUBS[r.id].name}</b><small>${esc(HUBS[r.id].where)} · ${esc(r.days)}</small><small>${n} kits in stock · shipping ${money(r.shipping_cents)} per order</small><span class="go">Shop the ${HUBS[r.id].name} →</span></a>`}).join('')||'<p class="note">Warehouses open soon.</p>'}</div>
 ${regions()[0]?`<h2 class="sec">Popular in the ${HUBS[regions()[0].id].name} <a href="/warehouse/${HUBS[regions()[0].id].slug}" data-nav="/warehouse/${HUBS[regions()[0].id].slug}">See all</a></h2>${cards(groupsOf(D.items.filter(i=>i.region===regions()[0].id)).slice(0,8))}`:''}`;wireCards()}
// One kit, one address (22 Dec 2026): /kit/<key> is the page search engines and AI assistants are sent to, so it has to
// work in the app too. Same facts as the server writes into the page.
function kitPage(key){const it=D.items.find(i=>i.key===key);if(!it){go('/');return}nav(it.region);const r=regionInfo(it.region)||{days:'',ships:'',shipping_cents:0},H=HUBS[it.region],same=D.items.filter(i=>i.name===it.name&&i.region===it.region);
 document.title=it.name+' '+it.spec+' · '+D.site.name;
 app.innerHTML=`<p class="crumbs"><a href="/" data-nav="/">Home</a> › <a href="/warehouse/${H.slug}" data-nav="/warehouse/${H.slug}">${H.name}</a> › ${esc(it.name)} ${esc(it.spec)}</p>
 <div class="kitpage"><div class="kitimg">${vial(it.name,it.spec)}</div><div class="box">
  <h1 style="margin:0 0 6px">${esc(it.name)} ${esc(it.spec)}</h1><p class="note" style="margin:0 0 10px">${H.flag} ${esc(r.name||H.name)} · ${esc(r.ships)} · ${esc(r.days)} after it ships</p>
  <div class="price" style="font-size:26px;font-weight:800">${money(it.price_cents)} <small style="font-weight:600;color:var(--muted)">/ ${D.site.b2b?'case':'kit'} of ${it.count}</small></div>
  ${same.length>1?`<label for="kspec">Strength</label><select id="kspec">${same.map(x=>`<option value="${esc(x.key)}" ${x===it?'selected':''} ${x.in_stock?'':'disabled'}>${esc(x.spec)} × ${x.count} vials · ${money(x.price_cents)}${x.in_stock?'':' · sold out'}</option>`).join('')}</select>`:''}
  <div class="act" style="margin-top:12px"><div class="stepper"><button type="button" data-step="-1" aria-label="One less">−</button><input type="number" min="1" max="500" value="1" data-qty aria-label="Kits"><button type="button" data-step="1" aria-label="One more">+</button></div><button class="acc" data-add ${it.in_stock?'':'disabled'}>${it.in_stock?'Add to cart':'Sold out'}</button></div>
  ${closedNote()}
  <table class="list" style="margin-top:16px"><tbody><tr><th>Strength per vial</th><td>${esc(it.spec)}</td></tr><tr><th>Vials per ${D.site.b2b?'case':'kit'}</th><td>${it.count}</td></tr><tr><th>Ships from</th><td>${esc(r.name||H.name)}</td></tr><tr><th>Shipping</th><td>${money(r.shipping_cents)} per order</td></tr><tr><th>Payment</th><td>₿ Bitcoin</td></tr></tbody></table>
  <p class="note" style="margin-top:12px">For laboratory research use only. Not for human or animal use. You must be 21 or older to order.</p>
 </div></div>`;
 const sel=$('#kspec'),qty=app.querySelector('[data-qty]');
 if(sel)sel.onchange=()=>go('/kit/'+sel.value);
 app.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{qty.value=Math.max(1,Math.min(500,(Number(qty.value)||1)+Number(b.dataset.step)))});
 const a=app.querySelector('[data-add]');if(a&&it.in_stock)a.onclick=()=>add(it.key,Number(qty.value))}
function groupsOf(list){const g=new Map();for(const i of list){const a=g.get(i.name)||[];a.push(i);g.set(i.name,a)}return [...g].map(([name,opts])=>({name,opts}))}
function hub(region){nav(region);const r=regionInfo(region)||{days:'',shipping_cents:0,ships:''};let list=D.items.filter(i=>i.region===region&&(!q||(i.name+' '+i.spec).toLowerCase().includes(q)));
 if(filter==='stock')list=list.filter(i=>i.in_stock);if(filter==='promo')list=list.filter(i=>i.promo);
 app.innerHTML=`<p class="crumbs"><a href="/" data-nav="/">Home</a> › ${HUBS[region].name}</p><div class="hubhead"><div><h1>${HUBS[region].flag} ${HUBS[region].name}</h1><p>${esc(HUBS[region].where)} · ${esc(r.days)} after it ships · shipping ${money(r.shipping_cents)} per order</p></div><div class="filters">${[['all','All'],['stock','In stock'],['promo','Promo specs']].map(([k,l])=>`<button data-filter="${k}" aria-pressed="${filter===k}">${l}</button>`).join('')}</div></div>${closedNote()}
 ${list.length?(D.site.b2b?table(list):cards(groupsOf(list))):'<p style="margin:30px 0 60px">Nothing matches here. Try another warehouse or search.</p>'}`;
 app.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;hub(region)});wireCards()}
function results(){nav('');const list=D.items.filter(i=>(i.name+' '+i.spec).toLowerCase().includes(q));
 app.innerHTML=`<p class="crumbs"><a href="/" data-nav="/">Home</a> › Search</p><div class="hubhead"><div><h1>“${esc(q)}”</h1><p>${list.length} kits across all warehouses</p></div></div>${regions().map(r=>{const l=list.filter(i=>i.region===r.id);return l.length?`<h2 class="sec">${HUBS[r.id].flag} ${HUBS[r.id].name}</h2>${D.site.b2b?table(l):cards(groupsOf(l))}`:''}).join('')||'<p style="margin:30px 0 60px">Nothing matches. Try another name.</p>'}`;wireCards()}
function cards(groups){return `<div class="grid">${groups.map(g=>{const first=g.opts.find(i=>i.in_stock)||g.opts[0],any=g.opts.some(i=>i.in_stock),promo=g.opts.some(i=>i.promo);
 return `<article class="card" data-card="${esc(g.name)}"><div class="img">${vial(g.name,first.spec)}<span class="badge ${any?'':'out'}">${any?'In stock':'Sold out'}</span>${promo?'<span class="ribbon">PROMO SPECS</span>':''}</div>
 <div class="info"><h3><a href="/kit/${esc(first.key)}" data-nav="/kit/${esc(first.key)}">${esc(g.name)}</a></h3><div class="price" data-price>${money(first.price_cents)} <small>/ kit of ${first.count}</small></div>
 <select data-spec aria-label="Strength">${g.opts.map(i=>`<option value="${esc(i.key)}" ${i===first?'selected':''} ${i.in_stock?'':'disabled'}>${esc(i.spec)} × ${i.count} vials · ${money(i.price_cents)}${i.promo?' · Promo':''}${i.in_stock?'':' · sold out'}</option>`).join('')}</select>
 <div class="act"><div class="stepper"><button type="button" data-step="-1" aria-label="One less">−</button><input type="number" min="1" max="500" value="1" data-qty aria-label="Kits"><button type="button" data-step="1" aria-label="One more">+</button></div><button class="acc" data-add ${any?'':'disabled'}>Add to cart</button></div></div></article>`}).join('')}</div>`}
function table(list){return `<table class="list"><thead><tr><th>Peptide</th><th>Strength</th><th class="n">Per kit</th><th>Kits</th><th></th></tr></thead><tbody>${list.map(i=>`<tr data-row="${esc(i.key)}"><td><b><a href="/kit/${esc(i.key)}" data-nav="/kit/${esc(i.key)}">${esc(i.name)}</a></b>${i.promo?' <span class="ribbon" style="position:static">PROMO</span>':''}</td><td>${esc(i.spec)} × ${i.count}</td><td class="n">${money(i.price_cents)}</td><td>${i.in_stock?`<div class="stepper"><button type="button" data-step="-1" aria-label="Less">−</button><input type="number" min="1" max="500" value="10" data-qty aria-label="Kits"><button type="button" data-step="1" aria-label="More">+</button></div>`:'<span class="badge out" style="position:static">Sold out</span>'}</td><td>${i.in_stock?'<button class="acc" data-add>Add</button>':''}</td></tr>`).join('')}</tbody></table>`}
function wireCards(){app.querySelectorAll('[data-card],[data-row]').forEach(c=>{const sel=c.querySelector('[data-spec]'),qty=c.querySelector('[data-qty]'),pr=c.querySelector('[data-price]');
 if(sel)sel.onchange=()=>{const it=D.items.find(i=>i.key===sel.value);if(it&&pr)pr.innerHTML=money(it.price_cents)+' <small>/ kit of '+it.count+'</small>';const vm=c.querySelector('.vm');if(vm&&it)vm.textContent=it.spec};
 c.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{qty.value=Math.max(1,Math.min(500,(Number(qty.value)||1)+Number(b.dataset.step)))});
 const a=c.querySelector('[data-add]');if(a)a.onclick=()=>add(sel?sel.value:c.dataset.row,Number(qty&&qty.value))})}

function cartPage(){nav('');const lines=cartLines(),R=lines[0]&&regionInfo(lines[0].it.region);const sub=lines.reduce((n,x)=>n+x.it.price_cents*x.qty,0),ship=R?R.shipping_cents:0;
 if(!lines.length){app.innerHTML=`<p class="crumbs"><a href="/" data-nav="/">Home</a> › Cart</p><div class="box" style="margin:14px 0 60px"><h2>Your cart is empty</h2><p class="note">Pick a warehouse and add kits.</p><button data-nav="/">Shop now</button></div>`;return}
 const countries=R&&(R.id==='USW'||R.id==='USE')?[['US','United States']]:R&&R.id==='CA'?[['CA','Canada']]:COUNTRIES,f=store.get('sp_form')||{};
 app.innerHTML=`<p class="crumbs"><a href="/" data-nav="/">Home</a> › Cart</p><div class="cartpage"><div class="box"><h2>Cart · ${HUBS[lines[0].it.region].flag} ${HUBS[lines[0].it.region].name}</h2><p class="note">${esc(R?R.ships:'')} · ${esc(R?R.days:'')} after it ships</p>
  ${lines.map(x=>`<div class="cl">${vial(x.it.name,x.it.spec,true)}<div><b>${esc(x.it.name)}</b> ${esc(x.it.spec)} × ${x.it.count} vials<br><span class="note">${money(x.it.price_cents)} per kit${x.it.in_stock?'':' · <b style="color:#9b2c2c">sold out</b>'}</span><br><button class="x" data-rm="${esc(x.it.key)}">Remove</button></div><div style="text-align:right"><div class="stepper"><button type="button" data-inc="${esc(x.it.key)}" data-d="-1" aria-label="Less">−</button><input value="${x.qty}" readonly aria-label="Kits"><button type="button" data-inc="${esc(x.it.key)}" data-d="1" aria-label="More">+</button></div><b>${money(x.it.price_cents*x.qty)}</b></div></div>`).join('')}
  <div class="tot"><span>Kits</span><b>${money(sub)}</b></div><div class="tot"><span>Shipping</span><b>${money(ship)}</b></div><div class="tot big"><span>Total</span><span>${money(sub+ship)}</span></div><button class="ghost" data-nav="/warehouse/${HUBS[lines[0].it.region].slug}">Keep shopping</button></div>
  <div class="box">${D.open?`<h2>Ship to</h2><form id="co" novalidate><label for="n">Full name</label><input id="n" name="name" autocomplete="name" required value="${esc(f.name||'')}">${D.site.b2b?`<label for="co_c">Company</label><input id="co_c" name="company" autocomplete="organization" value="${esc(f.company||'')}">`:''}
  <label for="em">Email (receipt and tracking)</label><input id="em" name="email" type="email" autocomplete="email" required value="${esc(f.email||'')}"><label for="ph">Phone (for the carrier)</label><input id="ph" name="phone" type="tel" autocomplete="tel" value="${esc(f.phone||'')}">
  <label for="l1">Address</label><input id="l1" name="line1" autocomplete="address-line1" required value="${esc(f.line1||'')}"><input name="line2" autocomplete="address-line2" placeholder="Apt, suite (optional)" style="margin-top:6px" value="${esc(f.line2||'')}">
  <div class="two"><div><label for="ci">City</label><input id="ci" name="city" autocomplete="address-level2" required value="${esc(f.city||'')}"></div><div><label for="st">State / province</label><input id="st" name="state" autocomplete="address-level1" value="${esc(f.state||'')}"></div></div>
  <div class="two"><div><label for="zp">ZIP / postal code</label><input id="zp" name="zip" autocomplete="postal-code" required value="${esc(f.zip||'')}"></div><div><label for="cn">Country</label><select id="cn" name="country" autocomplete="country">${countries.map(([c,n])=>`<option value="${c}" ${f.country===c?'selected':''}>${esc(n)}</option>`).join('')}</select></div></div>
  <label class="check"><input type="checkbox" name="adult"><span>I am 21 or older.</span></label><label class="check"><input type="checkbox" name="research"><span>These products are for research use only, not for human or animal use.</span></label>
  <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true"><p class="err" role="alert"></p><button class="acc" style="width:100%">₿ Pay ${money(sub+ship)} in Bitcoin</button><p class="note">You go to our Bitcoin checkout (BTCPay). Your order is confirmed by email the moment the payment arrives.</p></form>`:'<h2>Checkout</h2><div class="closed">Checkout opens very soon. Your cart is saved on this device.</div>'}</div></div>`;
 app.querySelectorAll('[data-inc]').forEach(b=>b.onclick=()=>{const k=b.dataset.inc;cart[k]=Math.max(0,(cart[k]||0)+Number(b.dataset.d));if(!cart[k])delete cart[k];save();cartPage()});
 app.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{delete cart[b.dataset.rm];save();cartPage()});
 const form=$('#co');if(form)form.onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(form));const b=form.querySelector('button.acc'),err=form.querySelector('.err');err.textContent='';b.disabled=true;store.set('sp_form',{...fd,adult:undefined,research:undefined,website:undefined});
  try{const r=await api('/supply/order',{name:fd.name,email:fd.email,phone:fd.phone,company:fd.company||'',address:{line1:fd.line1,line2:fd.line2,city:fd.city,state:fd.state,zip:fd.zip,country:fd.country},region:R.id,items:lines.map(x=>({key:x.it.key,qty:x.qty})),adult:!!form.adult.checked,research:!!form.research.checked,website:fd.website||'',cid:cid()});
   store.set('sp_last',{id:r.id,token:r.token});store.set('sp_cid',null);cartSent='[]';cart={};save();location.href=r.checkout||('/order#'+r.id+'.'+r.token)}catch(x){err.textContent=x.message;b.disabled=false}}}

function orderRoute(){const m=location.hash.match(/^#([A-Z0-9]{3}-[A-F0-9]{10})\.([A-Za-z0-9_-]{20,40})$/);if(m)return orderPage(m[1],m[2]);const l=store.get('sp_last');if(l)return orderPage(l.id,l.token);home()}
async function orderPage(id,token){nav('');app.innerHTML='<div class="status box"><p>Checking your order…</p></div>';let o;try{o=await api('/supply/status',{id,token})}catch(x){app.innerHTML=`<div class="status box"><h2>Order not found</h2><p>${esc(x.message)}</p><button data-nav="/">Back to the shop</button></div>`;return}
 const S={awaiting_payment:['Waiting for your Bitcoin payment',1],confirming:['Payment seen, waiting for the network to confirm it',2],paid:['Paid. Your order goes to the warehouse next.',3],placed:['With the warehouse, getting packed',3],shipped:['Shipped',4],expired:['The payment window ran out',0],invalid:['The payment did not go through',0],canceled:['Canceled',0]}[o.status]||[o.status,0];
 app.innerHTML=`<div class="status box"><p class="note" style="margin:0">Order ${esc(o.id)}</p><h2>${esc(S[0])}</h2><div class="steps">${[1,2,3,4].map(n=>`<i class="${S[1]>=n?'on':''}"></i>`).join('')}</div>
 ${o.lines.map(l=>`<div class="tot"><span>${l.qty} × ${esc(l.name)} ${esc(l.spec)}</span><span>${money(l.unit_cents*l.qty)}</span></div>`).join('')}<div class="tot"><span>Shipping (from ${esc(o.region)})</span><span>${money(o.shipping_cents)}</span></div><div class="tot big"><span>Total</span><span>${money(o.total_cents)}</span></div>
 ${(o.packages&&o.packages.length?o.packages:o.tracking?[o.tracking]:[]).map((t,i,a)=>`<p>${a.length>1?'Package '+(i+1):'Tracking'}: <b>${esc(t.number)}</b> ${t.url?`<a href="${esc(t.url)}" rel="noopener" style="color:var(--accent)">Track it</a>`:''}</p>`).join('')}${o.checkout?`<p><a href="${esc(o.checkout)}"><button class="acc">₿ Finish paying</button></a></p>`:''}${['expired','invalid','canceled'].includes(o.status)?`<p class="note">This order wasn’t paid, so it won’t ship. You can put the same kits back in your cart and try again.</p><p><button class="acc" id="putback">Put these kits back in my cart</button></p>`:'<p class="note">This page updates by itself, and we email you at each step.</p>'}<button class="ghost" data-nav="/">Back to the shop</button></div>`;
 const pb=document.getElementById('putback');if(pb)pb.onclick=()=>{const keep=o.lines.filter(l=>l.key&&D.items.some(i=>i.key===l.key&&i.in_stock));if(!keep.length){toast('These kits are not available right now.');return}cart={};for(const l of keep)cart[l.key]=Math.min(500,(cart[l.key]||0)+l.qty);save();toast(keep.length<o.lines.length?'Some kits are sold out now; the rest are back in your cart.':'Your kits are back in your cart.');go('/cart')};
 if(['awaiting_payment','confirming','paid','placed'].includes(o.status))setTimeout(()=>{if(location.pathname.startsWith('/order'))orderPage(id,token)},20000)}

async function start(){try{D=await api('/supply/site')}catch(x){app.innerHTML='<p style="padding:60px 0">This shop could not load. Please refresh.</p>';return}theme(D.site);
 const r0=regions()[0];$('#tlShip').textContent=r0?'Shipping from '+money(Math.min(...regions().map(r=>r.shipping_cents)))+' per order':'';save();route()}
start();
})();
