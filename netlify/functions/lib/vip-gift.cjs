'use strict';
// Free VIP peptide in every Subscribe & save box (Jonah, 13 Nov 2026): a Skool VIP member who also has an active
// subscription picks one peptide under $50 in her account, and every subscription box made for her includes it at $0.
// Her pick is saved on her store account, so it rides along on her first box and on every repeat box after it.
// Nothing here changes what she pays: the gift line is $0 and never counts toward the box price, discounts or points.
// Research-use-only store: no health, dose or use wording in this file.
const now=()=>Math.floor(Date.now()/1000);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const CAP_CENTS=5000,TAG='VIP gift';
// Peptide vials only: no supplies (BAC water, acetic acid), topicals, magnets, merch, kits or bundles.
const NOT_PEPTIDE=/^(bac-water|acetic-acid|magnet-|merch-|cosmetic-|protocol-0|glow-eyes|rose-recovery|cu-hair|plump-protocol|sterile|syringe)/i;
function eligible(p){return !!p&&p.active!==false&&p.active!==0&&(p.brand||'glow')==='glow'&&Number.isSafeInteger(p.price)&&p.price>0&&p.price<CAP_CENTS&&p.category!=='merch'&&p.category!=='cosmetic'&&!NOT_PEPTIDE.test(String(p.sku||''))&&!(Number(p.units)>1)&&!(Array.isArray(p.components)&&p.components.length)&&p.members_only!==true}
// In stock the way the shop means it: sell when out keeps a product on sale at zero unless it is marked sold out on purpose.
async function haveIt(s){const on=(await s.get('settings','main')||{}).sell_when_out===true;return p=>!!p&&p.sold_out!==true&&(on||(p.stock||0)>=1)}
const short=n=>String(n||'').replace(/\s*·\s*/g,' · ').trim();
// Once a month (Jonah, 10 Dec 2026: "she can either add it to their own order with other things or just have it by itself.
// its only allowed once a month and they cannot add on if they dont collect last months peptide"). One free peptide per
// Eastern calendar month, whichever way it goes out: inside a Subscribe & save box, added to an order in her bag, or by itself
// (a $0 order, free shipping). A missed month does not carry over. The month is "used" by any of her orders that month with a
// VIP gift line that was not canceled or expired.
const monthOf=(t=now())=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}).formatToParts(new Date(t*1000));return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value};
const nextMonthName=(t=now())=>{const [y,m]=monthOf(t).split('-').map(Number);return new Date(Date.UTC(m===12?y+1:y,m%12,1,12)).toLocaleDateString('en-US',{month:'long',day:'numeric',timeZone:'UTC'})};
const DEAD=['canceled','expired','refunded'];
async function claimed(s,a,t=now()){const m=monthOf(t),e=String(a&&a.email||'').toLowerCase();if(!e)return null;
 for(const o of await s.list('orders')){if(DEAD.includes(o.status))continue;if(String(o.customer&&o.customer.email||'').toLowerCase()!==e&&o.customer_id!==a.id)continue;if(monthOf(o.created||0)!==m)continue;if((o.items||[]).some(i=>i.gift==='vip'))return{order_id:o.id,box:!!o.subscription_id||o.source==='subscription'}}return null}
async function options(s){const ok=await haveIt(s);return (await s.list('products')).filter(p=>eligible(p)&&ok(p)).map(p=>({id:p.id,name:p.name,price:p.price})).sort((a,b)=>a.name.localeCompare(b.name))}
// A VIP is an active Skool member on the VIP level while the member perks switch is ON.
async function isVip(s,email){const members=require('./skool-members.cjs');const cfg=await members.config(s);if(!cfg.enabled||!email)return false;const m=await s.get('members',members.norm(email));return members.isActive(m)&&m.level==='vip'}
const LIVE=['active','pending_first_payment','paused'];
async function hasSubscription(s,a){const e=String(a.email||'').toLowerCase();return (await s.list('subscriptions')).some(x=>LIVE.includes(x.status)&&(x.customer_id===a.id||String(x.customer?.email||'').toLowerCase()===e))}
// Account page view: shown to VIPs only.
async function view(s,a){if(!await isVip(s,a.email))return null;const sub=await hasSubscription(s,a),choice=Number(a.vip_gift_id)||null,p=choice?await s.get('products',choice):null;const c=await claimed(s,a);
 return{cap_cents:CAP_CENTS,subscribed:sub,month:monthOf(),this_month:c?{collected:true,order_id:c.order_id}:{collected:false},next_opens:nextMonthName(),choice:p&&eligible(p)?{id:p.id,name:p.name,price:p.price,in_stock:(await haveIt(s))(p)}:null,options:await options(s)}}
async function save(s,a,productId){if(!await isVip(s,a.email))fail('The free peptide is for Skool VIP members.',403);
 const id=Number(productId)||0;const acct=await s.get('customers',a.id);if(!acct)fail('Account not found.',404);
 if(!id){delete acct.vip_gift_id;acct.vip_gift_saved_at=now();await s.put('customers',acct.id,acct);return{ok:true}}
 const p=await s.get('products',id);if(!eligible(p))fail('Choose a peptide under $'+CAP_CENTS/100+' from the list.');if(!(await haveIt(s))(p))fail('That one is sold out right now. Choose another.',409);
 acct.vip_gift_id=p.id;acct.vip_gift_saved_at=now();await s.put('customers',acct.id,acct);return{ok:true}}
// The $0 line for one subscription box, or a note when her pick can't go in this time. lineFor(id) returns a priced
// order line for 1 of that product (same shape as the box's other lines).
async function line(s,email,lineFor){
 if(!await isVip(s,email))return null;const accounts=require('./customer-accounts.cjs');let id;try{id=accounts.hash(accounts.email(email))}catch{return null}
 const acct=await s.get('customers',id),pick=Number(acct?.vip_gift_id)||0;if(!pick)return null;const p=await s.get('products',pick);
 {const c=await claimed(s,acct||{id,email});if(c)return{line:null,note:'⭐ VIP gift: already collected this month ('+c.order_id+'), so not added to this box.'}}
 if(!eligible(p)||!(await haveIt(s))(p))return{line:null,note:'⭐ VIP gift: '+(p?short(p.name):'her pick')+' is unavailable, so it was not added. Ask her to choose another.'};
 let l;try{l=await lineFor(p.id)}catch{return{line:null,note:'⭐ VIP gift: '+short(p.name)+' could not be added.'}}
 return{line:{...l,quantity:1,name:l.name+' · '+TAG,list_price:l.price,price:0,amount:0,promo_excluded:true,gift:'vip'},note:'⭐ VIP gift: 1× '+short(p.name)+' (free)',record:{product_id:p.id,name:p.name,value_cents:p.price}}}
// Her bag ("Add my free VIP peptide") or the one-tap order: the $0 line for this month, or a plain reason why not.
async function bagLine(s,a,lineFor){if(!a)fail('Sign in to get your free VIP peptide.',401);if(!await isVip(s,a.email))fail('The free monthly peptide is for Skool VIP members.',403);
 const pick=Number(a.vip_gift_id)||0;if(!pick)fail('Choose your free peptide in your account first.',409);const p=await s.get('products',pick);
 if(!eligible(p))fail('Your free peptide pick is no longer available. Choose another in your account.',409);if(!(await haveIt(s))(p))fail(short(p.name)+' is sold out right now. Choose another in your account.',409);
 const c=await claimed(s,a);if(c)fail('You already got this month’s free peptide (order '+c.order_id+'). Your next one opens '+nextMonthName()+'.',409);
 const l=await lineFor(p.id);return{line:{...l,quantity:1,name:l.name+' · '+TAG,list_price:l.price,price:0,amount:0,promo_excluded:true,gift:'vip'},product:p}}
async function route(path,method,h,body,{transaction,accounts,staffSession}){
 // Team: set a VIP's pick for her (e.g. from a message). Signed-in team only; the same rules as her own pick.
 if(path==='/admin/vip-gift'&&method==='POST')return{status:200,headers:{},body:await transaction(async s=>{await staffSession(s,h);let id;try{id=accounts.hash(accounts.email(String(body.email||'')))}catch{fail('Enter the customer\'s account email.')}const a=await s.get('customers',id);if(!a)fail('No store account uses that email yet.',404);await save(s,a,body.product_id);return{gift:await view(s,await s.get('customers',a.id))}})};
 if(path==='/account/vip-gift'&&method==='GET')return{status:200,headers:{},body:await transaction(async s=>({gift:await view(s,await accounts.session(s,h,true))}))};
 if(path==='/account/vip-gift'&&method==='POST')return{status:200,headers:{},body:await transaction(async s=>{const a=await accounts.session(s,h,true);await save(s,a,body.product_id);return{gift:await view(s,await s.get('customers',a.id))}})};
 return null}
module.exports={CAP_CENTS,TAG,eligible,options,isVip,hasSubscription,view,save,line,route,bagLine,claimed,monthOf,nextMonthName};
