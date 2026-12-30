'use strict';
// Affiliate applications on our own site (Jonah, 3 Dec 2026: "whenever they apply to be an affiliate it has to be our
// dashboard and not goaffpro"). glowglps.com/affiliate.html has the form; nothing sends people to GoAffPro any more.
//   POST /partner/apply                       public. Saves the application, emails the applicant "we got it" and alerts the team.
//   POST /admin/partners/application          {id, decision:'approve'|'decline'}  owner, full staff or the Affiliate Manager.
//        approve: makes the affiliate here, with our own id and shop link (GoAffPro is never contacted), and emails the Glow
//        Partners app setup link: the only welcome they need. decline: one kind email.
// Applications are listed in Affiliates → Sign-ups (managerData adds `applications`).
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),emails=require('./store-email.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const str=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').replace(/[ \t]+/g,' ').trim().slice(0,max);
const line=(v,max)=>str(v,max).replace(/\s+/g,' ');
const isEmail=e=>/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(e);
const COL='partner_applications';
// An approval that was cut off (a timeout) can be tried again after two minutes instead of staying "approving" for good.
const stuck=a=>a.status==='approving'&&(a.decided||0)<now()-120;

async function rate(s,key,max,seconds){const id=hash('apply-limit:'+key),r=await s.get('partner_limits',id),x=r&&r.until>now()?r:{count:0,until:now()+seconds};if(x.count>=max)fail('Thanks! We already have your application. We’ll be in touch soon.',429);x.count++;await s.put('partner_limits',id,x)}

async function apply(body,h){
 if(require('./brands.cjs').fromHeaders(h).id!=='glow')fail('Not found.',404);
 if(str(body.company_website,200))return{ok:true,message:'Thank you! Your application is in.'}; // bots fill the hidden field; say thanks and keep nothing
 const name=line(body.name,120),email=line(body.email,160).toLowerCase(),phone=line(body.phone,40),instagram=line(body.instagram,120),tiktok=line(body.tiktok,120),facebook=line(body.facebook,160),website=line(body.website,200),audience=line(body.audience,60),about=str(body.about,1500).replace(/\n{3,}/g,'\n\n');
 if(name.length<2)fail('Please enter your name.');if(!isEmail(email))fail('Please enter a valid email address.');
 if(about.length<10)fail('Tell us a little about how you’d share Glow Lab (a sentence or two is fine).');
 if(body.agree!==true)fail('Please agree to present our products for research use only.');
 const ip=String(h['x-nf-client-connection-ip']||h['cf-connecting-ip']||h['x-forwarded-for']||'local').split(',')[0].trim();
 const out=await transaction(async s=>{await rate(s,'ip:'+ip,5,3600);
  const all=await s.list(COL),open=all.find(a=>a.email===email&&a.status==='pending');if(open)return{already:true};
  const cache=await s.get('integrations','goaffpro_partners'),member=(cache&&cache.affiliates||[]).find(a=>a.email===email&&a.status==='approved');if(member)return{member:true};
  const id='APP-'+crypto.randomBytes(5).toString('hex').toUpperCase(),first=name.split(' ')[0];
  const rec={id,created:now(),status:'pending',name,email,phone,instagram,tiktok,facebook,website,audience,about,ip_hash:hash('ip:'+ip).slice(0,16)};await s.put(COL,id,rec);
  const jobs=[];if(emails.configuration().ready){
   jobs.push(await emails.enqueue(s,{id:'apply-thanks-'+id,kind:'partner_apply',to:email,related_id:id,subject:'We got your Glow Lab affiliate application',content:emails.template('Thank you for applying, '+first+'!',['Hi '+first+',','Thank you so much for applying to partner with Glow Lab Protocols. Your application is in, and a real person on our team will look it over.','If you’re approved, you’ll get an email with your own Glow Partners app: your shop link, your discount code, and your sales, all in one place.','If you have a question in the meantime, just reply to this email.'],null,null)}));
   for(const to of emails.alertRecipients())jobs.push(await emails.enqueue(s,{id:'apply-alert-'+id+'-'+hash(to).slice(0,8),kind:'staff_alert',to,related_id:id,subject:'New affiliate application: '+name,content:emails.template('New affiliate application',['Name: '+name,'Email: '+email,phone&&'Phone: '+phone,[instagram&&'Instagram: '+instagram,tiktok&&'TikTok: '+tiktok,facebook&&'Facebook: '+facebook,website&&'Website: '+website].filter(Boolean).join(' · '),audience&&'Audience: '+audience,'About: '+about,'Approve or decline it in Management → Affiliates → Sign-ups.'].filter(Boolean),(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'')+'/store-next/admin?view=partners','Open Affiliates')}))}
  return{id,jobs:jobs.filter(Boolean)}});
 for(const j of out.jobs||[])await emails.safeDispatch(j);
 if(!out.member&&out.jobs)try{await require('./web-push.cjs').sendAll({kind:'messages',title:'New affiliate application',body:name+' applied. Approve or decline in Affiliates.',url:'/store-next/admin?view=partners',tag:'apply-'+out.id})}catch{}
 if(out.member)return{ok:true,message:'Good news: you’re already a Glow Lab partner! Look for your Glow Influencers app email, or ask us for a new link.'};
 return{ok:true,message:out.already?'Thanks! We already have your application, and we’ll be in touch soon.':'Thank you! Your application is in. Check your email: we just sent you a note, and we’ll be in touch soon.'}}

function listFor(all){const pending=all.filter(a=>a.status==='pending').sort((a,b)=>b.created-a.created),done=all.filter(a=>a.status!=='pending').sort((a,b)=>(b.decided||0)-(a.decided||0)).slice(0,15);
 const pub=a=>({id:a.id,created:a.created,status:stuck(a)?'error':a.status,name:a.name,email:a.email,phone:a.phone,instagram:a.instagram,tiktok:a.tiktok,facebook:a.facebook,website:a.website,audience:a.audience,about:a.about,decided:a.decided||0,decided_by:a.decided_by||'',goaffpro_id:a.goaffpro_id||'',storefront:a.storefront||'',invited:!!a.invited,profile_sent:!!a.profile_sent,error:stuck(a)?'The approval did not finish. Tap Approve again.':a.status==='error'&&/GoAffPro/.test(a.error||'')?'This was stopped by GoAffPro before. It is not used any more: tap Approve again.':a.error||''});
 return{pending:pending.map(pub),recent:done.map(pub)}}

const slugify=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60);
async function decide(body,actor,{noteLocal,invite}){const id=line(body.id,40),decision=body.decision;if(!/^APP-[A-F0-9]{10}$/.test(id))fail('Which application?');if(!['approve','decline'].includes(decision))fail('Choose approve or decline.');
 const app=await transaction(async s=>{const a=await s.get(COL,id);if(!a)fail('That application is gone. Refresh and try again.',404);if(a.status!=='pending'&&!(a.status==='error'||stuck(a)))fail(a.name+' was already '+a.status+'.',409);
  a.status=decision==='approve'?'approving':'declined';a.error='';a.decided=now();a.decided_by=actor;await s.put(COL,id,a);return a});
 const first=app.name.split(' ')[0];
 if(decision==='decline'){const job=await transaction(async s=>{await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'declined application',who:app.name});if(!emails.configuration().ready)return null;
   return emails.enqueue(s,{id:'apply-decline-'+id,kind:'partner_apply',to:app.email,related_id:id,subject:'Your Glow Lab affiliate application',content:emails.template('Thank you for applying',['Hi '+first+',','Thank you so much for your interest in partnering with Glow Lab Protocols, and for taking the time to apply.','We’re not able to add you to the program right now. We truly appreciate you, and you’re always welcome to shop with us.'],null,null)})});
  if(job)await emails.safeDispatch(job);return{ok:true,status:'declined',name:app.name}}
 // Approve: they are ours, not GoAffPro's (Heather, 23 Dec 2026: "the new affiliate applications are not connected to
 // goaffpro. They are autonomous to our system"). Our own id, our own shop link; sales and payouts come from glow-ledger.cjs.
 // Someone who already has an affiliate record (same email, or a hand-made shop link with their exact name) keeps it.
 try{
  const newId=await require('./glow-ledger.cjs').localId();
  const out=await transaction(async s=>{const all=await s.list('affiliates'),glow=all.filter(a=>(a.brand||'glow')==='glow'&&a.provider!=='native'),email=String(app.email||'').toLowerCase();
   const cache=await s.get('integrations','goaffpro_partners'),member=(cache&&cache.affiliates||[]).find(a=>a.email===email&&['approved','ended'].includes(a.status));
   const have=glow.find(a=>a.local===true&&a.email===email)||(member&&glow.find(a=>String(a.goaffpro_id||'')===member.id));
   const byHand=have?[]:glow.filter(a=>!a.goaffpro_id&&line(a.name,120).toLowerCase()===app.name.toLowerCase());
   const mine={goaffpro_id:newId,local:true,email,phone:app.phone||'',instagram:app.instagram||'',joined:now()};let shop;
   if(have)shop=have;
   else if(byHand.length===1){shop={...byHand[0],...mine,active:1,management_revision:(byHand[0].management_revision||0)+1};await s.put('affiliates',shop.slug,shop)}
   else if(member)shop={slug:'',goaffpro_id:member.id};
   if(!shop||!shop.slug){const {validSlug}=require('./storefronts.cjs'),taken=new Set(all.map(a=>a.slug)),base=slugify(app.name).slice(0,50).replace(/-+$/,'')||'partner';let sl=base,n=2;while(taken.has(sl)||!validSlug(sl))sl=base+'-'+n++;
    shop={slug:sl,name:app.name,bio:'',commission_bps:1500,active:1,management_revision:1,brand:'glow',...(shop?{goaffpro_id:shop.goaffpro_id}:mine)};await s.put('affiliates',sl,shop)}
   if(shop.ended)await require('./affiliate-end.cjs').restore(s,String(shop.goaffpro_id),actor); // approved again after being removed
   const gid=String(shop.goaffpro_id),acct=await s.get('partner_accounts',gid);const a=await s.get(COL,id);Object.assign(a,{status:'approved',goaffpro_id:gid,storefront:shop.slug,error:''});await s.put(COL,id,a);
   await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'approved application',who:app.name,goaffpro_id:gid});return{gid,back:!!shop.ended,slug:shop.slug,hasApp:!!(acct&&acct.verified&&!acct.disabled)}});
  // Welcome = the Glow Partners app setup link. Someone already using the app is not sent a password reset.
  let invited=out.hasApp,inviteError='';if(!out.hasApp)try{await noteLocal(out.gid);if(out.back)await transaction(async s=>{const c=await s.get('integrations','goaffpro_partners');if(c){c.affiliates=(c.affiliates||[]).map(x=>x.id===out.gid?{...x,status:'approved'}:x);await s.put('integrations','goaffpro_partners',c)}});const r=await transaction(s=>invite(s,{goaffpro_id:out.gid,send_email:true},actor));if(r.job)await emails.safeDispatch(r.job);invited=!!r.emailed}catch(e){inviteError=String(e.message||e).slice(0,160)}
  // Then their storefront link and the private page for their photo and favorite saying (Heather, 23 Dec 2026: every approval
  // sends it by itself). Skipped if they were asked in the last week or already have both. A problem here never undoes the approval.
  let profileSent=false,profileError='';try{profileSent=(await require('./affiliate-profiles.cjs').send({confirm:'SEND',slugs:[out.slug]},actor)).queued>0}catch(e){profileError=String(e.message||e).slice(0,160)}
  await transaction(async s=>{const a=await s.get(COL,id);a.invited=invited;a.profile_sent=profileSent;if(inviteError)a.error='App invite: '+inviteError;await s.put(COL,id,a)});
  return{ok:true,status:'approved',name:app.name,goaffpro_id:out.gid,storefront:out.slug,invited,invite_error:inviteError,profile_sent:profileSent,profile_error:profileError}
 }catch(e){await transaction(async s=>{const a=await s.get(COL,id);if(a&&a.status==='approving'){a.status='error';a.error='The approval did not finish. Tap Approve again.';await s.put(COL,id,a)}});throw e}}

module.exports={apply,decide,listFor,COL};
