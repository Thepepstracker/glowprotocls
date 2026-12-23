'use strict';
// Remove an affiliate (Heather, 23 Dec 2026: "a place on each applicant's area where I can let them go, or I can end their
// time with us"). One step turns off everything that is theirs: shop link, discount codes, private photo link and app login.
// Nothing is deleted. Commission already earned is still paid on payout day. "Bring back" undoes it.
//   POST /admin/partners/end      {goaffpro_id, confirm:'REMOVE', reason?, send_email?}   owner and full staff only
//   POST /admin/partners/restore  {goaffpro_id}
const crypto=require('node:crypto'),emails=require('./store-email.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const money=c=>'$'+((c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const glow=a=>(a.brand||'glow')==='glow'&&a.provider!=='native';
const shopsOf=async(s,gid)=>(await s.list('affiliates')).filter(a=>glow(a)&&String(a.goaffpro_id||'')===gid);
const gidOf=b=>{const id=String(b.goaffpro_id||'');if(!/^\d{1,20}$/.test(id))fail('Which affiliate?');return id};
async function endedIds(s){return new Set((await s.list('affiliates')).filter(a=>glow(a)&&a.ended&&a.goaffpro_id).map(a=>String(a.goaffpro_id)))}
function letter(name,owed,day){const first=String(name||'').trim().split(/\s+/)[0]||'there';
 return{subject:'Your Glow Lab affiliate partnership',content:emails.template('Thank you for being part of Glow Lab.',['Hi '+first+',','We’re writing to let you know that your affiliate partnership with Glow Lab has ended. Your storefront link, discount code and Glow Influencers app are now turned off.',...(owed>0?['You will still receive what you have already earned: '+money(owed)+', paid once its orders are delivered. The next payout day is '+day+'.']:[]),'We truly appreciate the time you spent sharing Glow Lab, and you are always welcome to shop with us.','If you have any questions, just reply to this email.'],null,null)}}
async function end(s,b,actor){const gid=gidOf(b);if(b.confirm!=='REMOVE')fail('Confirm before removing.');const shops=await shopsOf(s,gid);if(!shops.length)fail('That affiliate has no storefront record. Make their shop link first.',404);if(shops.every(a=>a.ended))fail(shops[0].name+' was already removed.',409);
 const L=require('./glow-ledger.cjs'),email=(await L.contacts(s)).get(gid)||'',slugs=new Set(shops.map(a=>a.slug)),codes=[];
 for(const c of await s.list('coupons'))if(c.active&&slugs.has(c.affiliate)){codes.push(c.code);await s.put('coupons',c.code,{...c,active:0})}
 const ended={at:now(),by:actor,reason:String(b.reason||'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,300)};
 for(const a of shops){const x={...a,active:0,ended:{...ended,was_active:!!a.active,codes:codes.filter(Boolean)},management_revision:(a.management_revision||0)+1,...(a.email||!email?{}:{email})};delete x.photo_link_hash;delete x.photo_link_expires;await s.put('affiliates',a.slug,x)}
 await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'removed affiliate',who:shops[0].name,goaffpro_id:gid});
 return{gid,name:shops[0].name,email,codes}}
async function restore(s,gid,actor){const shops=(await shopsOf(s,gid)).filter(a=>a.ended);if(!shops.length)fail('That affiliate is not removed.',409);const codes=new Set(shops.flatMap(a=>a.ended.codes||[]));
 for(const a of shops){const x={...a,active:a.ended.was_active===false?0:1,management_revision:(a.management_revision||0)+1};delete x.ended;await s.put('affiliates',a.slug,x)}
 for(const code of codes){const c=await s.get('coupons',code);if(c&&!c.active)await s.put('coupons',code,{...c,active:1})}
 await s.put('partner_log',crypto.randomUUID(),{at:now(),by:actor,action:'brought back affiliate',who:shops[0].name,goaffpro_id:gid});return{ok:true,name:shops[0].name,codes:[...codes]}}
async function removedList(s,owed){return(await s.list('affiliates')).filter(a=>glow(a)&&a.ended).map(a=>({goaffpro_id:String(a.goaffpro_id||''),name:a.name,storefront:a.slug,at:a.ended.at,by:a.ended.by||'',reason:a.ended.reason||'',owed_cents:Math.max(0,owed.get(String(a.goaffpro_id||''))||0)})).sort((x,y)=>y.at-x.at)}
module.exports={end,restore,endedIds,removedList,letter,gidOf};
