'use strict';
// Influencer Admin (Jonah, 10 Dec 2026: "i need every statistic to be in the influnecer admin dashboard. specifally for us me
// and mom to get to from the adin dashboard. i need it to be exactly how we eent from woo commerce to our own dashboard").
// Every number GoAffPro's admin shows, built from our own copy of GoAffPro (goaffpro-archive.cjs) plus the visit counts the
// store already pulls (integrations/goaffpro_partners). Owner and full staff only: the Affiliate Manager allowlist never lists
// /admin/influencer-admin. Payout details (PayPal email, Venmo) are shown here, because this is where Jonah and mom pay people.
// The copy refreshes itself in the background when it is older than 6 hours, and on "Refresh from GoAffPro".
const {transaction}=require('./store-db.cjs');
const archive=require('./goaffpro-archive.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const cents=v=>{const n=Number(v);return Number.isFinite(n)?Math.round(n*100):0};
const ts=v=>{if(v==null||v==='')return null;const n=Number(v);if(Number.isFinite(n)&&n>0)return n>1e11?Math.floor(n/1000):Math.floor(n);const d=Date.parse(v);return Number.isFinite(d)?Math.floor(d/1000):null};
const txt=(v,n=200)=>v==null?'':String(typeof v==='object'?JSON.stringify(v):v).slice(0,n);
const STALE=6*3600;
// Eastern-time month key, e.g. "2026-12".
const monthOf=t=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}).formatToParts(new Date(t*1000));return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value};
const startOfEastern=(t,unit)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date(t*1000)).map(x=>[x.type,x.value]));
 const y=+p.year,m=unit==='year'?1:+p.month,d=unit==='day'?+p.day:1;const guess=Date.UTC(y,m-1,d,5)/1000;const off=new Date(guess*1000).toLocaleString('en-US',{timeZone:'America/New_York',hour:'numeric',hour12:false});return guess-(Number(off)%24)*3600};
const payDetails=v=>{if(!v)return'';if(typeof v==='string')return v.slice(0,120);if(typeof v==='object')return Object.entries(v).filter(([k,x])=>x!=null&&x!==''&&!/tax|ssn|tin|routing|account_number|iban|swift/i.test(k)).map(([k,x])=>txt(x,80)).join(' · ').slice(0,160);return''};

async function view({isOwner=true}={}){
 const meta=await transaction(s=>s.get('integrations','goaffpro_archive'));
 let refreshing=false;if(!await require('./glow-ledger.cjs').on()&&(!meta||!meta.finished_at||meta.finished_at<now()-STALE)){try{const r=await archive.adminRoute('/admin/partners/goaffpro-archive/run','POST','Auto refresh',true);refreshing=!!r.running}catch{}}
 if(!meta||!meta.finished_at)return{ready:false,refreshing};
 const L=k=>transaction(s=>s.list('ga_archive_'+k));
 const [aff,orders,pending,payments,coupons,rewards,misc,cache]=await Promise.all([L('affiliates'),L('orders'),L('payments_pending'),L('payments'),L('coupons'),L('rewards'),L('misc'),transaction(s=>s.get('integrations','goaffpro_partners'))]);
 const LG=require('./glow-ledger.cjs'),ledger=await LG.status();
 {const seen=new Set(orders.map(o=>String(o.number)));for(const o of await LG.archiveOrders())if(!seen.has(String(o.number)))orders.push(o);const have=new Set(aff.map(a=>String(a.id)));for(const a of await LG.archiveAffiliates())if(!have.has(a.id))aff.push(a)} // sales counted by us, and affiliates approved here
 {const gone=await transaction(s=>require('./affiliate-end.cjs').endedIds(s));for(const a of aff)if(gone.has(String(a.id)))a.status='removed'}
 const book=await archive.book();
 const name=new Map(aff.map(a=>[String(a.id),txt(a.name||[a.first_name,a.last_name].filter(Boolean).join(' ')||a.email||a.id,120)]));
 const traffic=(cache&&cache.traffic)||{};
 const T=now(),ok=orders.filter(o=>o.status!=='rejected').map(o=>({...o,_t:ts(o.created),_rev:cents(o.total),_com:cents(o.commission),_aff:String(o.affiliate_id)}));
 const joined=aff.map(a=>({id:String(a.id),t:ts(a.created_at),status:txt(a.status,20)}));
 const windows=[['24h','Last 24 hours',T-86400],['7d','Last 7 days',T-7*86400],['30d','Last 30 days',T-30*86400],['month','This month',startOfEastern(T,'month')],['year','This year',startOfEastern(T,'year')],['all','All time',0]];
 const clicks=k=>k==='7d'?Object.values(traffic).reduce((a,x)=>a+(x.d7||0),0):k==='30d'?Object.values(traffic).reduce((a,x)=>a+(x.d30||0),0):null;
 const periods=windows.map(([key,label,from])=>{const os=ok.filter(o=>(o._t||0)>=from),rev=os.reduce((a,o)=>a+o._rev,0);
  return{key,label,orders:os.length,revenue_cents:rev,commission_cents:os.reduce((a,o)=>a+o._com,0),avg_order_cents:os.length?Math.round(rev/os.length):0,sellers:new Set(os.map(o=>o._aff)).size,new_affiliates:joined.filter(j=>(j.t||0)>=from).length,clicks:clicks(key)}});
 // Month by month since the program started.
 const months=new Map();const mo=k=>months.get(k)||(months.set(k,{month:k,orders:0,revenue_cents:0,commission_cents:0,sellers:new Set(),new_affiliates:0,paid_cents:0}),months.get(k));
 for(const o of ok)if(o._t){const m=mo(monthOf(o._t));m.orders++;m.revenue_cents+=o._rev;m.commission_cents+=o._com;m.sellers.add(o._aff)}
 for(const j of joined)if(j.t)mo(monthOf(j.t)).new_affiliates++;
 for(const p of payments){const t=ts(p.created_at);if(t)mo(monthOf(t)).paid_cents+=cents(p.amount)}
 const monthly=[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(m=>({...m,sellers:m.sellers.size}));
 // Leaderboards.
 const lead=from=>{const g=new Map();for(const o of ok)if((o._t||0)>=from){const x=g.get(o._aff)||{goaffpro_id:o._aff,name:name.get(o._aff)||o._aff,orders:0,revenue_cents:0,commission_cents:0};x.orders++;x.revenue_cents+=o._rev;x.commission_cents+=o._com;g.set(o._aff,x)}return[...g.values()].sort((a,b)=>b.revenue_cents-a.revenue_cents).slice(0,25)};
 // Products sold through influencers.
 const prod=new Map();for(const o of ok)for(const li of Array.isArray(o.line_items)?o.line_items:[]){const k=txt(li.name||li.title,100);if(!k)continue;const x=prod.get(k)||{name:k,qty:0,orders:0,revenue_cents:0};x.qty+=Number(li.quantity)||1;x.orders++;x.revenue_cents+=cents(li.total!=null?li.total:(Number(li.price)||0)*(Number(li.quantity)||1));prod.set(k,x)}
 const products=[...prod.values()].sort((a,b)=>b.qty-a.qty).slice(0,40);
 const custName=c=>txt(c&&(c.first_name?[c.first_name,c.last_name].filter(Boolean).join(' '):c.name)||'',80);
 const sales=orders.map(o=>({date:ts(o.created),goaffpro_id:String(o.affiliate_id),affiliate:name.get(String(o.affiliate_id))||String(o.affiliate_id),number:txt(o.number,40),customer:custName(o.customer),email:txt(o.customer_email||(o.customer&&o.customer.email),120),total_cents:cents(o.total),subtotal_cents:cents(o.subtotal),commission_cents:cents(o.commission),status:txt(o.status,20),paid:o.is_paid===true||o.is_paid===1,new_customer:o.is_new_customer===true||o.is_new_customer===1,coupons:Array.isArray(o.coupons)?o.coupons.map(c=>txt(c&&(c.code||c),40)):[],items:(Array.isArray(o.line_items)?o.line_items:[]).slice(0,12).map(li=>txt(li.name||li.title,80)+((Number(li.quantity)||1)>1?' ×'+li.quantity:''))})).sort((a,b)=>(b.date||0)-(a.date||0));
 const affById=new Map(aff.map(a=>[String(a.id),a]));
 const ownOwed=await LG.owed(),ledgerOwed=ledger.on?ownOwed:null;
 const owedRows=ledgerOwed?[...ledgerOwed].map(([gid,c])=>({affiliate_id:gid,name:name.get(gid),amount:c/100})):[...pending,...[...ownOwed].map(([gid,c])=>({affiliate_id:gid,name:name.get(gid),amount:c/100}))];
 const owed=owedRows.map(p=>{const a=affById.get(String(p.affiliate_id))||{};return{goaffpro_id:String(p.affiliate_id),name:txt(p.name||name.get(String(p.affiliate_id)),120),email:txt(a.email,120),owed_cents:cents(p.amount??p.pending),earned_cents:cents(p.total_earned),paid_cents:cents(p.total_paid),method:txt(p.payment_method||a.payment_method,30),details:isOwner?payDetails(a.payment_details):''}}).filter(x=>x.owed_cents>0).sort((a,b)=>b.owed_cents-a.owed_cents);
 const history=payments.map(p=>({date:ts(p.created_at),goaffpro_id:String(p.affiliate_id),name:name.get(String(p.affiliate_id))||String(p.affiliate_id),amount_cents:cents(p.amount),method:txt(p.payment_method,30),note:txt(p.affiliate_message||p.admin_note,160)})).sort((a,b)=>(b.date||0)-(a.date||0));
 const codes=coupons.map(c=>({code:txt(c.code||c.coupon||c.name,40),goaffpro_id:c.affiliate_id!=null?String(c.affiliate_id):'',affiliate:c.affiliate_id!=null?name.get(String(c.affiliate_id))||'':'',type:txt(c.type||c.discount_type||c.coupon_type,30),value:txt(c.discount_value??c.amount??c.value,20),uses:sales.filter(s=>s.coupons.some(x=>x.toLowerCase()===String(c.code||'').toLowerCase())).length})).sort((a,b)=>b.uses-a.uses||a.code.localeCompare(b.code));
 const config=(misc.find(m=>m.__key==='config')||{}).data;
 const settings=[];const walk=(o,p='',d=0)=>{if(!o||typeof o!=='object'||d>3||settings.length>80)return;for(const [k,v] of Object.entries(o)){if(/token|secret|key|password|webhook/i.test(k))continue;if(v&&typeof v==='object'&&!Array.isArray(v))walk(v,p+k+' › ',d+1);else if(v!==''&&v!=null)settings.push({name:(p+k).replace(/_/g,' '),value:txt(v,140)})}};walk(config&&(config.config||config.store||config));
 const all=periods.find(p=>p.key==='all');
 return{ready:true,refreshing,copied_at:meta.finished_at,errors:meta.errors||{},ledger,
  overview:{affiliates:aff.length,active:aff.filter(a=>a.status==='approved').length,invited:aff.filter(a=>a.status==='invited').length,blocked:aff.filter(a=>a.status==='blocked').length,pending:aff.filter(a=>a.status==='pending').length,
   orders:all.orders,rejected:orders.length-ok.length,revenue_cents:all.revenue_cents,commission_cents:all.commission_cents,earned_cents:book.totals.earned_cents,paid_cents:history.reduce((a,x)=>a+x.amount_cents,0),payouts:history.length,owed_cents:owed.reduce((a,x)=>a+x.owed_cents,0),owed_people:owed.length,
   sellers_ever:new Set(ok.map(o=>o._aff)).size,codes:coupons.length,rewards:rewards.length,clicks_30:clicks('30d'),clicks_7:clicks('7d'),payout_methods:aff.reduce((m,a)=>{const k=txt(a.payment_method,30);if(k)m[k]=(m[k]||0)+1;return m},{})},
  periods,monthly,top:{d30:lead(T-30*86400),year:lead(startOfEastern(T,'year')),all:lead(0)},products,
  registrations:aff.map(a=>({goaffpro_id:String(a.id),name:name.get(String(a.id)),email:txt(a.email,120),status:txt(a.status,20),joined:ts(a.created_at),signup:txt(a.signup_page,80)})).sort((a,b)=>(b.joined||0)-(a.joined||0)).slice(0,30),
  sales,owed,history,codes,rewards:rewards.map(r=>({date:ts(r.created_at),name:name.get(String(r.affiliate_id))||String(r.affiliate_id),amount_cents:cents(r.amount),status:txt(r.status,20),level:txt(r.level,20)})).sort((a,b)=>(b.date||0)-(a.date||0)),
  settings,book}}

async function adminRoute(path,method,who,isOwner){
 if(path==='/admin/influencer-admin'&&method==='GET')return view({isOwner:true});
 if(path==='/admin/influencer-admin/switch'&&method==='POST'){if(!isOwner)fail('Only the owner can switch commission over.',403);return require('./glow-ledger.cjs').start(who)}
 if(path==='/admin/influencer-admin/refresh'&&method==='POST')return archive.adminRoute('/admin/partners/goaffpro-archive/run','POST',who,true);
 fail('Endpoint not found.',404)}
module.exports={adminRoute,view,_monthOf:monthOf,_startOfEastern:startOfEastern};
