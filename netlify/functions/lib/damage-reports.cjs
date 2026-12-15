'use strict';
// "Arrived broken or damaged?" (Jonah, 15 Dec 2026: "a small part on the [delivered] email ... they can put in a report and
// tell us and we will ship it for free with photo proof").
//  - The delivered email links to /store-next/report.html#<order>.<private link token> (the same 30-day token as "View your order").
//  - The customer ticks what arrived broken, adds 1–4 photos (required) and a note.
//  - The store tries the automatic replacement (customer-actions.shipReplacement, the same limits as email and chat: shipped
//    in the last 45 days, up to 3 items, up to $150, no earlier replacement). It buys the label, it prints in the shop, and the
//    customer gets the tracking email.
//  - If the automatic rules say no, nothing is bought: the report is saved with its photos and Jonah gets an email + phone alert.
// Stored in damage_reports/<id> and damage_photos/<id>.
const crypto=require('crypto');
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{const e=new Error(m);e.status=status;throw e};
const clean=(v,n)=>String(v??'').replace(/[\u0000-\u0008\u000b-\u001f<>]/g,' ').replace(/[ \t]+/g,' ').trim().slice(0,n);
const MAX_PHOTOS=4;

function reportUrl(o){const em=require('./store-email.cjs');const v=em.viewLink(o);if(!v)return null;const m=v.match(/#order=([A-Z0-9-]+)\.(r_\d+_[A-Za-z0-9_-]+)$/);if(!m)return null;return em.brandOrigin(o)+'/store-next/report.html#'+m[1]+'.'+m[2]}

async function submit(id,body,h){
 const accounts=require('./customer-accounts.cjs');await accounts.rate('damage-report',id,6,3600);
 const core=require('./store-core.cjs');
 const o=await transaction(s=>core.orderAuth(s,id,h));
 if(o.is_test!==false&&process.env.STORE_LOCAL!=='1')fail('This is a test order.',409);
 if(o.status!=='shipped')fail('This order has not shipped yet, so nothing can be damaged in shipping. Reply to your order email and we will help.',409);
 const want=Array.isArray(body?.items)?body.items:[];const lines=[];
 for(const it of want){const pid=Number(it?.id),q=Number(it?.quantity)||0;if(!q)continue;const line=(o.items||[]).find(l=>l.id===pid);if(!line)fail('Choose items from this order.');if(!Number.isInteger(q)||q<1||q>(Number(line.quantity)||1))fail('Choose how many of '+line.name+' arrived damaged.');lines.push({id:pid,name:line.name,quantity:q})}
 if(!lines.length)fail('Tick each item that arrived broken or damaged.');
 const photos=Array.isArray(body?.photos)?body.photos:[];if(!photos.length)fail('Add at least one photo of the damage.');if(photos.length>MAX_PHOTOS)fail('Add up to '+MAX_PHOTOS+' photos.');
 const enc=require('./catalog-photo-upload.cjs').encodePhoto,saved=[];for(const p of photos)saved.push(await enc(p));
 const note=clean(body?.note,600),rid='DR-'+crypto.randomBytes(5).toString('hex').toUpperCase(),t=now(),email=String(o.customer?.email||'').toLowerCase();
 const photoIds=[];await transaction(async s=>{for(const p of saved){const pid=crypto.randomBytes(12).toString('hex');await s.put('damage_photos',pid,{id:pid,report:rid,order_id:o.id,mime:p.mime,data:p.data,created:t});photoIds.push(pid)}
  await s.put('damage_reports',rid,{id:rid,order_id:o.id,email,name:o.customer?.name||'',items:lines,note,photos:photoIds,created:t,status:'new'})});
 // Free replacement with photo proof: the same automatic path as email and chat.
 let r;try{r=await require('./customer-actions.cjs').shipReplacement({email,order_id:o.id,items:lines.map(l=>({product_id:l.id,quantity:l.quantity})),why:'Damaged in shipping (photo report '+rid+')'+(note?': '+note.slice(0,80):''),source:'report'})}catch(e){r={ok:false,why:String(e.message||e).slice(0,200)}}
 const ok=!!(r&&r.ok);
 await transaction(async s=>{const x=await s.get('damage_reports',rid);if(!x)return;x.status=ok?'replacement_sent':'needs_jonah';x.result=ok?{tracking:r.tracking||'',items:r.items||[],ships:r.ships||'',already:!!r.already_sent}:{why:String(r?.why||r?.message||'Could not send it by itself').slice(0,200)};x.updated=now();await s.put('damage_reports',rid,x)});
 if(!ok)await alertJonah(o,rid,lines,note,photoIds.length,String(r?.why||r?.message||'').slice(0,200));
 return ok?{ok:true,id:rid,status:'replacement_sent',items:r.items||lines.map(l=>l.quantity+' × '+l.name),tracking:r.tracking||'',ships:r.ships||'',message:'Thank you! Your replacement is on its way'+(r.tracking?' (UPS tracking '+r.tracking+')':'')+'. You will get an email with the tracking too.'}
  :{ok:true,id:rid,status:'received',message:'Thank you! We got your report and photos. We will get your replacement out to you and email you the tracking.'}}

async function alertJonah(o,rid,lines,note,n,why){
 try{const em=require('./store-email.cjs');const origin=em.configuration().origin;
  await transaction(async s=>{for(const to of em.alertRecipients())await em.enqueue(s,{id:'damage-'+rid+'-'+crypto.createHash('sha256').update(to).digest('hex').slice(0,8),kind:'staff_damage_report',brand:o.brand,to,related_id:o.id,subject:'📦 Damage report '+o.id+' · '+(o.customer?.name||'customer')+' · needs you',
   content:em.template('Damage report: needs you',['Order: '+o.id,(o.customer?.name||'')+' ('+(o.customer?.email||'')+') reported items that arrived broken or damaged, with '+n+' photo'+(n===1?'':'s')+'.',...lines.map(l=>l.name+' × '+l.quantity),...(note?['Their note: '+note]:[]),'The store did not send a replacement by itself: '+(why||'outside the automatic rules')+'.','Open Management → To do or Damage reports to see the photos and send the box.'],origin+'/store-next/admin','Open Management',null,null,{eyebrow:'Report '+rid})})});
 }catch(e){console.error('Damage report alert failed.',{message:String(e&&e.message||e).slice(0,160)})}
 try{await require('./web-push.cjs').sendAll({title:'📦 Damage report · '+(o.customer?.name||o.id),body:lines.map(l=>l.quantity+'× '+l.name).join(', ').slice(0,120)+' · needs you',url:'/store-next/admin',tag:'damage-'+rid})}catch{}}

async function list(s){return(await s.list('damage_reports')).sort((a,b)=>(b.created||0)-(a.created||0)).slice(0,200)}

async function route(path,body,h,method){
 const m=path.match(/^\/orders\/([A-Z0-9-]+)\/damage-report$/);
 if(m&&method==='POST')return{status:200,headers:{'Cache-Control':'no-store'},body:await submit(m[1],body,h)};
 return null}

module.exports={reportUrl,submit,route,list,MAX_PHOTOS};
