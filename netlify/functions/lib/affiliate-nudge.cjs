'use strict';
// Wake up the quiet ones (Jonah, 6 Dec 2026). On 3 Dec, 26 of 59 affiliates had never sold and 16 had gone quiet. One tap
// on the Affiliates page sends each of them one friendly email made for them:
//   starter  (never sold)  their own shop link and code, plus three ready-to-copy posts
//   quiet    (sold before, nothing lately)  what is selling right now, their link and code, "anything you need?"
// Never more than one nudge per affiliate in 14 days, and only to an email GoAffPro has. Who was nudged and when shows on
// each affiliate's card. No health claims in the posts (research-use products).
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const GAP=14*86400,KINDS=['starter','quiet'];
const esc=v=>String(v==null?'':v);
function topNow(orders,t=now()){const n=new Map();for(const o of orders){if(o.is_test!==false||!['paid','shipped'].includes(o.status)||(o.created||0)<t-30*86400||(o.brand||'glow')!=='glow')continue;for(const i of o.items||[]){const k=String(i.name||'').split(' · ')[0];if(k)n.set(k,(n.get(k)||0)+(i.quantity||1))}}return [...n].sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>x[0])}
function content(kind,a,link,code,top){const first=String(a.first_name||a.name||'').split(' ')[0]||'there',share=link||'glowglps.com';
 const posts=['My go-to for my routine lately is Glow Lab Protocols ✨ Shop with my link: '+share+(code?' (code '+code+')':''),
  'Restock day at Glow Lab! If you have been curious, this is the link I use: '+share,
  (top[0]?top[0]+' is one of the most popular picks at Glow Lab right now. ':'')+'Grab it through my shop: '+share];
 if(kind==='starter')return{subject:'Your Glow Lab link is ready, '+first,title:'Ready when you are ✨',lines:['Hi '+first+',','Your own Glow Lab shop link is all set'+(code?', and so is your code '+code:'')+'. Every order through it counts for you.','Your link: '+share,'Not sure what to post? Copy one of these:',...posts.map((p,i)=>(i+1)+'. '+p),'Want photos, a product question answered, or a hand getting started? Just reply to this email.','The Glow Lab team']};
 return{subject:'We miss you, '+first,title:'What’s selling right now',lines:['Hi '+first+',','It has been a little while, so here is what is popular at Glow Lab this month'+(top.length?': '+top.join(', ')+'.':'.'),'Your link still works: '+share+(code?' · your code: '+code:''),'Here is one you can post today:',posts[2],'Anything you need from us? Just reply. We are glad you are part of the team.','The Glow Lab team']}}
async function nudge({ids,kind,actor},{refresh=()=>require('./partners.cjs').refresh(false)}={}){
 if(!KINDS.includes(kind))fail('Pick a starter kit or a we-miss-you note.');const want=[...new Set((Array.isArray(ids)?ids:[]).map(x=>String(x)))].filter(x=>/^\d{1,20}$/.test(x)).slice(0,100);if(!want.length)fail('Pick at least one affiliate.');
 const emails=require('./store-email.cjs');if(!emails.configuration().ready)fail('Connect automatic email first.',503);
 const cache=await refresh(),origin=String(emails.configuration().origin||'https://glowglps.com').replace(/\/$/,'');
 const {jobs,sent,skipped}=await transaction(async s=>{const local=new Map((await s.list('affiliates')).filter(a=>a.goaffpro_id).map(a=>[String(a.goaffpro_id),a])),top=topNow(await (s.listLite?s.listLite('orders'):s.list('orders'))),jobs=[],sent=[],skipped=[];
  for(const gid of want){const a=(cache.affiliates||[]).find(x=>x.id===gid);if(!a||a.status!=='approved'||!a.email){skipped.push({gid,why:'no email'});continue}
   const last=await s.get('partner_nudges',gid);if(last&&last.at>now()-GAP){skipped.push({gid,name:a.name,why:'nudged '+Math.round((now()-last.at)/86400)+' days ago'});continue}
   const store=local.get(gid),link=store&&store.active!==false?origin+'/store-next/'+store.slug:'',code=a.coupon||a.ref_code||'',c=content(kind,a,link,code,top);
   const job=await emails.enqueue(s,{id:'partner-nudge-'+gid+'-'+now(),kind:'partner_nudge',brand:'glow',to:a.email,related_id:gid,subject:c.subject,content:emails.template(c.title,c.lines,link||null,link?'Open my shop':null)});
   await s.put('partner_nudges',gid,{id:gid,at:now(),kind,by:actor||'owner'});await s.put('partner_log',require('node:crypto').randomUUID(),{at:now(),by:actor,action:'sent '+kind+' nudge',who:a.name,goaffpro_id:gid});if(job)jobs.push(job);sent.push({gid,name:a.name})}
  return{jobs,sent,skipped}});
 for(const j of jobs)await emails.safeDispatch(j);
 return{ok:true,sent:sent.length,skipped,names:sent.map(x=>x.name)}}
module.exports={nudge,content,topNow,GAP};
