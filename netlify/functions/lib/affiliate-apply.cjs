'use strict';
// Affiliate applications on our own site (Jonah, 3 Dec 2026: "whenever they apply to be an affiliate it has to be our
// dashboard and not goaffpro"). glowglps.com/affiliate.html has the form; nothing sends people to GoAffPro any more.
//   POST /partner/apply                       public. Saves the application, emails the applicant "we got it" and alerts the team.
//   POST /admin/partners/application          {id, decision:'approve'|'decline'}  owner, full staff or the Affiliate Manager.
//        approve: creates the affiliate in GoAffPro behind the scenes (POST /admin/affiliates, status approved, so the
//        tracking and payouts keep working), makes their shop link, and emails the Glow Partners app setup link: the only
//        welcome they need. decline: one kind email.
// Applications are listed in Affiliates → Sign-ups (managerData adds `applications`).
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),emails=require('./store-email.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const str=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').replace(/[ \t]+/g,' ').trim().slice(0,max);
const line=(v,max)=>str(v,max).replace(/\s+/g,' ');
const isEmail=e=>/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(e);
const COL='partner_applications';
let gaHook=null;const ga=(p,b,m)=>gaHook?gaHook(p,b,m):require('./goaffpro.cjs').request(p,b,m);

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
 if(out.member)return{ok:true,message:'Good news: you’re already a Glow Lab partner! Look for your Glow Influencers app email, or ask us for a new link.'};
 return{ok:true,message:out.already?'Thanks! We already have your application, and we’ll be in touch soon.':'Thank you! Your application is in. Check your email: we just sent you a note, and we’ll be in touch soon.'}}

function listFor(all){const pending=all.filter(a=>a.status==='pending').sort((a,b)=>b.created-a.created),done=all.filter(a=>a.status!=='pending').sort((a,b)=>(b.decided||0)-(a.decided||0)).slice(0,15);
 const pub=a=>({id:a.id,created:a.created,status:a.status,name:a.name,email:a.email,phone:a.phone,instagram:a.instagram,tiktok:a.tiktok,facebook:a.facebook,website:a.website,audience:a.audience,about:a.about,decided:a.decided||0,decided_by:a.decided_by||'',goaffpro_id:a.goaffpro_id||'',storefront:a.storefront||'',invited:!!a.invited,error:a.error||''});
 return{pending:pending.map(pub),recent:done.map(pub)}}

const slugify=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60);
async function decide(body,actor,{refresh,invite}){const id=line(body.id,40),decision=body.decision;if(!/^APP-[A-F0-9]{10}$/.test(id))fail('Which application?');if(!['approve','decline'].includes(decision))fail('Choose approve or decline.');
 const app=await transaction(async s=>{const a=await s.get(COL,id);if(!a)fail('That application is gone. Refresh and try again.',404);if(a.status!=='pending'&&!(a.status==='error'&&decision==='approve'))fail(a.name+' was already '+a.status+'.',409);
  a.status=decision==='approve'?'approving':'declined';a.decided=now();a.decided_by=actor;await s.put(COL,id,a);return a});
 const first=app.name.split(' ')[0];
 if(decision==='decline'){const job=await transaction(async s=>{await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'declined application',who:app.name});if(!emails.configuration().ready)return null;
   return emails.enqueue(s,{id:'apply-decline-'+id,kind:'partner_apply',to:app.email,related_id:id,subject:'Your Glow Lab affiliate application',content:emails.template('Thank you for applying',['Hi '+first+',','Thank you so much for your interest in partnering with Glow Lab Protocols, and for taking the time to apply.','We’re not able to add you to the program right now. We truly appreciate you, and you’re always welcome to shop with us.'],null,null)})});
  if(job)await emails.safeDispatch(job);return{ok:true,status:'declined',name:app.name}}
 // Approve: GoAffPro keeps the tracking and payouts, so the affiliate is created there, already approved.
 // After the switch to our own commission (glow-ledger.cjs) nobody is created in GoAffPro: the influencer gets our own id.
 let gid='',local=false;if(await require('./glow-ledger.cjs').on()){gid=await require('./glow-ledger.cjs').localId();local=true}
 else try{const parts=app.name.split(' ');const r=await ga('/admin/affiliates',{email:app.email,name:app.name,first_name:parts[0],last_name:parts.slice(1).join(' '),phone:app.phone||undefined,instagram:app.instagram||undefined,facebook:app.facebook||undefined,website:app.website||app.tiktok||undefined,comments:('Applied on glowglps.com '+new Date(app.created*1000).toISOString().slice(0,10)+'. '+app.about).slice(0,1000),status:'approved'},'POST');gid=String(r&&(r.affiliate_id||r.id)||'')}
 catch(e){await transaction(async s=>{const a=await s.get(COL,id);a.status='error';a.error=String(e.message||e).slice(0,200);await s.put(COL,id,a)});fail(e.kind==='authorization'?'GoAffPro would not let the store add affiliates. The GoAffPro key needs permission to create affiliates.':'GoAffPro did not add '+app.name+' ('+String(e.message||'').slice(0,120)+'). Nothing else was changed; try Approve again.',502)}
 if(!/^\d{1,20}$/.test(gid))fail('GoAffPro did not say which affiliate it created. Check GoAffPro before trying again.',502);
 // Their own shop link, the same as "Make one" (15%, like every Glow storefront).
 const slug=await transaction(async s=>{const all=await s.list('affiliates');const taken=new Set(all.map(a=>a.slug));let base=slugify(app.name)||'partner',sl=base,n=2;while(taken.has(sl))sl=base+'-'+n++;
  if(!all.some(a=>String(a.goaffpro_id||'')===gid))await s.put('affiliates',sl,{slug:sl,name:app.name,bio:'',goaffpro_id:gid,commission_bps:1500,active:1,management_revision:1,brand:'glow',...(local?{local:true,email:String(app.email||'').toLowerCase(),phone:app.phone||'',instagram:app.instagram||'',joined:now()}:{})});else sl=(all.find(a=>String(a.goaffpro_id||'')===gid)||{}).slug||sl;
  const a=await s.get(COL,id);Object.assign(a,{status:'approved',goaffpro_id:gid,storefront:sl,error:''});await s.put(COL,id,a);await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'approved application',who:app.name,goaffpro_id:gid});return sl});
 // Welcome = the Glow Partners app setup link (needs the fresh GoAffPro list so the invite can find them).
 let invited=false,inviteError='';try{await refresh(true);const r=await transaction(s=>invite(s,{goaffpro_id:gid,send_email:true},actor));if(r.job)await emails.safeDispatch(r.job);invited=!!r.emailed}catch(e){inviteError=String(e.message||e).slice(0,160)}
 await transaction(async s=>{const a=await s.get(COL,id);a.invited=invited;if(inviteError)a.error='App invite: '+inviteError;await s.put(COL,id,a)});
 return{ok:true,status:'approved',name:app.name,goaffpro_id:gid,storefront:slug,invited,invite_error:inviteError}}

module.exports={apply,decide,listFor,COL,_setGa:f=>{gaHook=f}};
