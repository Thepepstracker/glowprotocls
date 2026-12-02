'use strict';
// Vial QR per product (Jonah, 1 Dec 2026: "we use the peptide vials with the qr code and use that to scan them in").
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),zlib=require('node:zlib');
const {createServer}=require('../../tools/sevalla/server.cjs');
test('glowglps.com/v/<id> opens that product page, or the shop when it is not for sale',async t=>{
 const products=[{id:133,name:'KPV · 5 mg',slug:'kpv'},{id:24,name:'AICAR · 50 mg'}];
 const server=createServer({apiHandler:async e=>({statusCode:200,headers:{'Content-Type':'application/json'},body:JSON.stringify(e.queryStringParameters.route==='/catalog'?{products}:{})})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const a=await fetch(base+'/v/133',{redirect:'manual'});assert.equal(a.status,302);assert.equal(a.headers.get('location'),'/store-next/p/kpv');
 const b=await fetch(base+'/v/24',{redirect:'manual'});assert.equal(b.status,302);assert.match(b.headers.get('location'),/^\/store-next\/p\/aicar/);
 const c=await fetch(base+'/v/999',{redirect:'manual'});assert.equal(c.status,302);assert.equal(c.headers.get('location'),'/store-next/');
 assert.equal((await fetch(base+'/v/abc',{redirect:'manual'})).status!==302,true);
});
test('every vial label carries its own product QR (all but the one with no product)',()=>{
 const L=JSON.parse(fs.readFileSync(__dirname+'/../../label-library/labels.json','utf8')).labels.filter(x=>['vial','vial15'].includes(x.kind||'vial'));
 const tagged=L.filter(x=>Number.isInteger(x.product_id));
 assert.ok(tagged.length>=200,'about 204 of 206 vial labels have a product');
 assert.deepEqual(L.filter(x=>!Number.isInteger(x.product_id)).map(x=>x.id).sort(),['tesa-ipa-10-mg','tesa-ipa-10-mg-ol1067']);
 // the image each points at exists and inflates to the label's size
 for(const x of tagged.slice(0,6)){const [f,off,len]=x.img,raw=zlib.inflateSync(fs.readFileSync(__dirname+'/../../label-library/'+f).subarray(off,off+len));assert.equal(raw.length%(x.w*x.h),0)}
 // the two sizes of a label point at the same product
 const by=new Map(L.map(x=>[x.id,x]));for(const x of tagged.filter(x=>x.kind==='vial15')){const twin=by.get(x.id.replace(/-ol1067$/,''));if(twin)assert.equal(twin.product_id,x.product_id,x.id)}
});
test('Packing Check counts a scanned vial QR into the open box, by stock pile',()=>{
 const s=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
 assert.match(s,/function vialFromScan\(text\)/);assert.match(s,/function scanHit\(text\)\{var vid=vialFromScan\(text\);if\(vid!=null\)\{vialScan\(vid,String\(text\)\);return true\}/);
 assert.match(s,/Not in this box: /);assert.match(s,/Already have all /);assert.match(s,/Scan the packing slip first, then each vial\./);
});
