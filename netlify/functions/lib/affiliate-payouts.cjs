'use strict';
// Affiliate payouts, automatic (Jonah, 6 Dec 2026: "payouts made easy … more automated. in the affiliate app they can see how
// much their payout will be and the minimum for cash payout is anything above 150, anything under 150 will get however much
// they made in glow points. they can choose whether or not they get the glow points or cash above 150, but they will get more
// glow points than the dollar amount and that needs to be shown visibly so that it hints more towards the points").
// Decisions (6 Dec): points pay 25% more ($1 = 25 points instead of 20, so $150 = 3,750 points = $187.50 to spend); payouts run
// by themselves on the 1st of each month; only commission from orders that are paid AND delivered is paid out (the rest waits
// for the next month); cash goes by Zelle, Venmo or Cash App.
//
// What is owed comes from GoAffPro itself (GET /admin/payments/transactions/unpaid). On the 1st, after 9 AM Eastern:
//   • under $150, or the affiliate chose points → the points go straight onto their Glow account (the account for their
//     affiliate email; it is waiting for them if they have not set one up), and GoAffPro is told it is paid
//     (POST /admin/payments, method "Glow Points"), so it can never be paid twice.
//   • $150 or more and the affiliate chose cash → it goes on the "Send these" list in Management with their Zelle / Venmo /
//     Cash App. The store never sends money itself: Jonah sends it, taps Mark sent, and only then is GoAffPro told.
// Each affiliate gets one email and an app alert on payout day. Every payout has one record per month, so a rerun is safe.
// Changed 23 Dec 2026 (Heather): payouts run on the 17th; $150 or less is store credit worth one and a half times (30 points
// per $1); over $150 the affiliate picks cash or the same one-and-a-half-times store credit.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const CASH_MIN=15000,PTS_PER_DOLLAR=30,PAY_DAY=17,BASE_PTS_PER_DOLLAR=20,RUN_MIN=9*60,STALE_SHIP_DAYS=21,CACHE_FRESH=600;
const VIA={zelle:'Zelle',venmo:'Venmo',cashapp:'Cash App'};
const money=c=>'$'+((c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const pointsFor=c=>Math.floor((c||0)*PTS_PER_DOLLAR/100); // $1 = 30 points = $1.50 to spend
const pointsValue=p=>(p||0)*5; // 100 points = $5 off, in cents
let gaHook=null;const ga=(path,body,method)=>gaHook?gaHook(path,body,method):require('./goaffpro.cjs').request(path,body,method);
function et(t=now()){const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000)).forEach(x=>p[x.type]=x.value);return{y:+p.year,m:+p.month,d:+p.day,min:Number(p.hour)*60+Number(p.minute),month:p.year+'-'+p.month}}
// The next payout day (the 17th), as text and as YYYY-MM-17.
function nextPayout(t=now()){const e=et(t);const ahead=e.d<PAY_DAY||e.d===PAY_DAY&&e.min<RUN_MIN;const y=ahead?e.y:(e.m===12?e.y+1:e.y),m=ahead?e.m:(e.m===12?1:e.m+1);
 return{date:y+'-'+String(m).padStart(2,'0')+'-'+PAY_DAY,text:new Date(Date.UTC(y,m-1,PAY_DAY,12)).toLocaleDateString('en-US',{month:'long',day:'numeric',timeZone:'UTC'})}}
const cents=v=>{const n=Number(v);return Number.isFinite(n)?Math.round(n*100):0};
const handleOk=(via,h)=>{h=String(h||'').trim();if(via==='cashapp')return /^\$?[A-Za-z][A-Za-z0-9_-]{0,19}$/.test(h)?('$'+h.replace(/^\$/,'')):null;if(via==='venmo')return /^@?[A-Za-z0-9_-]{4,30}$/.test(h)?('@'+h.replace(/^@/,'')):null;
 if(via==='zelle'){if(/^\S+@[^\s@]+\.[^\s@]+$/.test(h)&&h.length<=120)return h.toLowerCase();const d=h.replace(/\D/g,'');return d.length===10||d.length===11&&d[0]==='1'?d.slice(-10).replace(/(\d{3})(\d{3})(\d{4})/,'$1-$2-$3'):null}return null};

// ---- What is owed (GoAffPro), and which of it is safe to pay (paid + delivered) ----
// Affiliates approved here (our own ids) are always read from our ledger, on top of whatever GoAffPro says about its people.
async function unpaid(opts={}){const L=require('./glow-ledger.cjs');if(await L.on())return unpaidBase(opts);
 await L.reconcile();const mine=(await L.payoutLines()).filter(x=>L.isLocalId(x.gid));let base;
 try{base=await unpaidBase(opts)}catch(e){if(!mine.length)throw e;base={id:'aff_unpaid',at:now(),tx:[],error:String(e.message||e)}}
 return mine.length?{...base,tx:[...(base.tx||[]),...mine]}:base}
async function unpaidBase({force=false}={}){
 {const L=require('./glow-ledger.cjs');if(await L.on()){await L.reconcile();const tx=await L.payoutLines();const out={id:'aff_unpaid',at:now(),tx,source:'ledger'};await transaction(s=>s.put('integrations','aff_unpaid',out));return out}} // after the switch: our own ledger
 const c=await transaction(s=>s.get('integrations','aff_unpaid'));if(c&&!force&&c.at>now()-CACHE_FRESH)return c;
 try{const d=await ga('/admin/payments/transactions/unpaid?upto='+encodeURIComponent(new Date().toISOString()));
  const tx=(Array.isArray(d&&d.transactions)?d.transactions:[]).slice(0,5000).map(x=>({tx_id:Number(x.tx_id),gid:String(x.affiliate_id),cents:cents(x.amount),event:String(x.event_type||'').slice(0,40),entity:String(x.entity_type||'').slice(0,30),entity_id:x.entity_id!=null?String(x.entity_id):'',number:String(x.metadata&&(x.metadata.order_number||x.metadata.number)||'').slice(0,40),created:Math.floor(Date.parse(x.created_at)/1000)||0})).filter(x=>Number.isSafeInteger(x.tx_id)&&x.gid);
  const out={id:'aff_unpaid',at:now(),tx,seen:{keys:Object.keys(d||{}).slice(0,12),raw:Array.isArray(d&&d.transactions)?d.transactions.length:null}};await transaction(s=>s.put('integrations','aff_unpaid',out));return out}
 catch(e){if(c)return{...c,error:'GoAffPro could not be reached just now. Showing the last copy.'};throw Object.assign(new Error('GoAffPro did not answer for payouts: '+String(e.message||e).slice(0,120)),{status:502})}}
const delivered=o=>!!(o.delivery?.delivered||o.delivery?.state==='delivered'||o.track?.state==='delivered');
// One commission line → pay now, or wait (with why).
function judge(tx,goOrders,storeById,t=now()){
 if(tx.cents<=0||!/order/i.test(tx.entity+' '+tx.event))return{ok:true}; // refunds taken back, bonuses: always counted
 const go=goOrders.get(tx.entity_id)||(tx.number?[...goOrders.values()].find(o=>o.number===tx.number):null),num=String(go?.number||tx.number||'');
 const o=storeById.get(num);
 if(!o){const made=go?.created||tx.created;return made&&made<t-30*86400?{ok:true}:{ok:false,why:'Waiting for the order to be paid and delivered'}} // an old WooCommerce-era order
 if(['canceled','expired','refunded'].includes(o.status))return{ok:false,why:'Order '+o.id+' was canceled',dead:true};
 if(!['paid','shipped'].includes(o.status))return{ok:false,why:'Order '+o.id+' is not paid yet'};
 if(delivered(o))return{ok:true};
 // UPS can stop being checked on old packages: shipped 3+ weeks ago counts as delivered.
 if(o.status==='shipped'&&(o.shipment?.label_created_at||o.paid||0)<t-STALE_SHIP_DAYS*86400)return{ok:true};
 return{ok:false,why:o.status==='shipped'?'Order '+o.id+' is on its way':'Order '+o.id+' has not shipped yet'}}

// Everyone's payout as it stands right now.
// Glow Influencers (6 Dec 2026): commission earned during an influencer's preview month is always store credit (points), kept
// as its own row (gid + preview:true) so the rest of the month can still be cash.
function plan({tx,cache,orders,prefs,preview={},t=now()}){
 const goOrders=new Map((cache.orders||[]).map(o=>[o.id,o])),storeById=new Map((orders||[]).map(o=>[o.id,o])),affs=new Map((cache.affiliates||[]).map(a=>[a.id,a])),by=new Map();
 for(const x of tx||[]){const w=preview[x.gid],until=typeof w==='number'?w:w&&w.until,from=w&&typeof w==='object'?w.from||0:0,pv=!!(until&&x.created&&x.created>=from&&x.created<until),k=x.gid+(pv?':p':'');const r=by.get(k)||{gid:x.gid,preview:pv,due_cents:0,waiting_cents:0,tx_ids:[],waiting:[]};const j=judge(x,goOrders,storeById,t);
  if(j.ok){r.due_cents+=x.cents;r.tx_ids.push(x.tx_id)}else{r.waiting_cents+=x.cents;r.waiting.push({cents:x.cents,why:j.why})}by.set(k,r)}
 const out=[];for(const r of by.values()){const a=affs.get(r.gid)||{};const p=(prefs||{})[r.gid]||{};const cashOk=!r.preview&&r.due_cents>CASH_MIN,cash=cashOk&&p.method==='cash'&&VIA[p.via]&&p.handle;
  out.push({...r,name:a.name||'',email:a.email||'',cash_ok:cashOk,method:cash?'cash':'points',via:cash?p.via:'',handle:cash?p.handle:'',chose:p.method||'',points:pointsFor(r.due_cents),points_value_cents:pointsValue(pointsFor(r.due_cents))})}
 return out.sort((a,b)=>b.due_cents-a.due_cents)}

// Commission lines already taken care of here (points added, cash on the list or sent) never count again, even while
// GoAffPro has not been told yet.
async function load(t=now()){const u=await unpaid();const cache=await require('./partners.cjs').refresh(false).catch(()=>({affiliates:[],orders:[]}));
 return transaction(async s=>{const history=await s.list('aff_payouts'),taken=new Set();for(const r of history)if(r.status!=='failed')for(const id of r.tx_ids||[])taken.add(id);
  return{u:{...u,tx:(u.tx||[]).filter(x=>!taken.has(x.tx_id))},cache,orders:await (s.listLite?s.listLite('orders'):s.list('orders')),prefs:Object.fromEntries((await s.list('aff_payout_prefs')).map(p=>[p.id,p])),preview:Object.fromEntries((await s.list('influencers')).filter(r=>r.preview_until).map(r=>[r.id,{from:r.preview_from||0,until:r.preview_until}])),history,t}})}

// ---- Pay out (the 17th of each month, or Run now) ----
async function pointsTo(s,email,name,pts,key,note){const accounts=require('./customer-accounts.cjs');let addr;try{addr=accounts.email(email)}catch{fail('No email saved for this affiliate.',409)}
 const id=accounts.hash(addr);if(!await s.get('customers',id))await s.put('customers',id,{id,email:addr,name:String(name||'').slice(0,150),created:now(),verified:false,auth_version:0,password:null,created_for:'affiliate payout'});
 // Not counted toward Glow levels: it is commission, not shopping.
 const wallet=await s.get('rewards_wallets',id)||{customer_id:id,balance:0,reserved:0};const eventId=id+':'+key;if(await s.get('rewards_ledger',eventId))return{id,already:true};
 wallet.balance+=pts;wallet.sequence=(wallet.sequence||0)+1;await s.put('rewards_wallets',id,wallet);
 await s.put('rewards_ledger',eventId,{id:eventId,customer_id:id,kind:'affiliate_payout',points:pts,reserved_delta:0,order_id:null,note,created:now(),balance_after:wallet.balance,reserved_after:wallet.reserved,sequence:wallet.sequence});return{id}}
async function tellGoAffPro(rec,method,note){if(require('./glow-ledger.cjs').isLocalId(rec.gid)||await require('./glow-ledger.cjs').on())return'ledger'; // after the switch the payout record itself is the proof; GoAffPro is not told
const r=await ga('/admin/payments',{payments:[{affiliate_id:rec.gid,amount:Math.round(rec.due_cents)/100,payment_method:method,admin_note:String(note).slice(0,200),affiliate_message:method==='Glow Points'?'Paid as '+rec.points.toLocaleString('en-US')+' Glow Points':'Sent by '+method,tx_ids:rec.tx_ids}]},'POST');
 if(r&&r.error)throw new Error(String(r.error).slice(0,160));return(r&&r.payments&&r.payments[0]&&r.payments[0].id)||true}
async function run({t=now(),force=false,by='autopilot'}={}){
 const e=et(t);if(!force&&(e.d!==PAY_DAY||e.min<RUN_MIN))return{status:'waiting',next:nextPayout(t).date};
 const month=e.month;if(!force){const st=await transaction(s=>s.get('integrations','aff_payout_run'));if(st&&st.month===month&&st.done)return{status:'done',month}}
 await unpaid({force:true});const x=await load(t);if(x.u.error)return{status:'error',message:x.u.error};
 const list=plan({tx:x.u.tx,cache:x.cache,orders:x.orders,prefs:x.prefs,preview:x.preview,t}).filter(r=>r.due_cents>0);const done=[];
 for(const r of list){const id=month+':'+r.gid+(r.preview?':p':'');const have=await transaction(s=>s.get('aff_payouts',id));if(have&&have.status!=='failed')continue;
  const rec={id,month,gid:r.gid,name:r.name,email:r.email,due_cents:r.due_cents,tx_ids:r.tx_ids,method:r.method,via:r.via,handle:r.handle,points:r.method==='points'?r.points:0,points_value_cents:r.method==='points'?r.points_value_cents:0,created:now(),by,status:'working'};
  await transaction(s=>s.put('aff_payouts',id,rec));
  try{if(r.method==='points'){if(!r.email)throw new Error('No email saved for this affiliate. Add it in Management → Customers → Affiliates.');
    await transaction(s=>pointsTo(s,r.email,r.name,r.points,'aff-payout:'+month+':'+r.gid+(r.preview?':p':''),'Affiliate payout '+month+': '+money(r.due_cents)+(r.preview?' preview-month':'')+' commission paid as store credit (1.5 times)'));
    rec.status='points_added';rec.points_at=now();
    try{rec.goaffpro_payment=await tellGoAffPro(rec,'Glow Points',rec.points+' points ('+money(rec.points_value_cents)+' to spend) on '+r.email);rec.goaffpro_at=now()}catch(err){rec.goaffpro_error=String(err.message).slice(0,160)}}
   else rec.status='to_send';}
  catch(err){rec.status='failed';rec.error=String(err.message).slice(0,160)}
  await transaction(s=>s.put('aff_payouts',id,rec));done.push(rec)}
 await transaction(s=>s.put('integrations','aff_payout_run',{id:'aff_payout_run',month,done:true,at:now(),by,count:done.length}));
 for(const rec of done)await tell(rec);
 if(done.some(r=>r.status==='to_send'||r.status==='failed'||r.goaffpro_error)){const send=done.filter(r=>r.status==='to_send');try{await require('./web-push.cjs').sendAll({kind:'messages',title:'💸 Affiliate payouts: '+send.length+' to send',body:send.slice(0,4).map(r=>r.name.split(' ')[0]+' '+money(r.due_cents)+' '+VIA[r.via]).join(' · ').slice(0,180)||'Some payouts need a look.',url:'/store-next/admin?view=partners#payouts',tag:'aff-payouts-'+month})}catch{}}
 // GoAffPro could not be told earlier: try again for points already added.
 return{status:'ok',month,paid_points:done.filter(r=>r.status==='points_added').length,to_send:done.filter(r=>r.status==='to_send').length,failed:done.filter(r=>r.status==='failed').length}}
async function retryGoAffPro(){const recs=await transaction(async s=>(await s.list('aff_payouts')).filter(r=>r.status==='points_added'&&r.goaffpro_error&&!r.goaffpro_at&&(r.goaffpro_tried||0)<now()-3600));
 for(const r of recs){try{r.goaffpro_payment=await tellGoAffPro(r,'Glow Points',r.points+' points on '+r.email);r.goaffpro_at=now();delete r.goaffpro_error}catch(e){r.goaffpro_error=String(e.message).slice(0,160)}r.goaffpro_tried=now();await transaction(s=>s.put('aff_payouts',r.id,r))}return recs.length}
// Jonah sent the cash: mark it, and only now tell GoAffPro.
async function markSent(id,who){const r=await transaction(s=>s.get('aff_payouts',String(id||'').slice(0,80)));if(!r)fail('That payout is not on the list.',404);if(r.status==='sent')return{ok:true,already:true};if(r.status!=='to_send')fail('This payout is not waiting to be sent.',409);
 r.status='sent';r.sent_at=now();r.sent_by=who||'owner';try{r.goaffpro_payment=await tellGoAffPro(r,VIA[r.via]||'Cash',who+' sent '+money(r.due_cents)+' by '+(VIA[r.via]||'cash')+' to '+r.handle);r.goaffpro_at=now()}catch(e){r.goaffpro_error=String(e.message).slice(0,160)}
 await transaction(s=>s.put('aff_payouts',r.id,r));await tell(r);return{ok:true,goaffpro:!r.goaffpro_error,error:r.goaffpro_error||''}}

// One email + one app alert per payout.
async function tell(r){if(!['points_added','sent'].includes(r.status)&&!(r.status==='to_send'))return;const emails=require('./store-email.cjs');const first=String(r.name||'').split(' ')[0]||'there';
 const lines=r.status==='points_added'?['Hi '+first+',','Your affiliate payout is in: '+r.points.toLocaleString('en-US')+' Glow Points, worth '+money(r.points_value_cents)+' to spend at Glow Lab. That is one and a half times the '+money(r.due_cents)+' you earned.','They are on your Glow account for this email. Sign in (or set up your password with this email) to see them and use them on your next order.','Thank you for sharing Glow Lab.']
  :r.status==='to_send'?['Hi '+first+',','Your affiliate payout of '+money(r.due_cents)+' is being sent to your '+VIA[r.via]+' ('+r.handle+') in the next few days.','Thank you for sharing Glow Lab.']
  :['Hi '+first+',','We just sent your affiliate payout: '+money(r.due_cents)+' to your '+VIA[r.via]+' ('+r.handle+').','Thank you for sharing Glow Lab.'];
 try{if(emails.configuration().ready&&r.email){const job=await transaction(s=>emails.enqueue(s,{id:'aff-payout-'+r.id.replace(/[^a-z0-9-]/gi,'')+'-'+r.status,kind:'partner_payout',brand:'glow',to:r.email,related_id:r.gid,subject:r.status==='points_added'?'Your payout: '+r.points.toLocaleString('en-US')+' Glow Points ('+money(r.points_value_cents)+')':'Your payout: '+money(r.due_cents)+' by '+VIA[r.via],content:emails.template(r.status==='points_added'?'Your Glow Points are in ✨':'Your payout',lines,null,null)}));if(job)await emails.safeDispatch(job)}}catch{}
 try{await require('./web-push.cjs').sendTo('partner_push_subs',x=>x.gid===r.gid,{title:r.status==='points_added'?'💸 Payout: '+r.points.toLocaleString('en-US')+' Glow Points':r.status==='sent'?'💸 Payout sent: '+money(r.due_cents):'💸 Payout on its way: '+money(r.due_cents),body:r.status==='points_added'?'Worth '+money(r.points_value_cents)+' to spend. One and a half times your earnings.':'By '+VIA[r.via]+' to '+r.handle,url:'/store-next/partners.html?app=1',tag:'payout-'+r.id})}catch{}}

// ---- Glow Partners app ----
async function partnerView(a,t=now()){const x=await load(t),rows=plan({tx:x.u.tx,cache:x.cache,orders:x.orders,prefs:x.prefs,preview:x.preview,t}).filter(r=>r.gid===a.id),main=rows.find(r=>!r.preview),pv=rows.find(r=>r.preview);
 const me={due_cents:0,waiting_cents:0,waiting:[],points:0,points_value_cents:0,cash_ok:!!(main&&main.cash_ok),preview_cents:pv?pv.due_cents+pv.waiting_cents:0};for(const r of rows){me.due_cents+=r.due_cents;me.waiting_cents+=r.waiting_cents;me.waiting.push(...r.waiting);me.points+=r.points;me.points_value_cents+=r.points_value_cents}
 const p=x.prefs[a.id]||{};const hist=x.history.filter(r=>r.gid===a.id).sort((q,w)=>w.created-q.created).slice(0,12).map(r=>({month:r.month,cents:r.due_cents,method:r.method,points:r.points,points_value_cents:r.points_value_cents,via:VIA[r.via]||'',status:r.status,at:r.sent_at||r.points_at||r.created}));
 return{next:nextPayout(t),due_cents:me.due_cents,waiting_cents:me.waiting_cents,waiting_count:me.waiting.length,points:me.points,points_value_cents:me.points_value_cents,cash_min_cents:CASH_MIN,cash_ok:me.cash_ok,preview_cents:me.preview_cents,in_preview:!!(x.preview[a.id]&&t>=(x.preview[a.id].from||0)&&t<x.preview[a.id].until),bonus_pct:Math.round((PTS_PER_DOLLAR/BASE_PTS_PER_DOLLAR-1)*100),
  choice:{method:p.method||'points',via:p.via||'',handle:p.handle||''},history:hist,updated:x.u.at,error:x.u.error||''}}
async function choose(s,a,b){const method=b.method==='cash'?'cash':'points';const rec={id:a.id,method,via:'',handle:'',updated:now()};
 if(method==='cash'){if(!VIA[b.via])fail('Pick Zelle, Venmo or Cash App.');const h=handleOk(b.via,b.handle);if(!h)fail(b.via==='zelle'?'Enter the phone number or email your Zelle uses.':b.via==='venmo'?'Enter your Venmo @username.':'Enter your Cash App $cashtag.');rec.via=b.via;rec.handle=h}
 await s.put('aff_payout_prefs',a.id,rec);return{ok:true,choice:{method:rec.method,via:rec.via,handle:rec.handle}}}

// ---- Management (owner and full staff; never the Affiliate Manager) ----
async function adminView(t=now()){const x=await load(t),list=plan({tx:x.u.tx,cache:x.cache,orders:x.orders,prefs:x.prefs,preview:x.preview,t});
 const hist=x.history.sort((a,b)=>b.created-a.created);
 // An empty list must never pass quietly (9 Dec 2026): Payouts showed nothing coming up for Jan 1 while GoAffPro's own figures
 // showed commission earned in the last 30 days. Say so, with what GoAffPro actually answered, so it is checked before the 1st.
 const earned30=(x.cache.orders||[]).filter(o=>(o.created||0)>=t-30*86400&&!/reject|cancel|refund/i.test(String(o.status||''))).reduce((n,o)=>n+(Number(o.commission)||0),0),lines=(x.u.tx||[]).length,seen=x.u.seen||null;
 const warn=!x.u.error&&!lines&&earned30>0?'GoAffPro lists no unpaid commission right now, but it shows '+money(earned30)+' earned in the last 30 days. Open GoAffPro → Payments and check before payout day'+(seen&&seen.raw===null?' (its answer had no list of lines: '+(seen.keys.join(', ')||'empty')+')':'')+'.':'';
 return{next:nextPayout(t),updated:x.u.at,error:x.u.error||'',warn,lines,earned_30_cents:earned30,cash_min_cents:CASH_MIN,pts_per_dollar:PTS_PER_DOLLAR,
  upcoming:list.filter(r=>r.due_cents>0||r.waiting_cents>0).map(r=>({gid:r.gid,name:r.name+(r.preview?' (preview month)':''),preview:!!r.preview,email:r.email,due_cents:r.due_cents,waiting_cents:r.waiting_cents,method:r.method,via:VIA[r.via]||'',handle:r.handle,points:r.points,points_value_cents:r.points_value_cents,cash_ok:r.cash_ok,chose:r.chose})),
  to_send:hist.filter(r=>r.status==='to_send').map(r=>({id:r.id,name:r.name,cents:r.due_cents,via:VIA[r.via]||'',handle:r.handle,month:r.month})),
  needs_look:hist.filter(r=>r.status==='failed'||r.goaffpro_error&&!r.goaffpro_at).map(r=>({id:r.id,name:r.name,cents:r.due_cents,error:r.error||r.goaffpro_error})),
  history:hist.slice(0,60).map(r=>({id:r.id,month:r.month,name:r.name,cents:r.due_cents,method:r.method,points:r.points,via:VIA[r.via]||'',status:r.status,at:r.sent_at||r.points_at||r.created}))}}
async function adminRoute(path,body,method,who,isOwner){
 if(path==='/admin/partners/payouts'&&method==='GET')return adminView();
 if(method!=='POST')fail('Endpoint not found.',404);
 if(path==='/admin/partners/payouts/sent')return markSent(body.id,who);
 if(path==='/admin/partners/payouts/run'){if(!isOwner)fail('Only the owner can run payouts early.',403);if(body.confirm!=='PAY')fail('Type PAY to confirm.');return run({force:true,by:who})}
 if(path==='/admin/partners/payouts/refresh'){await unpaid({force:true});return adminView()}
 fail('Endpoint not found.',404)}

module.exports={unpaid,run,retryGoAffPro,markSent,plan,judge,partnerView,adminRoute,adminView,choose,nextPayout,pointsFor,pointsValue,handleOk,CASH_MIN,PTS_PER_DOLLAR,_setGa:f=>{gaHook=f}};
