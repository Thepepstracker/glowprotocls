'use strict';
// Storefront photos and sayings (Heather, 23 Dec 2026: "make sure that everyone has a link to their own individual storefront
// along with a link for them to upload a picture ... a place next to their name where they can put their favorite positive
// saying to share with the world"). One private page per affiliate (/store-next/profile/<slug>#token) takes both.
//   GET  /admin/partners/profiles        everyone: shop link, photo, saying, email, when they were last asked
//   POST /admin/partners/profiles/send   {confirm:'SEND', slugs?}  emails each person their shop link + private page
// Nobody is emailed by itself. A person is not asked again within 7 days, or once they have both a photo and a saying.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),photos=require('./affiliate-photos.cjs'),emails=require('./store-email.cjs');
const now=()=>Math.floor(Date.now()/1000),DAY=86400,AGAIN=7*DAY,MAX=160;
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
// One line of plain words. No links, emails, handles or phone numbers: it is shown to every shopper.
function cleanSaying(v){if(typeof v!=='string')fail('Write your saying.');
 const s=v.normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().replace(/^["“”]+|["“”]+$/g,'').trim();
 if(s.length>MAX)fail('Keep your saying to '+MAX+' characters or less.');
 if(/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|shop|store|co|me|io|info)\b|@|(?:\d[\s().-]*){7,}/i.test(s))fail('Please leave out links, emails, @names and phone numbers. Just your saying.');
 return s}
const origin=()=>(emails.configuration().origin||process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
const ours=a=>(a.brand||'glow')==='glow'&&a.provider!=='native'&&!!a.active;
async function rows(s){const cache=await s.get('integrations','goaffpro_partners'),off=new Set((cache&&cache.affiliates||[]).filter(a=>a.status!=='approved').map(a=>String(a.id)));
 const who=await require('./glow-ledger.cjs').contacts(s),pics=new Set();const list=(await s.list('affiliates')).filter(ours);
 for(const a of list)if(await s.get('affiliate_photos',a.slug))pics.add(a.slug);
 return list.map(a=>{const gid=String(a.goaffpro_id||''),email=String(a.email||who.get(gid)||'').toLowerCase(),asked=a.profile_asked||0,photo=pics.has(a.slug),saying=a.saying||'';
  const why=off.has(gid)?'blocked':photo&&saying?'done':!email?'no_email':asked>now()-AGAIN?'asked':'';
  return{slug:a.slug,name:a.name,email,store:origin()+'/store-next/'+a.slug,photo,saying,asked,can_send:!why,why}}).sort((x,y)=>x.name.localeCompare(y.name))}
function letter(r,link){const first=String(r.name||'').trim().split(/\s+/)[0]||'there';
 return{subject:'Your Glow Lab storefront: add your photo and favorite saying ✨',content:emails.template('Let’s make your storefront yours.',['Hi '+first+',','You have your very own Glow Lab storefront, and we would love for people to see the real you when they visit.','Your storefront link to share: '+r.store,'Please tap the button below and add two things:','1. A profile picture of you, right from your phone.','2. Your favorite positive saying. It goes right next to your name for the whole world to see.','It takes about a minute. The button is your private link and works for 30 days, so please keep it to yourself. Share your storefront link instead.','Thank you for sharing Glow Lab.'],link,'Add my photo and saying')}}
async function send(body,actor){if(body.confirm!=='SEND')fail('Confirm before sending.');if(!emails.configuration().ready)fail('Email is not set up.',503);
 const only=body.slugs===undefined?null:Array.isArray(body.slugs)?new Set(body.slugs.map(String)):fail('Choose who to email.');
 return transaction(async s=>{const all=await rows(s),pick=all.filter(r=>r.can_send&&(!only||only.has(r.slug)));
  for(const r of pick){const l=await photos.issueLink(s,r.slug),link=origin()+'/store-next/profile/'+encodeURIComponent(r.slug)+'#'+l.token,m=letter(r,link);
   // Queued, not sent here: the store's email worker sends them a few at a time, so no provider limit is hit.
   await emails.enqueue(s,{id:'profile-invite-'+r.slug+'-'+crypto.createHash('sha256').update(l.token).digest('hex').slice(0,12),kind:'affiliate_profile',brand:'glow',to:r.email,related_id:r.slug,expires:now()+3*DAY,...m});
   const a=await s.get('affiliates',r.slug);a.profile_asked=now();await s.put('affiliates',r.slug,a)}
  if(pick.length)await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'asked for photos and sayings',who:pick.length+' affiliates'});
  return{ok:true,queued:pick.length,names:pick.map(r=>r.name)}})}
async function adminRoute(path,body,method,actor){
 if(path==='/admin/partners/profiles'&&method==='GET')return{rows:await transaction(rows)};
 if(path==='/admin/partners/profiles/send'&&method==='POST')return send(body||{},actor);
 fail('Endpoint not found.',404)}
module.exports={cleanSaying,rows,letter,send,adminRoute,MAX};
