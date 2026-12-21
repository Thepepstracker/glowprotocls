'use strict';
// Glow remembers an influencer's link for 30 days, like Zader (Jonah, 19 Dec 2026: commission for their sales).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/../../store-next/app.js','utf8');
const line=p=>src.split('\n').find(l=>l.startsWith(p));
function setup(brand,path='/store-next/natasha-decker',search=''){const ls=new Map(),ss=new Map();const store=m=>({getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)});
 const ctx=vm.createContext({localStorage:store(ls),sessionStorage:store(ss),location:{pathname:path,search},URLSearchParams,JSON,Date,state:{affiliate:''},BR:()=>({id:brand})});
 vm.runInContext([line('const refKey='),line('function staffReferralGuard('),line('function nativeRestoreReferral('),line('function nativeRememberReferral(')].join('\n'),ctx);return{ctx,ls,ss}}
test('a Glow link is kept for 30 days and brings the influencer back on the next visit',()=>{
 const a=setup('glow');a.ctx.state.affiliate='natasha-decker';vm.runInContext('nativeRememberReferral()',a.ctx);
 const saved=JSON.parse(a.ls.get('glow_referral_30d'));assert.equal(saved.slug,'natasha-decker');assert.ok(saved.expires>Date.now()+29*86400000);
 const b=setup('glow','/store-next/');b.ls.set('glow_referral_30d',JSON.stringify(saved));vm.runInContext('nativeRestoreReferral()',b.ctx);
 assert.equal(b.ss.get('glow_customer_store'),'natasha-decker','next day, new tab: still credited');
 const c=setup('glow','/store-next/');c.ls.set('glow_referral_30d',JSON.stringify({slug:'natasha-decker',expires:Date.now()-1}));vm.runInContext('nativeRestoreReferral()',c.ctx);
 assert.equal(c.ss.get('glow_customer_store'),undefined);assert.equal(c.ls.has('glow_referral_30d'),false,'expired after 30 days');
});

test('a phone or computer signed in to Management never keeps or uses a remembered storefront (21 Dec 2026)',()=>{
 const a=setup('glow','/store-next/');a.ctx.state.canOrderForCustomer=true;a.ls.set('glow_referral_30d',JSON.stringify({slug:'alicia-gentle',expires:Date.now()+9e8}));a.ss.set('glow_customer_store','alicia-gentle');
 vm.runInContext('nativeRestoreReferral()',a.ctx);assert.equal(a.ls.has('glow_referral_30d'),false,'memory wiped');assert.equal(a.ss.has('glow_customer_store'),false,'home page is plain Glow');
 const b=setup('glow','/store-next/alicia-gentle');b.ctx.state.canOrderForCustomer=true;b.ctx.state.affiliate='alicia-gentle';vm.runInContext('nativeRememberReferral()',b.ctx);assert.equal(b.ls.has('glow_referral_30d'),false,'opening her link to check it is not remembered');
 const c=setup('glow','/store-next/');c.ls.set('glow_referral_30d',JSON.stringify({slug:'alicia-gentle',expires:Date.now()+9e8}));vm.runInContext('nativeRestoreReferral()',c.ctx);assert.equal(c.ss.get('glow_customer_store'),'alicia-gentle','a shopper who came by her link is still credited');
});
