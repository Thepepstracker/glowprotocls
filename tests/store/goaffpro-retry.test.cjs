'use strict';
// A sale GoAffPro refused once is tried again (Jonah, 19 Dec 2026: Natasha Decker's GLP-E4CACE439C stayed "failed").
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-gar-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_SESSION_SECRET:'goaffpro-retry-tests-session-secret-32',STORE_EMAIL_ENABLED:'0'});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const {transaction}=require('../../netlify/functions/lib/store-db.cjs');
const api=require('../../netlify/functions/lib/goaffpro.cjs'),go=require('../../netlify/functions/lib/goaffpro-orders.cjs');
const T=Math.floor(Date.now()/1000);
const order=(id,x={})=>({id,brand:'glow',is_test:false,status:'shipped',paid:T-86400,created:T-86400,affiliate:'natasha-decker',goaffpro_affiliate_id:'111',customer:{email:'buyer@x.test'},items:[{id:1,name:'BPC',quantity:1,price:4200,amount:4200}],subtotal:4200,discount:0,shipping:0,tax:0,total:4200,goaffpro_status:'failed',goaffpro_message:'Affiliate email is unavailable.',...x});
test('failed sales are sent again once GoAffPro answers; self-purchases and recent tries are left alone',async()=>{
 await transaction(async s=>{for(const o of [order('GLP-NATASHA001'),order('GLP-SELFBUY001',{goaffpro_message:'Self-purchase detected. This order is not eligible for affiliate commission.'}),order('GLP-TRIEDNOW01')])await s.put('orders',o.id,o);
  await s.put('outbox','goaffpro-GLP-TRIEDNOW01',{id:'goaffpro-GLP-TRIEDNOW01',status:'failed',attempts:1,checked_at:T-60})});
 const sent=[];let posted=false;
 api.request=async(p,body)=>{if(p.startsWith('/admin/orders?number='))return{orders:posted?[{id:9,number:'GLP-NATASHA001',affiliate_id:'111',total:42,subtotal:42,status:'approved'}]:[]};
  if(p.startsWith('/admin/affiliates?'))return{affiliates:[{id:111,status:'approved',email:'natasha@x.test'}]};
  if(p==='/admin/orders'){sent.push(body.order.number);posted=true;return{ok:true}}throw new Error('unexpected '+p)};
 const r=await go.retryFailed(5,T);
 assert.deepEqual(r,[{id:'GLP-NATASHA001',status:'synced'}],'only the real failure is retried');
 assert.deepEqual(sent,['GLP-NATASHA001']);
 const o=await transaction(s=>s.get('orders','GLP-NATASHA001'));assert.equal(o.goaffpro_status,'synced');
 assert.deepEqual(await go.retryFailed(5,T),[],'nothing left to retry');
});
