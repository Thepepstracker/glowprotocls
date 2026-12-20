'use strict';
// Love is Vial (Jonah, 19 Dec 2026: "next to affiliate on the top, Love is Vial, where they can apply to join the series and
// approve themselves being a character, and they send in a photo of them to be submitted to the series").
// Love is Vial is our video / reel series. Anyone can apply from glowglps.com/store-next/love-is-vial.html:
//   name, email, phone, ONE photo of themselves (required), and a tick that says they agree to be a character in the series
//   and to Glow Lab using their photo and likeness in it (required; the exact wording and the time are saved with it).
// Each application is saved in liv_applications/<id> (photo in liv_photos/<id>), Jonah gets an email and a phone alert, and
// it shows in Management → To do (Glow Admin app too) with Picked / Not this time. Nothing is ever sent to the applicant.
const crypto=require('crypto');
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{const e=new Error(m);e.status=status;throw e};
const clean=(v,n)=>String(v??'').replace(/[\u0000-\u0008\u000b-\u001f<>]/g,' ').replace(/[ \t]+/g,' ').trim().slice(0,n);
const CONSENT='I want to be a character in Glow Lab’s Love is Vial series. I agree that Glow Lab may use my photo, my name and my likeness in the series and in the posts that share it. I am 18 or older.';
const STATUSES=['new','picked','not_now'];

async function apply(body,h){
 const name=clean(body?.name,80),email=clean(body?.email,120).toLowerCase(),phone=clean(body?.phone,30);
 if(name.length<2)fail('Please type your name.');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))fail('Please type a good email address so we can reach you.');
 if(phone&&!/^[0-9+().\-\s]{7,30}$/.test(phone))fail('Please check your phone number.');
 if(body?.consent!==true)fail('Please tick the box to say yes to being a character in the series.');
 if(!body?.photo)fail('Please add a photo of yourself.');
 const ip=String(h?.['x-forwarded-for']||h?.['x-real-ip']||'').split(',')[0].trim()||'unknown';
 const accounts=require('./customer-accounts.cjs');await accounts.rate('love-is-vial',email,3,86400);await accounts.rate('love-is-vial-ip',ip,8,3600);
 const photo=await require('./catalog-photo-upload.cjs').encodePhoto(body.photo);
 const id='LIV-'+crypto.randomBytes(5).toString('hex').toUpperCase(),pid=crypto.randomBytes(12).toString('hex'),t=now();
 await transaction(async s=>{
  await s.put('liv_photos',pid,{id:pid,application:id,mime:photo.mime,data:photo.data,created:t});
  await s.put('liv_applications',id,{id,name,email,phone,photo:pid,consent:{text:CONSENT,at:t},created:t,status:'new'})});
 await alert({id,name,email,phone});
 return{ok:true,id,message:'Thank you, '+name.split(/\s+/)[0]+'! We got your photo and your application for Love is Vial. If you’re picked for an episode, we’ll reach out by email.'}}

async function alert(a){
 try{const em=require('./store-email.cjs');const origin=em.configuration().origin;
  await transaction(async s=>{for(const to of em.alertRecipients())await em.enqueue(s,{id:'liv-'+a.id+'-'+crypto.createHash('sha256').update(to).digest('hex').slice(0,8),kind:'staff_love_is_vial',brand:'glow',to,related_id:a.id,
   subject:'💛 Love is Vial application · '+a.name,
   content:em.template('New Love is Vial application',[a.name+' wants to be a character in Love is Vial.','Email: '+a.email,...(a.phone?['Phone: '+a.phone]:[]),'They sent a photo and ticked yes to being a character and to us using their photo and likeness in the series.','Open Management → To do to see the photo, then tap Picked or Not this time.'],origin+'/store-next/admin','Open Management',null,null,{eyebrow:'Application '+a.id})})});
 }catch(e){console.error('Love is Vial alert failed.',{message:String(e&&e.message||e).slice(0,160)})}
 try{await require('./web-push.cjs').sendAll({title:'💛 Love is Vial · '+a.name,body:'New application with a photo. Tap to see it.',url:'/store-next/admin',tag:'liv-'+a.id})}catch{}}

async function list(s){return(await s.list('liv_applications')).sort((a,b)=>(b.created||0)-(a.created||0)).slice(0,300)}
async function setStatus(s,id,status,by){const a=await s.get('liv_applications',String(id||'').slice(0,20));if(!a)fail('Application not found.',404);if(!STATUSES.includes(status))fail('Unknown choice.');
 a.status=status;a.decided={at:now(),by:by||'staff'};await s.put('liv_applications',a.id,a);return{ok:true,id:a.id,status}}

// Public: /love-is-vial/apply. Staff routes are wired in store-core (they need the session).
async function route(path,body,h,method){
 if(path==='/love-is-vial/apply'&&method==='POST')return{status:200,headers:{'Cache-Control':'no-store'},body:await apply(body,h)};
 if(path==='/love-is-vial/consent'&&method==='GET')return{status:200,headers:{'Cache-Control':'public, max-age=300'},body:{consent:CONSENT}};
 return null}

module.exports={apply,list,setStatus,route,CONSENT,STATUSES};
