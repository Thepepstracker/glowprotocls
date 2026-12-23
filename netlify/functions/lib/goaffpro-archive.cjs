'use strict';
// GoAffPro archive (Jonah, 10 Dec 2026: the influencer program will "Leave GoAffPro fully"; first, "grab the things needed
// from goaffpro"). One owner-only button copies everything GoAffPro holds about the Glow program into our own database, so the
// store keeps every affiliate, every commission line, every payout and every code after GoAffPro is turned off.
//
// What is copied (api.goaffpro.com/v1, endpoints from its Swagger reference, read 10 Dec 2026):
//   affiliates (every status, every profile field, incl. how GoAffPro pays them) · orders (all, with line items and commission)
//   unpaid commission lines (what is still owed) · payouts already made · payout requests · rewards · coupons · transactions
//   commission rules · groups · program settings · MLM tree
// Left out on purpose: login_token (a live GoAffPro sign-in), registration_ip, tax_identification_number.
// Nothing is ever written to GoAffPro here. Rows go to ga_archive_<section>; the summary row is integrations/goaffpro_archive.
// The summary shown in Management never includes payout details (PayPal email, bank, etc.); only the owner's download does.
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
let gaHook=null;const ga=p=>gaHook?gaHook(p):require('./goaffpro.cjs').request(p);
const KEY='goaffpro_archive';
const DROP=new Set(['login_token','registration_ip','tax_identification_number']);
const AFF_FIELDS=['id','avatar','honorific','date_of_birth','gender','name','first_name','last_name','email','ref_code','company_name','ref_codes','coupon','coupons','phone','website','facebook','twitter','instagram','address_1','address_2','city','state','zip','country','admin_note','extra_1','extra_2','extra_3','group_id','personal_message','payment_method','payment_details','commission','status','last_login','total_referral_earnings','total_network_earnings','total_amount_paid','total_amount_pending','total_other_earnings','number_of_orders','signup_page','comments','tags','approved_at','blocked_at','created_at','updated_at'];
const ORDER_FIELDS=['id','affiliate_id','number','total','subtotal','commission','status','sub_id','coupons','mlm_amount','created','type','customer_email','is_new_customer','line_items','shipping_address','customer','is_paid'];
const PAY_FIELDS=['id','affiliate_id','amount','currency','payment_method','payment_details','affiliate_message','invoice_url','invoice_number','admin_note','transactions','created_at'];
const REWARD_FIELDS=['id','affiliate_id','amount','metadata','status','created_at','updated_at','level','order_id'];
const STATUSES=['','approved','pending','invited','rejected','blocked'];
const cents=v=>{const n=Number(v);return Number.isFinite(n)?Math.round(n*100):0};
const arr=(d,key)=>{if(Array.isArray(d))return d;if(d&&Array.isArray(d[key]))return d[key];if(d&&typeof d==='object')for(const v of Object.values(d))if(Array.isArray(v))return v;return[]};
const strip=o=>{const x={};for(const [k,v] of Object.entries(o||{}))if(!DROP.has(k))x[k]=v;return x};
const rowId=(o,i)=>o&&o.id!=null?String(o.id):o&&o.tx_id!=null?String(o.tx_id):o&&o.code!=null?String(o.code):'row-'+i;

// Offset paging; stops when a page adds nothing new (so an endpoint that ignores offset still ends).
async function offsetPages(base,key,limit=100,maxPages=200){const out=new Map();let offset=0;
 for(let page=0;page<maxPages;page++){const list=arr(await ga(base+(base.includes('?')?'&':'?')+'limit='+limit+'&offset='+offset),key);let added=0;
  list.forEach((o,i)=>{const id=rowId(o,offset+i);if(!out.has(id)){out.set(id,strip(o));added++}});if(!added||list.length<limit)break;offset+=list.length}
 return[...out.values()]}
async function sinceIdPages(base,key,limit=250,maxPages=200){const out=new Map();let since=0;
 for(let page=0;page<maxPages;page++){const list=arr(await ga(base+'&limit='+limit+'&since_id='+since),key);let added=0;
  for(const o of list){const id=rowId(o,out.size);if(!out.has(id)){out.set(id,strip(o));added++}const n=Number(o&&o.id);if(Number.isSafeInteger(n)&&n>since)since=n}
  if(!added||list.length<limit)break}
 return[...out.values()]}

const SECTIONS=[
 // One status GoAffPro does not know must not lose the rest: each status is tried on its own; it fails only if all fail.
 ['affiliates',async()=>{const all=new Map();let ok=0,last;for(const st of STATUSES){let list;try{list=await offsetPages('/admin/affiliates?fields='+AFF_FIELDS.join(',')+(st?'&status='+st:''),'affiliates');ok++}catch(e){last=e;continue}
  for(const a of list)all.set(String(a.id),{...all.get(String(a.id)),...a})}if(!ok)throw last;return[...all.values()]}],
 ['orders',()=>sinceIdPages('/admin/orders?fields='+ORDER_FIELDS.join(','),'orders')],
 ['unpaid',async()=>arr(await ga('/admin/payments/transactions/unpaid?upto='+encodeURIComponent(new Date().toISOString())),'transactions').map(strip)],
 ['payments',()=>offsetPages('/admin/payments?fields='+PAY_FIELDS.join(','),'payments')],
 ['payment_requests',async()=>arr(await ga('/admin/payments/requests'),'requests').map(strip)],
 ['payments_pending',async()=>arr(await ga('/admin/payments/pending'),'affiliates').map(strip)],
 ['rewards',()=>offsetPages('/admin/rewards?fields='+REWARD_FIELDS.join(','),'rewards')],
 ['coupons',()=>offsetPages('/admin/coupons','coupons')],
 ['transactions',()=>offsetPages('/admin/transactions','transactions',100,400)],
 ['commissions',async()=>arr(await ga('/admin/commissions'),'commissions').map(strip)],
 ['groups',async()=>arr(await ga('/admin/groups'),'groups').map(strip)],
];
const SINGLES=[['config','/admin/store/config'],['mlm_tree','/admin/mlm/tree']];

async function saveRows(section,rows){
 const kind='ga_archive_'+section;
 await transaction(async s=>{for(const old of await s.list(kind))await s.remove(kind,old.__key)});
 for(let i=0;i<rows.length;i+=200)await transaction(async s=>{for(const [j,r] of rows.slice(i,i+200).entries()){const k=rowId(r,i+j);await s.put(kind,k,{...r,__key:k})}})}

let running=null;
async function pull(by){
 if(await require('./glow-ledger.cjs').on())fail('Commission is counted here now, so GoAffPro is not read any more. The last copy is kept.',409); // a closed account must never overwrite our copy
 const meta={id:KEY,started_at:now(),finished_at:null,by:String(by||'Owner').slice(0,80),counts:{},errors:{}};
 await transaction(s=>s.put('integrations',KEY,{...(meta),running:true}));
 for(const [name,fn] of SECTIONS){try{const rows=await fn();await saveRows(name,rows);meta.counts[name]=rows.length}catch(e){meta.errors[name]=String(e&&e.message||e).slice(0,200)}}
 for(const [name,p] of SINGLES){try{const d=await ga(p);await transaction(s=>s.put('ga_archive_misc',name,{__key:name,data:d}));meta.counts[name]=1}catch(e){meta.errors[name]=String(e&&e.message||e).slice(0,200)}}
 meta.finished_at=now();meta.summary=await summarize();
 await transaction(s=>s.put('integrations',KEY,{...meta,running:false}));return meta}
function start(by){
 if(running)return{started:false,running:true};
 running=pull(by).catch(async e=>{await transaction(s=>s.put('integrations',KEY,{id:KEY,running:false,finished_at:now(),errors:{run:String(e&&e.message||e).slice(0,200)}})).catch(()=>{})}).finally(()=>{running=null});
 return{started:true,running:true}}

// Totals only. No payout details, no addresses: this is what Management shows.
async function summarize(){
 const [aff,orders,unpaid,payments,coupons,rewards]=await transaction(async s=>Promise.all(['affiliates','orders','unpaid','payments','coupons','rewards'].map(k=>s.list('ga_archive_'+k))));
 const byStatus={};for(const a of aff)byStatus[a.status||'unknown']=(byStatus[a.status||'unknown']||0)+1;
 const methods={};for(const a of aff){const m=String(a.payment_method||'').trim();if(m)methods[m]=(methods[m]||0)+1}
 const name=new Map(aff.map(a=>[String(a.id),a.name||[a.first_name,a.last_name].filter(Boolean).join(' ')||a.email||String(a.id)]));
 const owed=new Map();for(const t of unpaid){const id=String(t.affiliate_id);owed.set(id,(owed.get(id)||0)+cents(t.amount))}
 const owedList=[...owed].filter(([,c])=>c).sort((a,b)=>b[1]-a[1]).map(([id,c])=>({goaffpro_id:id,name:name.get(id)||'(not in the affiliate list) '+id,owed_cents:c}));
 const times=orders.map(o=>Number(o.created)||Date.parse(o.created)/1000||0).filter(Boolean).map(t=>t>1e11?Math.floor(t/1000):t);
 return{affiliates:aff.length,by_status:byStatus,with_payout_method:Object.values(methods).reduce((a,b)=>a+b,0),payout_methods:methods,
  orders:orders.length,orders_first:times.length?Math.min(...times):null,orders_last:times.length?Math.max(...times):null,
  commission_all_cents:orders.reduce((a,o)=>a+cents(o.commission),0),
  owed_cents:owedList.reduce((a,x)=>a+x.owed_cents,0),owed_lines:unpaid.length,owed:owedList,
  paid_cents:payments.reduce((a,p)=>a+cents(p.amount),0),payouts:payments.length,coupons:coupons.length,rewards:rewards.length}}

// The influencer book (Jonah, 10 Dec 2026: "copy everything and put it in the influencer dashboard"). One row per GoAffPro
// affiliate from the archive: profile, codes, socials, sales, earned / paid / owed (GoAffPro pending), payout method NAME only,
// payout history and every order. No payout details (PayPal email, bank, Venmo number), no street address, no tax id.
const ts=v=>{if(v==null||v==='')return null;const n=Number(v);if(Number.isFinite(n)&&n>0)return n>1e11?Math.floor(n/1000):Math.floor(n);const d=Date.parse(v);return Number.isFinite(d)?Math.floor(d/1000):null};
const txt=(v,n=200)=>v==null?'':String(typeof v==='object'?JSON.stringify(v):v).slice(0,n);
async function book(){
 const LEDGER_ON=await require('./glow-ledger.cjs').on();
 const m=await transaction(s=>s.get('integrations',KEY));if(!m||!m.finished_at)return{ready:false,copied_at:null,rows:[],totals:{}};
 const L=k=>transaction(s=>s.list('ga_archive_'+k));
 const [aff,orders,pending,payments,coupons,rewards]=await Promise.all(['affiliates','orders','payments_pending','payments','coupons','rewards'].map(L));
 let owed=new Map(pending.map(p=>[String(p.affiliate_id),cents(p.amount??p.pending)]));
 {const L=require('./glow-ledger.cjs');const seen=new Set(orders.map(o=>String(o.number)));for(const o of await L.archiveOrders())if(!seen.has(String(o.number)))orders.push(o);const have=new Set(aff.map(a=>String(a.id)));for(const a of await L.archiveAffiliates())if(!have.has(a.id))aff.push(a);const mine=await L.owed();if(LEDGER_ON)owed=mine;else for(const [gid,c] of mine)owed.set(gid,c)} // our own ledger: everyone after the switch, our own affiliates always
 {const gone=await transaction(s=>require('./affiliate-end.cjs').endedIds(s));for(const a of aff)if(gone.has(String(a.id)))a.status='removed'}
 const by=(list,f)=>{const g=new Map();for(const x of list){const k=String(x.affiliate_id);if(!g.has(k))g.set(k,[]);g.get(k).push(f(x))}return g};
 const oBy=by(orders,o=>({number:txt(o.number,40),date:ts(o.created),total_cents:cents(o.total),commission_cents:cents(o.commission),status:txt(o.status,20),customer:txt(o.customer&&(o.customer.first_name?[o.customer.first_name,o.customer.last_name].filter(Boolean).join(' '):o.customer.name)||'',80),items:(Array.isArray(o.line_items)?o.line_items:[]).slice(0,12).map(li=>txt(li.name||li.title,80)+(li.quantity>1?' ×'+li.quantity:''))}));
 const pBy=by(payments,p=>({date:ts(p.created_at),amount_cents:cents(p.amount),method:txt(p.payment_method,30),note:txt(p.affiliate_message||p.admin_note,120)}));
 const cBy=by(coupons,c=>txt(c.code||c.coupon||c.name,40));
 const rBy=by(rewards,r=>({date:ts(r.created_at),amount_cents:cents(r.amount),status:txt(r.status,20)}));
 const rows=aff.map(a=>{const id=String(a.id),os=(oBy.get(id)||[]).sort((x,y)=>(y.date||0)-(x.date||0)),ok=os.filter(o=>o.status!=='rejected');
  const codes=[...new Set([a.coupon,...(Array.isArray(a.coupons)?a.coupons.map(c=>c&&(c.code||c)):[]),...(cBy.get(id)||[])].filter(Boolean).map(c=>txt(c,40)))];
  return{goaffpro_id:id,name:txt(a.name||[a.first_name,a.last_name].filter(Boolean).join(' ')||a.email,120),email:txt(a.email,120),phone:txt(a.phone,40),status:txt(a.status,20),
   ref_code:txt(a.ref_code,60),codes,instagram:txt(a.instagram,120),facebook:txt(a.facebook,120),website:txt(a.website,160),twitter:txt(a.twitter,120),
   place:[a.city,a.state,a.country].filter(Boolean).map(x=>txt(x,40)).join(', '),birthday:txt(a.date_of_birth,20),commission:txt(a.commission,60),
   joined:ts(a.created_at),approved:ts(a.approved_at),blocked:ts(a.blocked_at),last_login:ts(a.last_login),note:txt(a.admin_note,300),signup:txt(a.signup_page,80),
   payout_method:txt(a.payment_method,30),earned_cents:cents(a.total_referral_earnings)+cents(a.total_other_earnings)+cents(a.total_network_earnings),
   paid_cents:cents(a.total_amount_paid),owed_cents:owed.has(id)?Math.max(0,owed.get(id)):(LEDGER_ON?0:cents(a.total_amount_pending)),
   orders:ok.length,sales_cents:ok.reduce((t,o)=>t+o.total_cents,0),last_sale:ok[0]?ok[0].date:null,order_list:os.slice(0,60),payouts:(pBy.get(id)||[]).sort((x,y)=>(y.date||0)-(x.date||0)),rewards:rBy.get(id)||[]}});
 rows.sort((x,y)=>y.sales_cents-x.sales_cents||y.earned_cents-x.earned_cents||x.name.localeCompare(y.name));
 const sum=k=>rows.reduce((t,r)=>t+r[k],0);
 return{ready:true,copied_at:m.finished_at,rows,totals:{affiliates:rows.length,approved:rows.filter(r=>r.status==='approved').length,blocked:rows.filter(r=>r.status==='blocked').length,invited:rows.filter(r=>r.status==='invited').length,
  sales_cents:sum('sales_cents'),orders:sum('orders'),earned_cents:sum('earned_cents'),paid_cents:sum('paid_cents'),owed_cents:sum('owed_cents'),owed_people:rows.filter(r=>r.owed_cents>0).length,payouts:payments.length,codes:coupons.length}}}
async function view(){const m=await transaction(s=>s.get('integrations',KEY));return{running:!!running||!!(m&&m.running&&m.started_at>now()-1800),archive:m||null}}
async function download(){const out={exported_at:now(),note:'Copy of the Glow Lab GoAffPro program. Contains affiliate payout details: keep private.'};
 for(const [name] of SECTIONS)out[name]=(await transaction(s=>s.list('ga_archive_'+name))).map(({__key,...r})=>r);
 for(const [name] of SINGLES){const r=await transaction(s=>s.get('ga_archive_misc',name));out[name]=r?r.data:null}
 return out}

async function adminRoute(path,method,who,isOwner){
 if(!isOwner)fail('Only the owner can copy or download the GoAffPro archive.',403);
 if(path==='/admin/partners/goaffpro-archive'&&method==='GET')return view();
 if(path==='/admin/partners/goaffpro-archive/run'&&method==='POST')return{...(await require('./glow-ledger.cjs').on()?{started:false,running:false}:start(who)),...(await view())};
 if(path==='/admin/partners/goaffpro-archive/download'&&method==='GET')return download();
 fail('Endpoint not found.',404)}
module.exports={adminRoute,book,summarize,_pull:pull,_setGa:f=>{gaHook=f}};
