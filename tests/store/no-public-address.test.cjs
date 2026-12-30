'use strict';
// Jonah, 28 Dec 2026: "take off our address on any website we have". No page the public can open names our street or town.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const R=path.join(__dirname,'../..'),OURS=/commerce\s+(ln|lane)|\bvalley\s+st(reet)?\b|\b30107\b|ball\s+ground/i;
test('no public page, store script or search tag names our street or town',()=>{
 const files=[...fs.readdirSync(R).filter(f=>/\.(html|txt|xml|js)$/.test(f)),...fs.readdirSync(path.join(R,'store-next')).filter(f=>/\.(html|js|css|json)$/.test(f)).map(f=>'store-next/'+f),'netlify/functions/lib/seo.cjs','netlify/functions/lib/brands.cjs','tools/sync-catalog.mjs'];
 assert.ok(files.length>20);for(const f of files){const m=fs.readFileSync(path.join(R,f),'utf8').match(OURS);assert.equal(m&&f+': '+m[0],null)}});
