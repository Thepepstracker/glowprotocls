'use strict';
// The Precision Mass Spec certificates (Jonah, 2 Jan 2027): on the COA page, one tap from the product, and behind the vial QR.
// 15 of 20 are posted. The GLP-2T and GLP-3R ones print the drug names and wait for Jonah's decision.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'../..'),html=fs.readFileSync(path.join(ROOT,'coa.html'),'utf8'),{createServer}=require('../../tools/sevalla/server.cjs');
const rows=[...html.matchAll(/<div class="coa-row coa-full" id="([a-z0-9-]+)" data-pid="(\d+)" data-coa="(PMS-\d+)"( data-pages="2")?[\s\S]*?<\/p><\/div>/g)].map(m=>({id:m[1],pid:Number(m[2]),coa:m[3],two:!!m[4],html:m[0]}));
test('15 certificates, each with its own product, link, PDF and picture',()=>{
 assert.equal(rows.length,15);for(const k of ['id','pid','coa'])assert.equal(new Set(rows.map(r=>r[k])).size,15,k);
 for(const r of rows){assert.ok(r.html.includes(`href="/img/coa/${r.coa}.pdf"`)&&r.html.includes(`coa-library?code=${r.coa}"`),r.id);
  assert.equal(fs.readFileSync(path.join(ROOT,'img/coa',r.coa+'.pdf')).subarray(0,5).toString(),'%PDF-');for(const s of r.two?['','-2']:[''])assert.ok(fs.statSync(path.join(ROOT,'img/coa',r.coa+s+'.webp')).size>20000,r.coa)}
 const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length)});
test('the counts on the page are the real counts',()=>{const list=html.slice(html.indexOf('id="coalist"'),html.indexOf('id="coaempty"')),n=rows.length+(list.match(/class="coa-cert"/g)||[]).length;assert.ok(html.includes(`${n} certificates.<br>`)&&html.includes(`<b>${n}</b>`),String(n))});
test('the page itself uses the store names only',()=>assert.ok(!/retatrutide|tirzepatide|eloralintide/i.test(html)));
test('a vial QR opens the certificate for that exact size; a size without one still opens its product',async t=>{
 const server=createServer({apiHandler:async e=>({statusCode:200,headers:{'Content-Type':'application/json'},body:JSON.stringify(e.queryStringParameters.route==='/catalog'?{products:[{id:141,name:'MOTS-C · 20 mg'},{id:133,name:'KPV · 5 mg',slug:'kpv'}]}:{})})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port,go=async p=>(await fetch(base+p,{redirect:'manual'})).headers.get('location');
 for(const r of rows)assert.equal(await go('/v/'+r.pid),'/coa.html#'+r.id);assert.equal(await go('/v/141'),'/coa.html#mots-c-20-mg');assert.equal(await go('/v/133'),'/store-next/p/kpv');
 const pdf=await fetch(base+'/img/coa/'+rows[0].coa+'.pdf');assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf')});
test('the held certificates are not on the site',()=>{for(const n of ['8822762420','8761789034','8763000917','8761598441','8761403934']){assert.ok(!html.includes(n),n);assert.ok(!fs.existsSync(path.join(ROOT,'img/coa','PMS-'+n+'.pdf')),n)}});
test('the stickers already printed open these: each size has both vial labels, with its own product QR',()=>{const L=JSON.parse(fs.readFileSync(path.join(ROOT,'label-library/labels.json'),'utf8')).labels;
 for(const r of rows){const two=L.filter(l=>l.product_id===r.pid&&['vial','vial15'].includes(l.kind||'vial'));assert.equal(two.length,2,r.id);for(const l of two)assert.equal(l.id.replace(/-ol1067$/,''),r.id,l.id)}});
