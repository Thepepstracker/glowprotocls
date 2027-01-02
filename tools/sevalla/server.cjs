'use strict';
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const TYPES={'.webmanifest':'application/manifest+json','.mp3':'audio/mpeg','.mp4':'video/mp4','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.ico':'image/x-icon','.txt':'text/plain; charset=utf-8','.xml':'application/xml','.pdf':'application/pdf','.woff2':'font/woff2'};
const security={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cache-Control':'no-store'};
async function body(req,limit){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)throw Object.assign(new Error('Request too large'),{status:413});chunks.push(chunk)}return Buffer.concat(chunks).toString('utf8')}
function publicFile(p){
 if(p==='/'||p==='/store-next'||p==='/store-next/'||/^\/store-next\/(?:profile\/[a-z0-9-]+|p\/[a-z0-9-]{1,80}|registry\/[a-z0-9]{10}|unbox\/[A-Za-z0-9._-]{10,40}|[a-z0-9-]+)\/?$/.test(p)&&!/^\/store-next\/merch\/?$/.test(p))return 'store-next/index.html';
 if(/^\/store-next\/merch\/?$/.test(p))return 'store-next/merch.html';
 const rel=p.replace(/^\//,'');
 if(rel.split('/').some(x=>!x||x.startsWith('.')||x==='..'))return null;
 if(!TYPES[path.extname(rel)])return null;
 if(!rel.includes('/')||/^(img|product-images|store-next)\//.test(rel))return rel;
 return null;
}
// Zader Health (zaderhealth.com) is a second brand on this same store (Jonah, 8 Nov 2026: everything Glow has, Zader gets).
// Same rules the old Netlify site used (netlify.toml): www goes to the bare domain, Zader's own policy pages, Glow-only
// pages bounce home, and every other page is the Zader storefront app. Scripts, styles and pictures are served as usual.
const ZADER_HOSTS=new Set(['zaderhealth.com','www.zaderhealth.com']);
const ZADER_PAGES={'/terms':'zader-terms','/privacy':'zader-privacy','/shipping':'zader-shipping','/contact':'zader-contact'};
const GLOW_ONLY=/^\/(?:about|affiliate|bpc-157-research-guide|checkout|coa|faq|glow-loyalty|peptide-storage-and-handling|price-desk|tonight|peptides|privacy|terms)\.html$|^\/store-next\/(?:index\.html|merch(?:\.html)?\/?|live\.html|giveaway(?:\.html)?\/?|affiliate(?:\.html)?\/?|live\/?)$/;
let COA=null;
async function coaRow(id){try{const file=path.join(ROOT,'coa.html'),at=(await fs.stat(file)).mtimeMs;if(!COA||COA.at!==at){const rows=new Map();for(const m of (await fs.readFile(file,'utf8')).matchAll(/ id="([a-z0-9-]{2,60})" data-pid="(\d{1,6})"/g))rows.set(Number(m[2]),m[1]);COA={at,rows}}return COA.rows.get(id)||''}catch{return ''}}
function requestHost(req){const h=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().toLowerCase();return h.replace(/:\d+$/,'')}
function zaderRoute(p){
 if(p==='/robots.txt')return{file:'store-next/zader-robots.txt'};if(p==='/sitemap.xml')return{file:'store-next/zader-sitemap.xml'};
 const page=ZADER_PAGES[p.replace(/(?:\.html|\/)$/,'')];if(page)return{file:'store-next/'+page+'.html'};
 if(GLOW_ONLY.test(p))return{redirect:'/'};
 const ext=path.extname(p);if(ext&&ext!=='.html')return null; // scripts, styles, pictures: normal rules
 if(p==='/store-next/packing.html')return{file:'store-next/packing.html'};
 if(p==='/store-next/partners.html'||p==='/store-next/partners'||p==='/partners'||p==='/influencers')return{file:'store-next/partners.html',partners:true};
 return{file:'store-next/zader.html'};
}
// Link preview for the My account page (Jonah, 14 Nov 2026): it is the link shared on TikTok, so a text or DM shows the
// Glow Lab Protocols logo card (img/og-glow-logo.png, no vials) instead of the vial banner. Every other page is unchanged.
function shareCard(html,p){if(!/^\/store-next\/account\/?$/.test(p)||!html.includes('/img/og-glow.jpg"'))return html;
 return html.replace(/(<meta (?:property="og:image"|name="twitter:image") content="[^"]*?)\/img\/og-glow\.jpg"/g,'$1/img/og-glow-logo.png"').replace('<meta property="og:image:alt" content="Glow Lab Protocols vials with gold caps">','<meta property="og:image:alt" content="Glow Lab Protocols logo">').replace('<meta property="og:url" content="https://glowglps.com/">','<meta property="og:url" content="https://glowglps.com/store-next/account">')}
// Glow Lab customer app (Jonah, 14 Nov 2026: "now lets make one for everyone"). On the Glow store pages (not Management):
// the app manifest, launch screens and full-screen mode. A customer who adds it from an affiliate's store keeps that store
// (the manifest's start page is that store), so the affiliate keeps the credit.
const STORE_APP_PAGE=/^\/(?:store-next\/?)?$|^\/store-next\/(?:account|merch|p\/[a-z0-9-]{1,80}|registry\/[a-z0-9]{10}|unbox\/[A-Za-z0-9._-]{10,40}|[a-z0-9-]{1,60})\/?$/;
// hi: the personal link from an email (app-link.cjs). It rides in the manifest's start page, so an iPhone app added from
// this page signs its owner in the first time it opens. Browsers whose app shares their storage don't need it there.
const HI=/^[A-Za-z0-9_-]{43}$/,OWN_STORAGE=ua=>/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&/Version\/[\d.]+.*Safari/.test(ua)&&!/Chrome|Chromium|Edg|Firefox/.test(ua));
function storeApp(html,p,hi='',ua=''){if(!STORE_APP_PAGE.test(p)||/^\/store-next\/admin\/?$/.test(p)||!html.includes('</head>')||html.includes('rel="manifest"'))return html;
 const slug=(p.match(/^\/store-next\/([a-z0-9-]{1,60})\/?$/)||[])[1],own=slug&&!['account','merch'].includes(slug)?'s='+slug:'',key=HI.test(hi)&&OWN_STORAGE(ua)?'hi='+hi:'',s=own||key?'?'+[own,key].filter(Boolean).join('&amp;'):'';
 return html.replace('<meta name="viewport" content="width=device-width,initial-scale=1">','<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">')
  .replace('</head>','<link rel="manifest" href="/store-next/app.webmanifest'+s+'"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Glow Lab"><meta name="apple-mobile-web-app-status-bar-style" content="default">'+SPLASH+'</head>')}
const SPLASH='<link rel="apple-touch-startup-image" href="/img/app/splash-1170x2532.png" media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1179x2556.png" media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1206x2622.png" media="(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1284x2778.png" media="(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1290x2796.png" media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1320x2868.png" media="(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1125x2436.png" media="(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-828x1792.png" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1242x2688.png" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-750x1334.png" media="(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)">';
// Zader Health app (Jonah, 19 Nov 2026: "make the app for zader health to be just like glow lab"): on zaderhealth.com store
// pages, the same full-screen app with Zader's own name, icon (img/zader/app) and navy launch screens.
const ZADER_SPLASH=()=>SPLASH.replace(/\/img\/app\/splash-/g,'/img/zader/app/splash-');
function zaderApp(html){if(!html.includes('</head>')||html.includes('rel="manifest"'))return html;
 return html.replace('<meta name="viewport" content="width=device-width,initial-scale=1">','<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">')
  .replace('<link rel="apple-touch-icon" href="/img/zader/apple-touch-icon.png">','<link rel="apple-touch-icon" href="/img/zader/app/zader-app-180.png">')
  .replace('</head>','<link rel="manifest" href="/store-next/app.webmanifest"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Zader Health"><meta name="apple-mobile-web-app-status-bar-style" content="black">'+ZADER_SPLASH()+'</head>')}
// Zader Partners (29 Nov 2026): the affiliate app on zaderhealth.com is the same page as Glow Partners in Zader's name,
// navy and teal, with Zader's icon and its own installable app manifest.
const ZADER_PARTNER_SWAPS=[['Glow Points','Zader Points'],['--bg:#faf7f2','--bg:#f3f7fa'],['--ink:#231f1a','--ink:#031628'],['--muted:#736b5f','--muted:#55687b'],['--line:#ece4d4','--line:#d9e5ee'],['--gold:#c9a24b','--gold:#03b9d5'],['--gold-d:#8a6a22','--gold-d:#02798c'],['--cream:#f5efe3','--cream:#e6f6f9'],
 ['#e3c77f','#7fe0ee'],['#fbf0d6','#d9f3f8'],['linear-gradient(135deg,#f6e7c4,#fbf3df);border:1px solid #ecd9a8','linear-gradient(135deg,#d8f3f8,#eefafc);border:1px solid #b6e6ee'],['.fact{background:#1f1b16;color:#f6efe2','.fact{background:#031628;color:#eaf3f8'],['.fact h2{color:#d9bf7d}','.fact h2{color:#03b9d5}'],['.fact small{color:#bfb39c}','.fact small{color:#8fa6ba}'],
 ["const colors=['#c9a24b','#e7cf8f','#f3b7a6','#9cc9a8','#231f1a']","const colors=['#03b9d5','#7fe0ee','#031628','#9cc9e8','#ffffff']"],['content="#faf7f2"','content="#f3f7fa"'],['href="/img/store-app-192.png"','href="/img/zader/app/zader-app-180.png"'],['GLOW <b>PARTNERS</b>','ZADER <b>PARTNERS</b>'],['GLOW <b>INFLUENCERS</b>','ZADER <b>PARTNERS</b>'],['Glow Influencers','Zader Partners'],
 ['found their glow through you','found Zader Health through you'],['Someone found their glow because of you','Someone found Zader Health because of you'],['Glow Partners','Zader Partners'],['Glow Lab','Zader Health']];
function zaderPartners(html){let out=html;for(const[a,b]of ZADER_PARTNER_SWAPS)out=out.split(a).join(b);return out}
function zaderPartnersManifest(){return JSON.stringify({name:'Zader Partners',short_name:'Zader Partners',description:'Your Zader Health affiliate app: your sales, your people, your codes and your shop link.',id:'/store-next/partners.html',start_url:'/store-next/partners.html?app=1',scope:'/store-next/partners.html',display:'standalone',background_color:'#f3f7fa',theme_color:'#f3f7fa',
 icons:[{src:'/img/zader/app/zader-app-192.png',sizes:'192x192',type:'image/png'},{src:'/img/zader/app/zader-app-512.png',sizes:'512x512',type:'image/png'},{src:'/img/zader/app/zader-app-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]})}
function zaderManifest(q){const s=/^[a-z0-9-]{1,60}$/.test(q||'')&&!['admin','account','merch'].includes(q)?q:'';
 return JSON.stringify({name:'Zader Health',short_name:'Zader',description:'Shop Zader Health, track your orders and use your Zader Points.',id:'/store-next/',start_url:'/store-next/'+(s?s:'')+'?app=1',scope:'/',display:'standalone',background_color:'#031628',theme_color:'#031628',
  icons:[{src:'/img/zader/app/zader-app-192.png',sizes:'192x192',type:'image/png'},{src:'/img/zader/app/zader-app-512.png',sizes:'512x512',type:'image/png'},{src:'/img/zader/app/zader-app-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}],
  shortcuts:[{name:'My account',url:'/store-next/account?app=1'},{name:'Bag',url:'/store-next/'+(s?s:'')+'?app=1#bag'}]})}
function storeManifest(q,hi=''){const s=/^[a-z0-9-]{1,60}$/.test(q||'')&&!['admin','account','merch'].includes(q)?q:'';
 return JSON.stringify({name:'Glow Lab',short_name:'Glow Lab',description:'Shop Glow Lab Protocols, track your orders and use your Glow Points.',id:'/store-next/',start_url:'/store-next/'+(s?s:'')+'?app=1'+(HI.test(hi)?'&hi='+hi:''),scope:'/store-next/',display:'standalone',background_color:'#faf7f2',theme_color:'#faf7f2',
  icons:[{src:'/img/store-app-192.png',sizes:'192x192',type:'image/png'},{src:'/img/store-app-512.png',sizes:'512x512',type:'image/png'},{src:'/img/store-app-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}],
  shortcuts:[{name:'My account',url:'/store-next/account?app=1'},{name:'Bag',url:'/store-next/'+(s?s:'')+'?app=1#bag'}]})}
// Glow Admin phone app (Jonah, 14 Nov 2026: "an app for me and my mom that mimics the admin dashboard"). On the Management
// page only: the app manifest, its own MANAGE icon and full-screen mode, so "Add to Home Screen" makes a separate app.
function adminApp(html,p){if(!/^\/store-next\/admin\/?$/.test(p)||!html.includes('</head>'))return html;
 return html.replace('<link rel="apple-touch-icon" href="/apple-touch-icon.png">','<link rel="apple-touch-icon" href="/img/admin-app-180.png">').replace('<meta name="theme-color" content="#f7f3ec">','<meta name="theme-color" content="#faf7f2">')
  .replace('<meta name="viewport" content="width=device-width,initial-scale=1">','<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">').replace('</head>','<link rel="manifest" href="/store-next/admin.webmanifest"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Glow Admin"><meta name="apple-mobile-web-app-status-bar-style" content="default"><link rel="apple-touch-startup-image" href="/img/app/splash-1170x2532.png" media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1179x2556.png" media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1206x2622.png" media="(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1284x2778.png" media="(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1290x2796.png" media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1320x2868.png" media="(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1125x2436.png" media="(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-828x1792.png" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-1242x2688.png" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"><link rel="apple-touch-startup-image" href="/img/app/splash-750x1334.png" media="(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></head>')}
function createServer({apiHandler,webhook,ready=async()=>true,transform=async html=>html}={}){
 return http.createServer(async(req,res)=>{try{
  const url=new URL(req.url,'http://localhost');
  const send=(status,data,type='text/plain; charset=utf-8',headers={})=>{res.writeHead(status,{...security,'Content-Type':type,...headers});res.end(req.method==='HEAD'?undefined:data)};
  if(url.pathname==='/health/live')return send(200,'ok');
  if(url.pathname==='/health/ready'){await ready();return send(200,'ready')}
  if(url.pathname==='/.netlify/functions/stripe-webhook'||url.pathname==='/api/stripe-webhook'){
   if(!webhook)return send(503,'Webhook not configured');
   if(req.method!=='POST')return send(405,'Method not allowed');
   const raw=await body(req,512*1024),result=await webhook(raw,req.headers);return send(result.status,result.body,'application/json');
  }
  // Supplier sites (6 Dec 2026): BTCPay's webhook (raw body for the signature) and BTCPay's key hand-back (a form post).
  if(url.pathname==='/api/btcpay-webhook'){if(req.method!=='POST')return send(405,'Method not allowed');const raw=await body(req,256*1024);const r=await require('../../netlify/functions/lib/supply-sites.cjs').webhook(raw,req.headers);return send(r.status,r.body,'application/json')}
  if(url.pathname==='/api/btcpay-authorized'){if(req.method!=='POST')return send(405,'Method not allowed');const raw=await body(req,64*1024);const form=Object.fromEntries(new URLSearchParams(raw.toString()));const r=await require('../../netlify/functions/lib/supply-sites.cjs').authorized(url.searchParams.get('state'),form);
   const esc=v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));return send(r.ok?200:400,'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BTCPay</title><body style="font:18px -apple-system,system-ui,sans-serif;max-width:520px;margin:60px auto;padding:0 20px"><h1>'+(r.ok?'✅ Connected':'Not connected')+'</h1><p>'+esc(r.message)+'</p><p><a href="/store-next/supply-admin.html">Back to Supplier sites</a></p></body>','text/html; charset=utf-8')}
  if(url.pathname==='/.netlify/functions/store-next'||url.pathname.startsWith('/api/')){
   const raw=await body(req,5*1024*1024),route=url.pathname.startsWith('/api/')?url.pathname.slice(4):url.searchParams.get('route');
   const result=await apiHandler({httpMethod:req.method,headers:req.headers,queryStringParameters:{route:route||'/catalog'},body:raw});
   return send(result.statusCode,result.isBase64Encoded?Buffer.from(result.body,'base64'):result.body,'application/json',result.headers);
  }
  if(!['GET','HEAD'].includes(req.method))return send(405,'Method not allowed');
  const host=requestHost(req);
  // Supplier sites: one page for every path; www goes to the bare domain. Files under /store-next/supply-assets/ are served as is.
  {const S=require('../../netlify/functions/lib/supply-sites.cjs');const site=Object.values(S.SITES).find(s=>s.hosts.includes(host));if(site){
   if(host.startsWith('www.'))return send(301,'',undefined,{Location:'https://'+site.hosts[0]+url.pathname+url.search});
   // SEO (12 Dec 2026): each site's own robots, sitemap, llms.txt, title, canonical and a first frame with its products.
   const seo=require('../../netlify/functions/lib/seo.cjs'),shost=site.hosts[0];
   if(url.pathname==='/robots.txt')return send(200,seo.supplyRobots(shost),'text/plain; charset=utf-8');
   if(url.pathname==='/sitemap.xml'||url.pathname==='/llms.txt'){let view;try{view=await S.siteView(site)}catch{return send(503,'Try again soon')}
    return url.pathname==='/sitemap.xml'?send(200,seo.supplySitemap({view,host:shost}),'application/xml',{'Cache-Control':'no-cache'}):send(200,seo.supplyLlms({view,host:shost}),'text/plain; charset=utf-8',{'Cache-Control':'no-cache'})}
   if(/^\/store-next\/(supply\.js|supply-assets\/[\w.-]+)$/.test(url.pathname)){const f=path.join(ROOT,url.pathname);try{return send(200,await fs.readFile(f),TYPES[path.extname(f)]||'application/octet-stream')}catch{return send(404,'Not found')}}
   let page=(await fs.readFile(path.join(ROOT,'store-next/supply.html'))).toString(),status=200;
   try{const view=await S.siteView(site),p=url.pathname;page=seo.supplyPage(page,{view,host:shost,path:p});if(!seo.supplyKnown(view,p))status=404}catch(e){console.error('Supplier SEO page failed.',{message:String(e&&e.message||e).slice(0,160)})}
   return send(status,page,'text/html; charset=utf-8',{'Cache-Control':'no-cache'})}}
  if(ZADER_HOSTS.has(host)){
   if(host==='www.zaderhealth.com')return send(301,'',undefined,{Location:'https://zaderhealth.com'+url.pathname+url.search});
   let zp;try{zp=decodeURIComponent(url.pathname)}catch{return send(400,'Invalid path')}
   if(zp==='/store-next/app.webmanifest')return send(200,zaderManifest(url.searchParams.get('s')),'application/manifest+json',{'Cache-Control':'no-cache'});
   if(zp==='/store-next/partners.webmanifest')return send(200,zaderPartnersManifest(),'application/manifest+json',{'Cache-Control':'no-cache'});
   // Zader product pages and sitemap (website marathon, 10 Dec 2026): each product link gets its own title, photo and canonical
   // (they all said zaderhealth.com/ before, so Google saw one page), and the sitemap lists every product, like Glow.
   const zSlug=(zp.match(/^\/store-next\/p\/([a-z0-9-]{1,80})\/?$/)||[])[1];
   const seo=require('../../netlify/functions/lib/seo.cjs');
   if(zp==='/robots.txt')return send(200,'User-agent: *\nAllow: /\nDisallow: /store-next/admin\nDisallow: /store-next/account\n\nSitemap: https://zaderhealth.com/sitemap.xml\n','text/plain; charset=utf-8');
   if(zp==='/llms.txt'||zp==='/'||zp==='/store-next/'||zp==='/store-next'){let cat=null;try{const r=await apiHandler({httpMethod:'GET',headers:req.headers,queryStringParameters:{route:'/catalog'},body:''});if(r.statusCode===200)cat=JSON.parse(r.body)}catch{}
    if(zp==='/llms.txt')return cat?send(200,seo.llms({products:cat.products||[],brand:'zader',settings:cat.settings||{}}),'text/plain; charset=utf-8',{'Cache-Control':'no-cache'}):send(503,'Try again soon');
    let html=zaderApp((await fs.readFile(path.join(ROOT,'store-next/zader.html'))).toString());if(cat)html=seo.storeHome(html,{products:cat.products||[],brand:'zader'});return send(200,html,'text/html; charset=utf-8')}
   if(zSlug||zp==='/sitemap.xml'){const extras=require('../../netlify/functions/lib/shop-extras.cjs');let products=null;try{const r=await apiHandler({httpMethod:'GET',headers:req.headers,queryStringParameters:{route:'/catalog'},body:''});if(r.statusCode===200)products=JSON.parse(r.body).products||null}catch{}
    if(zp==='/sitemap.xml'){let xml=(await fs.readFile(path.join(ROOT,'store-next/zader-sitemap.xml'))).toString();if(products)xml=extras.sitemapWith(xml,{products,origin:'https://zaderhealth.com'});return send(200,xml,'application/xml',{'Cache-Control':'no-cache'})}
    let html=zaderApp((await fs.readFile(path.join(ROOT,'store-next/zader.html'))).toString());if(products){html=extras.productHead(html,{products,slug:zSlug,origin:'https://zaderhealth.com',brandName:'Zader Health',fallbackImage:'/img/zader/og.jpg'});html=seo.productBody(html,{products,slug:zSlug,brand:'zader'})}return send(200,html,'text/html; charset=utf-8')}
   const z=zaderRoute(zp);
   if(z?.redirect)return send(301,'',undefined,{Location:z.redirect});
   if(z?.file){const data=await fs.readFile(path.join(ROOT,z.file));const type=TYPES[path.extname(z.file)];if(!type.startsWith('text/html'))return send(200,data,type);let zh=z.partners?zaderPartners(data.toString()):z.file==='store-next/zader.html'?zaderApp(data.toString()):data.toString();if(seo.isPrivate(zp)||z.partners)zh=seo.noindex(zh);return send(200,zh,type)}
  }
  const redirects={'/index.html':'/store-next/','/checkout.html':'/store-next/','/checkout':'/store-next/','/cart':'/store-next/','/shop':'/store-next/','/my-account':'/store-next/account','/account':'/store-next/account','/partners':'/store-next/partners.html','/influencers':'/store-next/partners.html','/store-next/partners':'/store-next/partners.html'}; // Glow Partners app (28 Nov 2026)
  if(redirects[url.pathname])return send(302,'',undefined,{Location:redirects[url.pathname]});
  let decoded;try{decoded=decodeURIComponent(url.pathname)}catch{return send(400,'Invalid path')}
  if(decoded==='/store-next/app.webmanifest')return send(200,storeManifest(url.searchParams.get('s'),url.searchParams.get('hi')||''),'application/manifest+json',{'Cache-Control':'no-cache'});
  // Product pages and the sitemap (Jonah, 16 Nov 2026): a shared product link shows the product's name, price and photo,
  // and Google finds every product. Uses the public catalog; if it can't be read, the page is served as usual.
  const catalog=async()=>{try{const r=await apiHandler({httpMethod:'GET',headers:req.headers,queryStringParameters:{route:'/catalog'},body:''});return r.statusCode===200?JSON.parse(r.body).products||[]:null}catch{return null}};
  // Vial QR (Jonah, 1 Dec 2026: "we use the peptide vials with the qr code and use that to scan them in"). Every vial label's QR is
  // glowglps.com/v/<store product id>: Packing Check reads the id to check the vial into the box, and a customer who scans it lands
  // on that product's page (or the shop, for a product that is not for sale right now).
  // A size with its own lab certificate opens that certificate instead (Jonah, 2 Jan 2027). coa.html is the one list: data-pid on a row.
  {const vq=url.pathname.match(/^\/v\/(\d{1,6})\/?$/);if(vq){const row=await coaRow(Number(vq[1]));if(row)return send(302,'',undefined,{Location:'/coa.html#'+row,'Cache-Control':'no-store'});
   const products=await catalog(),p=products&&products.find(x=>x.id===Number(vq[1]));
   return send(302,'',undefined,{Location:p?'/store-next/p/'+require('../../netlify/functions/lib/shop-extras.cjs').familySlug(p):'/store-next/','Cache-Control':'no-store'})}}
  const siteOrigin=['glowglps.com','www.glowglps.com','glowlabprotocols.com','www.glowlabprotocols.com'].includes(host)?'https://'+host.replace(/^www\./,''):String(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
  // robots.txt names this site's own sitemap (9 Dec 2026: on glowglps.com it pointed search engines at glowlabprotocols.com).
  if(decoded==='/robots.txt'){let txt;try{txt=(await fs.readFile(path.join(ROOT,'robots.txt'))).toString()}catch{return send(404,'Not found')}return send(200,txt.replace(/https:\/\/(?:www\.)?glowlabprotocols\.com(?=\/(?:sitemap\.xml|llms\.txt))/g,siteOrigin),'text/plain; charset=utf-8',{'Cache-Control':'no-cache'})}
  // SEO (12 Dec 2026): the sitemap and llms.txt are built from the live catalog, so they list every product at today's price.
  const seo=require('../../netlify/functions/lib/seo.cjs');
  if(decoded==='/sitemap.xml'){const products=await catalog();if(!products){let xml;try{xml=(await fs.readFile(path.join(ROOT,'sitemap.xml'))).toString()}catch{return send(404,'Not found')}return send(200,xml.replace(/https:\/\/glowlabprotocols\.com/g,siteOrigin),'application/xml',{'Cache-Control':'no-cache'})}
   return send(200,seo.glowSitemap({products,origin:siteOrigin,guides:require('../../netlify/functions/lib/research-guides.cjs').slugs()}),'application/xml',{'Cache-Control':'no-cache'})}
  if(decoded==='/llms.txt'){let cat=null;try{const r=await apiHandler({httpMethod:'GET',headers:req.headers,queryStringParameters:{route:'/catalog'},body:''});if(r.statusCode===200)cat=JSON.parse(r.body)}catch{}
   if(!cat){try{return send(200,await fs.readFile(path.join(ROOT,'llms.txt')),'text/plain; charset=utf-8')}catch{return send(404,'Not found')}}
   return send(200,seo.llms({products:cat.products||[],brand:'glow',settings:cat.settings||{}}).replace(/https:\/\/glowglps\.com/g,siteOrigin),'text/plain; charset=utf-8',{'Cache-Control':'no-cache'})}
  // Research guides (12 Dec 2026): /research/ and /research/<slug>, written to rank for what people search, research use only.
  {const rg=decoded.match(/^\/research(?:\/([a-z0-9-]{1,80}))?\/?$/);if(rg){const guides=require('../../netlify/functions/lib/research-guides.cjs');const products=await catalog();const out=guides.render(rg[1]||'',{origin:siteOrigin,products:products||[]});
   if(!out)return send(404,'Not found');return send(200,out,'text/html; charset=utf-8',{'Cache-Control':'no-cache'})}}
  const productSlug=(decoded.match(/^\/store-next\/p\/([a-z0-9-]{1,80})\/?$/)||[])[1];
  let file=publicFile(decoded);
  if(!file&&/^\/[a-z0-9-]+\/?$/.test(decoded)){
   const info=decoded.replace(/\/$/,'')+'.html';try{await fs.access(path.join(ROOT,info));file=info.slice(1)}catch{return send(302,'',undefined,{Location:'/store-next'+decoded})}
  }
  if(!file)return send(404,'Not found');
  const target=path.resolve(ROOT,file);if(!target.startsWith(ROOT+path.sep))return send(404,'Not found');
  let data;try{data=await fs.readFile(target)}catch{return send(404,'Not found')}
  const type=TYPES[path.extname(file)];
  if(type.startsWith('text/html')){data=storeApp(adminApp(shareCard(await transform(data.toString(),req),decoded),decoded),decoded,url.searchParams.get('hi')||'',String(req.headers['user-agent']||''));
   const isHome=file==='store-next/index.html'&&['/','/store-next','/store-next/'].includes(decoded);
   if(productSlug||isHome){const products=await catalog();if(products){if(productSlug){data=require('../../netlify/functions/lib/shop-extras.cjs').productHead(data,{products,slug:productSlug,origin:siteOrigin,brandName:'Glow Lab Protocols'});
     let beauty=null;try{const fam=products.find(p=>require('../../netlify/functions/lib/shop-extras.cjs').familySlug(p)===productSlug);beauty=fam?require('../../netlify/functions/lib/chatbot.cjs').beautyOf(fam):null}catch{}
     data=seo.productBody(data,{products,slug:productSlug,brand:'glow',beauty})}
    else data=seo.storeHome(data,{products,brand:'glow'})}}
   else if(seo.isPrivate(decoded)||file==='store-next/index.html')data=seo.noindex(data);
   else if(!file.includes('/'))data=data.replace(/https:\/\/(?:www\.)?glowlabprotocols\.com/g,siteOrigin); // old pages named the other domain as the real one
   if(file==='store-next/merch.html')data=seo.setHead(data,{title:'Glow Merch · Shirts, Hoodies & Magnets · Glow Lab Protocols',description:'Glow Lab Protocols merch: shirts, hoodies, hats and magnets from the Glow lives. Ships from Georgia.',canonical:siteOrigin+'/store-next/merch',type:'website'});
   return send(200,data,type)}
  // Videos (Jonah, 11 Dec 2026: the nasal box QR plays the how-to-mix video). iPhones only play a video when the server answers
  // byte ranges (206), so a Range request gets just that part.
  if(type==='video/mp4'){const size=data.length,base={'Accept-Ranges':'bytes','Cache-Control':'public, max-age=86400'},m=String(req.headers.range||'').match(/^bytes=(\d*)-(\d*)$/);
   if(m&&(m[1]||m[2])){let s,e;if(m[1]){s=Number(m[1]);e=m[2]?Math.min(Number(m[2]),size-1):size-1}else{s=Math.max(0,size-Number(m[2]));e=size-1}
    if(s>e||s>=size)return send(416,'',type,{...base,'Content-Range':'bytes */'+size});
    return send(206,data.subarray(s,e+1),type,{...base,'Content-Range':'bytes '+s+'-'+e+'/'+size,'Content-Length':String(e-s+1)})}
   return send(200,data,type,{...base,'Content-Length':String(size)})}
  // Pages stay no-store. Photos may be kept for an hour; scripts and styles are re-checked on every visit (a 304 when unchanged).
  const etag='"'+crypto.createHash('sha1').update(data).digest('base64url')+'"',cache=type.startsWith('image/')?'public, max-age=3600, stale-while-revalidate=86400':'no-cache',headers={ETag:etag,'Cache-Control':cache};
  if(String(req.headers['if-none-match']||'').split(/\s*,\s*/).map(t=>t.replace(/^W\//,'')).includes(etag)){res.writeHead(304,{...security,...headers});return res.end()}
  return send(200,data,type,headers);
 }catch(e){res.writeHead(e.status||503,{...security,'Content-Type':'application/json'});res.end(JSON.stringify({error:e.status?e.message:'Service temporarily unavailable.'}));}});
}
async function start(){
 if(process.env.STORE_LOCAL)throw new Error('STORE_LOCAL must not be set on Sevalla.');
 for(const [key,min]of [['STORE_DATABASE_URL',1],['STORE_ORIGIN',1],['STORE_ADMIN_PASSWORD',12],['STORE_SESSION_SECRET',32]])if(!process.env[key]||process.env[key].length<min)throw new Error('Configure '+key+' in the server environment.');
 const origin=new URL(process.env.STORE_ORIGIN);if(origin.protocol!=='https:'||origin.origin!==process.env.STORE_ORIGIN)throw new Error('STORE_ORIGIN must be the exact HTTPS origin without a trailing slash.');
 const sharp=require('sharp');for(const name of ['affiliate-photos','payment-receipts','catalog-photo-upload'])require('../../netlify/functions/lib/'+name+'.cjs').configureImageProcessor(sharp);
 const {Pool}=require('pg'),probe=new Pool({connectionString:process.env.STORE_DATABASE_URL,max:1,connectionTimeoutMillis:5000});probe.on('error',()=>console.error('Readiness database connection lost.'));
 const handler=require('../../netlify/functions/lib/store-handler.cjs').handler,invoice=require('../../netlify/functions/lib/auto-invoice.cjs'),core=require('../../netlify/functions/lib/store-core.cjs');
 const edge=(await import('../../netlify/edge-functions/fix-product-images.js')).default;
 const server=createServer({apiHandler:handler,ready:()=>probe.query('SELECT 1 FROM glow_store_records LIMIT 1'),transform:async(html,req)=>{const response=await edge(new Request(origin.origin+req.url),{next:async()=>new Response(html,{headers:{'Content-Type':'text/html'}})});return response.text()},webhook:async(raw,headers)=>{
  if(!invoice.verify(raw,headers['stripe-signature']))return{status:400,body:JSON.stringify({error:'Bad signature'})};
  let event;try{event=JSON.parse(raw)}catch{return{status:400,body:JSON.stringify({error:'Bad JSON'})}}
  if(event.type!=='invoice.paid')return{status:200,body:JSON.stringify({received:true,ignored:true})};
  const id=event.data?.object?.id;if(!/^in_[A-Za-z0-9]+$/.test(String(id||'')))return{status:400,body:JSON.stringify({error:'Invalid invoice ID'})};
  const result=await core.stripeInvoicePaid(id);return{status:200,body:JSON.stringify({received:true,result:result.status})};
 }});
 const port=Number(process.env.PORT||8080);server.listen(port,'0.0.0.0',()=>console.log('Glow store listening on port '+port));
 // Autopilot: background jobs inside this process (Sevalla runs only the web process). Each job is OFF until the owner switches it on.
 require('../../netlify/functions/lib/autopilot.cjs').start();
 // Phone app: new-order alerts to the phones that turned them on in Management → Today (web-push.cjs).
 require('../../netlify/functions/lib/web-push.cjs').start();
 // Replacement boxes: tracking email + app alert to the customer once UPS scans the box (replacement-notify.cjs, 5 Dec 2026).
 { const rn=require('../../netlify/functions/lib/replacement-notify.cjs');rn.start();setTimeout(()=>rn.tick().catch(e=>console.error('replacement-notify',e.message)),60000).unref() }
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{server.close(()=>probe.end().finally(()=>process.exit(0)));setTimeout(()=>process.exit(1),15000).unref()});
}
if(require.main===module)start().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={createServer,publicFile,zaderRoute,zaderPartners,zaderPartnersManifest,shareCard,adminApp,storeApp,storeManifest,zaderApp,zaderManifest};
