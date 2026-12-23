'use strict';
// A voided label that was already printed must not keep its new label from printing (Nikki M., 23 Dec 2026).
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-pf-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'pf-owner-password',STORE_SESSION_SECRET:'print-feed-rebuy-session-secret-32ch',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),feed=require('../../netlify/functions/lib/print-feed.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const T=Math.floor(Date.now()/1000);feed._from(0);
feed._setFetch(async()=>({ok:true,arrayBuffer:async()=>Buffer.from('%PDF-1.4 test')}));
const order=(id,made,url)=>({id,is_test:false,brand:'glow',status:'shipped',created:T-90000,paid:T-90000,customer:{name:'Test Buyer',email:'t@example.org',address:'1 Main',city:'Foster',state:'KY',zip:'41043'},items:[],subtotal:0,total:0,shipment:{tracking:'9305',label_created_at:made,label_url:url}});
const U=n=>'https://api.goshippo.com/'+n+'.pdf';
test('the new label prints once after a void; a label that did print is not sent again',async()=>{
 await transaction(async s=>{
  await s.put('orders','GLP-REBUY',order('GLP-REBUY',T-120,U('new')));
  await s.put('print_log','GLP-REBUY',{id:'GLP-REBUY',label:{at:T-80000,count:1}});
  await s.put('print_feed','GLP-REBUY',{id:'GLP-REBUY',kind:'order',order_id:'GLP-REBUY',label_url:U('old'),created:T-80000,status:'printed',tries:1});
  await s.put('orders','GLP-DONE',order('GLP-DONE',T-120,U('done')));
  await s.put('print_log','GLP-DONE',{id:'GLP-DONE',label:{at:T-60,count:1}})});
 assert.deepEqual((await feed.jobs()).map(j=>j.id),['GLP-REBUY']);
 await feed.done('GLP-REBUY',true,'',true);
 assert.deepEqual(await feed.jobs(),[],'printed once, never again')});
