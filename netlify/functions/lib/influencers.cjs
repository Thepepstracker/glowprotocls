'use strict';
// Glow Influencers (Jonah, 6 Dec 2026): the affiliate program becomes an influencer program that teaches who we are before
// how to sell. (6 Dec 2026: the daily theme is GLOW: growth, leadership, opportunity, wellness, be the glow; no motto.)
//   • Values first: the app opens with why Glow Lab does what it does, and keeps it under Me.
//   • Preview month: a new influencer's first 30 days earn store credit only (Glow Points); after that cash or credit
//     (affiliate-payouts.cjs reads preview_until).
//   • Month two is made for them: a plan chosen from how the first month went (foundation / momentum / pro), with weekly
//     disciplines to tick off and one technique to work on.
//   • Five pieces of advice every day, one per letter of GLOW: Growth, Leadership, Opportunity, Wellness, Be the glow.
//   • Levels from the second month: Rising 15% → Glow $750/mo 17% → Gold $1,500 19% → Diamond $3,000 22% → Icon $6,000 25%.
//     The level for a month comes from the month before. Each level has its own perks and points multiplier.
//   • Influencer points on every order (1 per $1 sold × level), plus order perks: $250+ bonus, $500+ a custom surprise
//     (goes to the team), $1,000+ a bigger bonus. Points buy things that bring more orders: a product to film, a 24-hour
//     flash code for followers, a shout-out from Heather.
// Commission changes in GoAffPro happen only when the owner turns "Apply level commissions" on (Jonah: decide about the
// current affiliates later).
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const DAY=86400,PREVIEW_DAYS=30,SYNC_EVERY=600;
// Influencers who join from here on get the preview month. (Whether the current affiliates also get one: Jonah decides later.)
let PROGRAM_START=1796619600; // 7 Dec 2026, 00:00 Eastern
const LEVELS=[
 {id:'rising',name:'Rising',min_cents:0,pct:15,mult:1,color:'#c9a24b',perks:['Your own shop link and code','A plan made for you every month','Influencer points on every order'],free:{}},
 {id:'glow',name:'Glow',min_cents:75000,pct:17,mult:1.25,color:'#e0a96d',perks:['17% commission','1.25× influencer points','An early look at new products'],free:{}},
 {id:'gold',name:'Gold',min_cents:150000,pct:19,mult:1.5,color:'#d4a017',perks:['19% commission','1.5× influencer points','A free flash code every month','Priority replies from the team'],free:{flash:1}},
 {id:'diamond',name:'Diamond',min_cents:300000,pct:22,mult:2,color:'#7fb2d9',perks:['22% commission','2× influencer points','A free product to film every month','Featured on glowglps.com'],free:{flash:1,film:1}},
 {id:'icon',name:'Icon',min_cents:600000,pct:25,mult:3,color:'#6b3fd6',perks:['25% commission','3× influencer points','A shout-out from Heather every month','A surprise box every quarter','A direct line to Jonah'],free:{flash:2,film:1,shoutout:1}}];
const REWARDS=[
 {id:'flash',name:'Flash code for your followers',cost:800,blurb:'A one-day code: 10% off for your people for 24 hours. Every order still counts for you.',icon:'⚡'},
 {id:'film',name:'A product to film',cost:1500,blurb:'Pick a product and we send it to you to film: unboxing, routine, review.',icon:'🎬'},
 {id:'shoutout',name:'A shout-out from Heather',cost:3000,blurb:'Heather mentions you and your link on one of her lives.',icon:'🎤'}];
const ORDER_PERKS=[{min:100000,points:500,label:'$1,000+ order: +500 points'},{min:50000,points:250,label:'$500+ order: +250 points and a custom surprise',surprise:true},{min:25000,points:100,label:'$250+ order: +100 points'}];
const VALUES=[
 {t:'Show up every day',why:'Show up every day before you worry about the perfect post. People trust what they see again and again, and trust is what sells.'},
 {t:'Say less, know more',why:'We would rather be the Einstein of peptides than the loudest voice. Learn the products, answer real questions, and skip the hype.'},
 {t:'Every vial checked by hand',why:'We pack each order one vial at a time and check it before the box is sealed. Your name is on every order you send us, so we protect it.'},
 {t:'Tell people the truth',why:'Tracking goes out the moment a label is made, and when we get something wrong we fix it fast. Honesty is the brand.'},
 {t:'Research use only, always',why:'We never make health claims, and neither do our influencers. That keeps you, your followers and Glow Lab here for the long run.'},
 {t:'Treat every buyer like family',why:'Say thank you. Check in a few weeks later. People come back to the person who remembered them.'}];
// G·L·O·W (Jonah, 6 Dec 2026: "growth, leadership, opportunity and wellness … the last one being 'Be the glow'").
// One card from each layer every day. Quotes are only ones checked against their source.
const ADVICE={
 growth:['Compare yourself to last month’s you, not to anyone else.','Your first ten sales are the hardest, and they teach you everything.','Learn one product well this week: what it is, how it is stored, what people ask about it.','Progress you can measure is progress you can repeat. Write down one number every Sunday.','Finish what you started this week before you try anything new.','A no is information, not a verdict.',['A journey of a thousand miles begins with a single step.','Lao Tzu, Tao Te Ching'],['We are what we repeatedly do. Excellence, then, is not an act but a habit.','Will Durant, summing up Aristotle (1926)'],['Fall seven times, stand up eight.','Japanese proverb'],['Little by little, one goes far.','Spanish proverb']],
 leadership:['Lead by example: post the routine you actually use.','Reply to every comment within a day. People follow the person who answers.','Say less, know more. One clear answer beats ten loud posts.','Keep your word on the small things: if you said you would post, post.','When someone asks a question you can’t answer, say so, and find out. That is trust.','Show up on the slow days too. That is where people see who you are.',['Well done is better than well said.','Benjamin Franklin, Poor Richard’s Almanack (1737)']],
 opportunity:['Heather goes live most nights around 8 PM Eastern. Share the live with your people.','Put your link in your bio today. Five seconds of work that keeps working.','Answer one real follower question in a post. Questions are your best ideas.','Check in with a past buyer this week. People come back to the person who remembered them.','Reuse the format of your best post. Change the words, keep the shape.','New customers earn Glow Points: 100 points is $5 off. That is a good reason for them to make an account.','Plan a flash-code day with your influencer points and tell your followers ahead of time.',['Do what you can, with what you have, where you are.','Squire Bill Widener, quoted by Theodore Roosevelt (1913)']],
 wellness:['Pick two content days a week and protect the rest. Rest is part of the work.','Put the phone down for the first hour of the day. The comments will wait.','Drink some water and step outside before you film. You will look and feel better on camera.','Go to bed at the same time this week. Consistency starts the night before.','Mute anyone who drains you. Your energy is part of your brand.','Take a real day off this week, with no posting and no checking.','Celebrate one small win today, out loud.'],
 glow:['Say thank you to every buyer. The app shows you who they are.','Be the reason someone smiles in your comments today.','Share your honest experience. A real story glows brighter than a perfect one.','Keep it about your routine and the brand. No health claims, ever. That protects you and your people.','Treat every buyer like family: thank them now, check in later.','Lift up another influencer this week. Rising together is the Glow Lab way.',['Say less, know more.','Glow Lab']]};
const LAYERS=[['growth','Growth','G'],['leadership','Leadership','L'],['opportunity','Opportunity','O'],['wellness','Wellness','W'],['glow','Be the glow','✦']];
const PLANS={
 foundation:{name:'Foundation',why:'Your first month was a warm-up. This month is about habits, not results.',target:'Your first sale',technique:'Show your routine, don’t describe it.',tasks:['Post 3 times this week','Link in your bio','A story on 5 different days','Reply to every comment','Share one of Heather’s lives']},
 momentum:{name:'Momentum',why:'You made sales. Now we make them steady.',target:'Beat last month by half',technique:'Hooks: open with the result or the question.',tasks:['Post 4 times this week','Thank every buyer by message','Share one of Heather’s lives','Repeat the format of your best post','Check in with one past buyer']},
 pro:{name:'Pro',why:'You know how to sell. This month is about the next level.',target:'Reach the next level',technique:'Tell a story in a series: three posts, one thread.',tasks:['Post 5 times this week','One longer video (60+ seconds)','Check in with two past buyers','Plan a flash-code day','Answer three follower questions on camera']}};

// ---- helpers ----
function et(t=now()){const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000)).forEach(x=>p[x.type]=x.value);return{y:+p.year,m:+p.month,d:+p.day,min:Number(p.hour)*60+Number(p.minute),month:p.year+'-'+p.month,date:p.year+'-'+p.month+'-'+p.day}}
const monthOf=t=>et(t).month;const prevMonth=m=>{const [y,mo]=m.split('-').map(Number);return mo===1?(y-1)+'-12':y+'-'+String(mo-1).padStart(2,'0')};
function isoWeek(t){const d=new Date(t*1000);const u=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));const day=u.getUTCDay()||7;u.setUTCDate(u.getUTCDate()+4-day);const y=u.getUTCFullYear(),w=Math.ceil(((u-Date.UTC(y,0,1))/DAY/1000+1)/7);return y+'-W'+String(w).padStart(2,'0')}
const levelFor=c=>LEVELS.slice().reverse().find(l=>(c||0)>=l.min_cents)||LEVELS[0];
const levelById=id=>LEVELS.find(l=>l.id===id)||LEVELS[0];
const sold=(orders,gid,month)=>orders.filter(o=>o.affiliate_id===gid&&o.status!=='rejected'&&monthOf(o.created)===month).reduce((n,o)=>n+(o.total||0),0);
function seedPick(list,seed){const h=crypto.createHash('sha256').update(seed).digest();return list[h.readUInt32BE(0)%list.length]}
// Five pieces of advice for today, one from each layer (same all day, different per person).
function advice(gid,t=now()){const d=et(t).date;return LAYERS.map(([k,label,letter])=>{const x=seedPick(ADVICE[k],d+':'+gid+':'+k);return Array.isArray(x)?{key:k,letter,layer:label,text:x[0],by:x[1]}:{key:k,letter,layer:label,text:x}})}
function planKind(soldCents,orders){return soldCents>=75000?'pro':orders>0?'momentum':'foundation'}

// One influencer record per GoAffPro affiliate, made the first time they are seen.
async function ensure(s,a,t=now()){let r=await s.get('influencers',a.id);if(r)return r;const joined=Math.max(a.approved_at||a.created_at||0,0)||t;
 r={id:a.id,name:a.name,joined,preview_until:joined>=PROGRAM_START?joined+PREVIEW_DAYS*DAY:0,points:0,level:'rising',level_month:'',checks:{},seen_values:false,created:t};await s.put('influencers',a.id,r);return r}
async function addPoints(s,r,key,points,kind,note){const id=r.id+':'+key;if(await s.get('inf_points',id))return false;r.points=(r.points||0)+points;await s.put('inf_points',id,{id,gid:r.id,points,kind,note:String(note||'').slice(0,160),created:now(),balance_after:r.points});return true}

// ---- every 10 minutes: points for new orders, order perks; on the 1st: levels ----
let lastSync=0;
async function sync({force=false,t=now(),refresh=()=>require('./partners.cjs').refresh(false),push=require('./web-push.cjs')}={}){
 if(!force&&Date.now()-lastSync<SYNC_EVERY*1000)return{status:'waiting'};lastSync=Date.now();
 const cache=await refresh();const affs=(cache.affiliates||[]).filter(a=>a.status==='approved'),orders=(cache.orders||[]).filter(o=>(o.created||0)>=PROGRAM_START);
 const tell=[],requests=[];
 await transaction(async s=>{for(const a of affs){const r=await ensure(s,a,t);const lv=levelById(r.level);
   for(const o of orders.filter(o=>o.affiliate_id===a.id)){
    if(o.status==='rejected'){const got=await s.get('inf_points',r.id+':order:'+o.id);if(got&&!(await s.get('inf_points',r.id+':order-undo:'+o.id)))await addPoints(s,r,'order-undo:'+o.id,-got.points,'order_undo','Order '+(o.number||o.id)+' was refunded');continue}
    const base=Math.floor((o.total||0)/100*lv.mult);if(await addPoints(s,r,'order:'+o.id,base,'order','Order '+(o.number||o.id)+' · '+lv.name+' '+lv.mult+'×')){
     const perk=ORDER_PERKS.find(p=>(o.total||0)>=p.min);let msg='+'+base+' influencer points';
     if(perk&&await addPoints(s,r,'perk:'+o.id,perk.points,'order_perk',perk.label)){msg+=' and +'+perk.points+' bonus';if(perk.surprise){const id='surprise-'+o.id;if(!await s.get('inf_requests',id)){await s.put('inf_requests',id,{id,gid:r.id,name:a.name,email:a.email,kind:'surprise',details:'A '+((o.total||0)/100).toFixed(2)+' dollar order ('+(o.number||o.id)+'). Send a custom surprise.',status:'open',created:t});requests.push(a.name)}msg+=' 🎁 A surprise is on its way'}}
     tell.push({gid:r.id,msg})}}
   await s.put('influencers',r.id,r)}});
 if(requests.length){try{await push.sendAll({kind:'messages',title:'🎁 Influencer surprise to send',body:requests.slice(0,4).join(', ')+' made a $500+ sale.',url:'/store-next/admin?view=partners#influencers',tag:'inf-req'})}catch{}}
 await levels({t,cache,push});return{status:'ok',points_for:tell.length}}

// The 1st of each month: everyone's level from last month's sales. GoAffPro commission only when the owner switched it on.
async function levels({t=now(),cache,push,force=false,ga=(p,b,m)=>require('./goaffpro.cjs').request(p,b,m)}={}){
 const e=et(t);const month=e.month,last=prevMonth(month);const st=await transaction(s=>s.get('integrations','inf_levels'));if(!force&&st&&st.month===month)return{status:'done'};
 const cfg=await settings();const changed=[];
 await transaction(async s=>{for(const a of (cache.affiliates||[]).filter(a=>a.status==='approved')){const r=await ensure(s,a,t);const lv=levelFor(sold(cache.orders||[],a.id,last));
  const before=r.level;r.level=lv.id;r.level_month=month;r.last_month_cents=sold(cache.orders||[],a.id,last);r.last_month_orders=(cache.orders||[]).filter(o=>o.affiliate_id===a.id&&o.status!=='rejected'&&monthOf(o.created)===last).length;
  r.plan={kind:planKind(r.last_month_cents,r.last_month_orders),month};/* re-applied as experienced: skip the basics */if(r.plan.kind==='foundation'&&r.experience==='pro')r.plan.kind='momentum';if(before!==lv.id)changed.push({gid:a.id,name:a.name,from:before,to:lv.id,up:LEVELS.findIndex(x=>x.id===lv.id)>LEVELS.findIndex(x=>x.id===before)});await s.put('influencers',r.id,r)}
  await s.put('integrations','inf_levels',{id:'inf_levels',month,at:now(),changed:changed.length})});
 const applied=[];if(cfg.auto_commission)for(const c of changed){try{if(require('./glow-ledger.cjs').isLocalId(c.gid)||await require('./glow-ledger.cjs').on()){const bps=Math.round(levelById(c.to).pct*100);await transaction(async s2=>{for(const a of await s2.list('affiliates'))if(String(a.goaffpro_id||'')===String(c.gid)&&(a.brand||'glow')==='glow'){a.commission_bps=bps;a.management_revision=(a.management_revision||0)+1;await s2.put('affiliates',a.slug,a)}})} /* after the switch: our own rate, not GoAffPro's */ else await ga('/admin/affiliates/'+c.gid,{commission:{type:'percentage',amount:levelById(c.to).pct,on:'order'}},'PATCH');applied.push(c.gid)}catch(err){c.error=String(err.message).slice(0,120)}}
 for(const c of changed.filter(c=>c.up)){try{await push.sendTo('partner_push_subs',x=>x.gid===c.gid,{title:'You reached '+levelById(c.to).name+' ✨',body:levelById(c.to).perks.slice(0,2).join(' · '),url:'/store-next/partners.html?app=1',tag:'inf-level'})}catch{}}
 return{status:'ok',changed:changed.length,applied:applied.length}}

async function settings(){return await transaction(s=>s.get('settings','influencer_program'))||{id:'influencer_program',auto_commission:false}}

// ---- the app ----
function inPreview(r,t=now()){return !!(r.preview_until&&t<r.preview_until)}
async function view(a,cache,t=now()){return transaction(async s=>{const r=await ensure(s,a,t);const month=monthOf(t),lv=levelById(r.level),idx=LEVELS.findIndex(x=>x.id===lv.id),next=LEVELS[idx+1]||null;
 const thisMonth=sold(cache.orders||[],a.id,month),ledger=(await s.list('inf_points')).filter(p=>p.gid===a.id).sort((x,y)=>y.created-x.created).slice(0,30);
 const used=(await s.list('inf_requests')).filter(q=>q.gid===a.id&&monthOf(q.created)===month&&q.free).reduce((m,q)=>(m[q.kind]=(m[q.kind]||0)+1,m),{});
 const pv=inPreview(r,t),week=isoWeek(t),plan=r.plan?PLANS[r.plan.kind]:null;
 return{name:a.name,first:String(a.first_name||a.name||'').split(' ')[0],values:VALUES,seen_values:!!r.seen_values,advice:advice(a.id,t),
  preview:pv?{until:r.preview_until,days_left:Math.max(0,Math.ceil((r.preview_until-t)/DAY))}:null,
  levels:pv?null:{current:lv.id,list:LEVELS.map(l=>({id:l.id,name:l.name,min_cents:l.min_cents,pct:l.pct,mult:l.mult,color:l.color,perks:l.perks})),this_month_cents:thisMonth,next:next?{id:next.id,name:next.name,need_cents:Math.max(0,next.min_cents-thisMonth)}:null},
  points:{balance:r.points||0,ledger:ledger.map(p=>({points:p.points,note:p.note,at:p.created})),rewards:REWARDS.map(x=>({...x,free_left:Math.max(0,(lv.free[x.id]||0)-(used[x.id]||0))})),order_perks:ORDER_PERKS.map(p=>p.label).reverse(),mult:lv.mult},
  plan:pv?null:plan?{kind:r.plan.kind,...plan,week,done:(r.checks||{})[week]||{}}:{kind:'foundation',...PLANS.foundation,week,done:(r.checks||{})[week]||{}}}})}
async function check(a,b,t=now()){const idx=Number(b.task);if(!Number.isInteger(idx)||idx<0||idx>9)fail('Which one?');return transaction(async s=>{const r=await ensure(s,a,t);const w=isoWeek(t);r.checks=r.checks||{};const d=r.checks[w]||{};if(b.done===false)delete d[idx];else d[idx]=now();r.checks[w]=d;
 for(const k of Object.keys(r.checks).sort().slice(0,-12))delete r.checks[k];
 // A full week of disciplines: 100 points, once a week.
 const kind=(r.plan&&r.plan.kind)||'foundation';let bonus=0;if(Object.keys(d).length>=PLANS[kind].tasks.length&&await addPoints(s,r,'week:'+w,100,'discipline','A full week of disciplines ('+w+')'))bonus=100;
 await s.put('influencers',r.id,r);return{ok:true,done:d,bonus,balance:r.points}})}
async function seenValues(a){return transaction(async s=>{const r=await ensure(s,a);r.seen_values=true;await s.put('influencers',r.id,r);return{ok:true}})}
async function redeem(a,b,t=now()){const rw=REWARDS.find(x=>x.id===b.id);if(!rw)fail('Pick a reward.');
 const out=await transaction(async s=>{const r=await ensure(s,a,t);if(inPreview(r,t))fail('Rewards open after your preview month.',409);const lv=levelById(r.level),month=monthOf(t);
  const usedFree=(await s.list('inf_requests')).filter(q=>q.gid===a.id&&q.kind===rw.id&&q.free&&monthOf(q.created)===month).length,free=usedFree<(lv.free[rw.id]||0);
  if(!free&&(r.points||0)<rw.cost)fail('You need '+(rw.cost-(r.points||0)).toLocaleString('en-US')+' more points for this.',409);
  const id=rw.id+'-'+a.id+'-'+crypto.randomBytes(4).toString('hex'),details=String(b.details||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,300);
  if(rw.id==='film'&&!details)fail('Tell us which product you want to film.');
  let code='';
  if(rw.id==='flash'){const store=(await s.list('affiliates')).find(x=>String(x.goaffpro_id)===a.id&&x.active!==false&&(x.brand||'glow')==='glow');if(!store)fail('You need a shop link first. Ask the team to make yours.',409);
   code=('FLASH'+String(a.first_name||a.name||'').replace(/[^A-Za-z]/g,'').toUpperCase().slice(0,8)+crypto.randomBytes(2).toString('hex').toUpperCase()).slice(0,20);
   await s.put('coupons',code,{code,kind:'percent',allow_stacking:false,products:[],bundles:[],brand:'glow',affiliate:store.slug,value:10,minimum:0,max_uses:300,used:0,expires:t+DAY,active:1,flash_for:a.id})}
  if(!free)await addPoints(s,r,'redeem:'+id,-rw.cost,'redeem',rw.name);
  await s.put('inf_requests',id,{id,gid:a.id,name:a.name,email:a.email,kind:rw.id,details:rw.id==='flash'?'Code '+code+' (10% off, 24 hours)':details,status:rw.id==='flash'?'done':'open',free,cost:free?0:rw.cost,created:t});
  await s.put('influencers',r.id,r);return{ok:true,code,expires:code?t+DAY:0,free,balance:r.points,id}});
 if(rw.id!=='flash'){try{await require('./web-push.cjs').sendAll({kind:'messages',title:(rw.id==='film'?'🎬 Product to film':'🎤 Shout-out')+' for '+a.name,body:String(b.details||rw.name).slice(0,140),url:'/store-next/admin?view=partners#influencers',tag:'inf-req-'+out.id})}catch{}}
 return out}

// Glow Partners routes (the partner is signed in; called outside one transaction).
// (New-sale alerts already come from partner-push.cjs; points show up in the app.)
async function partnerRoute(path,body,acct){if(acct.program==='zader')fail('Glow Influencers is for Glow Lab.',400);const cache=await require('./partners.cjs').refresh(false).catch(()=>({orders:[],affiliates:[]}));
 const g=(cache.affiliates||[]).find(x=>x.id===acct.id)||{},a={...g,id:acct.id,name:g.name||acct.name,email:g.email||acct.email};
 if(path==='/partner/inf/renew')return require('./influencer-renewal.cjs').appSubmit(acct.id,body);
 if(path==='/partner/inf')return{...await view(a,cache),renewal:await require('./influencer-renewal.cjs').appState(acct.id)};if(path==='/partner/inf/check')return check(a,body);if(path==='/partner/inf/seen')return seenValues(a);if(path==='/partner/inf/redeem')return redeem(a,body);fail('Endpoint not found.',404)}

// ---- Management ----
async function adminView(){const cache=await require('./partners.cjs').refresh(false).catch(()=>({orders:[],affiliates:[]})),t=now(),month=monthOf(t);
 return transaction(async s=>{const infs=await s.list('influencers'),reqs=(await s.list('inf_requests')).sort((a,b)=>b.created-a.created);const cfg=await s.get('settings','influencer_program')||{auto_commission:false};
  const counts={};for(const r of infs)counts[r.level||'rising']=(counts[r.level||'rising']||0)+1;
  return{settings:{auto_commission:!!cfg.auto_commission},levels:LEVELS.map(l=>({id:l.id,name:l.name,min_cents:l.min_cents,pct:l.pct,count:counts[l.id]||0})),preview:infs.filter(r=>inPreview(r,t)).length,
   open:reqs.filter(q=>q.status==='open').slice(0,100),recent:reqs.filter(q=>q.status!=='open').slice(0,30),
   leaders:infs.map(r=>({gid:r.id,name:r.name,level:r.level,points:r.points||0,month_cents:sold(cache.orders||[],r.id,month)})).sort((a,b)=>b.month_cents-a.month_cents).slice(0,10)}})}
async function adminRoute(path,body,method,who,isOwner){
 if(path.startsWith('/admin/partners/influencers/renewals'))return require('./influencer-renewal.cjs').adminRoute(path,body,method,who,isOwner); // re-applications (influencer-renewal.cjs)
 if(path==='/admin/partners/influencers'&&method==='GET')return adminView();if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/admin/partners/influencers/done')return transaction(async s=>{const q=await s.get('inf_requests',String(body.id||'').slice(0,80));if(!q)fail('That request is gone.',404);q.status='done';q.done_by=who;q.done_at=now();await s.put('inf_requests',q.id,q);return{ok:true}});
 if(path==='/admin/partners/influencers/settings'){if(!isOwner)fail('Only the owner can change this.',403);return transaction(async s=>{const c=await s.get('settings','influencer_program')||{id:'influencer_program'};c.auto_commission=body.auto_commission===true;c.by=who;c.at=now();await s.put('settings','influencer_program',c);return{ok:true,auto_commission:c.auto_commission}})}
 fail('Endpoint not found.',404)}

module.exports={sync,levels,view,check,redeem,seenValues,partnerRoute,adminRoute,adminView,advice,levelFor,LEVELS,REWARDS,VALUES,PLANS,ADVICE,inPreview,isoWeek,get PROGRAM_START(){return PROGRAM_START},_start:t=>{PROGRAM_START=t}};
