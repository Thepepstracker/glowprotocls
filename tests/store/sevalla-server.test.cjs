'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createServer}=require('../../tools/sevalla/server.cjs');
test('Sevalla routes storefront, management and uploads without exposing source files',async t=>{
 let event;
 const server=createServer({apiHandler:async e=>{event=e;return{statusCode:200,headers:{'Content-Type':'application/json'},body:JSON.stringify({route:e.queryStringParameters.route})}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 for(const route of ['/','/store-next/admin','/store-next/account','/store-next/profile/sample','/store-next/sample']){const r=await fetch(base+route);assert.equal(r.status,200);assert.match(await r.text(),/id="app"/)}
 assert.match(await (await fetch(base+'/store-next/merch')).text(),/Glow Merch/);
 for(const p of ['/package.json','/package-lock.json','/tools/store/seed-data.cjs','/netlify/functions/lib/store-core.cjs','/.env','/.git/config','/tools/sevalla/server.cjs','/img/%2e%2e/%2e%2e/package.json'])assert.equal((await fetch(base+p)).status,404,p);
 const r=await fetch(base+'/.netlify/functions/store-next?route=%2Fadmin%2Flogin',{method:'POST',headers:{'Content-Type':'application/json','X-Store-Request':'1'},body:'{}'});assert.equal(r.status,200);assert.equal(event.queryStringParameters.route,'/admin/login');assert.equal(event.headers['x-store-request'],'1');assert.equal(event.body,'{}');
 assert.deepEqual(await(await fetch(base+'/api/catalog')).json(),{route:'/catalog'});
 assert.equal((await fetch(base+'/health/live')).status,200);
});
test('Sevalla readiness reports database failure and private failures do not expose credentials',async t=>{
 const server=createServer({ready:async()=>{throw new Error('postgres://secret')},apiHandler:async()=>{throw new Error('secret')}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const r=await fetch(base+'/health/ready');assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/secret/);
 assert.equal((await fetch(base+'/.netlify/functions/stripe-webhook',{method:'POST',body:'{}'})).status,503);
 const big=await fetch(base+'/api/orders',{method:'POST',body:'x'.repeat(5*1024*1024+1)});assert.equal(big.status,413);
});
test('Sevalla lets browsers keep photos and re-check scripts, but never stores pages',async t=>{
 const server=createServer({apiHandler:async()=>({statusCode:200,headers:{},body:'{}'})});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const page=await fetch(base+'/store-next/');assert.equal(page.headers.get('cache-control'),'no-store');assert.equal(page.headers.get('etag'),null);
 const js=await fetch(base+'/store-next/app.js');assert.equal(js.status,200);assert.equal(js.headers.get('cache-control'),'no-cache');const tag=js.headers.get('etag');assert.match(tag,/^"[A-Za-z0-9_-]+"$/);assert.equal(js.headers.get('x-content-type-options'),'nosniff');
 const again=await fetch(base+'/store-next/app.js',{headers:{'If-None-Match':tag}});assert.equal(again.status,304);assert.equal(await again.text(),'');
 assert.equal((await fetch(base+'/store-next/app.js',{headers:{'If-None-Match':'"old"'}})).status,200);
 assert.equal((await fetch(base+'/store-next/app.js',{headers:{'If-None-Match':'W/'+tag}})).status,304);
 const img=await fetch(base+'/img/glp-mark-8ae0a0b7.png');assert.equal(img.status,200);assert.match(img.headers.get('cache-control'),/^public, max-age=3600/);
 assert.equal((await fetch(base+'/api/catalog')).headers.get('cache-control'),'no-store');
});
test('zaderhealth.com: storefront app, its own policy pages, www to the bare domain, Glow-only pages bounce home (8 Nov 2026)',async t=>{
 const server=createServer({apiHandler:async e=>({statusCode:200,headers:{},body:JSON.stringify({host:e.headers.host})})});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const z=(p,h='zaderhealth.com')=>fetch(base+p,{headers:{'x-forwarded-host':h},redirect:'manual'});
 for(const p of ['/','/store-next/','/store-next/admin','/store-next/account','/store-next/anything','/random-page']){const r=await z(p);assert.equal(r.status,200,p);const html=await r.text();assert.match(html,/brand-zader\.css/,p);assert.doesNotMatch(html,/referral\.js/,p)}
 for(const [p,f] of [['/terms','Terms'],['/terms.html','Terms'],['/privacy/','Privacy'],['/shipping','Shipping'],['/contact','Contact']]){const r=await z(p);assert.equal(r.status,200,p);assert.match(await r.text(),new RegExp(f,'i'),p)}
 for(const p of ['/coa.html','/about.html','/glow-loyalty.html','/store-next/merch','/store-next/live.html','/store-next/index.html']){const r=await z(p);assert.equal(r.status,301,p);assert.equal(r.headers.get('location'),'/',p)}
 const w=await z('/terms?x=1','www.zaderhealth.com');assert.equal(w.status,301);assert.equal(w.headers.get('location'),'https://zaderhealth.com/terms?x=1');
 assert.equal((await z('/store-next/app.js')).status,200);assert.equal((await z('/store-next/brand-zader.css')).status,200);assert.equal((await z('/package.json')).status,404,'source files stay private on Zader too');
 assert.match(await (await z('/robots.txt')).text(),/zaderhealth/i);
 assert.match(await (await z('/store-next/packing.html')).text(),/Packing Check/);
 assert.equal((await z('/api/catalog')).status,200);
 // Glow is unchanged.
 const g=await fetch(base+'/');assert.match(await g.text(),/referral\.js/);assert.equal((await fetch(base+'/coa.html')).status,200);
});

// 9 Dec 2026: all 20 merch product pages in the sitemap answered 404 on glowglps.com. The rule that keeps /store-next/merch
// on its own page also caught every product whose link starts with "merch-".
test('merch product pages open the storefront; /store-next/merch keeps its own page',()=>{
 const {publicFile}=require('../../tools/sevalla/server.cjs');
 assert.equal(publicFile('/store-next/p/merch-glow-bee-tee'),'store-next/index.html');
 assert.equal(publicFile('/store-next/p/bpc-157'),'store-next/index.html');
 assert.equal(publicFile('/store-next/merch'),'store-next/merch.html');assert.equal(publicFile('/store-next/merch/'),'store-next/merch.html');
 assert.equal(publicFile('/store-next/merch.html'),'store-next/merch.html');
});

test('robots.txt names the sitemap of the site being asked, not the other domain',async t=>{
 const {createServer}=require('../../tools/sevalla/server.cjs');const server=createServer({apiHandler:async()=>({statusCode:200,headers:{'Content-Type':'application/json'},body:'{"products":[]}'})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const get=async host=>(await (await fetch(base+'/robots.txt',{headers:{'x-forwarded-host':host}})).text());
 const a=await get('glowglps.com');assert.match(a,/Sitemap: https:\/\/glowglps\.com\/sitemap\.xml/);assert.doesNotMatch(a,/glowlabprotocols\.com\/sitemap/);assert.match(a,/User-agent: \*/);
 const b=await get('glowlabprotocols.com');assert.match(b,/Sitemap: https:\/\/glowlabprotocols\.com\/sitemap\.xml/);
});
// Website marathon, 10 Dec 2026: every zaderhealth.com product page said canonical zaderhealth.com/ and the sitemap had only 5 pages.
test('zaderhealth.com product pages carry their own title, photo and canonical; the sitemap lists every product',async t=>{
 const products=[{id:1,name:'BPC-157 · 5 mg',slug:'bpc-157',size:'5 mg',price:4500,stock:5,in_stock:true,image:'/img/zader/bpc.webp'},{id:2,name:'BPC-157 · 10 mg',slug:'bpc-157',size:'10 mg',price:7000,stock:5,in_stock:true},{id:3,name:'NAD+ · 500 mg',slug:'nad',size:'500 mg',price:9000,stock:0,in_stock:false}];
 const server=createServer({apiHandler:async()=>({statusCode:200,headers:{'Content-Type':'application/json'},body:JSON.stringify({products})})});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const z=p=>fetch(base+p,{headers:{'x-forwarded-host':'zaderhealth.com'},redirect:'manual'});
 const r=await z('/store-next/p/bpc-157');assert.equal(r.status,200);const html=await r.text();
 assert.match(html,/<title>BPC-157 · 5 mg, 10 mg · Zader Health<\/title>/);assert.match(html,/<link rel="canonical" href="https:\/\/zaderhealth\.com\/store-next\/p\/bpc-157">/);
 assert.match(html,/og:image" content="https:\/\/zaderhealth\.com\/img\/zader\/bpc\.webp"/);assert.match(html,/brand-zader\.css/);assert.doesNotMatch(html,/Glow Lab|glowglps|og-glow/);
 const n=await (await z('/store-next/p/nad')).text();assert.match(n,/og:image" content="https:\/\/zaderhealth\.com\/img\/zader\/og\.jpg"/);assert.doesNotMatch(n,/og-glow/);
 const u=await (await z('/store-next/p/not-a-product')).text();assert.match(u,/brand-zader\.css/);assert.match(u,/<link rel="canonical" href="https:\/\/zaderhealth\.com\/">/);
 const sm=await (await z('/sitemap.xml')).text();for(const l of ['https://zaderhealth.com/contact','https://zaderhealth.com/store-next/p/bpc-157','https://zaderhealth.com/store-next/p/nad'])assert.ok(sm.includes('<loc>'+l+'</loc>'),l);assert.doesNotMatch(sm,/glowglps|glowlabprotocols/);
});
test('the nasal box QR page plays the how-to-mix video, with byte ranges for iPhones (Jonah, 11 Dec 2026)',async t=>{
 const server=createServer({apiHandler:async()=>({statusCode:200,headers:{},body:'{}'})});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const page=await fetch(base+'/nasal');assert.equal(page.status,200);const html=await page.text();assert.match(html,/How to mix your nasal spray/);assert.match(html,/src="\/store-next\/media\/nasal-how-to-mix\.mp4"/);
 const full=await fetch(base+'/store-next/media/nasal-how-to-mix.mp4');assert.equal(full.status,200);assert.equal(full.headers.get('content-type'),'video/mp4');assert.equal(full.headers.get('accept-ranges'),'bytes');const size=(await full.arrayBuffer()).byteLength;assert.ok(size>100000);
 const part=await fetch(base+'/store-next/media/nasal-how-to-mix.mp4',{headers:{Range:'bytes=0-1'}});assert.equal(part.status,206);assert.equal(part.headers.get('content-range'),'bytes 0-1/'+size);assert.equal((await part.arrayBuffer()).byteLength,2);
 const tail=await fetch(base+'/store-next/media/nasal-how-to-mix.mp4',{headers:{Range:'bytes=-10'}});assert.equal(tail.status,206);assert.equal((await tail.arrayBuffer()).byteLength,10);
 assert.equal((await fetch(base+'/store-next/media/nasal-how-to-mix.mp4',{headers:{Range:'bytes='+(size+5)+'-'}})).status,416);
 assert.equal((await fetch(base+'/store-next/media/nasal-how-to-mix-poster.jpg')).status,200);
});
