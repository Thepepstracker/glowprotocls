'use strict';
// Phone link for Packing Check (Jonah, 17 Dec 2026: "the computer and phone will connect as one device, all you have to do is
// scan the qr code on the computer to link then from there you use your phone to scan the packages").
// The computer opens a link and shows a QR. The phone scans it with its camera, opens /store-next/scan.html, and becomes the
// computer's scanner: every code it reads goes to the computer, which runs the box check exactly as its own camera would
// (scan the slip → scan each vial → scan the shipping label = box done), and sends back what to show on the phone (the box,
// what's still missing, green or red). Sprays and serums have no QR, so they are tapped off on the phone.
//
// Links live in this process's memory, not in the database: scans move many times a minute while packing, and every database
// call takes the store-wide lock. A restart or deploy drops the links; both screens then say to link again.
// The QR code is good for 10 minutes and for one phone. The phone then holds its own token, good for 14 hours, which can only
// send scans to this one link and read its box, nothing else in the store.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs');
const now=()=>Date.now();
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const rand=n=>crypto.randomBytes(n).toString('base64url');
const PAIR_MS=10*60*1000,PHONE_MS=14*3600*1000,WAIT_MS=20000,MAX_LINKS=20,MAX_EVENTS=200;
const links=new Map(); // id -> link
const sha=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
function prune(t=now()){for(const [id,l] of links){const dead=l.ended||(t-l.created>PHONE_MS+PAIR_MS)||(!l.phone&&t-l.created>PAIR_MS&&t-l.comp_seen>PAIR_MS);if(dead){wake(l,'comp');wake(l,'phone');links.delete(id)}}
 while(links.size>MAX_LINKS){const oldest=[...links.values()].sort((a,b)=>a.created-b.created)[0];links.delete(oldest.id)}}
function wake(l,side){const w=l.waiters[side];l.waiters[side]=[];for(const f of w){try{f()}catch{}}}
function waitFor(l,side,ready,ms){if(ready())return Promise.resolve();return new Promise(res=>{let done=false;const fin=()=>{if(done)return;done=true;clearTimeout(t);res()};const t=setTimeout(fin,ms);l.waiters[side].push(fin)})}
const clip=(v,n)=>String(v??'').replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,n);
function phoneInfo(l,t=now()){return l.phone?{joined:l.phone.joined,seen:l.phone.seen,live:t-l.phone.seen<45000,name:l.phone.name}:null}
function compView(l,after){const t=now();return{id:l.id,events:l.events.filter(e=>e.seq>after),seq:l.seq,phone:phoneInfo(l,t),pairing:!l.phone&&t-l.created<PAIR_MS,ended:!!l.ended}}
// The state the computer publishes is drawn on the phone as text only. Keep it small and plain.
function cleanState(s){s=s&&typeof s==='object'?s:{};const box=s.box&&typeof s.box==='object'?s.box:null;
 return{step:['slip','items','label','done'].includes(s.step)?s.step:'slip',
  msg:s.msg?{t:clip(s.msg.t,240),cls:['good','bad',''].includes(s.msg.cls)?s.msg.cls:'',n:Number(s.msg.n)||0}:null,
  packed:Math.max(0,Math.min(9999,Number(s.packed)||0)),
  box:box?{id:clip(box.id,20),name:clip(box.name,60),have:Number(box.have)||0,total:Number(box.total)||0,label:!!box.label,
   items:(Array.isArray(box.items)?box.items:[]).slice(0,40).map(i=>({n:clip(i.n,80),want:Math.max(0,Math.min(999,Number(i.want)||0)),got:Math.max(0,Math.min(999,Number(i.got)||0)),tap:!!i.tap})),
   waits:(Array.isArray(box.waits)?box.waits:[]).slice(0,10).map(w=>clip(w,120))}:null}}
function byToken(token){const k=sha(token||'');for(const l of links.values())if(l.phone&&l.phone.hash===k&&!l.ended){if(now()-l.phone.joined>PHONE_MS){l.ended=true;continue}return l}return null}

async function route(path,body,h,method,{session}){
 if(!path.startsWith('/admin/packing/link')&&!path.startsWith('/packing/link'))return null;
 const ok=b=>({status:200,headers:{'Cache-Control':'no-store'},body:b});
 if(method!=='POST')bad('Not found.',404);body=body||{};prune();
 // ---- the phone (no store sign-in: the token from the QR is its pass) ----
 if(path==='/packing/link/join'){const code=String(body.code||'').trim();if(!/^[A-Za-z0-9_-]{20,40}$/.test(code))bad('That link code is not right. Scan the QR on the computer again.',400);
  const l=[...links.values()].find(x=>x.code_hash===sha(code)&&!x.ended);
  if(!l||now()-l.created>PAIR_MS||l.code_used)bad('This link code has run out. On the computer, tap “Link phone” again and scan the new code.',410);
  const token=rand(24);l.code_used=true;l.phone={hash:sha(token),joined:now(),seen:now(),name:clip(body.name||'Phone',30)};wake(l,'comp');
  return ok({token,id:l.id,state:l.state,v:l.state_v})}
 if(path==='/packing/link/scan'||path==='/packing/link/wait'||path==='/packing/link/leave'){const l=byToken(String(body.token||''));
  if(!l)bad('This phone isn’t linked any more. Scan the QR on the computer again.',401);l.phone.seen=now();
  if(path==='/packing/link/leave'){l.phone=null;l.code_used=true;wake(l,'comp');return ok({ok:true})}
  if(path==='/packing/link/scan'){const kind=['scan','tap','cmd'].includes(body.kind)?body.kind:'scan';
   const t=now();l.rate=(l.rate||[]).filter(x=>t-x<1000);if(l.rate.length>=12)bad('Too many scans at once. Slow down a little.',429);l.rate.push(t);
   const e={seq:++l.seq,kind,at:t,text:clip(body.text,300),name:clip(body.name,80),delta:Math.max(-1,Math.min(1,Number(body.delta)||0)),cmd:['cancel','finish','all'].includes(body.cmd)?body.cmd:''};
   if(kind==='scan'&&!e.text)bad('Nothing was scanned.');l.events.push(e);if(l.events.length>MAX_EVENTS)l.events.splice(0,l.events.length-MAX_EVENTS);wake(l,'comp');
   return ok({ok:true,seq:e.seq,computer:now()-l.comp_seen<30000})}
  // wait: answer at once if the computer has published something newer, else hold up to 20 s.
  const v=Number(body.v)||0;await waitFor(l,'phone',()=>l.state_v>v||l.ended,Math.min(WAIT_MS,Math.max(0,body.ms===undefined?WAIT_MS:Number(body.ms)||0)));
  if(l.phone)l.phone.seen=now();return ok({state:l.state,v:l.state_v,computer:now()-l.comp_seen<30000,ended:!!l.ended})}
 if(path.startsWith('/packing/link'))bad('Not found.',404);
 // ---- the computer (store sign-in) ----
 const who=await transaction(async s=>{const sid=await session(s,h);return (await s.get('sessions',sid))?.staff_id||'owner'});
 if(path==='/admin/packing/link'){const code=rand(24),id='L'+rand(9);const l={id,code_hash:sha(code),created:now(),comp_seen:now(),by:clip(who,30),events:[],seq:0,state:null,state_v:0,phone:null,waiters:{comp:[],phone:[]}};
  links.set(id,l);prune();return ok({id,code,url:'/store-next/scan.html#k='+code,expires_in:Math.round(PAIR_MS/1000)})}
 const l=links.get(String(body.id||''));if(!l||l.ended)bad('This phone link has ended. Tap “Link phone” to make a new one.',410);l.comp_seen=now();
 if(path==='/admin/packing/link/poll'){const after=Number(body.after)||0;await waitFor(l,'comp',()=>l.seq>after||l.ended,Math.min(WAIT_MS,Math.max(0,body.ms===undefined?WAIT_MS:Number(body.ms)||0)));l.comp_seen=now();return ok(compView(l,after))}
 if(path==='/admin/packing/link/state'){l.state=cleanState(body.state);l.state_v++;wake(l,'phone');return ok({v:l.state_v})}
 if(path==='/admin/packing/link/end'){l.ended=true;wake(l,'comp');wake(l,'phone');links.delete(l.id);return ok({ok:true})}
 bad('Not found.',404)}

module.exports={route,cleanState,_links:links,_reset:()=>links.clear(),PAIR_MS};
