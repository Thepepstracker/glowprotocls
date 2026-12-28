'use strict';
// Photo search in the vision board studio (Jonah, 27 Dec 2026: "implement the search engine of google to help them put in photos").
// Google's image search for websites is closed to new sites and ends 1 Jan 2027, and most of what it finds may not be printed for
// sale. This uses Pexels: free photos that may be printed once they are part of a design (never a lone photo sold as it is; the
// studio stops that). Pexels asks for a visible link to them, a photographer credit, and 200 searches an hour by default.
//  - PEXELS_API_KEY (Sevalla) turns it on. Without it the studio does not show the search.
//  - Same search again within a day comes from memory. The chosen photo comes through here, so the page can draw it on the board.
const {rate}=require('./customer-accounts.cjs');
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const API='https://api.pexels.com/v1/',HOST='images.pexels.com',DAY=864e5,PER=24,MAX_PAGE=5,MAX_BYTES=9e6,LONG=3000;
const BUSY='Photo search is busy right now. Try again in a little while, or add your own photos.';
const key=()=>String(process.env.PEXELS_API_KEY||'').trim(),ready=()=>key().length>20;
const seen=new Map();
const keep=(k,v)=>{seen.delete(k);seen.set(k,{at:Date.now(),v});while(seen.size>500)seen.delete(seen.keys().next().value)};
const recall=k=>{const x=seen.get(k);if(!x||Date.now()-x.at>DAY)return null;return x.v};
const photoUrl=v=>{try{const u=new URL(String(v));return u.protocol==='https:'&&u.hostname===HOST?u:null}catch{return null}};
const pexelsPage=v=>/^https:\/\/www\.pexels\.com\/[\w@./%-]*$/.test(String(v))?String(v):'https://www.pexels.com/';
async function ask(path){let r;try{r=await fetch(API+path,{headers:{Authorization:key()},signal:AbortSignal.timeout(9000)})}catch{fail(BUSY,503)}
 if(!r.ok){if(r.status!==429&&r.status!==404)console.error('Photo search failed.',{status:r.status});fail(BUSY,503)}return r.json()}
const small=p=>{const t=photoUrl(p&&p.src&&p.src.medium),o=photoUrl(p&&p.src&&p.src.original);if(!t||!o||!Number.isSafeInteger(p.id)||!(p.width>0&&p.height>0))return null;
 return{id:p.id,w:p.width,h:p.height,alt:String(p.alt||'').slice(0,140),by:String(p.photographer||'').slice(0,60),page:pexelsPage(p.url),thumb:t.href,original:o.href}};
const shown=({original,...p})=>p;
async function search(b,ip){if(!ready())fail('Photo search is not open yet.',503);
 const q=String(b.q||'').normalize('NFKC').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().toLowerCase().slice(0,60),page=Number(b.page||1);
 if(q.length<2)fail('Type what you want to see, like beach house.');if(!Number.isSafeInteger(page)||page<1||page>MAX_PAGE)fail('No more photos for that search.');
 await rate('board-photo-search',ip,60,3600);const k='q:'+page+':'+q;let v=recall(k);
 if(!v){const r=await ask('search?'+new URLSearchParams({query:q,per_page:PER,page})),photos=(r.photos||[]).map(small).filter(Boolean);for(const p of photos)keep('p:'+p.id,p);v={photos,more:!!r.next_page&&page<MAX_PAGE};keep(k,v)}
 return{q,page,more:v.more,photos:v.photos.map(shown)}}
// The picked photo, big enough to print well (3000 px on its long side).
async function pick(b,ip){if(!ready())fail('Photo search is not open yet.',503);const id=Number(b.id);if(!Number.isSafeInteger(id)||id<1)fail('Choose a photo.');
 await rate('board-photo-pick',ip,80,3600);let p=recall('p:'+id);if(!p){p=small(await ask('photos/'+id));if(!p)fail('That photo is gone. Please pick another.',404);keep('p:'+id,p)}
 const u=new URL(p.original);u.search=new URLSearchParams({auto:'compress',cs:'tinysrgb',fm:'jpg',[p.w>=p.h?'w':'h']:Math.min(LONG,Math.max(p.w,p.h))});
 let raw;try{const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok||Number(r.headers.get('content-length'))>MAX_BYTES)throw 0;raw=Buffer.from(await r.arrayBuffer())}catch{fail('That photo did not load. Please try again or pick another.',502)}
 const type=raw.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':raw.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':'';if(!type||raw.length>MAX_BYTES)fail('That photo did not load. Please pick another.',502);
 return{id,type,data:raw.toString('base64')}}
module.exports={ready,search,pick};
