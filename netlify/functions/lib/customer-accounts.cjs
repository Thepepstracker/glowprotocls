'use strict';
const crypto=require('node:crypto'),{promisify}=require('node:util'),scrypt=promisify(crypto.scrypt),{transaction}=require('./store-db.cjs');
const emails=require('./store-email.cjs');const brands=require('./brands.cjs');
const now=()=>Math.floor(Date.now()/1000),hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
function email(v){if(typeof v!=='string'||v.length>150||!/^\S+@[^\s@]+\.[^\s@]+$/.test(v.trim())||v.trim().split('@').length!==2)fail('Enter a valid email address.');return v.trim().toLowerCase()}
function password(v){if(typeof v!=='string'||v.length<15||v.length>128)fail('Use a password or passphrase with 15–128 characters.');return v}
function clean(v,max=150){if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail('Complete the required fields.');return v.trim()}
async function passwordHash(v,salt=crypto.randomBytes(16).toString('hex')){const derived=await scrypt(v,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});return{algorithm:'scrypt-v1',salt,hash:derived.toString('hex')}}
async function passwordMatches(v,stored){const derived=await passwordHash(typeof v==='string'&&v.length<=128?v:'',stored?.salt||'00000000000000000000000000000000');return !!stored&&stored.algorithm==='scrypt-v1'&&crypto.timingSafeEqual(Buffer.from(derived.hash,'hex'),Buffer.from(stored.hash,'hex'))}
const cookieName='glow_next_customer';
function cookie(token='',age=604800){return`${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.STORE_LOCAL?'':'; Secure'}`}
async function session(s,h,required=false){const token=(h.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);const record=token&&await s.get('customer_sessions',hash(token)),a=record&&record.expires>now()&&await s.get('customers',record.customer_id);if(!a||!a.verified||record.auth_version!==a.auth_version){if(required)fail('Sign in to your customer account.',401);return null}return a}
// age: a sign-in from a personal app link lasts longer (app-link.cjs); every other sign-in lasts 7 days.
async function newSession(s,a,age=604800){const token=crypto.randomBytes(32).toString('base64url');await s.put('customer_sessions',hash(token),{customer_id:a.id,auth_version:a.auth_version,expires:now()+age});return cookie(token,age)}
async function rate(kind,key,limit,seconds){const allowed=await transaction(async s=>{const k=hash(kind+':'+key),old=await s.get('customer_limits',k),r=old?.until>now()?old:{count:0,until:now()+seconds};if(r.count>=limit)return false;r.count++;await s.put('customer_limits',k,r);return true});if(!allowed)fail('Too many requests. Please try again later.',429)}
async function wallet(s,id){return await s.get('rewards_wallets',id)||{customer_id:id,balance:0,reserved:0}}
// Glow Points levels (Jonah, 23 Oct 2026): set by lifetime points EARNED (orders, bonuses, referrals, adjustments — redeeming never lowers it),
// counted before the points being earned now. Changed from lifetime spend to points earned the same day, at Jonah's request.
// Glow levels v2 (15 Nov 2026): the ladder, kept levels, level-ups and birthday gifts live in glow-levels.cjs.
const levels=require('./glow-levels.cjs'),{TIERS,EARN_KINDS}=levels;
const SIGNUP_BONUS=100,REFERRAL_BONUS=200,REFERRAL_MIN_CENTS=5000,BONUS_FROM=1792728000; // when switched on (settings.rewards_bonuses.on), signup bonuses go to accounts created from 23 Oct 2026 00:00 ET
async function bonusesOn(s){const st=await s.get('settings','main');return st?.rewards_bonuses?.on===true?(st.rewards_bonuses.from||BONUS_FROM):null}
const tierFor=levels.tierFor;
// Points taken back by a refund come off the lifetime total too, so a refunded or canceled order never counts toward a level (Jonah, 21 Nov 2026).
async function lifetimePoints(s,id){let n=0;for(const e of await s.list('rewards_ledger'))if(e.customer_id===id&&levels.countsToLevel(e))n+=levels.levelPoints(e);return Math.max(0,n)}
function productCents(o){const gc=(o.items||[]).reduce((n,i)=>n+(i.gift_card?i.amount||0:0),0);return Math.max(0,(o.subtotal||0)-gc-(o.discount||0))} // gift cards earn nothing (points come when the card is spent)
function emailId(o){try{return hash(email(o.customer?.email||''))}catch{return null}}
function doubleOn(settings,ts){return (settings?.double_points?.windows||[]).some(w=>ts>=w.from&&ts<w.until)}
// Subscribe & save orders (5 Nov 2026): multiplier = the HIGHER of the subscription tier's multiplier and the customer's
// normal one (level × double points). Never the two multiplied together.
// Skool member 2× perk (5 Nov 2026), saved on the order when it was placed: the level part becomes max(level, 2), still never
// multiplied with the level or a subscription tier. member_extra = the points the perk added on this order.
async function earnFor(s,id,o){const base=Math.floor(productCents(o)/100),t=(await levels.levelOf(s,id)).tier,dbl=doubleOn(await s.get('settings','main'),o.created||now())?2:1,mm=Number(o.member?.points_multiplier)||0,plain=t.multiplier*dbl,normal=Math.max(t.multiplier,mm)*dbl,sub=Number(o.subscription_points_multiplier)||0,m=Math.max(normal,sub),points=Math.floor(base*m);return{points,normal_points:Math.floor(base*normal),normal_multiplier:normal,tier:t.id,multiplier:m,double:dbl===2,subscription:sub>normal?sub:0,member:mm>t.multiplier&&normal>sub?mm:0,member_extra:Math.max(0,points-Math.floor(base*Math.max(plain,sub)))}}
function earnNote(e){const lv=TIERS.find(t=>t.id===e.tier);const why=e.subscription?['Subscribe & save ×'+e.subscription]:[e.member?'Skool member ×'+e.member:e.tier!=='blue'?lv.name+' level ×'+lv.multiplier:'',e.double?'double points ×2':''].filter(Boolean);return '1 point per whole dollar of products after all discounts'+(why.length?' · '+why.join(' · '):'')}
// Limits so no one games Glow Points (Jonah, 3 Dec 2026: "lets get a limit on points … they will not be smarter than us").
// 1) Points can pay for up to 35% of the products on an order (after discounts), never the whole thing.
const REDEEM_PCT=35;function redeemCap(productCents){return Math.floor(Math.floor(Math.max(0,Number(productCents)||0)*REDEEM_PCT/100)/5)}
// Giveaway store credit (Jonah, 14 Dec 2026: "points, no 35% limit"). Ledger kind 'store_credit' adds spendable points that
// never count toward a Glow level and can be spent past the 35% cap. Credit is used first; each order keeps how much of its
// points came from credit (credit_points). Left = credit given minus credit used by orders that were not canceled.
async function creditLeft(s,id){if(!id)return 0;let g=0;for(const e of await s.list('rewards_ledger'))if(e.customer_id===id&&e.kind==='store_credit')g+=e.points||0;if(g<=0)return 0;
 let u=0;for(const o of await (s.listLite?s.listLite('orders'):s.list('orders')))if(o.customer_id===id&&o.is_test===false&&!['canceled','expired','refunded'].includes(o.status))u+=Number(o.credit_points)||0;return Math.max(0,g-u)}
// 2) The extra Subscribe & save points on a subscription's FIRST box are held, and added when its 2nd box is paid.
//    24 Dec 2026: that box has to be at least half the size of the first one.
//    Cancel before the 2nd box and the extra never lands (Judy Hartman started and canceled 4 subscriptions in 2 weeks,
//    each time keeping ×3–×4 points). Her level's normal points are given right away, as on any order.
const subFirst=o=>!!o?.subscription_id&&(o.subscription_first===true||Number(o.subscription_delivery)===1);
function earnSplit(e,o){const held=e.subscription&&subFirst(o)?Math.max(0,e.points-e.normal_points):0;
 return{points:e.points-held,held,multiplier:held?e.normal_multiplier:e.multiplier,note:held?earnNote({...e,subscription:0})+' · '+held+' Subscribe & save bonus points are added when your 2nd box is paid':earnNote(e)}}
async function releaseHeld(s,id,o){if(!o?.subscription_id||subFirst(o)||!id)return 0;let n=0;const {realBox}=require('./subscriptions.cjs');
 for(const f of await s.list('orders')){if(!realBox(f,o)||f.subscription_id!==o.subscription_id||f.id===o.id||!subFirst(f)||!(f.points_held>0)||f.points_held_released||f.customer_id!==id||!['paid','shipped'].includes(f.status))continue;
  if(await event(s,id,'sub-held:'+f.id,'earned',f.points_held,0,f.id,'Subscribe & save bonus points from your first box, added now that your 2nd box ('+o.id+') is paid')){f.points_earned=(f.points_earned||0)+f.points_held;f.points_held_released=now();await s.put('orders',f.id,f);n+=f.points_held}}
 return n}
function referralCode(id){return hash('friend:'+id).slice(0,10)}
async function signupBonus(s,a){if(!a?.verified)return;const from=await bonusesOn(s);if(from===null||(a.created||0)<from)return;await event(s,a.id,'signup-bonus','signup_bonus',SIGNUP_BONUS,0,null,'Welcome bonus for creating your Glow account')}
// Why a referred order does NOT earn the referrer their bonus, in plain words (null = it qualifies). Same checks, same order as before.
async function referralWhy(s,o){if(o.is_test!==false)return 'Test order';if(!o.referred_by)return 'No friend link on this order';if(!brands.orderBrand(o)?.rewards)return 'This store has no Glow Points';if(await bonusesOn(s)===null)return 'Referral bonuses are switched off in Settings';if((Number(o.subtotal)||0)-(Number(o.discount)||0)<REFERRAL_MIN_CENTS)return 'The friend\u2019s order was under $50 (products after discounts, not counting shipping)';const buyer=emailId(o);if(!buyer)return 'The order has no email';if(buyer===o.referred_by)return 'They used their own link';const ref=await s.get('customers',o.referred_by);if(!ref?.verified)return 'The person who shared the link has not finished setting up their account';
 const all=await s.list('orders');
 for(const x of all)if(x.id!==o.id&&x.is_test===false&&['paid','shipped'].includes(x.status)&&(x.customer_id===buyer||emailId(x)===buyer)&&(x.created||0)<(o.created||0))return 'This friend had already ordered before, so it is not their first order';
 // Jonah 23 Oct: no sending the link to people who already have an account, and no cheating with a second email.
 const acct=await s.get('customers',buyer);if(acct&&(acct.created||0)<(o.created||0)-3600)return 'This friend already had an account before this order';
 const addr=c=>{const a=String(c?.address||'').toLowerCase().replace(/[^a-z0-9]/g,''),z=String(c?.zip||'').replace(/[^0-9]/g,'').slice(0,5);return a&&z?a+'|'+z:''},phone=c=>String(c?.phone||'').replace(/[^0-9]/g,'').slice(-10);
 const oa=addr(o.customer),op=phone(o.customer);
 for(const x of all)if(x.id!==o.id&&x.is_test===false&&(x.customer_id===ref.id||emailId(x)===ref.id)){if(oa&&addr(x.customer)===oa)return 'Same shipping address as the person who shared the link';if(op.length===10&&phone(x.customer)===op)return 'Same phone number as the person who shared the link'}
 return null}
async function referralPaid(s,o){if(await referralWhy(s,o))return false;const buyer=emailId(o);
 const ok=await event(s,o.referred_by,'referral:'+buyer+(o.payment_version?':'+o.payment_version:''),'referral_bonus',REFERRAL_BONUS,0,o.id,'Referral bonus: a friend you referred paid for their first order');if(ok)o.referral_bonus_awarded=REFERRAL_BONUS;return ok}
async function rewardsInfo(s,a){const lv=await levels.levelOf(s,a.id),pts=lv.points,t=lv.tier,code=referralCode(a.id);if(a.verified&&!(await s.get('referral_codes',code)))await s.put('referral_codes',code,{customer_id:a.id,created:now()});const st=await s.get('settings','main');const live=(st?.double_points?.windows||[]).find(w=>now()>=w.from&&now()<w.until);
 const up=a.level_up&&!a.level_up.seen_at&&a.level_up.at>now()-60*86400?{from:a.level_up.from,to:a.level_up.to}:null;
 return{tier:{id:t.id,name:t.name,multiplier:t.multiplier,birthday_points:t.birthday},points_lifetime:pts,next:lv.next,kept:lv.kept,level_up:up,birthday:levels.publicBirthday(a.birthday),tiers:TIERS.map(levels.pub),bonuses_on:(await bonusesOn(s))!==null,referral_code:a.verified?code:null,signup_bonus:SIGNUP_BONUS,referral_bonus:REFERRAL_BONUS,double_points_until:live?live.until:null}}
function publicWallet(w){return{balance:w.balance,reserved:w.reserved,available:Math.max(0,w.balance-w.reserved),value_cents:Math.max(0,w.balance-w.reserved)*5}}
async function event(s,id,key,kind,points,reserved_delta=0,order_id=null,note=''){const eventId=id+':'+key;if(await s.get('rewards_ledger',eventId))return false;const w=await wallet(s,id);w.balance+=points;w.reserved+=reserved_delta;w.sequence=(w.sequence||0)+1;if(!Number.isSafeInteger(w.balance)||!Number.isSafeInteger(w.reserved)||w.reserved<0)fail('Rewards ledger requires review.',409);await s.put('rewards_wallets',id,w);await s.put('rewards_ledger',eventId,{id:eventId,customer_id:id,kind,points,reserved_delta,order_id,note,created:now(),balance_after:w.balance,reserved_after:w.reserved,sequence:w.sequence});
 if(points>0&&EARN_KINDS.includes(kind)){const all=await lifetimePoints(s,id);await levels.afterEarn(s,id,Math.max(0,all-points),all)}return true}
async function claimMigration(s,a){const pending=await s.get('rewards_imports',a.id);if(!a.verified||!pending||pending.claimed||pending.held)return;await event(s,a.id,'migration-opening','opening_balance',pending.points,0,null,'Balance carried from WooCommerce');pending.claimed=true;pending.claimed_at=now();await s.put('rewards_imports',a.id,pending)}
// A guest who later creates (and verifies) an account with the same email gets the points for their
// earlier paid orders, exactly as if they had been signed in: 1 point per whole dollar after discounts.
async function claimGuestOrders(s,a){if(!a?.verified)return 0;let n=0;for(const o of (await s.list('orders')).sort((x,y)=>(x.created||0)-(y.created||0))){
 if(o.is_test!==false||o.customer_id||!o.paid||!['paid','shipped'].includes(o.status)||o.refund_due_cents)continue;
 const b=brands.orderBrand(o);if(!b?.rewards)continue;
 let addr;try{addr=email(o.customer?.email||'')}catch{continue}if(hash(addr)!==a.id)continue;
 const e=await earnFor(s,a.id,o),sp=earnSplit(e,o);o.customer_id=a.id;o.points_earned=sp.points;o.points_held=sp.held;o.points_tier=e.tier;o.points_multiplier=sp.multiplier;o.points_claimed_at=now();await s.put('orders',o.id,o);
 if(o.points_earned)await event(s,a.id,'earn:'+o.id,'earned',o.points_earned,0,o.id,'Claimed after creating an account: '+sp.note);await releaseHeld(s,a.id,o);n++}return n}
// Where the box is, for the truck on the account page (Jonah, 18 Nov 2026). No tracking number or address here.
function trip(o){if(!['paid','shipped'].includes(o.status))return null;const sh=o.shipment||{},d=o.delivery||{},t=o.track||{},st=d.state||t.state||'';
 const carrier=sh.carrier==='usps'||/usps/i.test(String(sh.service||sh.carrier_name||''))?'usps':'ups';
 const stage=st==='delivered'||d.delivered?4:st==='out_for_delivery'?3:(d.first_scan_at||t.first_scan_at||st==='in_transit')?2:(o.status==='shipped'||sh.label_url)?1:0;
 return{carrier,stage,service:String(sh.service||'').slice(0,40),eta:d.scheduled_date||null,delivered_at:d.delivered_at||null,packed:!!o.packed}}
// Zader Health (19 Nov 2026): one account and one points balance for both stores, but zaderhealth.com shows only Zader
// orders, and history lines from the other store say "From a past order" with no order number.
function forBrand(out,brandId){if(!out||!brandId||brandId==='glow')return out;const pre=brands.get(brandId).order_prefix+'-',mine=id=>!id||String(id).startsWith(pre);
 return{...out,orders:(out.orders||[]).filter(o=>mine(o.id)),ledger:(out.ledger||[]).map(e=>mine(e.order_id)?e:{...e,order_id:null,note:'From a past order'})}}
async function accountData(s,a,brandId){return forBrand(await accountDataAll(s,a),brandId)}
async function accountDataAll(s,a){await claimMigration(s,a);await claimGuestOrders(s,a);await require('./unbox.cjs').claimHeld(s,a);await signupBonus(s,a);return{customer:{id:a.id,name:a.name,email:a.email,verified:a.verified,created:a.created||null,...(a.ship_to?{ship_to:a.ship_to}:{}),...(a.phone?{phone:a.phone}:{})},rewards:await rewardsInfo(s,a),wallet:publicWallet(await wallet(s,a.id)),ledger:(await s.list('rewards_ledger')).filter(e=>e.customer_id===a.id&&e.kind!=='level_adjustment').sort((x,y)=>y.created-x.created||(y.sequence||0)-(x.sequence||0)),orders:(await s.list('orders')).filter(o=>o.customer_id===a.id).map(o=>({id:o.id,status:o.status,total:o.total,created:o.created,is_test:o.is_test,points_redeemed:o.points_redeemed||0,points_earned:o.points_earned||0,balance_due_cents:o.balance_due_cents||0,refund_due_cents:o.refund_due_cents||0,trip:trip(o)})),wins:await require('./giveaway.cjs').unseen(s,a.id),gift_waiting:await require('./unbox.cjs').waiting(s,a),rules:{earn_points_per_dollar:1,point_value_cents:5,expires:false,promo_stacking:true},email_delivery:emails.configuration().ready?'automatic':'manual'} }
async function issueSetup(s,id){const a=await s.get('customers',id);if(!a)fail('Customer not found.',404);const token=crypto.randomBytes(32).toString('base64url');a.setup={token_hash:hash(token),expires:now()+86400};await s.put('customers',id,a);return{customer_id:id,email:a.email,token,expires:a.setup.expires}}
async function setupAccount(s,id,token){const a=await s.get('customers',id);if(!a?.setup||a.setup.expires<=now()||typeof token!=='string'||!crypto.timingSafeEqual(Buffer.from(a.setup.token_hash,'hex'),Buffer.from(hash(token),'hex')))fail('This account setup link is unavailable or expired.',403);return a}
const HEARD=['live','tiktok','facebook','instagram','skool','google','friend','other'];
function signupProfile(b){const t=(v,n)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n),heard=HEARD.includes(b.heard_from)?b.heard_from:'',other=heard==='other'?t(b.heard_other,80):'';
 const phone=t(b.phone,32),digits=phone.replace(/\D/g,''),unit=t(b.address2,60),street=t(b.address,500),addr={address:unit&&street&&!street.toLowerCase().includes(unit.toLowerCase())?street+', '+(/^#?\s*[0-9]+[a-z]?$/i.test(unit)?'Apt '+unit.replace(/^#\s*/,''):unit):street,city:t(b.city,150),state:t(b.state,2).toUpperCase(),zip:t(b.zip,10)};
 const ship=addr.address&&addr.city&&/^[A-Z]{2}$/.test(addr.state)&&/^\d{5}(-\d{4})?$/.test(addr.zip)?addr:null;
 if(!heard&&!ship&&digits.length<10)return null;return{heard_from:heard,heard_other:other,...(digits.length>=10?{phone}:{}),...(ship?{ship_to:ship}:{}),at:now()}}
async function authRoute(path,body,h,method){
 const ip=h['x-nf-client-connection-ip']||h['x-forwarded-for']||'local';
 if(['/account/register','/account/forgot-password'].includes(path)&&method==='POST'){
  const address=email(body.email),register=path==='/account/register',name=register?clean(body.name):null;
  await rate(register?'register':'reset-ip',ip,10,3600);await rate('setup-email',address,5,3600);
  const job=await transaction(async s=>{
   const id=hash(address);let a=await s.get('customers',id);
   // Customers from the old site have no record here yet; "Set up or reset your password" must still email them a link.
   const fresh=!a;
   if(!a){a={id,email:address,name:name||'',created:now(),verified:false,auth_version:0,password:null};await s.put('customers',id,a)}
   // Home-page sign-up extras (Jonah, 14 Nov 2026: "add address and stuff like that, where you saw us from"). Saved only on
   // a brand-new account made by this request, so nobody can plant details on someone else's existing record.
   if(register&&fresh){const p=signupProfile(body);if(p){a.signup=p;if(p.phone&&!a.phone)a.phone=p.phone;if(p.ship_to)a.ship_to=p.ship_to;await s.put('customers',id,a)}}
   // Someone who already has an account and signs up again gets a password reset link instead of nothing (Jonah, 14 Nov:
   // the home sign-up "has to be perfect"). Same reply either way, so nobody learns whether an email has an account.
   const held=await s.get('rewards_imports',id);if(!emails.configuration().ready||!a||held?.held||address.endsWith('@gmail.coml')||(a.last_setup_email||0)>now()-300)return null;
   const link=await issueSetup(s,id);a=await s.get('customers',id);a.last_setup_email=now();await s.put('customers',id,a);return emails.queueSetup(s,link,a.verified,brands.fromHeaders(h).id);
  });
  await emails.safeDispatch(job);
  return{status:200,headers:{},body:{ok:true,message:emails.configuration().ready?'If this address is eligible, a private setup or reset link will arrive shortly. Check your inbox and spam folder.':'Your request has been received. Contact the store for a private setup/reset link sent to your email. Automatic email delivery is not enabled yet.'}};
 }

 if(path==='/account/login'&&method==='POST'){const address=email(body.email);await rate('login-ip',ip,30,900);await rate('login-email',address,10,900);const snapshot=await transaction(s=>s.get('customers',hash(address))),valid=await passwordMatches(body.password,snapshot?.password);if(!valid||!snapshot?.verified)fail('Email or password is incorrect.',401);return transaction(async s=>{const a=await s.get('customers',snapshot.id);if(!a.verified||a.auth_version!==snapshot.auth_version)fail('Email or password is incorrect.',401);return{status:200,headers:{'Set-Cookie':await newSession(s,a)},body:await accountData(s,a,brands.fromHeaders(h).id)}})}
 if(path==='/account/setup'&&method==='POST'){const id=clean(body.customer_id,64);if(!/^[a-f0-9]{64}$/.test(id))fail('Invalid account setup link.');await rate('setup',ip,15,900);await transaction(s=>setupAccount(s,id,body.token));const derived=await passwordHash(password(body.password));return transaction(async s=>{const a=await setupAccount(s,id,body.token);a.password=derived;a.verified=true;a.verified_at=a.verified_at||now();a.auth_version++;delete a.setup;if(!a.signup?.heard_from){const sp=signupProfile({heard_from:body.heard_from,heard_other:body.heard_other});if(sp&&sp.heard_from)a.signup={...(a.signup||{}),heard_from:sp.heard_from,heard_other:sp.heard_other,heard_at:sp.at}} // accounts made at checkout get the one question here (12 Dec 2026)
await s.put('customers',id,a);await claimMigration(s,a);return{status:200,headers:{'Set-Cookie':await newSession(s,a)},body:await accountData(s,a,brands.fromHeaders(h).id)}})}
 return null;
}
async function reserve(s,o){if(o.is_test!==false||!o.customer_id||!o.points_redeemed)return;const w=await wallet(s,o.customer_id);if(w.balance-w.reserved<o.points_redeemed)fail('Your available points changed. Review the order again.',409);await event(s,o.customer_id,'reserve:'+o.id+(o.reservation_version?':'+o.reservation_version:''),'reserved',0,o.points_redeemed,o.id,'Points held for this unpaid order')}
async function release(s,o){if(o.is_test!==false||!o.customer_id||!o.points_redeemed)return;if(await s.get('rewards_ledger',o.customer_id+':spend:'+o.id+payKey(o)))return;await event(s,o.customer_id,'release:'+o.id+(o.reservation_version?':'+o.reservation_version:''),'released',0,-o.points_redeemed,o.id,'Unpaid order canceled or expired')}
const payKey=o=>o.payment_version?':'+o.payment_version:'';
async function paid(s,o){await require('./gift-registry.cjs').thank(s,o,event,payKey(o));if(o.is_test!==false||!o.customer_id)return;const a=await s.get('customers',o.customer_id);if(!a?.verified)return;if(o.points_redeemed)await event(s,a.id,'spend:'+o.id+payKey(o),'redeemed',-o.points_redeemed,-o.points_redeemed,o.id,'Points redeemed after verified payment');const e=await earnFor(s,a.id,o),sp=earnSplit(e,o);o.points_earned=sp.points;o.points_held=sp.held;o.points_tier=e.tier;o.points_multiplier=sp.multiplier;if(o.member)o.member.extra_points=e.member_extra;await event(s,a.id,'earn:'+o.id+payKey(o),'earned',o.points_earned,0,o.id,sp.note);await releaseHeld(s,a.id,o)}
// Staff marked an order paid by mistake: take back exactly what that payment gave, and hold redeemed points again.
async function unpaid(s,o){const v=payKey(o);await require('./gift-registry.cjs').unthank(s,o,event,v,'Payment was marked by mistake; gift thank-you points removed until it is paid');
 if(o.is_test===false&&o.customer_id){
  const earn=await s.get('rewards_ledger',o.customer_id+':earn:'+o.id+v),spend=await s.get('rewards_ledger',o.customer_id+':spend:'+o.id+v);
  if(earn&&(o.points_earned||0)>0)await event(s,o.customer_id,'unearn:'+o.id+v,'order_adjustment',-(o.points_earned||0),0,o.id,'Payment was marked by mistake; points removed until it is paid');
  if(spend&&o.points_redeemed)await event(s,o.customer_id,'unspend:'+o.id+v,'payment_undone',o.points_redeemed,o.points_redeemed,o.id,'Payment was marked by mistake; redeemed points held for this unpaid order again');
 }
 if(o.referral_bonus_awarded&&o.referred_by)await event(s,o.referred_by,'referral-undo:'+o.id+v,'order_adjustment',-o.referral_bonus_awarded,0,o.id,'Referral bonus removed: the friend\u2019s payment was marked by mistake');
 o.points_earned=0;o.referral_bonus_awarded=0;o.payment_version=(o.payment_version||0)+1}
// The friend's order that earned a referral bonus was refunded in full or canceled: the bonus comes back off.
async function undoReferral(s,o,key,why){if(!o.referral_bonus_awarded||!o.referred_by)return false;const ok=await event(s,o.referred_by,'referral-undo:'+o.id+key,'order_adjustment',-o.referral_bonus_awarded,0,o.id,why);o.referral_bonus_awarded=0;return ok}
// A paid order canceled without a refund (a duplicate): nothing it gave stays — earned points, mystery gift, gift-list thanks,
// referral bonus — and points spent on it go back to the customer (Jonah, 21 Nov 2026: no points from canceled orders).
async function canceledPaid(s,o,why){const k=':cancel';
 if(o.is_test===false&&o.customer_id){
  if((o.points_earned||0)>0){await event(s,o.customer_id,'cancel-earn:'+o.id,'order_adjustment',-o.points_earned,0,o.id,why+': points earned on it removed');o.points_earned=0}
  if(o.points_redeemed&&!o.points_redeemed_returned&&await s.get('rewards_ledger',o.customer_id+':spend:'+o.id+payKey(o))){await event(s,o.customer_id,'cancel-spent:'+o.id,'refund',o.points_redeemed,0,o.id,why+': points spent on it given back');o.points_redeemed_returned=o.points_redeemed}
 }
 await undoReferral(s,o,k,'Referral bonus removed: the friend\u2019s order was canceled');
 if(o.gift)await require('./gift-registry.cjs').unthank(s,o,event,k,why+': gift thank-you points removed');
 if(o.unbox)await require('./unbox.cjs').takeBack(s,o,event,why+': mystery gift points taken back')}
function importRows(b){const rows=b.customers;if(!Array.isArray(rows)||!rows.length||rows.length>2000)fail('Upload a migration file with 1–2,000 customer rows.');const seen=new Set();return rows.map(r=>{const address=email(r.email);if(seen.has(address))fail('Duplicate email in migration file.');seen.add(address);if(!Number.isSafeInteger(r.points)||r.points<0||r.points>10000000)fail('Invalid points balance in migration file.');if(r.redeem_points!==null&&(!Number.isSafeInteger(r.redeem_points)||r.redeem_points<0))fail('Invalid redeemed points history.');return{id:hash(address),email:address,source_name:clean(r.source_name),points:r.points,redeem_points:r.redeem_points,held:address.endsWith('@gmail.coml'),claimed:false}})}
async function previewImport(s,b){
 const rows=importRows(b),id=crypto.randomBytes(16).toString('hex'),existing=await s.list('rewards_imports');
 const changes=rows.flatMap(r=>{const old=existing.find(x=>x.id===r.id);return old&&(old.points!==r.points||old.redeem_points!==r.redeem_points)?[{email:r.email,previous_points:old.points,points:r.points,delta:r.points-old.points}]:[]});
 const baseline=Object.fromEntries(rows.map(r=>{const old=existing.find(x=>x.id===r.id);return[r.id,old?{points:old.points,redeem_points:old.redeem_points}:null]}));
 await s.put('rewards_batches',id,{id,rows,baseline,created:now(),expires:now()+3600});
 return{batch_id:id,count:rows.length,points_total:rows.reduce((n,r)=>n+r.points,0),held:rows.filter(r=>r.held).map(r=>({email:r.email,reason:'Possible email typo: gmail.coml'})),conflicts:changes.map(r=>r.email),changes,points_delta:changes.reduce((n,r)=>n+r.delta,0),existing_count:rows.filter(r=>existing.some(e=>e.id===r.id)).length,missing_redeem_history:rows.filter(r=>r.redeem_points===null).length};
}
async function reconcileBatch(s,id){
 const b=await s.get('rewards_batches',id);if(!b||b.expires<=now())fail('Preview the migration file again before reconciling.');if(b.reconciled)return b.reconciled;if(!b.baseline)fail('Preview the migration file again before reconciling.');
 for(const r of b.rows){const old=await s.get('rewards_imports',r.id),base=b.baseline[r.id];if((!old)!==(!base)||(old&&(old.points!==base.points||old.redeem_points!==base.redeem_points)))fail('Imported source balances changed after this preview. Preview again.',409)}
 let added=0,updated=0,points_delta=0;
 for(const r of b.rows){let old=await s.get('rewards_imports',r.id),a=await s.get('customers',r.id);
  if(!old){await s.put('rewards_imports',r.id,r);if(!a&&!r.held){a={id:r.id,email:r.email,name:r.source_name,created:now(),verified:false,auth_version:0,password:null};await s.put('customers',r.id,a)}if(a?.verified)await claimMigration(s,a);added++;continue}
  const delta=r.points-old.points;if(delta||old.redeem_points!==r.redeem_points){if(old.claimed&&delta&&!old.held)await event(s,r.id,'migration-reconcile:'+id,'migration_reconciliation',delta,0,null,'WooCommerce source balance reconciliation: '+old.points+' → '+r.points+' points; new-store rewards preserved');points_delta+=delta;updated++}
  old={...old,points:r.points,redeem_points:r.redeem_points,reconciled_at:now()};await s.put('rewards_imports',r.id,old);
 }
 b.reconciled={added,updated,points_delta,held:b.rows.filter(r=>r.held).length};await s.put('rewards_batches',id,b);return b.reconciled;
}
async function importBatch(s,id){const b=await s.get('rewards_batches',id);if(!b||b.expires<=now())fail('Preview the migration file again before importing.');let added=0,existing=0;for(const r of b.rows){const old=await s.get('rewards_imports',r.id);if(old){if(old.points!==r.points||old.redeem_points!==r.redeem_points||old.email!==r.email)fail('A previous imported balance differs. Review it before importing again.',409);existing++;continue}await s.put('rewards_imports',r.id,r);let a=await s.get('customers',r.id);if(!a&&!r.held){a={id:r.id,email:r.email,name:r.source_name,created:now(),verified:false,auth_version:0,password:null};await s.put('customers',r.id,a)}if(a?.verified)await claimMigration(s,a);added++}return{added,existing,held:b.rows.filter(r=>r.held).length}}
// Management's customer list (Find customer). It used to run the whole account load (accountData: claim guest orders,
// mystery-gift claims, signup bonus, full ledger and order scans) for EVERY customer. With 327 customers that took ~37 s
// and froze the one-process store for every shopper meanwhile (19 Nov 2026: catalog 0.13 s → 15 s during it). Those
// claims run when the customer opens their own account, so the list only reads each record and its wallet.
async function adminData(s){const people=await s.list('customers'),pending=await s.list('rewards_imports'),customers=[];for(const a of people)customers.push({id:a.id,name:a.name,email:a.email,verified:a.verified,created:a.created,phone:a.phone||'',heard_from:a.signup?.heard_from||'',heard_other:a.signup?.heard_other||'',ship_to:a.ship_to||null,updated:a.updated||0,profile_revision:a.profile_revision||0,setup_requested:!!a.setup,wallet:publicWallet(await wallet(s,a.id))});return{customers,imports:pending.map(r=>({email:r.email,source_name:r.source_name,points:r.points,redeem_points:r.redeem_points,held:r.held,claimed:r.claimed})),ledger:(await s.list('rewards_ledger')).sort((a,b)=>b.created-a.created),rules:{earn_points_per_dollar:1,point_value_cents:5,expires:false,promo_stacking:true}}}
// Every checkout makes an account (Jonah, 12 Nov 2026: "we need to implement making the account in the checkout no matter what").
// A guest order creates the account for that email (if there is none) and emails a private link to choose a password.
// Points for the order are added when the account is set up (claimGuestOrders), so nothing is lost if they wait.
async function checkoutAccount(s,address,name,o,brandId){let addr;try{addr=email(address)}catch{return null}const id=hash(addr);let a=await s.get('customers',id);
 if(!a){a={id,email:addr,name:String(name||'').trim().slice(0,150),created:now(),verified:false,auth_version:0,password:null,created_at_checkout:o.id};await s.put('customers',id,a)}
 if(a.verified||!emails.configuration().ready||(a.last_setup_email||0)>now()-300)return null;const held=await s.get('rewards_imports',id);if(held?.held)return null;
 const link=await issueSetup(s,id);a=await s.get('customers',id);a.last_setup_email=now();await s.put('customers',id,a);return emails.queueSetup(s,link,false,brandId,o)}
module.exports={REDEEM_PCT,redeemCap,creditLeft,subFirst,releaseHeld,forBrand,newSession,rate,BONUS_FROM,earnFor,lifetimePoints,tierFor,doubleOn,referralWhy,referralPaid,referralCode,TIERS,SIGNUP_BONUS,REFERRAL_BONUS,claimGuestOrders,passwordHash,passwordMatches,email,hash,session,authRoute,cookie,accountData,issueSetup,wallet,publicWallet,event,reserve,release,paid,unpaid,undoReferral,canceledPaid,previewImport,importBatch,reconcileBatch,adminData,claimMigration,checkoutAccount};

