'use strict';
// Glow Partners: an alert on the affiliate's phone for each new sale (Jonah, 6 Dec 2026: "smart alerts" for all three
// apps). The partner turns it on in the app (Me tab). Every 5 minutes the GoAffPro copy the app already reads is checked;
// a sale not seen before for that affiliate sends "New sale 🎉 · <first name> · $X commission". The first check only
// remembers what is already there, so nothing old is sent. Glow Partners only (Zader Partners has no GoAffPro feed).
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const okEndpoint=e=>{try{const u=new URL(e);return u.protocol==='https:'&&e.length<=1000}catch{return false}};
const money=c=>'$'+((c||0)/100).toFixed(2);
const first=n=>String(n||'').trim().split(/\s+/)[0].replace(/[^\p{L}'-]/gu,'').slice(0,20)||'Someone';
const EVERY=300;let last=0;

async function route(s,a,path,body){
 const sub=body?.subscription||{},e=String(sub.endpoint||body?.endpoint||'');
 if(path==='/partner/push/key')return{public:(await require('./web-push.cjs').keys(s)).public};
 if(path==='/partner/push/subscribe'){if(a.program==='zader')fail('Sale alerts are coming to Zader Partners later.',400);
  if(!okEndpoint(e)||typeof sub.keys?.p256dh!=='string'||typeof sub.keys?.auth!=='string'||sub.keys.p256dh.length>200||sub.keys.auth.length>100)fail('This phone could not be set up for alerts.');
  const id=hash(e).slice(0,40);await s.put('partner_push_subs',id,{id,endpoint:e,keys:{p256dh:sub.keys.p256dh,auth:sub.keys.auth},gid:a.id,created:now()});return{ok:true,on:true}}
 if(path==='/partner/push/status'){const x=okEndpoint(e)&&await s.get('partner_push_subs',hash(e).slice(0,40));return{on:!!(x&&x.gid===a.id)}}
 if(path==='/partner/push/unsubscribe'){const id=hash(e).slice(0,40),x=await s.get('partner_push_subs',id);if(x&&x.gid===a.id)await s.remove('partner_push_subs',id);return{ok:true,on:false}}
 fail('Endpoint not found.',404)}

async function tick({force=false,refresh=()=>require('./partners.cjs').refresh(false),push=require('./web-push.cjs')}={}){
 if(!force&&Date.now()-last<EVERY*1000)return{status:'waiting'};last=Date.now();
 const subs=await transaction(s=>s.list('partner_push_subs'));if(!subs.length)return{status:'no_phones'};
 const cache=await refresh();const gids=new Set(subs.map(x=>x.gid));
 const due=await transaction(async s=>{const st=await s.get('integrations','partner-push-state')||{id:'partner-push-state',seen:{}};const out=[];
  for(const gid of gids){const mine=(cache.orders||[]).filter(o=>o.affiliate_id===gid&&o.status!=='rejected'&&(o.created||0)>now()-30*86400);const seen=new Set(st.seen[gid]||[]);
   if(st.seen[gid])for(const o of mine)if(!seen.has(o.id))out.push({gid,o});
   st.seen[gid]=[...new Set([...(st.seen[gid]||[]),...mine.map(o=>o.id)])].slice(-300)}
  st.checked=now();await s.put('integrations','partner-push-state',st);return out});
 let sent=0;for(const {gid,o} of due.slice(0,20)){const r=await push.sendTo('partner_push_subs',x=>x.gid===gid,{title:'New sale 🎉'+(o.commission?' · '+money(o.commission)+' for you':''),body:first(o.buyer)+' just ordered'+(o.items&&o.items[0]?' '+String(o.items[0].name||'').slice(0,40)+(o.items.length>1?' + more':''):'')+'. Tap to say thank you.',url:'/store-next/partners.html?app=1',tag:'sale-'+o.id,badge:1});sent+=r.sent||0}
 return{status:'ok',new:due.length,sent}}

module.exports={route,tick};
