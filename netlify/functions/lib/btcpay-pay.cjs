'use strict';
// Bitcoin at glowglps.com checkout through BTCPay (Jonah, 8 Dec 2026: "lets add bitcoin payments to glowglps.com";
// "5% off like Zelle"; "auto when synced"). The BTCPay connection is the one made in Supplier sites (supply-sites.cjs).
// Bitcoin shows at checkout by itself once BTCPay says its node is fully synced: before that it could not see payments.
// The server keeps only a watch-only wallet; this code can make and read invoices, never move money.
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
let fetchHook=null;const http=(u,o)=>(fetchHook||fetch)(u,o);
let health={at:0,synced:false,checking:null};
// BTCPay's public health check: {"synchronized": true} once the node has caught up.
async function checkHealth(url){try{const r=await http(url.replace(/\/$/,'')+'/api/v1/health',{signal:AbortSignal.timeout(4000)});const j=r.ok?await r.json().catch(()=>null):null;health={at:now(),synced:!!(j&&j.synchronized===true),checking:null}}catch{health={at:now(),synced:false,checking:null}}return health.synced}
// For the catalog: answers from memory right away and refreshes in the background (never slows a page down).
function availableCached(st){if(!st)return false;if(now()-health.at>300&&!health.checking)health.checking=checkHealth(st.btcpay.url).catch(()=>false);return health.synced}
async function available(st){if(!st)return false;if(now()-health.at>300)await checkHealth(st.btcpay.url);return health.synced}
const dollars=c=>(c/100).toFixed(2);
async function createInvoice(supply,st,o,cents,origin){return supply.btcApi(st,'POST','/api/v1/stores/'+encodeURIComponent(st.btcpay.store_id)+'/invoices',{
 amount:dollars(cents),currency:'USD',
 metadata:{orderId:o.id,source:'glow-store',itemDesc:(()=>{try{const b=require('./brands.cjs');return b.paymentLabel(b.orderBrand(o))}catch{return 'Glow Lab'}})()+' order '+o.id,buyerEmail:o.customer&&o.customer.email||undefined},
 checkout:{redirectURL:(()=>{try{return require('./store-email.cjs').viewLink(o)}catch{return null}})()||origin.replace(/\/$/,'')+'/store-next/',redirectAutomatically:true,expirationMinutes:60,monitoringMinutes:1440}})}
async function getInvoice(supply,st,id){return supply.btcApi(st,'GET','/api/v1/stores/'+encodeURIComponent(st.btcpay.store_id)+'/invoices/'+encodeURIComponent(id))}
// What BTCPay's invoice means for the order. Paid only when settled for the full amount.
function verdict(inv){const S=String(inv&&inv.status||''),A=String(inv&&inv.additionalStatus||'');
 if(S==='Settled'&&A!=='PaidPartial')return 'paid';if(S==='Processing')return 'confirming';if(S==='Expired'&&A==='PaidPartial')return 'partial';if(S==='Expired'&&A==='PaidLate')return 'paid';if(S==='Expired')return 'expired';if(S==='Invalid')return 'invalid';return 'waiting'}
module.exports={available,availableCached,createInvoice,getInvoice,verdict,_setFetch:f=>{fetchHook=f},_reset:()=>{health={at:0,synced:false,checking:null}},_health:v=>{health={at:now(),synced:!!v,checking:null}}};
