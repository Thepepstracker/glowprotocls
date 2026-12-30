'use strict';
// Glow Partners (Jonah, 28 Nov 2026): "an affiliate dashboard for one admin and the affiliates. then the affiliate app, so
// that they have their own dashboard and the admin has her own dashboard, but shows nothing of what us, the admins have
// done ... this will be linked to goaffpro."
//
// Two sides, both fed from GoAffPro (api.goaffpro.com/v1, endpoints checked in its Swagger reference on 28 Nov 2026):
//   GET   /admin/affiliates  (status pending|approved|invited|rejected; totals such as total_referral_earnings)
//   PATCH /admin/affiliates/{id}  {status: approved|rejected}
//   GET   /admin/orders      (affiliate_id, number, total, subtotal, commission, status, created, customer, line_items)
//   GET   /admin/traffic     (one row per visit: affiliate_id, created_at)
//
// 1. Affiliate Manager (staff role affiliate_manager, and the owner): who is selling and who has gone quiet, new sign-ups
//    to approve or decline, messages to every affiliate, and app invites. Never store totals, customers or settings.
// 2. The affiliate's own app (/store-next/partners.html): a separate login (password, then Face ID / Touch ID) with its
//    own cookie and sessions. It can only ever read that one affiliate's own sales. No /admin route accepts it.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),accounts=require('./customer-accounts.cjs'),emails=require('./store-email.cjs'),api=require('./goaffpro.cjs'),brands=require('./brands.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const str=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const cents=v=>Number.isFinite(Number(v))?Math.round(Number(v)*100):0;
const toTime=v=>{if(v==null||v==='')return 0;if(typeof v==='number')return v>1e12?Math.floor(v/1000):Math.floor(v);const raw=String(v).trim(),t=Date.parse(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)?raw.replace(' ','T')+'Z':raw);return Number.isFinite(t)?Math.floor(t/1000):0}; // a date with no zone is UTC
const COOKIE='glow_partner',LIFE=30*86400,CACHE_FRESH=600,CACHE_KEY='goaffpro_partners';
const firstName=n=>str(n,80).split(' ')[0]||'';

// ---------- GoAffPro cache ----------
const AFF_FIELDS='id,name,first_name,last_name,email,phone,instagram,facebook,website,ref_code,coupon,coupons,status,commission,created_at,approved_at,date_of_birth,total_referral_earnings,total_amount_paid,total_amount_pending,number_of_orders,comments,personal_message,last_login,blocked_at';
const ORDER_FIELDS='id,affiliate_id,number,total,subtotal,commission,status,created,customer_email,customer,line_items,is_paid';
function cleanAffiliate(a){const name=str(a.name||[a.first_name,a.last_name].filter(Boolean).join(' '),120);
 return{id:String(a.id),name,first_name:str(a.first_name,60)||firstName(name),email:str(a.email,160).toLowerCase(),phone:str(a.phone,40),instagram:str(a.instagram,120),facebook:str(a.facebook,160),website:str(a.website,200),ref_code:str(a.ref_code,60),
  coupon:str(typeof a.coupon==='object'&&a.coupon?a.coupon.code:a.coupon,60),status:a.blocked_at?'blocked':str(a.status,20),created_at:toTime(a.created_at),approved_at:toTime(a.approved_at),birthday:/^\d{4}-\d{2}-\d{2}/.test(String(a.date_of_birth||''))?String(a.date_of_birth).slice(5,10):'',
  earned:cents(a.total_referral_earnings),paid:cents(a.total_amount_paid),pending:cents(a.total_amount_pending),orders:Number.isSafeInteger(Number(a.number_of_orders))?Number(a.number_of_orders):0,note:str(a.comments||a.personal_message,400)}}
function buyerOf(o){const c=o.customer;let name='',email=str(o.customer_email,160);
 if(c&&typeof c==='object'){name=str(c.name||[c.first_name,c.last_name].filter(Boolean).join(' '),120);email=email||str(c.email,160)}else if(typeof c==='string'){if(c.includes('@'))email=email||str(c,160);else name=str(c,120)}
 const ship=o.shipping_address||o.data&&o.data.shipping_address;if(!name&&ship&&typeof ship==='object')name=str(ship.name||[ship.first_name,ship.last_name].filter(Boolean).join(' '),120);
 return{name,email:email.toLowerCase()}}
function itemsOf(list){return(Array.isArray(list)?list:[]).slice(0,30).map(l=>({name:str(l&&(l.name||l.title||l.product_name),120)||'Item',qty:Math.max(1,Math.round(Number(l&&l.quantity))||1)})).filter(i=>!/^Order\b/i.test(i.name)&&i.name!=='Item')} // live GoAffPro has lines named "Order GLP-…" (28 Nov)
function cleanOrder(o){const b=buyerOf(o);return{id:String(o.id),affiliate_id:String(o.affiliate_id||''),number:str(o.number,60),total:cents(o.total),subtotal:cents(o.subtotal),commission:cents(o.commission),status:str(o.status,20)||'approved',created:toTime(o.created),buyer:b.name,email:b.email,items:itemsOf(o.line_items)}}

let refreshing=null,fetchHook=null,lastChange=0;
async function ga(path,body,method){return fetchHook?fetchHook(path,body,method):api.request(path,body,method)}
async function pullAll(){
 // Paging is defensive: GoAffPro's page size and sort order are not documented, so pages are de-duplicated by id and the
 // loop stops when a page brings nothing new (not when a page looks short).
 const affiliates=new Map();for(const status of ['approved','pending'])for(let offset=0,page=0;page<60;page++){const d=await ga('/admin/affiliates?fields='+AFF_FIELDS+'&status='+status+'&limit=100&offset='+offset);const list=(Array.isArray(d&&d.affiliates)?d.affiliates:[]).filter(a=>a&&a.id!=null);let added=0;for(const a of list)if(!affiliates.has(String(a.id))){affiliates.set(String(a.id),cleanAffiliate(a));added++}if(!added)break;offset+=list.length}
 const orders=new Map();let since=0;for(let page=0;page<80;page++){const d=await ga('/admin/orders?fields='+ORDER_FIELDS+'&limit=250&since_id='+since);const list=(Array.isArray(d&&d.orders)?d.orders:[]).filter(o=>o&&o.id!=null);let added=0;for(const o of list){const id=String(o.id);if(!orders.has(id)){orders.set(id,cleanOrder(o));added++}const n=Number(o.id);if(Number.isSafeInteger(n)&&n>since)since=n}if(!added)break}
 const traffic={},errors={};try{const min=new Date((now()-30*86400)*1000).toISOString();let since=0;const week=now()-7*86400,seenVisits=new Set();
  for(let page=0;page<60;page++){const d=await ga('/admin/traffic?fields=id,affiliate_id,created_at&limit=500&created_at_min='+encodeURIComponent(min)+'&since_id='+since);const list=Array.isArray(d&&d.traffic)?d.traffic:[];let added=0;
   for(const v of list){if(!v||v.id==null||seenVisits.has(String(v.id)))continue;seenVisits.add(String(v.id));added++;const n=Number(v.id);if(Number.isSafeInteger(n)&&n>since)since=n;const when=toTime(v.created_at);if(when&&when<now()-30*86400)continue;const k=String(v.affiliate_id||'');if(!k)continue;const t=traffic[k]||(traffic[k]={d30:0,d7:0});t.d30++;if(when>=week)t.d7++}if(!added)break}
 }catch(e){errors.traffic=e.kind==='authorization'?'Clicks need the traffic permission on the GoAffPro key.':'Clicks could not be loaded from GoAffPro right now.'}
 return{at:now(),affiliates:[...affiliates.values()],orders:[...orders.values()],traffic,errors}}
// After the switch to our own commission (glow-ledger.cjs, 10 Dec 2026): store orders counted in our ledger are added to the
// GoAffPro picture, each influencer's "pending" becomes what our ledger owes, and if GoAffPro cannot be reached (or is turned
// off) the affiliates and their history come from our GoAffPro copy, so the Partners app and dashboards keep working.
// Before the switch only the affiliates approved here (our own ids) and their sales are added; GoAffPro's people are untouched.
async function withLedger(pull){const L=require('./glow-ledger.cjs'),full=await L.on(),locals=await L.localAffiliates();if(!full&&!locals.length)return pull();
 const isMine=new Set(locals.map(a=>a.id));
 let data;try{if(full)throw Object.assign(new Error('GoAffPro is not used any more.'),{status:502});data=await pull()}catch(e){const last=full?null:await transaction(s=>s.get('integrations',CACHE_KEY));
  if(last)data={...last,affiliates:(last.affiliates||[]).filter(a=>!isMine.has(a.id)),orders:(last.orders||[]).filter(o=>o.source!=='store'),errors:{...(last.errors||{}),sync:'GoAffPro could not be reached just now. Showing the last copy for its affiliates; ours are up to date.'}};
  else{const [aff,ord]=await transaction(async s=>[await s.list('ga_archive_affiliates'),await s.list('ga_archive_orders')]);if(!aff.length)throw e;
  data={at:now(),affiliates:aff.filter(a=>['approved','pending'].includes(a.status)).map(cleanAffiliate),orders:ord.map(cleanOrder),traffic:{},errors:{}}}} // after the switch GoAffPro is never asked: its history comes from our copy
 {const who=await transaction(s=>L.contacts(s));for(const a of data.affiliates)if(!a.email&&who.has(a.id))a.email=who.get(a.id)} // GoAffPro stopped sending emails (Dec 2026)
 try{const have=new Set(data.affiliates.map(a=>a.id));for(const a of locals)if(!have.has(a.id))data.affiliates.push(a); // approved after the switch
  {const gone=await transaction(s=>require('./affiliate-end.cjs').endedIds(s));for(const a of data.affiliates)if(gone.has(a.id))a.status='ended'} // removed by us
  {const [clicks,affs]=await transaction(async s=>[await require('./growth.cjs').affClicks(s),await s.list('affiliates')]);const gidOf=new Map(affs.filter(a=>a.goaffpro_id).map(a=>[a.slug,String(a.goaffpro_id)]));data.traffic=data.traffic||{};
   for(const [slug,c] of Object.entries(clicks)){const g=gidOf.get(slug);if(!g||(!full&&!isMine.has(g)))continue;const t=data.traffic[g]||(data.traffic[g]={d30:0,d7:0});t.d30=Math.max(t.d30,c.d30);t.d7=Math.max(t.d7,c.d7)}} // our own clicks
  await L.reconcile();const mine=await L.cacheOrders(),owed=await L.owed();const seen=new Set(data.orders.map(o=>o.number));
  data.orders=[...data.orders,...mine.filter(o=>!seen.has(o.number))];for(const a of data.affiliates){if(owed.has(a.id))a.pending=Math.max(0,owed.get(a.id));else if(full)a.pending=0}if(full)data.ledger=true}catch(e){data.errors={...(data.errors||{}),ledger:'Our commission ledger could not be added: '+String(e.message||e).slice(0,120)}}
 return data}
// Someone just approved here: put them in the saved list now, so their app invite works without waiting on GoAffPro.
async function noteLocal(gid){const a=(await require('./glow-ledger.cjs').localAffiliates()).find(x=>x.id===String(gid));if(!a)return;lastChange=Date.now();
 await transaction(async s=>{const c=await s.get('integrations',CACHE_KEY)||{at:0,affiliates:[],orders:[],traffic:{},errors:{}};c.affiliates=[...(c.affiliates||[]).filter(x=>x.id!==a.id),a];await s.put('integrations',CACHE_KEY,c)})}
// Removed or brought back: show it at once, and never let a pull that started earlier put the old status back.
async function noteStatus(gid,status){lastChange=Date.now();await transaction(async s=>{const c=await s.get('integrations',CACHE_KEY);if(!c)return;c.affiliates=(c.affiliates||[]).map(a=>a.id===gid?{...a,status}:a);await s.put('integrations',CACHE_KEY,c)})}
async function endPartner(body,actor){const E=require('./affiliate-end.cjs'),out=await transaction(async s=>{const r=await E.end(s,body,actor);if(await s.get('partner_accounts',r.gid))await revoke(s,r.gid);return r});await noteStatus(out.gid,'ended');
 let emailed=false;if(body.send_email===true&&out.email&&emails.configuration().ready)try{const owed=(await require('./glow-ledger.cjs').owed()).get(out.gid)||0,m=E.letter(out.name,owed,require('./affiliate-payouts.cjs').nextPayout().text);const job=await transaction(s=>emails.enqueue(s,{id:'partner-ended-'+out.gid+'-'+now(),kind:'partner_ended',brand:'glow',to:out.email,related_id:out.gid,...m}));if(job){emailed=true;await emails.safeDispatch(job)}}catch{}
 return{ok:true,name:out.name,codes:out.codes,emailed}}
async function restorePartner(body,actor){const E=require('./affiliate-end.cjs'),gid=E.gidOf(body),r=await transaction(s=>E.restore(s,gid,actor));await noteStatus(gid,'approved');return r}
async function refresh(force){
 const cached=await transaction(s=>s.get('integrations',CACHE_KEY));if(!force&&cached&&cached.at>now()-CACHE_FRESH)return cached;
 if(force&&refreshing)await refreshing.catch(()=>{}); // a pull started before a change (an approval) would miss it
 if(!refreshing)refreshing=(async()=>{const started=Date.now();try{const data=await withLedger(pullAll);if(started>=lastChange)await transaction(s=>s.put('integrations',CACHE_KEY,data));return data}finally{refreshing=null}})(); // a pull that began before an approval is not saved over it
 if(cached&&!force){refreshing.catch(()=>{});return cached} // show what we have; the new copy is ready next time
 try{return await refreshing}catch(e){if(cached)return{...cached,errors:{...(cached.errors||{}),sync:'GoAffPro could not be reached just now. Showing the last copy.'}};throw Object.assign(new Error(e.kind==='authorization'?'GoAffPro rejected the store key. Check the GoAffPro access token permissions.':'GoAffPro could not be reached. Try again in a minute.'),{status:502})}}

// ---------- shared numbers ----------
const DAY=86400;
// Zader Partners (Jonah, 29 Nov 2026): the same app for Zader Health's own (native) affiliates, on zaderhealth.com.
// Same sessions, passwords and Face ID store, with program 'zader': account id 'z-<slug>', email key hash('zader:'+email),
// passkeys bound to zaderhealth.com. A Zader login only works on zaderhealth.com and a Glow login only on Glow's domains.
const ZID=/^z-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const programOf=h=>brands.fromHeaders(h).id==='zader'?'zader':'glow';
const progOf=a=>a&&a.program==='zader'?'zader':'glow';
const emailKey=(program,email)=>program==='zader'?hash('zader:'+email):hash(email);
const TXT={glow:{app:'Glow Influencers',team:'Glow Lab'},zader:{app:'Zader Partners',team:'Zader Health'}};
function nyMonth(t){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}).format(new Date(t*1000))}
function nyDay(t){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t*1000))}
const counted=o=>o.status!=='rejected';
function tierOf(sales30,last,t){if(!last)return{key:'new',label:'Not started yet'};if(sales30>=3)return{key:'hot',label:'On a roll'};if(sales30>=1)return{key:'selling',label:'Selling'};if(last>=t-60*DAY)return{key:'slowing',label:'Slowing down'};return{key:'quiet',label:'Gone quiet'}}

// ---------- Manager side ----------
async function managerData(s,cache){
 const t=now(),local=(await s.list('affiliates')).filter(a=>(a.brand||'glow')==='glow'&&a.provider!=='native'),byGid=new Map(local.filter(a=>a.goaffpro_id).map(a=>[String(a.goaffpro_id),a]));
 const accts=new Map((await s.list('partner_accounts')).map(a=>[a.id,a])),nudges=new Map((await s.list('partner_nudges')).map(n=>[n.id,n]));const storeItems=new Map((await (s.listLite?s.listLite('orders'):s.list('orders'))).filter(o=>(o.brand||'glow')==='glow').map(o=>[o.id,(o.items||[]).map(i=>({name:str(i.name,120),qty:i.quantity||1}))]));const byAff=new Map();for(const o of cache.orders||[]){if(!counted(o))continue;const l=byAff.get(o.affiliate_id)||[];l.push(o);byAff.set(o.affiliate_id,l)}
 const month=nyMonth(t),rows=[];
 for(const a of (cache.affiliates||[]).filter(a=>a.status==='approved')){const list=byAff.get(a.id)||[],d30=list.filter(o=>o.created>=t-30*DAY),last=list.reduce((m,o)=>Math.max(m,o.created),0),mon=list.filter(o=>nyMonth(o.created)===month),acct=accts.get(a.id),store=byGid.get(a.id),tr=(cache.traffic||{})[a.id]||{d30:0,d7:0};
  const products=new Map();for(const o of d30)for(const i of (storeItems.get(o.number)||o.items))products.set(i.name,(products.get(i.name)||0)+i.qty);
  rows.push({goaffpro_id:a.id,name:a.name,email:a.email,phone:a.phone,instagram:a.instagram,ref_code:a.ref_code,storefront:store?store.slug:'',storefront_active:!!(store&&store.active),owed_cents:Math.max(0,a.pending||0),joined:a.approved_at||a.created_at,
   sales_30:d30.length,sales_30_cents:d30.reduce((n,o)=>n+o.total,0),commission_30_cents:d30.reduce((n,o)=>n+o.commission,0),sales_month:mon.length,sales_month_cents:mon.reduce((n,o)=>n+o.total,0),sales_all:list.length,sales_all_cents:list.reduce((n,o)=>n+o.total,0),
   last_sale:last,days_quiet:last?Math.floor((t-last)/DAY):null,clicks_30:tr.d30,clicks_7:tr.d7,tier:tierOf(d30.length,last,t),top_products:[...products].sort((x,y)=>y[1]-x[1]).slice(0,3).map(([name,qty])=>({name,qty})),
   nudged:nudges.has(a.id)?{at:nudges.get(a.id).at,kind:nudges.get(a.id).kind}:null,
   app:acct?(acct.verified?{state:'active',last_login:acct.last_login||0,face_id:(acct.passkeys||[]).length>0}:{state:'invited',invited:acct.invited||0,off:!!acct.disabled,expired:!(acct.setup&&acct.setup.expires>t)}):{state:'none'}})}
 const rank={hot:0,selling:1,slowing:2,quiet:3,new:4};rows.sort((a,b)=>rank[a.tier.key]-rank[b.tier.key]||b.sales_30_cents-a.sales_30_cents||b.last_sale-a.last_sale||a.name.localeCompare(b.name));
 const pending=(cache.affiliates||[]).filter(a=>a.status==='pending').sort((a,b)=>b.created_at-a.created_at).map(a=>({goaffpro_id:a.id,name:a.name,email:a.email,phone:a.phone,instagram:a.instagram,facebook:a.facebook,website:a.website,note:a.note,signed_up:a.created_at}));
 const messages=(await s.list('partner_messages')).filter(m=>(m.program||'glow')==='glow').sort((a,b)=>b.created-a.created).slice(0,50);
 const counts={};for(const r of rows)counts[r.tier.key]=(counts[r.tier.key]||0)+1;
 const program={affiliates:rows.length,selling_30:rows.filter(r=>r.sales_30>0).length,sales_month:rows.reduce((n,r)=>n+r.sales_month,0),sales_month_cents:rows.reduce((n,r)=>n+r.sales_month_cents,0),commission_month_cents:rows.reduce((n,r)=>n+((byAff.get(r.goaffpro_id)||[]).filter(o=>nyMonth(o.created)===month).reduce((m,o)=>m+o.commission,0)),0),clicks_30:rows.reduce((n,r)=>n+r.clicks_30,0)};
 const applications=require('./affiliate-apply.cjs').listFor(await s.list('partner_applications'));
 return{at:cache.at,errors:cache.errors||{},email_ready:emails.configuration().ready,program,counts,affiliates:rows,pending,applications,messages,ledger:!!cache.ledger,removed:await require('./affiliate-end.cjs').removedList(s,new Map((cache.affiliates||[]).map(a=>[a.id,a.pending||0])))}}

async function decide(body,actor){const id=str(body.goaffpro_id,40),decision=body.decision;if(!/^\d{1,20}$/.test(id))fail('Which sign-up?');if(!['approved','rejected'].includes(decision))fail('Choose approve or decline.');
 const cache=await refresh(false),a=(cache.affiliates||[]).find(x=>x.id===id);if(!a)fail('That sign-up is not in the list. Refresh and try again.',404);if(a.status!=='pending')fail(a.name+' is already '+a.status+' in GoAffPro.',409);
 try{await ga('/admin/affiliates/'+id,{status:decision},'PATCH')}catch(e){fail(e.kind==='authorization'?'GoAffPro would not let the store change affiliates. The GoAffPro key needs permission to edit affiliates.':'GoAffPro did not save that. Try again in a minute.',502)}
 // Check just this one affiliate (fast), update the saved copy, and let the full refresh run in the background.
 lastChange=Date.now();let now_=null;try{const d=await ga('/admin/affiliates?id='+id+'&fields='+AFF_FIELDS);const r=(Array.isArray(d&&d.affiliates)?d.affiliates:[]).find(x=>String(x.id)===id);if(r)now_=cleanAffiliate(r)}catch{}
 const saved=now_||{...a,status:decision};await transaction(async s=>{const c=await s.get('integrations',CACHE_KEY);if(!c)return;c.affiliates=(c.affiliates||[]).map(x=>x.id===id?saved:x);await s.put('integrations',CACHE_KEY,c)});refresh(true).catch(()=>{});
 await transaction(s=>s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:decision==='approved'?'approved sign-up':'declined sign-up',who:a.name,goaffpro_id:id}));
 return{ok:true,name:a.name,status:now_?now_.status:decision,confirmed:!!now_&&now_.status===decision}}

async function message(s,body,actor){const title=str(body.title,80),text=String(body.body==null?'':body.body).replace(/\r/g,'').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').trim().slice(0,1500);if(!title)fail('Give the message a short title.');if(!text)fail('Write the message.');
 const id=crypto.randomUUID(),m={id,title,body:text,created:now(),by:actor};await s.put('partner_messages',id,m);await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'posted message',who:title});return{ok:true,message:m}}

// ---------- Partner accounts ----------
function origins(){try{return new URL(process.env.STORE_ORIGIN).origin}catch{return ''}}
function rpFor(h){const host=brands.hostOf(h['x-forwarded-host'])||brands.hostOf(h.host);const glow=new Set(brands.BRANDS.glow.hosts),zader=new Set(brands.BRANDS.zader.hosts);
 if(glow.has(host)||zader.has(host))return{rp:host.replace(/^www\./,''),origin:'https://'+host};
 if(process.env.STORE_LOCAL&&host==='zader.localhost')return{rp:host,origin:'http://'+host+(String(h['x-forwarded-host']||h.host||'').match(/:\d+$/)||[''])[0]};
 if(process.env.STORE_LOCAL&&(host==='localhost'||host==='127.0.0.1')){const o=origins();return{rp:host,origin:o&&new URL(o).hostname===host?o:'http://'+host+(String(h.host||'').match(/:\d+$/)||[''])[0]}}
 fail('Open the Glow Influencers app on glowglps.com.',403)}
function signKey(){const k=process.env.STORE_SESSION_SECRET||'';if(k.length<32)fail('Partner sign-in is not configured.',503);return k}
const sig=v=>crypto.createHmac('sha256',signKey()).update('partner:'+v).digest('base64url');
const eq=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y)};
async function newSession(s,a){const id=crypto.randomBytes(16).toString('hex'),expires=now()+LIFE,core=expires+'.'+id;await s.put('partner_sessions',id,{id,gid:a.id,expires,auth_version:a.auth_version||0});
 a.last_login=now();await s.put('partner_accounts',a.id,a);return `${COOKIE}=${core}.${sig(core)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${LIFE}${process.env.STORE_LOCAL?'':'; Secure'}`}
const clearCookie=()=>`${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${process.env.STORE_LOCAL?'':'; Secure'}`;
async function current(s,h,optional){const raw=(h.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));const parts=(raw||'').slice(COOKIE.length+1).split('.');
 const bad=()=>optional?null:fail('Please sign in.',401);if(parts.length!==3||Number(parts[0])<=now()||!eq(sig(parts[0]+'.'+parts[1]),parts[2]))return bad();
 const rec=await s.get('partner_sessions',parts[1]);if(!rec||rec.expires<=now())return bad();const a=await s.get('partner_accounts',rec.gid);if(!a||!a.verified||a.disabled||(a.auth_version||0)!==rec.auth_version||progOf(a)!==programOf(h))return bad();return{a,sid:rec.id}}
async function limit(s,key,max=8){const id=hash('partner-limit:'+key),r=await s.get('partner_limits',id),x=r&&r.until>now()?r:{count:0,until:now()+900};if(x.count>=max)fail('Too many tries. Wait 15 minutes and try again.',429);x.count++;await s.put('partner_limits',id,x)}
function setupUrl(a,token){return (progOf(a)==='zader'?(process.env.STORE_LOCAL&&origins()||'https://zaderhealth.com'):(emails.configuration().origin||origins()||'https://glowglps.com'))+'/store-next/partners.html#setup='+a.id+'.'+token}
async function invite(s,body,actor){const id=str(body.goaffpro_id,40);if(!/^\d{1,20}$/.test(id))fail('Which affiliate?');const cache=await s.get('integrations',CACHE_KEY);const g=cache&&(cache.affiliates||[]).find(x=>x.id===id);
 if(g&&!g.email)g.email=(await require('./glow-ledger.cjs').contacts(s)).get(id)||'';
 if(!g)fail('That affiliate is not in the list. Refresh and try again.',404);if(g.status!=='approved')fail('Approve '+g.name+' in GoAffPro first.',409);if(!g.email)fail(g.name+' has no email saved. Add it in Management → Customers → Affiliates.',409);
 const owner=await s.get('partner_emails',hash(g.email));if(owner&&owner.gid!==id)fail('Another affiliate already uses '+g.email+'.',409);
 const a=(await s.get('partner_accounts',id))||{id,verified:false,auth_version:0,passkeys:[],created:now()};const token=crypto.randomBytes(24).toString('base64url');
 if(a.email&&a.email!==g.email){const old=await s.get('partner_emails',hash(a.email));if(old&&old.gid===id)await s.remove('partner_emails',hash(a.email))}
 Object.assign(a,{email:g.email,name:g.name,setup:{token_hash:hash(token),expires:now()+7*DAY},invited:now(),invited_by:actor,disabled:false});await s.put('partner_accounts',id,a);await s.put('partner_emails',hash(g.email),{gid:id});
 const link=setupUrl(a,token);let job=null;if(body.send_email===true&&emails.configuration().ready)job=await emails.enqueue(s,{id:'partner-setup-'+hash(token),kind:'partner_setup',to:g.email,related_id:id,setup_hash:hash(token),expires:a.setup.expires,subject:a.verified?'Reset your Glow Influencers password':'Your Glow Influencers app is ready',
  content:emails.template('Your Glow Influencers app.',['Hi '+(g.first_name||g.name)+',','Your own Glow Influencers app is ready. It starts with who we are and why we do what we do, then shows your sales, your level, your influencer points, your codes and your shop link, all in one place.','Tap the button below to choose your password. After that you can turn on Face ID or Touch ID so signing in is one tap. This link works for 7 days.'],link,a.verified?'Choose a new password':'Set up my app')});
 if(job){a.link_emailed=now();await s.put('partner_accounts',id,a)}
 await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'app invite',who:g.name,goaffpro_id:id});return{link,job,expires:a.setup.expires,name:g.name,email:g.email,emailed:!!job}}
// Everyone who can't get in yet, in one tap (Jonah, 28 Dec 2026: "get all the affiliates in whether they sold anything or not
// and email them the necessary information to get in"). Skips people already in the app, logins the team turned off, anyone
// with no email, and anyone emailed a link in the last 24 hours, so a second tap never sends twice. Queued: the store's email
// worker sends a few at a time.
async function inviteAll(body,actor){if(body.confirm!=='SEND')fail('Confirm before sending.');if(!emails.configuration().ready)fail('Connect automatic email first.',503);const cache=await refresh(false);
 return transaction(async s=>{const who=await require('./glow-ledger.cjs').contacts(s),accts=new Map((await s.list('partner_accounts')).map(a=>[a.id,a])),sent=[],skipped=[];
  for(const g of (cache.affiliates||[]).filter(a=>a.status==='approved')){const a=accts.get(g.id);if(a&&a.verified&&!a.disabled)continue;
   if(a&&a.disabled){skipped.push({name:g.name,why:'login turned off'});continue}if(!(g.email||who.get(g.id))){skipped.push({name:g.name,why:'no email'});continue}
   if(a&&a.link_emailed>now()-DAY){skipped.push({name:g.name,why:'emailed today'});continue}
   try{const r=await invite(s,{goaffpro_id:g.id,send_email:true},actor);if(r.emailed)sent.push(g.name);else skipped.push({name:g.name,why:'not queued'})}catch(e){skipped.push({name:g.name,why:String(e.message||e).slice(0,120)})}}
  return{ok:true,sent:sent.length,names:sent,skipped}})}
// An affiliate GoAffPro gave us no email for: save it here, then their link can go out.
async function saveEmail(body,actor){const id=str(body.goaffpro_id,40),em=str(body.email,160).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/.test(em))fail('Enter a valid email address.');
 return transaction(async s=>{const own=await s.get('partner_emails',hash(em));if(own&&own.gid!==id)fail('Another affiliate already uses '+em+'.',409);const a=(await s.list('affiliates')).find(x=>String(x.goaffpro_id||'')===id&&(x.brand||'glow')==='glow'&&x.provider!=='native');
  if(!a)fail('Make their shop link first, then add the email.',404);a.email=em;await s.put('affiliates',a.slug,a);const c=await s.get('integrations',CACHE_KEY);if(c){c.affiliates=(c.affiliates||[]).map(x=>x.id===id?{...x,email:em}:x);await s.put('integrations',CACHE_KEY,c)}
  await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'saved an email',who:a.name,goaffpro_id:id});return{ok:true,name:a.name,email:em}})}
async function setupCheck(s,body,h){const m=String(body.setup||'').match(/^(\d{1,20}|z-[a-z0-9]+(?:-[a-z0-9]+)*)\.([A-Za-z0-9_-]{32})$/);const a=m&&await s.get('partner_accounts',m[1]);if(!a||a.disabled||!a.setup||a.setup.expires<=now()||!eq(hash(m[2]),a.setup.token_hash))fail('This setup link has expired or was already used. You can get a new one below.',403);if(h&&progOf(a)!==programOf(h))fail('Open this link on '+(progOf(a)==='zader'?'zaderhealth.com':'glowglps.com')+'.',403);return a}
// First sign-in without waiting for the team (Jonah, 28 Dec 2026: "make sure the affiliates can login"). 50 of 72 affiliates were
// stuck: their 7-day setup link had run out, and "Forgot your password?" only answered people who had already finished setting up.
// Now an approved affiliate who types the email we have on file gets a new setup link there. A login the team turned off, an
// affiliate who was removed or paused, and an unknown email get nothing (and the page never says which).
async function firstLink(s,email,prog){const m=await s.get('partner_emails',emailKey(prog,email));let a=m&&await s.get('partner_accounts',m.gid);
 if(a&&(a.disabled||a.verified||progOf(a)!==prog))return null;if(prog==='zader')return a||null;
 const cache=await s.get('integrations',CACHE_KEY),ok=(cache&&cache.affiliates||[]).filter(g=>g.status==='approved');let g;
 if(a)g=ok.find(x=>x.id===a.id);else{const on=await require('./glow-ledger.cjs').contacts(s);g=ok.find(x=>String(x.email||on.get(x.id)||'').trim().toLowerCase()===email)}
 if(!g)return null;if(a)return a;
 if(await s.get('partner_accounts',g.id))return null; // has a login under another email: the team changes that by hand
 a={id:g.id,email,name:g.name,verified:false,auth_version:0,passkeys:[],created:now(),invited:now(),invited_by:'self',disabled:false};await s.put('partner_emails',hash(email),{gid:g.id});return a}
async function revoke(s,id){const a=await s.get('partner_accounts',id);if(!a)fail('That affiliate has no app login.',404);for(const p of a.passkeys||[])await s.remove('partner_passkeys',hash(p.id));Object.assign(a,{disabled:true,verified:false,password:null,passkeys:[]});a.auth_version=(a.auth_version||0)+1;delete a.setup;await s.put('partner_accounts',id,a);return{ok:true}}

// ---------- Face ID / Touch ID (WebAuthn passkeys, verified here with node:crypto) ----------
const b64u=v=>Buffer.from(String(v||''),'base64url');
function clientData(b,type,challenge,origin){const raw=b64u(b.client_data);if(!raw.length||raw.length>4096)fail('Face ID did not finish. Try again.',401);let c;try{c=JSON.parse(raw.toString('utf8'))}catch{fail('Face ID did not finish. Try again.',401)}
 if(c.type!==type||!eq(c.challenge||'',challenge)||c.origin!==origin||c.crossOrigin===true)fail('Face ID did not match this app. Try again.',401);return raw}
function authData(b,rp){const d=b64u(b.auth_data);if(d.length<37)fail('Face ID did not finish. Try again.',401);if(!eq(d.subarray(0,32).toString('hex'),crypto.createHash('sha256').update(rp).digest('hex')))fail('Face ID did not match this app. Try again.',401);
 const flags=d[32];if(!(flags&1)||!(flags&4))fail('Face ID or Touch ID needs to confirm it is you.',401);return{d,flags,count:d.readUInt32BE(33)}}
async function passkeyStart(s,a,h){const {rp}=rpFor(h),challenge=crypto.randomBytes(32).toString('base64url');a.pk_challenge={challenge,expires:now()+300,rp};await s.put('partner_accounts',a.id,a);
 return{challenge,rp_id:rp,rp_name:TXT[progOf(a)].app,user:{id:Buffer.from('gp:'+a.id).toString('base64url'),name:a.email,display:a.name||a.email},exclude:(a.passkeys||[]).map(p=>p.id)}}
async function passkeyFinish(s,a,b,h){const {rp,origin}=rpFor(h),c=a.pk_challenge;if(!c||c.expires<=now()||c.rp!==rp)fail('That took too long. Tap Turn on Face ID again.',401);delete a.pk_challenge;await s.put('partner_accounts',a.id,a);
 clientData(b,'webauthn.create',c.challenge,origin);const {d,flags}=authData(b,rp);if(!(flags&0x40)||d.length<55)fail('Face ID did not finish. Try again.',401);const len=d.readUInt16BE(53),credId=d.subarray(55,55+len);
 const id=String(b.id||'');if(!/^[A-Za-z0-9_-]{16,400}$/.test(id)||!eq(credId.toString('base64url'),id))fail('Face ID did not finish. Try again.',401);
 const alg=Number(b.alg);if(![-7,-257].includes(alg))fail('This device uses a sign-in type the app does not support yet. Keep using your password.',400);let key;try{key=crypto.createPublicKey({key:b64u(b.public_key),format:'der',type:'spki'})}catch{fail('Face ID did not finish. Try again.',401)}
 if(alg===-7&&!(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails&&key.asymmetricKeyDetails.namedCurve==='prime256v1')||alg===-257&&key.asymmetricKeyType!=='rsa')fail('Face ID did not finish. Try again.',401);
 if(await s.get('partner_passkeys',hash(id)))fail('This device is already set up.',409);const label=str(b.label,40)||'This device';
 a.passkeys=[...(a.passkeys||[]).filter(p=>p.id!==id),{id,alg,public_key:key.export({format:'der',type:'spki'}).toString('base64url'),count:d.readUInt32BE(33),rp,label,created:now(),used:0}].slice(-8);a.auth_version=a.auth_version||0;await s.put('partner_accounts',a.id,a);await s.put('partner_passkeys',hash(id),{gid:a.id});
 return{ok:true,passkeys:publicKeys(a)}}
async function loginStart(s,h){const {rp}=rpFor(h),challenge=crypto.randomBytes(32).toString('base64url'),id=crypto.randomBytes(16).toString('hex');await s.put('partner_challenges',id,{id,challenge,rp,expires:now()+300});return{challenge_id:id,challenge,rp_id:rp}}
async function loginFinish(s,b,h){const {rp,origin}=rpFor(h),cid=String(b.challenge_id||'');const c=/^[a-f0-9]{32}$/.test(cid)&&await s.get('partner_challenges',cid);if(!c||c.expires<=now()||c.rp!==rp)fail('That took too long. Tap Sign in with Face ID again.',401);await s.remove('partner_challenges',cid);
 const id=String(b.id||''),map=/^[A-Za-z0-9_-]{16,400}$/.test(id)&&await s.get('partner_passkeys',hash(id)),a=map&&await s.get('partner_accounts',map.gid);const pk=a&&(a.passkeys||[]).find(p=>p.id===id);
 if(!a||!pk||!a.verified||a.disabled)fail('This device is not set up for Face ID yet. Sign in with your password, then turn on Face ID.',401);if(pk.rp!==rp||progOf(a)!==programOf(h))fail('Face ID was set up on a different website. Sign in with your password.',401);
 const raw=clientData(b,'webauthn.get',c.challenge,origin),{d,count}=authData(b,rp),data=Buffer.concat([d,crypto.createHash('sha256').update(raw).digest()]),key=crypto.createPublicKey({key:b64u(pk.public_key),format:'der',type:'spki'});
 let ok=false;try{ok=pk.alg===-7?crypto.verify('sha256',data,{key,dsaEncoding:'der'},b64u(b.signature)):crypto.verify('sha256',data,key,b64u(b.signature))}catch{ok=false}if(!ok)fail('Face ID did not match. Try again or use your password.',401);
 if(count&&pk.count&&count<=pk.count)fail('This sign-in looked copied, so it was blocked. Use your password.',401);pk.count=count;pk.used=now();return newSession(s,a)}
const publicKeys=a=>(a.passkeys||[]).map(p=>({id:p.id,label:p.label,created:p.created,used:p.used||0}));

// ---------- Partner dashboard ----------
// Only that one affiliate's own sales. Store orders add the products and catch sales GoAffPro has not shown yet.
async function dashboard(s,a,cache){const t=now(),found=(cache.affiliates||[]).find(x=>x.id===a.id);if(cache.at&&(cache.affiliates||[]).length&&(!found||found.status!=='approved'))fail('Your Glow Influencers app is paused right now. Please reach out to your Glow Lab affiliate manager.',403);const g=found||{id:a.id,name:a.name,first_name:firstName(a.name),email:a.email,earned:0,paid:0,pending:0};
 const local=(await s.list('affiliates')).find(x=>String(x.goaffpro_id||'')===a.id&&(x.brand||'glow')==='glow'&&x.provider!=='native');
 const store=local?(await (s.listLite?s.listLite('orders'):s.list('orders'))).filter(o=>o.affiliate===local.slug&&o.is_test===false&&(o.brand||'glow')==='glow'):[];const byNumber=new Map(store.map(o=>[o.id,o]));
 const sales=[],seen=new Set();
 for(const o of (cache.orders||[]).filter(o=>o.affiliate_id===a.id)){const so=byNumber.get(o.number);seen.add(o.number);
  sales.push({key:'g'+o.id,number:o.number,date:so?so.created:o.created,buyer:(so&&so.customer&&so.customer.name)||o.buyer,email:((so&&so.customer&&so.customer.email)||o.email||'').toLowerCase(),items:so?so.items.map(i=>({name:str(i.name,120),qty:i.quantity})):o.items,total:so?so.total:o.total,commission:o.commission,state:o.status==='rejected'?'not_counted':'counted'})}
 for(const o of store){if(seen.has(o.id))continue;const paid=['paid','shipped','delivered'].includes(o.status)&&o.paid,open=['order_received','awaiting_payment','payment_submitted'].includes(o.status)&&o.created>t-14*DAY;if(!paid&&!open)continue;
  // GoAffPro refused it (Jonah, 7 Dec 2026: self-purchases showed $237.93 of commission that will never be paid). Show it, not counted, $0.
  if(paid&&o.goaffpro_status==='failed'){sales.push({key:'s'+o.id,number:o.id,date:o.created,buyer:o.customer&&o.customer.name||'',email:String(o.customer&&o.customer.email||'').toLowerCase(),items:o.items.map(i=>({name:str(i.name,120),qty:i.quantity})),total:o.total,commission:0,state:'not_counted'});continue}
  sales.push({key:'s'+o.id,number:o.id,date:o.created,buyer:o.customer&&o.customer.name||'',email:String(o.customer&&o.customer.email||'').toLowerCase(),items:o.items.map(i=>({name:str(i.name,120),qty:i.quantity})),total:o.total,commission:paid?(Number.isSafeInteger(o.commission)?o.commission:Math.floor((o.subtotal-o.discount)*((local&&local.commission_bps)||1500)/10000)):0,state:paid?'adding':'unpaid'})}
 sales.sort((x,y)=>y.date-x.date);const good=sales.filter(x=>x.state==='counted'||x.state==='adding'),month=nyMonth(t),mon=good.filter(x=>nyMonth(x.date)===month),[yy,mm]=month.split('-').map(Number),prev=mm===1?(yy-1)+'-12':yy+'-'+String(mm-1).padStart(2,'0');
 const lastMonth=good.filter(x=>nyMonth(x.date)===prev);
 const people=new Map();for(const x of good){const k=x.email||x.buyer;if(!k)continue;const p=people.get(k)||{name:x.buyer,email:x.email,orders:0,last:0,items:[]};p.orders++;if(x.date>p.last){p.last=x.date;p.items=x.items}people.set(k,p)}
 const checkins=[...people.values()].filter(p=>p.last<=t-21*DAY&&p.last>=t-50*DAY).sort((x,y)=>y.last-x.last).slice(0,6).map(p=>({name:p.name,email:p.email,days:Math.floor((t-p.last)/DAY),items:p.items.slice(0,3)}));
 const productCount=new Map();for(const x of good)for(const i of x.items)productCount.set(i.name,(productCount.get(i.name)||0)+i.qty);
 const codes=local?(await s.list('coupons')).filter(c=>c.affiliate===local.slug&&c.active&&(c.brand||'glow')==='glow').map(c=>({code:c.code,off:c.kind==='percent'?c.value+'% off':'$'+(c.value/100).toFixed(2)+' off'})):[];
 const msgs=(await s.list('partner_messages')).filter(m=>(m.program||'glow')==='glow').sort((x,y)=>y.created-x.created).slice(0,20).map(m=>({id:m.id,title:m.title,body:m.body,created:m.created,from:'Glow Lab team'}));
 const since=a.last_seen||0;const newSales=good.filter(x=>x.date>since&&since>0).length;a.last_seen=t;await s.put('partner_accounts',a.id,a);
 const origin=(emails.configuration().origin||origins()||'https://glowglps.com');const today=nyDay(t).slice(5),joined=g.approved_at||g.created_at||0;
 return{me:{first_name:g.first_name||firstName(a.name),name:g.name||a.name,email:a.email,storefront_url:local&&local.active?origin+'/store-next/'+local.slug:'',ref_code:g.ref_code,codes,commission_rate:local&&local.commission_bps?local.commission_bps/100:15,joined,birthday_today:!!g.birthday&&g.birthday===today,anniversary:joined&&nyDay(joined).slice(5)===today&&joined<t-300*DAY?Math.round((t-joined)/(365*DAY)):0},
  money:{earned:g.earned,paid:g.paid,waiting:g.pending,month_sales:mon.length,month_cents:mon.reduce((n,x)=>n+x.total,0),month_commission:mon.reduce((n,x)=>n+x.commission,0),last_month_sales:lastMonth.length,last_month_commission:lastMonth.reduce((n,x)=>n+x.commission,0),all_sales:good.length,all_cents:good.reduce((n,x)=>n+x.total,0),people:people.size,clicks_30:((cache.traffic||{})[a.id]||{}).d30||0},
  sales:sales.slice(0,200),checkins,top_products:[...productCount].sort((x,y)=>y[1]-x[1]).slice(0,5).map(([name,qty])=>({name,qty})),messages:msgs,new_sales:newSales,last_seen:since,passkeys:publicKeys(a),updated:cache.at||0,errors:cache.errors&&cache.errors.sync?{sync:cache.errors.sync}:{}}}

// ---------- Zader Partners ----------
// Fed from Zader's own program (native-affiliates.cjs): the store's Zader orders credited to this affiliate's storefront or
// code, and the commission ledger (earned, paid out, balance). Same shape as the Glow dashboard so one app shows both.
async function zaderDashboard(s,a){const na=require('./native-affiliates.cjs'),t=now();
 const aff=ZID.test(a.id)&&await s.get('affiliates',a.slug);if(!aff||!na.isNative(aff)||aff.status!=='approved'||!aff.active)fail('Your Zader Partners app is paused right now. Please reach out to your Zader Health affiliate manager.',403);
 await na.reconcile(s);const tot=await na.totals(s,aff.slug);
 const orders=(await (s.listLite?s.listLite('orders'):s.list('orders'))).filter(o=>o.brand==='zader'&&o.affiliate===aff.slug&&o.is_test===false);
 const sales=[];for(const o of orders){const paid=!!o.paid&&['paid','shipped','delivered'].includes(o.status),open=['order_received','awaiting_payment','payment_submitted'].includes(o.status)&&o.created>t-14*DAY;if(!paid&&!open)continue;
  sales.push({key:'z'+o.id,number:o.id,date:o.created,buyer:o.customer&&o.customer.name||'',email:String(o.customer&&o.customer.email||'').toLowerCase(),items:(o.items||[]).map(i=>({name:str(i.name,120),qty:i.quantity||1})),total:o.total,commission:paid?na.commissionTarget(o,aff):0,state:paid?'counted':'unpaid'})}
 sales.sort((x,y)=>y.date-x.date);const good=sales.filter(x=>x.state==='counted'),month=nyMonth(t),mon=good.filter(x=>nyMonth(x.date)===month),[yy,mm]=month.split('-').map(Number),prev=mm===1?(yy-1)+'-12':yy+'-'+String(mm-1).padStart(2,'0'),lastMonth=good.filter(x=>nyMonth(x.date)===prev);
 const people=new Map();for(const x of good){const k=x.email||x.buyer;if(!k)continue;const p=people.get(k)||{name:x.buyer,email:x.email,orders:0,last:0,items:[]};p.orders++;if(x.date>p.last){p.last=x.date;p.items=x.items}people.set(k,p)}
 const checkins=[...people.values()].filter(p=>p.last<=t-21*DAY&&p.last>=t-50*DAY).sort((x,y)=>y.last-x.last).slice(0,6).map(p=>({name:p.name,email:p.email,days:Math.floor((t-p.last)/DAY),items:p.items.slice(0,3)}));
 const productCount=new Map();for(const x of good)for(const i of x.items)productCount.set(i.name,(productCount.get(i.name)||0)+i.qty);
 const codes=(await s.list('coupons')).filter(c=>c.brand==='zader'&&c.affiliate===aff.slug&&c.active&&(!c.max_uses||c.used<c.max_uses)&&(!c.expires||c.expires>t)).map(c=>({code:c.code,off:c.kind==='percent'?c.value+'% off':'$'+(c.value/100).toFixed(2)+' off'}));
 const msgs=(await s.list('partner_messages')).filter(m=>m.program==='zader').sort((x,y)=>y.created-x.created).slice(0,20).map(m=>({id:m.id,title:m.title,body:m.body,created:m.created,from:'Zader Health team'}));
 const since=a.last_seen||0,newSales=good.filter(x=>x.date>since&&since>0).length;a.last_seen=t;await s.put('partner_accounts',a.id,a);
 const joined=aff.created||0,today=nyDay(t).slice(5),rate=Number.isSafeInteger(aff.commission_bps)?aff.commission_bps/100:0;
 return{program:'zader',me:{first_name:firstName(aff.name||a.name),name:aff.name||a.name,email:a.email,storefront_url:'https://zaderhealth.com/store-next/'+aff.slug,ref_code:aff.slug,codes,commission_rate:rate,joined,birthday_today:false,anniversary:joined&&nyDay(joined).slice(5)===today&&joined<t-300*DAY?Math.round((t-joined)/(365*DAY)):0},
  money:{earned:Math.max(0,tot.earned_cents),paid:tot.paid_cents||0,waiting:Math.max(0,tot.balance_cents),month_sales:mon.length,month_cents:mon.reduce((n,x)=>n+x.total,0),month_commission:mon.reduce((n,x)=>n+x.commission,0),last_month_sales:lastMonth.length,last_month_commission:lastMonth.reduce((n,x)=>n+x.commission,0),all_sales:good.length,all_cents:good.reduce((n,x)=>n+x.total,0),people:people.size,clicks_30:0},
  sales:sales.slice(0,200),checkins,top_products:[...productCount].sort((x,y)=>y[1]-x[1]).slice(0,5).map(([name,qty])=>({name,qty})),messages:msgs,new_sales:newSales,last_seen:since,passkeys:publicKeys(a),updated:t,errors:{}}}
async function zaderInvite(s,body,actor){const na=require('./native-affiliates.cjs'),slug=str(body.slug,60).toLowerCase(),aff=/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)&&await s.get('affiliates',slug);
 if(!aff||!na.isNative(aff))fail('That Zader affiliate was not found.',404);if(aff.status!=='approved'||!aff.active)fail('Approve '+aff.name+' first, then send the app.',409);
 const email=String(aff.email||'').trim().toLowerCase();if(!email)fail(aff.name+' has no email.',409);
 const id='z-'+slug,key=emailKey('zader',email),owner=await s.get('partner_emails',key);if(owner&&owner.gid!==id)fail('Another Zader affiliate already uses '+email+'.',409);
 const a=(await s.get('partner_accounts',id))||{id,verified:false,auth_version:0,passkeys:[],created:now()};const token=crypto.randomBytes(24).toString('base64url');
 if(a.email&&a.email!==email){const old=await s.get('partner_emails',emailKey('zader',a.email));if(old&&old.gid===id)await s.remove('partner_emails',emailKey('zader',a.email))}
 Object.assign(a,{program:'zader',slug,email,name:aff.name,setup:{token_hash:hash(token),expires:now()+7*DAY},invited:now(),invited_by:actor,disabled:false});await s.put('partner_accounts',id,a);await s.put('partner_emails',key,{gid:id});
 const link=setupUrl(a,token);let job=null;if(body.send_email===true&&emails.configuration().ready)job=await emails.enqueue(s,{id:'partner-setup-'+hash(token),kind:'partner_setup',brand:'zader',to:email,related_id:id,setup_hash:hash(token),expires:a.setup.expires,subject:a.verified?'Reset your Zader Partners password':'Your Zader Partners app is ready',
  content:emails.template('Your Zader Partners app.',['Hi '+firstName(aff.name)+',','Your own Zader Partners app is ready. It shows your sales, the people you have helped, your codes, your shop link and your commission, all in one place.','Tap the button below to choose your password. After that you can turn on Face ID or Touch ID so signing in is one tap. This link works for 7 days.'],link,a.verified?'Choose a new password':'Set up my app')});
 await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'zader app invite',who:aff.name,slug});return{link,job,expires:a.setup.expires,name:aff.name,email,emailed:!!job}}
async function zaderAppStatus(s,slug){const a=await s.get('partner_accounts','z-'+slug);if(!a)return{state:'none'};if(a.disabled)return{state:'off'};
 return{state:a.verified?'active':'invited',face_id:(a.passkeys||[]).length>0,last_login:a.last_login||0,last_seen:a.last_seen||0,invited:a.invited||0,link_expires:a.setup?a.setup.expires:0}}
async function zaderAdminRoute(path,body,method,actor){if(!path.startsWith('/admin/zader-partners'))return null;
 if(path==='/admin/zader-partners'&&method==='GET')return transaction(async s=>{const na=require('./native-affiliates.cjs'),out=[];for(const a of await s.list('affiliates'))if(na.isNative(a))out.push({slug:a.slug,name:a.name,email:a.email,status:a.status,app:await zaderAppStatus(s,a.slug)});
  return{affiliates:out,messages:(await s.list('partner_messages')).filter(m=>m.program==='zader').sort((x,y)=>y.created-x.created).slice(0,50)}});
 if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/admin/zader-partners/invite'){const r=await transaction(s=>zaderInvite(s,body,actor));if(r.job)await emails.safeDispatch(r.job);delete r.job;return r}
 if(path==='/admin/zader-partners/revoke'){const slug=str(body.slug,60).toLowerCase();return transaction(async s=>{const r=await revoke(s,'z-'+slug);await s.remove('partner_emails',emailKey('zader',String((await s.get('partner_accounts','z-'+slug)).email||''))).catch(()=>{});await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'turned off zader app login',slug});return r})}
 if(path==='/admin/zader-partners/message')return transaction(async s=>{const r=await message(s,body,actor);r.message.program='zader';await s.put('partner_messages',r.message.id,r.message);return r});
 if(path==='/admin/zader-partners/message/delete'){const id=str(body.id,40);return transaction(async s=>{const m=await s.get('partner_messages',id);if(!m||m.program!=='zader')fail('That message is already gone.',404);await s.remove('partner_messages',id);return{ok:true}})}
 fail('Endpoint not found.',404)}

// ---------- routes ----------
// Manager: called from store-core after its allowlist and session checks. actor = who is signed in.
async function adminRoute(path,body,method,actor){if(!path.startsWith('/admin/partners'))return null;
 if(path==='/admin/partners'&&method==='GET'){const cache=await refresh(false);return transaction(s=>managerData(s,cache))}
 if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/admin/partners/refresh'){const cache=await refresh(true);return transaction(s=>managerData(s,cache))}
 if(path==='/admin/partners/decide')return decide(body,actor);
 // Applications from our own form on glowglps.com/affiliate.html (3 Dec 2026). See affiliate-apply.cjs.
 if(path==='/admin/partners/application')return require('./affiliate-apply.cjs').decide(body,actor,{noteLocal,invite});
 if(path==='/admin/partners/invite'){await refresh(false);const r=await transaction(s=>invite(s,body,actor));if(r.job)await emails.safeDispatch(r.job);delete r.job;return r}
 if(path==='/admin/partners/invite-all')return inviteAll(body,actor);
 if(path==='/admin/partners/email')return saveEmail(body,actor);
 if(path==='/admin/partners/end')return endPartner(body,actor);
 if(path==='/admin/partners/restore')return restorePartner(body,actor);
 if(path==='/admin/partners/revoke'){const id=str(body.goaffpro_id,40);return transaction(async s=>{const r=await revoke(s,id);await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'turned off app login',goaffpro_id:id});return r})}
 // Wake up the quiet ones (6 Dec 2026): a starter kit or a we-miss-you email, at most every 14 days. See affiliate-nudge.cjs.
 if(path==='/admin/partners/nudge')return require('./affiliate-nudge.cjs').nudge({ids:body.ids,kind:body.kind,actor});
 if(path==='/admin/partners/message')return transaction(s=>message(s,body,actor));
 if(path==='/admin/partners/message/delete'){const id=str(body.id,40);return transaction(async s=>{if(!await s.get('partner_messages',id))fail('That message is already gone.',404);await s.remove('partner_messages',id);return{ok:true}})}
 fail('Endpoint not found.',404)}
const ok=(body,cookie)=>({status:200,headers:cookie?{'Set-Cookie':cookie}:{},body});
async function partnerRoute(path,body,h,method){if(!path.startsWith('/partner/'))return null;const ip=h['x-nf-client-connection-ip']||h['x-forwarded-for']||'local';
 if(path==='/partner/apply'&&method==='POST')return ok(await require('./affiliate-apply.cjs').apply(body,h));
 if(path==='/partner/me'&&method==='GET'){const who=await transaction(s=>current(s,h));if(progOf(who.a)==='zader')return ok(await transaction(async s=>{const c=await current(s,h);return zaderDashboard(s,c.a)}));const cache=await refresh(false).catch(()=>({at:0,affiliates:[],orders:[],traffic:{},errors:{sync:'Your newest numbers could not be loaded just now.'}}));return ok(await transaction(async s=>{const c=await current(s,h);return dashboard(s,c.a,cache)}))}
 if(path==='/partner/status'&&method==='GET')return ok(await transaction(async s=>{const c=await current(s,h,true);return{signed_in:!!c,name:c?c.a.name:'',face_id:c?(c.a.passkeys||[]).length>0:false,program:programOf(h)}}));
 if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/partner/setup/check'){return ok(await transaction(async s=>{await limit(s,'setup:'+ip,20);const a=await setupCheck(s,body,h);return{name:a.name,email:a.email,first_name:firstName(a.name),reset:!!a.verified}}))}
 if(path==='/partner/setup'){if(typeof body.password!=='string'||body.password.length<10||body.password.length>128)fail('Use a password with at least 10 characters.');await transaction(async s=>{await limit(s,'setup:'+ip,20);await setupCheck(s,body,h)});const derived=await accounts.passwordHash(body.password);
  return transaction(async s=>{const a=await setupCheck(s,body,h);a.password=derived;a.verified=true;a.auth_version=(a.auth_version||0)+1;delete a.setup;await s.put('partner_accounts',a.id,a);return ok({ok:true},await newSession(s,a))})}
 if(path==='/partner/login'){const email=String(body.email||'').trim().toLowerCase().slice(0,160);await transaction(async s=>{await limit(s,'login-ip:'+ip,20);await limit(s,'login:'+email)});
  const prog=programOf(h),snap=await transaction(async s=>{const m=await s.get('partner_emails',emailKey(prog,email));return m?s.get('partner_accounts',m.gid):null});const good=await accounts.passwordMatches(body.password,snap&&snap.password);
  if(!good||!snap||!snap.verified||snap.disabled||progOf(snap)!==prog)fail('That email or password is not right.',401);return transaction(async s=>{const a=await s.get('partner_accounts',snap.id);if(!a||a.disabled||a.auth_version!==snap.auth_version)fail('That email or password is not right.',401);return ok({ok:true},await newSession(s,a))})}
 if(path==='/partner/reset'){const email=String(body.email||'').trim().toLowerCase().slice(0,160);const job=await transaction(async s=>{await limit(s,'reset-ip:'+ip,10);await limit(s,'reset:'+email,3);const prog=programOf(h),m=await s.get('partner_emails',emailKey(prog,email)),have=m&&await s.get('partner_accounts',m.gid);if(!emails.configuration().ready)return null;const T=TXT[prog];
   const first=have&&have.verified?null:await firstLink(s,email,prog);
   if(first){const token=crypto.randomBytes(24).toString('base64url');first.setup={token_hash:hash(token),expires:now()+7*DAY};first.invited=now();await s.put('partner_accounts',first.id,first);await s.put('partner_log',crypto.randomUUID(),{at:now(),by:'self',action:'asked for a setup link',who:first.name,goaffpro_id:first.id});
    return emails.enqueue(s,{id:'partner-setup-'+hash(token),kind:'partner_setup',brand:prog,to:first.email,related_id:first.id,setup_hash:hash(token),expires:first.setup.expires,subject:'Set up your '+T.app+' app',content:emails.template('Set up your '+T.app+' app.',['Hi '+firstName(first.name)+',','Tap the button below to choose your password. After that you can turn on Face ID or Touch ID, so signing in is one tap. This link works for 7 days.','If you did not ask for this, you can ignore this email.'],setupUrl(first,token),'Choose my password')})}
   const a=have;if(!a||a.disabled||!a.verified||progOf(a)!==prog)return null;const token=crypto.randomBytes(24).toString('base64url');a.setup={token_hash:hash(token),expires:now()+DAY};await s.put('partner_accounts',a.id,a);
   return emails.enqueue(s,{id:'partner-reset-'+hash(token),kind:'partner_setup',brand:prog,to:a.email,related_id:a.id,setup_hash:hash(token),expires:a.setup.expires,subject:'Reset your '+T.app+' password',content:emails.template('Choose a new password.',['Hi '+firstName(a.name)+',','Tap the button below to choose a new password for your '+T.app+' app. The link works for 24 hours.','If you did not ask for this, you can ignore this email.'],setupUrl(a,token),'Choose a new password')})});
  await emails.safeDispatch(job);return ok({ok:true,message:'If that is the email we have for you, a sign-in link is on its way. Check your spam folder too. If nothing arrives in a few minutes, ask your '+TXT[programOf(h)].team+' affiliate manager for a new link.'})}
 if(path==='/partner/passkey/login-start')return ok(await transaction(async s=>{await limit(s,'pk-ip:'+ip,30);return loginStart(s,h)}));
 if(path==='/partner/passkey/login')return ok({ok:true},await transaction(s=>loginFinish(s,body,h)));
 if(path==='/partner/logout'){await transaction(async s=>{const c=await current(s,h,true);if(c)await s.remove('partner_sessions',c.sid)});return ok({ok:true},clearCookie())}
 // Payouts (6 Dec 2026): read outside one transaction (it loads GoAffPro and the store). See affiliate-payouts.cjs.
 if(path==='/partner/payout'||path==='/partner/payout/choose'){const a=await transaction(async s=>(await current(s,h)).a);if(progOf(a)==='zader')fail('Payouts for Zader Partners are coming later.',400);const P=require('./affiliate-payouts.cjs');
  return ok(path==='/partner/payout'?await P.partnerView(a):await transaction(s=>P.choose(s,a,body)))}
 // Glow Influencers (6 Dec 2026): levels, points, rewards, plan, advice. See influencers.cjs.
 // Glow Influencers re-application from the emailed link (no sign-in; the link carries its own token).
 if(path==='/partner/renew/check'||path==='/partner/renew')return ok(await require('./influencer-renewal.cjs').publicRoute(path,body,h));
 if(path==='/partner/inf'||path.startsWith('/partner/inf/')){const a=await transaction(async s=>(await current(s,h)).a);return ok(await require('./influencers.cjs').partnerRoute(path,body,a))}
 // everything below needs the partner signed in
 return ok(await transaction(async s=>{const {a}=await current(s,h);
  // New-sale alerts on the partner's phone (6 Dec 2026, "smart alerts"). See partner-push.cjs.
  if(path.startsWith('/partner/push/'))return require('./partner-push.cjs').route(s,a,path,body);
  if(path==='/partner/passkey/start')return passkeyStart(s,a,h);
  if(path==='/partner/passkey/finish')return passkeyFinish(s,a,body,h);
  if(path==='/partner/passkey/remove'){const id=String(body.id||''),mine=(a.passkeys||[]).some(p=>p.id===id);if(!mine)fail('That device is already turned off.',404);a.passkeys=a.passkeys.filter(p=>p.id!==id);await s.put('partner_accounts',a.id,a);await s.remove('partner_passkeys',hash(id));return{ok:true,passkeys:publicKeys(a)}}
  fail('Endpoint not found.',404)}))}
const MANAGER_ROUTES=['GET /admin/partners','POST /admin/partners/refresh','POST /admin/partners/decide','POST /admin/partners/application','POST /admin/partners/invite','POST /admin/partners/revoke','POST /admin/partners/message','POST /admin/partners/message/delete','POST /admin/partners/nudge','GET /admin/partners/influencers','GET /admin/partners/influencers/book','POST /admin/partners/influencers/done','GET /admin/partners/influencers/renewals','POST /admin/partners/influencers/renewals/decide','POST /admin/partners/influencers/renewals/extend'];
module.exports={MANAGER_ROUTES,adminRoute,partnerRoute,zaderAdminRoute,zaderDashboard,zaderAppStatus,refresh,managerData,dashboard,cleanAffiliate,cleanOrder,tierOf,COOKIE,_setFetch:f=>{fetchHook=f}};
