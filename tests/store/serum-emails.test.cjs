'use strict';
// The emailer answers serum, mini and gift-set questions fully (Jonah, 11 Dec 2026: "understanding the contents in the
// mantel minis and everything like that, so that the emailer is actually helpful ... the serums and everything but not
// the peptides").
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'serum-mail-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_SESSION_SECRET:'fixture-serum-mail-secret-long-enough'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),bot=require('../../netlify/functions/lib/chatbot.cjs'),inbox=require('../../netlify/functions/lib/inbox-replies.cjs');
test.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('setup: serums, the five 1 mL minis (never sold alone), The Mantel Minis, a gift box and a research set',async()=>{await transaction(async s=>{const put=(id,p)=>s.put('products',id,{id,brand:'glow',active:1,stock:20,price:3000,...p});
 await put(32,{name:'Protocol 01 · 15 mL / 0.5 oz',size:'15 mL / 0.5 oz',sku:'protocol-01-15-ml-0-5-oz',slug:'protocol-01',price:2400});await put(34,{name:'Protocol 02 · 15 mL',size:'15 mL',sku:'protocol-02-15-ml',slug:'protocol-02'});
 await put(35,{name:'Glow Eyes · 0.34 fl oz / 10 mL',size:'0.34 fl oz / 10 mL',sku:'glow-eyes-0-34-fl-oz-10-ml',slug:'glow-eyes',stock:0});await put(37,{name:'Rose Recovery Mist · 60 mL',size:'60 mL',sku:'rose-recovery-mist-60-ml',slug:'rose-recovery-mist'});
 await put(39,{name:'Cu-Hair 02 · 30 mL',size:'30 mL',sku:'cu-hair-02-30-ml',slug:'cu-hair-02'});await put(1,{name:'BPC-157 · 10 mg',size:'10 mg',sku:'bpc-157-10mg'});await put(2,{name:'Mito-31 · 10 mg',size:'10 mg',sku:'mito-31-10mg'});
 for(const [id,n,k] of [[310,'Protocol 01','protocol-01'],[311,'Protocol 02','protocol-02'],[312,'Rose Recovery Mist','rose-recovery-mist'],[313,'Cu-Hair 02','cu-hair-02'],[314,'Glow Eyes','glow-eyes']])await put(id,{name:n+' · 1 mL mini',sku:'bf-mini-'+k,active:0,price:0});
 await put(325,{name:'The Mantel Minis · 5 minis',sku:'bf-the-mantel-minis',price:2000,components:[310,311,312,313,314].map(id=>({id,qty:1}))});
 await put(320,{name:'Angel’s Wings Duo',sku:'bf-angels-wings-duo',price:6800,regular_price:11299,components:[{id:32,qty:1},{id:35,qty:1}]});
 await put(326,{name:'Mito-31 · 2-vial set',sku:'bf-mito-31-2-vial-set',price:4900,components:[{id:2,qty:2}]})})});
test('the facts name every mini in The Mantel Minis, give each serum its use, storage and comparison, and stay quiet on peptide use',async()=>{const f=await bot.serumFacts();
 assert.match(f,/The Mantel Minis · 5 minis: \$20\.00 in stock[^\n]*\n  Inside: 1 × Protocol 01 · 1 mL mini, 1 × Protocol 02 · 1 mL mini, 1 × Rose Recovery Mist · 1 mL mini, 1 × Cu-Hair 02 · 1 mL mini, 1 × Glow Eyes · 1 mL mini/);
 assert.match(f,/Angel’s Wings Duo: \$68\.00 \(was \$112\.99\) SOLD OUT/,'a box is sold out when one of its serums is');assert.match(f,/Inside: 2 × Mito-31 · 10 mg/);
 assert.match(f,/\* Protocol 01 \(Face serum, for: Face, neck and chest\)\n  About: A lightweight, leave-on serum/);assert.match(f,/How to use: Apply a few drops to clean, dry skin once or twice a day[^\n]*Patch test first\./);
 assert.match(f,/Compared: Cu-Hair 02 is the multi-ingredient scalp serum/);assert.match(f,/Glow Eyes[^\n]*\n[\s\S]*?On sale now: 0\.34 fl oz \/ 10 mL: \$30\.00 SOLD OUT/);assert.match(f,/Patch test recommended/);
 assert.ok(!/BPC-157/.test(f.split('SETS AND GIFT BOXES')[0]),'no peptide in the serum list');assert.ok(!/dos(e|ing)|inject|reconstitut/i.test(f),'nothing about peptide use')});
test('the search finds the set by name and by what is inside, and hands over whats_inside and how to use',async()=>{const ctx={seen:[],show:[]};
 const r=await bot.runTool('find_products',{query:'mantel minis'},ctx);const m=r.products[0];assert.equal(m.id,325);assert.equal(m.whats_inside.length,5);assert.match(m.whats_inside.join(),/Glow Eyes · 1 mL mini/);
 assert.ok((await bot.runTool('find_products',{query:'gift set glow eyes'},ctx)).products.some(p=>p.id===320));
 const p1=(await bot.runTool('find_products',{query:'protocol 01'},ctx)).products.find(p=>p.id===32);assert.match(p1.how_to_use,/once or twice a day/);assert.equal(p1.for,'Face, neck and chest');assert.match(p1.storage,/cool and dark/);
 assert.ok(!(await bot.runTool('find_products',{query:'mantel minis'},ctx)).products.some(p=>p.id===310),'minis are never offered on their own')});
test('the emailer is told to answer serum and set questions in full, the peptide rule stays, and the final check allows serum directions',()=>{
 const voice=fs.readFileSync(path.join(__dirname,'../../netlify/functions/lib/inbox-replies.cjs'),'utf8');assert.match(voice,/SERUMS, GIFT SETS AND MINIS: ANSWER FULLY/);assert.match(voice,/name every mini/);assert.match(voice,/RESEARCH-USE RULE \(never break it\)/);
 assert.match(inbox.REVIEW,/For Glow serums, the lip balm and the mist, the cosmetic facts in GLOW SERUMS/);assert.match(inbox.REVIEW,/No dosing, use, injection, reconstitution, health, medical, weight-loss or anti-aging content for peptides/)});
test('try a question: the owner sees the reply the emailer would send, with the serum facts in front of it, and nothing is sent',async()=>{const calls=[];process.env.ANTHROPIC_API_KEY='fixture-key';
 inbox._setFetch(async(url,opts={})=>{if(!/api\.anthropic\.com/.test(String(url)))throw new Error('nothing else may be called: '+url);const b=JSON.parse(opts.body);calls.push(b);
  const out=b.tools&&b.tools[0]&&b.tools[0].name==='verdict'?{stop_reason:'tool_use',content:[{type:'tool_use',id:'v1',name:'verdict',input:{ok:true}}]}:{stop_reason:'tool_use',content:[{type:'tool_use',id:'r1',name:'send_reply',input:{body:'Hey there! The Mantel Minis has five 1 mL minis: Protocol 01, Protocol 02, Rose Recovery Mist, Cu-Hair 02 and Glow Eyes.',needs_jonah:false,reason:'',situation:'Asks what is in The Mantel Minis',kind:'product_question',urgency:'later',reply_type:'answer'}}]};
  return{ok:true,status:200,json:async()=>out,text:async()=>JSON.stringify(out)}});
 const r=await inbox.tryQuestion({question:'What comes in the mantel minis?'});assert.equal(r.result,'send');assert.match(r.final,/five 1 mL minis/);assert.equal(r.needs_jonah,false);
 const sys=JSON.stringify(calls[0].system);assert.match(sys,/The Mantel Minis · 5 minis/);assert.match(sys,/Glow Eyes · 1 mL mini/);assert.match(sys,/SERUMS, GIFT SETS AND MINIS: ANSWER FULLY/);
 assert.match(JSON.stringify(calls[1].system),/The Mantel Minis · 5 minis/,'the final check sees them too');assert.match(JSON.stringify(calls[1].messages),/PRODUCT LOOKUPS/);await assert.rejects(inbox.tryQuestion({question:''}),/Type a question/)});
test('the final check sees what the writer looked up, so it never strips a real price or stock line (live 11 Dec: it removed real BPC-157 prices)',async()=>{const calls=[];let n=0;
 inbox._setFetch(async(url,opts={})=>{const b=JSON.parse(opts.body);calls.push(b);const tool=(name,input)=>({stop_reason:'tool_use',content:[{type:'tool_use',id:'t'+(++n),name,input}]});
  const out=b.tools&&b.tools[0]&&b.tools[0].name==='verdict'?tool('verdict',{ok:true}):calls.filter(c=>!(c.tools&&c.tools[0]&&c.tools[0].name==='verdict')).length===1?tool('find_products',{query:'BPC-157'}):tool('send_reply',{body:'Hey there! BPC-157 10 mg is $30.00 and in stock. I can\'t advise on use.',needs_jonah:false,reason:'',situation:'Asks about BPC-157',kind:'product_question',urgency:'later',reply_type:'answer'});
  return{ok:true,status:200,json:async()=>out,text:async()=>JSON.stringify(out)}});
 const r=await inbox.tryQuestion({question:'How much is BPC-157?'});assert.equal(r.result,'send');const rv=calls.find(c=>c.tools&&c.tools[0]&&c.tools[0].name==='verdict');
 const m=JSON.stringify(rv.messages);assert.match(m,/PRODUCT LOOKUPS/);assert.match(m,/BPC-157 · 10 mg/);assert.match(m,/\$30\.00/);assert.match(inbox.REVIEW,/A price, stock status or link that is in those is a real fact: keep it/)});
