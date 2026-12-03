'use strict';
// Stone-cold copy on the shop's Mac (Jonah, 2 Dec 2026: "a place where all the updates and backups go to a stone cold available
// area on my computer so in case of shutdown, all of our orders and packing areas can still be used from the old recent data").
//
//   GET /backup/snapshot   header X-Backup-Key: <the key in BACKUP_KEY>
//
// The Mac helper calls this every minute and keeps the newest copy plus hourly and daily ones. Read-only: it never changes
// anything. Without BACKUP_KEY saved on the server it answers 503, so nothing is exposed by default. The answer has the same
// shape as a Management backup (products, orders, coupons, affiliates, manual_shipments, settings), so /admin/backup-import can
// load it straight into an empty database. Secrets are left out: customer password hashes, login and order tokens.
const crypto=require('crypto');
// Only true secrets are dropped (login/order tokens, password and code hashes, keys). Stripe session ids stay: the webhook needs them.
const SECRETISH=/^(password|passcode|secret|otp|pin)$|(^|_)(token|token_hash|password_hash|pass_hash|code_hash|pin_hash|otp_hash|secret|api_key|private_key)$/i;
function strip(v,depth=0){if(depth>8||v==null||typeof v!=='object')return v;if(Array.isArray(v))return v.map(x=>strip(x,depth+1));
 const out={};for(const [k,x] of Object.entries(v)){if(SECRETISH.test(k))continue;out[k]=strip(x,depth+1)}return out}
// Jonah saved it on Sevalla as BACKUPKEY (secret, 3 Dec 2026); either spelling works.
function keyOk(given){const want=String(process.env.BACKUP_KEY||process.env.BACKUPKEY||'').trim();if(want.length<32)return null;
 const a=crypto.createHash('sha256').update(String(given||'')).digest(),b=crypto.createHash('sha256').update(want).digest();return crypto.timingSafeEqual(a,b)}
async function snapshot(transaction,now){return transaction(async s=>{const list=async k=>{try{return await s.list(k)}catch{return []}},get=async(k,id)=>{try{return await s.get(k,id)}catch{return null}};
 const [products,orders,coupons,affiliates,manual_shipments,subscriptions,live_sessions,staffList]=await Promise.all(['products','orders','coupons','affiliates','manual_shipments','subscriptions','live_sessions','staff'].map(list));
 return strip({kind:'glow-store-snapshot',version:1,at:now,products,orders:orders.sort((a,b)=>(b.created||0)-(a.created||0)),coupons,affiliates,manual_shipments,subscriptions,live_sessions,
  staff:staffList.map(x=>({id:x.id,name:x.name,email:x.email,role:x.role})),settings:await get('settings','main'),incoming:await get('integrations','incoming'),incoming_received:await get('integrations','incoming_received')})})}
async function route(path,method,h,{transaction,now}){if(path!=='/backup/snapshot')return null;
 if(method!=='GET')return{status:405,headers:{},body:{error:'Method not allowed.'}};
 const ok=keyOk(h['x-backup-key']);if(ok===null)return{status:503,headers:{'Cache-Control':'no-store'},body:{error:'Backups are not switched on. Save BACKUP_KEY on the server first.'}};
 if(!ok)return{status:401,headers:{'Cache-Control':'no-store'},body:{error:'Wrong backup key.'}};
 return{status:200,headers:{'Cache-Control':'no-store'},body:await snapshot(transaction,now())}}
module.exports={route,strip,keyOk};
