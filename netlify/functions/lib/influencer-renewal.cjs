'use strict';
// Glow Influencers re-application (Jonah, 6 Dec 2026): "the 59 affiliates will get a new application form".
// Decisions: until they apply they keep working (link, code, commission unchanged) with a deadline; after the deadline their
// shop link pauses and their app shows only the application. Approved → they start fresh with the 30-day preview month (store
// credit only). The new form adds their goals (what they want, hours a week, experience) and updated social links + audience.
// They get it by email (owner previews and sends), and the influencer admin reviews them in Management → Influencers.
//   Public (link in the email):  POST /partner/renew/check {token}   POST /partner/renew {token, …answers}
//   In the app (signed in):      POST /partner/inf/renew {…answers}
//   Management:                  GET /admin/partners/influencers/renewals
//                                POST …/renewals/send {confirm:'SEND', days}     owner only
//                                POST …/renewals/decide {gid, decision}         owner, staff or the Affiliate Manager
//                                POST …/renewals/extend {gid}                   +7 days, link back on
// Nothing in GoAffPro changes: the pause is the store's own shop link (affiliates.active), undone on approval or extension.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),emails=require('./store-email.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const eq=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const line=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const text=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,max);
const DAY=86400,COL='inf_renewals',PREVIEW_DAYS=30;
const origin=()=>(emails.configuration().origin||process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
const first=n=>String(n||'').trim().split(/\s+/)[0]||'there';
const dateText=t=>new Date(t*1000).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'America/New_York'});
// End of that day, Eastern (11:59 PM).
function deadlineFrom(t,days){const d=new Date((t+days*DAY)*1000);const y=+d.toLocaleString('en-US',{year:'numeric',timeZone:'America/New_York'}),m=+d.toLocaleString('en-US',{month:'numeric',timeZone:'America/New_York'}),dd=+d.toLocaleString('en-US',{day:'numeric',timeZone:'America/New_York'});
 const utc=Date.UTC(y,m-1,dd,23,59);const off=new Date(utc).toLocaleString('en-US',{timeZone:'America/New_York',hour:'numeric',hour12:false})|0;return Math.floor(utc/1000)+((23-off+24)%24)*3600}

const EXPERIENCE={new:'New to this',some:'Some experience',pro:'Experienced'};
const GOALS={income:'Extra income',products:'Products I love',audience:'Grow my audience',team:'Be part of the team'};
const HOURS={'lt2':'Under 2 hours','2-5':'2 to 5 hours','5-10':'5 to 10 hours','10+':'10+ hours'};
const PLATFORMS={instagram:'Instagram',tiktok:'TikTok',facebook:'Facebook',youtube:'YouTube',other:'Other'};
const SIZES={'lt1k':'Under 1,000','1k-10k':'1,000 to 10,000','10k-50k':'10,000 to 50,000','50k+':'50,000+'};

// Who gets the form: everyone approved in GoAffPro who joined before Glow Influencers started.
async function audience(){const I=require('./influencers.cjs');const cache=await require('./partners.cjs').refresh(false);
 return{cache,list:(cache.affiliates||[]).filter(a=>a.status==='approved'&&a.email&&(a.approved_at||a.created_at||0)<I.PROGRAM_START)}}

function email(name,link,deadline){const f=first(name);return{subject:'Glow Influencers: your new application',
 content:emails.template('Glow Influencers is here, '+f+'.',['Hi '+f+',','Our affiliate program is becoming Glow Influencers: levels up to 25% commission, influencer points on every order, and rewards that help you sell more, like a product to film, a flash code for your followers and a shout-out from Heather.','Every current partner fills out one short application to join. It takes about 3 minutes: your goals, the time you can give, and your social links.','Please fill it out by '+dateText(deadline)+'. Your link, your code and your commission keep working exactly as they do now until then.','Once you’re approved, you start fresh with a 30-day preview month: everything you earn comes as Glow Points with 25% extra, and then you choose cash or points each month.','Thank you for sharing Glow Lab. We can’t wait to see you grow.'],link,'Fill out my application')}}
function linkFor(gid,token){return origin()+'/influencers#renew='+gid+'.'+token}

// ---- Management ----
async function adminView(){const {list,cache}=await audience().catch(()=>({list:[],cache:{}}));const t=now();
 return transaction(async s=>{const recs=new Map((await s.list(COL)).map(r=>[r.id,r]));const sample=email('Taylor',origin()+'/influencers#renew=…',deadlineFrom(t,14));
  const row=r=>({gid:r.id,name:r.name,email:r.email,status:r.status,invited:r.invited||0,deadline:r.deadline||0,paused:!!r.paused,submitted:r.submitted||0,decided:r.decided||0,decided_by:r.decided_by||'',answers:r.answers||null,email_error:r.email_error||''});
  const all=[...recs.values()];
  return{audience:list.length,not_invited:list.filter(a=>!recs.has(a.id)).map(a=>({gid:a.id,name:a.name,email:a.email})),
   counts:{invited:all.filter(r=>r.status==='invited').length,submitted:all.filter(r=>r.status==='submitted').length,approved:all.filter(r=>r.status==='approved').length,declined:all.filter(r=>r.status==='declined').length,paused:all.filter(r=>r.paused).length},
   submitted:all.filter(r=>r.status==='submitted').sort((a,b)=>a.submitted-b.submitted).map(row),
   missed:all.filter(r=>r.status==='invited'&&r.deadline&&r.deadline<t).map(row),
   waiting:all.filter(r=>r.status==='invited'&&!(r.deadline<t)).map(row),
   done:all.filter(r=>['approved','declined'].includes(r.status)).sort((a,b)=>b.decided-a.decided).slice(0,40).map(row),
   preview:{subject:sample.subject,text:sample.content.text,html:sample.content.html},updated:cache.at||0}})}

async function send({confirm,days=14,actor='Owner',only=null}){if(confirm!=='SEND')fail('Type SEND to confirm.');days=Math.round(Number(days));if(!(days>=3&&days<=60))fail('Pick a deadline between 3 and 60 days.');
 if(!emails.configuration().ready)fail('Connect automatic email first.',503);
 const {list}=await audience();const t=now(),deadline=deadlineFrom(t,days);const jobs=[];let made=0;
 await transaction(async s=>{for(const a of list){if(only&&!only.includes(a.id))continue;const old=await s.get(COL,a.id);if(old&&old.status!=='invited')continue;if(old&&!only)continue; // a second Send only reaches people not invited yet
   const token=crypto.randomBytes(24).toString('base64url');const r={...(old||{}),id:a.id,name:a.name,email:a.email,status:'invited',token_hash:hash(token),invited:t,invited_by:actor,deadline:old&&old.deadline>t?old.deadline:deadline,sends:((old&&old.sends)||0)+1};
   await s.put(COL,a.id,r);const m=email(a.name,linkFor(a.id,token),r.deadline);
   jobs.push(await emails.enqueue(s,{id:'inf-renew-'+a.id+'-'+r.sends,kind:'partner_renew',to:a.email,related_id:a.id,subject:m.subject,content:m.content,expires:t+3*DAY}));made++}
  await s.put('partner_log',crypto.randomUUID(),{at:t,by:actor,action:'sent Glow Influencers applications',count:made})});
 let sent=0;for(const j of jobs.filter(Boolean)){const r=await emails.safeDispatch(j);if(!r||r.status!=='retry')sent++}
 return{ok:true,invited:made,emailed:sent,deadline,deadline_text:dateText(deadline)}}

// Approve: a fresh start with the preview month. Decline: shop link stays paused, one kind email.
async function decide({gid,decision},actor){gid=line(gid,20);if(!/^\d{1,20}$/.test(gid))fail('Which influencer?');if(!['approve','decline'].includes(decision))fail('Choose approve or decline.');const t=now();
 const job=await transaction(async s=>{const r=await s.get(COL,gid);if(!r)fail('That application is gone.',404);if(r.status!=='submitted')fail(r.name+(r.status==='invited'?' has not sent the application yet.':' was already '+r.status+'.'),409);
  r.status=decision==='approve'?'approved':'declined';r.decided=t;r.decided_by=actor;
  if(decision==='approve'){const inf=await s.get('influencers',gid)||{id:gid,name:r.name,joined:t,points:0,checks:{},created:t};Object.assign(inf,{preview_from:t,preview_until:t+PREVIEW_DAYS*DAY,level:'rising',plan:null,seen_values:false,experience:(r.answers||{}).experience||'',renewed:t});await s.put('influencers',gid,inf);await setPaused(s,r,false)}
  else await setPaused(s,r,true);
  await s.put(COL,gid,r);await s.put('partner_log',crypto.randomUUID(),{at:t,by:actor,action:decision==='approve'?'approved Glow Influencers application':'declined Glow Influencers application',who:r.name,goaffpro_id:gid});
  const f=first(r.name);if(!emails.configuration().ready||!r.email)return null;
  return emails.enqueue(s,{id:'inf-renew-'+decision+'-'+gid,kind:'partner_renew',to:r.email,related_id:gid,subject:decision==='approve'?'You’re in: welcome to Glow Influencers':'Your Glow Influencers application',
   content:decision==='approve'?emails.template('Welcome to Glow Influencers, '+f+'!',['Hi '+f+',','You’re approved. Your 30-day preview month starts today: everything you earn comes as Glow Points with 25% extra while you build your routine.','Open your Glow Influencers app to see who we are, your five for today, and your influencer points. After the preview month your levels open and you choose cash or points.'],origin()+'/influencers','Open my app')
    :emails.template('Thank you, '+f,['Hi '+f+',','Thank you for applying to Glow Influencers and for everything you’ve shared with your people.','We’re not able to bring you into the new program right now. You’re always welcome to shop with us.'],null,null)})});
 if(job)await emails.safeDispatch(job);return{ok:true,status:decision==='approve'?'approved':'declined'}}
async function extend({gid},actor){gid=line(gid,20);return transaction(async s=>{const r=await s.get(COL,gid);if(!r)fail('That person was not sent the form.',404);if(r.status!=='invited')fail(r.name+' already '+(r.status==='submitted'?'sent the application.':'was '+r.status+'.'),409);
 r.deadline=deadlineFrom(Math.max(now(),r.deadline||0),7);r.extended_by=actor;await setPaused(s,r,false);await s.put(COL,gid,r);return{ok:true,deadline:r.deadline,deadline_text:dateText(r.deadline)}})}
// Their own shop link on our store (not GoAffPro): off while paused, back on when approved or given more time.
async function setPaused(s,r,on){const mine=(await s.list('affiliates')).filter(a=>String(a.goaffpro_id||'')===r.id&&(a.brand||'glow')==='glow');
 if(on){r.paused_slugs=mine.filter(a=>a.active).map(a=>a.slug);for(const a of mine)if(a.active){a.active=0;a.management_revision=(a.management_revision||0)+1;await s.put('affiliates',a.slug,a)}r.paused=now()}
 else if(r.paused){for(const slug of r.paused_slugs||[]){const a=mine.find(x=>x.slug===slug);if(a&&!a.active){a.active=1;a.management_revision=(a.management_revision||0)+1;await s.put('affiliates',a.slug,a)}}r.paused=0;r.paused_slugs=[]}}

// Autopilot: after the deadline, the shop link pauses for anyone who has not applied.
async function tick(t=now()){const due=await transaction(async s=>(await s.list(COL)).filter(r=>r.status==='invited'&&r.deadline&&r.deadline<t&&!r.paused));
 for(const r of due)await transaction(async s=>{const x=await s.get(COL,r.id);if(x.status!=='invited'||x.paused)return;await setPaused(s,x,true);await s.put(COL,x.id,x)});
 if(due.length){try{await require('./web-push.cjs').sendAll({kind:'messages',title:'Glow Influencers: '+due.length+' missed the deadline',body:due.slice(0,4).map(r=>first(r.name)).join(', ')+(due.length>4?' and more':'')+'. Their shop links are paused until they apply.',url:'/store-next/admin?view=partners#influencers',tag:'inf-renew-missed'})}catch{}}
 return due.length}

// ---- the form ----
function answers(b){const exp=String(b.experience||''),hours=String(b.hours||''),main=String(b.main||''),size=String(b.audience_size||'');
 const goals=(Array.isArray(b.goals)?b.goals:[]).map(String).filter(g=>GOALS[g]).slice(0,4);
 if(!EXPERIENCE[exp])fail('Tell us how much experience you have.');if(!goals.length)fail('Pick at least one goal.');if(!HOURS[hours])fail('How much time a week can you give?');
 const a={experience:exp,goals,goals_text:text(b.goals_text,600),hours,phone:line(b.phone,40),instagram:line(b.instagram,120),tiktok:line(b.tiktok,120),facebook:line(b.facebook,160),youtube:line(b.youtube,160),website:line(b.website,200),main:PLATFORMS[main]?main:'',audience_size:SIZES[size]?size:'',about:text(b.about,1200)};
 if(!a.instagram&&!a.tiktok&&!a.facebook&&!a.youtube&&!a.website)fail('Add at least one place you share (Instagram, TikTok, Facebook, YouTube or a website).');
 if(b.agree!==true)fail('Tick “Ready to get your Glow On?” to send it. (That also means you present our products for research use only, with no health claims.)');return a}
function publicRec(r,g){return{name:r.name,first:first(r.name),email:r.email,status:r.status,deadline:r.deadline,deadline_text:r.deadline?dateText(r.deadline):'',paused:!!r.paused,
 prefill:{phone:g.phone||'',instagram:g.instagram||'',facebook:g.facebook||'',website:g.website||''},answers:r.answers||null,
 choices:{experience:EXPERIENCE,goals:GOALS,hours:HOURS,platforms:PLATFORMS,sizes:SIZES}}}
async function byToken(s,token){const m=String(token||'').match(/^(\d{1,20})\.([A-Za-z0-9_-]{32})$/);const r=m&&await s.get(COL,m[1]);if(!r||!r.token_hash||!eq(hash(m[2]),r.token_hash))fail('This link is not valid any more. Sign in to your Glow Influencers app, or ask us for a new link.',403);return r}
async function save(s,r,b,t){if(r.status==='approved'||r.status==='declined')fail('Your application was already reviewed.',409);
 r.answers=answers(b);r.status='submitted';r.submitted=t;await s.put(COL,r.id,r);
 return emails.configuration().ready&&r.email?emails.enqueue(s,{id:'inf-renew-got-'+r.id+'-'+t,kind:'partner_renew',to:r.email,related_id:r.id,subject:'We got your Glow Influencers application',content:emails.template('Thank you, '+first(r.name)+'!',['Hi '+first(r.name)+',','Your Glow Influencers application is in. A real person on our team will look it over soon.','Your link and code keep working while we do.'],null,null)}):null}
async function after(r,job){if(job)await emails.safeDispatch(job);try{await require('./web-push.cjs').sendAll({kind:'messages',title:'New Glow Influencers application',body:r.name+' re-applied. Review it in Influencers.',url:'/store-next/admin?view=partners#influencers',tag:'inf-renew-'+r.id})}catch{}}
async function publicRoute(path,body,h){const ip=String(h['x-nf-client-connection-ip']||h['cf-connecting-ip']||h['x-forwarded-for']||'local').split(',')[0].trim();
 if(path==='/partner/renew/check')return transaction(async s=>{await limit(s,'check:'+ip,40);const r=await byToken(s,body.token);const cache=await s.get('integrations','goaffpro_partners');return publicRec(r,((cache&&cache.affiliates)||[]).find(a=>a.id===r.id)||{})});
 const out=await transaction(async s=>{await limit(s,'renew:'+ip,10);const r=await byToken(s,body.token);const job=await save(s,r,body,now());return{r,job}});await after(out.r,out.job);return{ok:true,status:'submitted'}}
async function limit(s,key,max){const id=hash('renew-limit:'+key),r=await s.get('partner_limits',id),x=r&&r.until>now()?r:{count:0,until:now()+900};if(x.count>=max)fail('Too many tries. Wait 15 minutes and try again.',429);x.count++;await s.put('partner_limits',id,x)}
// In the app: their own record, if they were sent the form.
async function appState(gid){return transaction(async s=>{const r=await s.get(COL,gid);if(!r)return null;const cache=await s.get('integrations','goaffpro_partners');const p=publicRec(r,((cache&&cache.affiliates)||[]).find(a=>a.id===gid)||{});
 return{...p,days_left:r.deadline?Math.max(0,Math.ceil((r.deadline-now())/DAY)):0,missed:r.status==='invited'&&r.deadline<now()}})}
async function appSubmit(gid,body){const out=await transaction(async s=>{const r=await s.get(COL,gid);if(!r)fail('You don’t have a Glow Influencers application to fill out.',404);const job=await save(s,r,body,now());return{r,job}});await after(out.r,out.job);return{ok:true,status:'submitted'}}

async function adminRoute(path,body,method,who,isOwner){
 if(path==='/admin/partners/influencers/renewals'&&method==='GET')return adminView();if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/admin/partners/influencers/renewals/send'){if(!isOwner)fail('Only the owner can send the applications.',403);return send({confirm:body.confirm,days:body.days,actor:who,only:Array.isArray(body.gids)?body.gids.map(String).slice(0,200):null})}
 if(path==='/admin/partners/influencers/renewals/decide')return decide(body,who);
 if(path==='/admin/partners/influencers/renewals/extend')return extend(body,who);
 fail('Endpoint not found.',404)}

module.exports={adminRoute,adminView,send,decide,extend,tick,publicRoute,appState,appSubmit,email,deadlineFrom,EXPERIENCE,GOALS,HOURS,PLATFORMS,SIZES};
