'use strict';
// "Happy New Year" (Jonah, 31 Dec 2026): Heather's own words, once, to everyone Glow Lab has on file: paid orders on any of our
// websites, accounts, and everyone the Year in Glow email reached. No products, links, prices or personal details in it.
// Owner only. Nothing goes out without a typed confirmation, nobody gets it twice, and anyone who unsubscribed is left out.
const crypto=require('node:crypto');
const yig=require('./year-in-glow-email.cjs');
const KIND='new_year_2027',PER_PASS=40,IMG='https://glowglps.com/img/year-in-glow/sunrise.jpg';
const clock=()=>Math.floor(Date.now()/1000),bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const lower=v=>String(v||'').trim().toLowerCase(),key=e=>crypto.createHash('sha256').update(lower(e)).digest('hex');
const good=e=>/^[^\s<>@"]+@[^\s<>@"]+\.[a-z]{2,24}$/.test(e)&&e.length<=150&&!/\.(coml|con|cmo|comm)$/.test(e);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SUBJECT='Happy New Year from Heather and Glow Lab 🐝❤️';
const LINES=['2026 will always be the year I met you.','I’m a little sad to see it go.','But I can’t wait to share 2027 with each of you.'];
const CLOSE='Happy New Year, with love,',NAMES='Heather and Glow Lab. 🐝❤️';

function content(footer){
 const F="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif",S="font-family:Georgia,'Times New Roman',serif",D='#150c1c',G='#ffd269';
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"><title>Happy New Year</title></head>
<body style="margin:0;padding:0;background-color:${D};" bgcolor="${D}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${D}" style="background-color:${D};"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td align="center" style="padding:34px 24px 26px;"><div style="${S};font-size:13px;letter-spacing:6px;color:${G};">GLOW&nbsp;LAB</div></td></tr>
<tr><td><img src="${IMG}" width="600" alt="A golden bee flying over a field of wildflowers at sunrise" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td align="center" style="padding:40px 32px 0;${S};font-size:27px;line-height:1.45;color:#fffaf0;">${LINES.map(l=>`<p style="margin:0 0 20px;">${esc(l)}</p>`).join('')}</td></tr>
<tr><td align="center" style="padding:14px 32px 46px;${S};"><p style="margin:0 0 8px;font-size:20px;line-height:1.5;color:#f3e6d2;">${CLOSE}</p><p style="margin:0;font-size:28px;line-height:1.4;font-style:italic;color:${G};">${NAMES}</p></td></tr>
<tr><td align="center" style="border-top:1px solid #3a2a46;padding:24px 28px 40px;${F};font-size:12.5px;line-height:1.7;color:#a8988f;">${esc(footer.reason)}<br>Glow Lab Protocols &middot; ${esc(footer.address)}<br><a href="${esc(footer.unsubscribe)}" style="color:#cfbfab;text-decoration:underline;">Unsubscribe from these emails</a></td></tr>
</table></td></tr></table></body></html>`;
 const text=[...LINES,'',CLOSE,NAMES,'','--',footer.reason,'Glow Lab Protocols · '+footer.address,'Unsubscribe: '+footer.unsubscribe].join('\n');
 return{subject:SUBJECT,html,text};
}

// One entry per email address. Left out: unsubscribed, unusable addresses, and people whose only orders are tests or another brand's.
async function audience(s){
 const people=new Map(),was={paid:0,older:0,accounts:0,bad_email:0,unsubscribed:0,other_brand_or_test:0};
 const add=(email,from)=>{const e=lower(email);if(!e)return;if(!good(e)){was.bad_email++;return}const k=key(e);if(!people.has(k)){people.set(k,e);was[from]++}};
 const customers=await s.list('customers'),byId=new Map(customers.map(c=>[c.id,c])),glow=new Set(),other=new Set();
 for(const o of await(s.listLite||s.list).call(s,'orders')){
  const e=lower(o.customer?.email||byId.get(o.customer_id)?.email);if(!e)continue;
  const ours=o.is_test===false&&(o.brand==='glow'||(o.brand==null&&/^GLP-/.test(o.id)));
  (ours?glow:other).add(key(e));
  if(ours&&['paid','shipped'].includes(o.status)&&o.paid)add(e,'paid')}
 for(const j of await s.list('email_outbox'))if(j.kind===yig.KIND&&j.status==='accepted')add(j.to,'older');
 for(const c of customers){const e=lower(c.email);if(!e)continue;const k=key(e);if(other.has(k)&&!glow.has(k)&&!people.has(k)){was.other_brand_or_test++;continue}add(e,'accounts')}
 const off=new Set((await s.list('email_prefs')).filter(p=>p.unsubscribed).map(p=>p.id)),list=[];
 for(const [id,email] of people)if(off.has(id.slice(0,40)))was.unsubscribed++;else list.push({id,email});
 return{list,counts:{...was,total:list.length}};
}

async function route(s,body){
 const emails=require('./store-email.cjs'),growth=require('./growth.cjs'),mode=body.mode,expires=clock()+86400;
 const make=(id,to,test)=>{const c=content({...growth.footer(to),reason:'You’re getting this because you ordered from Glow Lab or made an account with us.'});return emails.enqueue(s,{id,kind:KIND+(test?'_test':''),to,related_id:test?'test':key(to),subject:(test?'[TEST] ':'')+c.subject,content:c,expires,brand:'glow'})};
 const mine=async()=>(await s.list('email_outbox')).filter(j=>j.kind===KIND),waiting=l=>l.filter(j=>['pending','retry'].includes(j.status)).map(j=>j.id);
 if(mode==='preview'){const a=await audience(s);return{result:{ok:true,mode,...a.counts,ready:growth.ready()||'yes'},jobs:[]}}
 if(mode==='status'){const l=await mine(),by={};for(const j of l)by[j.status]=(by[j.status]||0)+1;return{result:{ok:true,mode,total:l.length,by_status:by},jobs:[]}}
 const no=growth.ready();if(no)bad(no==='needs_postal_address'?'Add the business mailing address in Settings first (STORE_POSTAL_ADDRESS).':'Connect automatic email in Settings first.',503);
 if(mode==='test'){const to=lower(body.test_to);if(!good(to))bad('Enter a test email address.');const id='new-year-2027-test-'+crypto.randomBytes(6).toString('hex');await make(id,to,true);return{result:{ok:true,mode,queued:1},jobs:[id]}}
 // One pass of up to 40, so order and shipping emails never queue behind this one. Run it until left is 0.
 if(mode==='send'){const a=await audience(s);if(body.confirm!=='SEND '+a.list.length)bad('Type SEND '+a.list.length+' to confirm.');
  const jobs=waiting(await mine());let queued=0,already=0,left=0;
  for(const p of a.list){const id='new-year-2027-'+p.id;if(await s.get('email_outbox',id)){already++;continue}if(jobs.length>=PER_PASS){left++;continue}await make(id,p.email,false);jobs.push(id);queued++}
  return{result:{ok:true,mode,total:a.list.length,already,queued,left},jobs:jobs.slice(0,PER_PASS),audit:queued}}
 bad('Choose preview, test, send or status.');
}
module.exports={content,audience,route,KIND};
