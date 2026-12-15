'use strict';
// Email replies (Jonah, 15 Dec 2026): less robotic, never "you haven't been forgotten", old never-shipped boxes only when
// asked about, and AICAR / Glutathione known as pre-order only (read from the live Pre-order switch).
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-inbox-voice-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_SESSION_SECRET:'inbox-voice-fixture-session-secret-longer-32'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),ib=require('../../netlify/functions/lib/inbox-replies.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('the prompt bans "not forgotten" and only brings up old boxes when asked',()=>{
 assert.doesNotMatch(ib.VOICE,/they are not forgotten/);assert.match(ib.VOICE,/NEVER write "not forgotten"/);assert.match(ib.VOICE,/OLD BOXES THAT NEVER WENT OUT/);assert.match(ib.VOICE,/TALK LIKE A PERSON, NOT A SYSTEM/);
 assert.doesNotMatch(ib.REVIEW,/says they are not forgotten/);assert.match(ib.REVIEW,/Remove any "not forgotten"/)});
test('pre-order facts come from the products with the Pre-order switch on',async()=>{
 await transaction(async s=>{await s.put('products',24,{id:24,name:'AICAR · 50 mg',brand:'glow',active:1,preorder:true});await s.put('products',19,{id:19,name:'Glutathione · 1500 mg',brand:'glow',active:1,preorder:true});await s.put('products',5,{id:5,name:'BPC-157 · 10 mg',brand:'glow',active:1})});
 const f=await ib.preorderFacts();assert.match(f,/PRE-ORDER ONLY RIGHT NOW/);assert.match(f,/AICAR/);assert.match(f,/Glutathione/);assert.doesNotMatch(f,/BPC-157/);assert.match(f,/rest of that order ships now/)});
