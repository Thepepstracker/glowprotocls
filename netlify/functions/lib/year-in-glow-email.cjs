'use strict';
// "Your Year in Glow is here" (Jonah, 23 Dec 2026): one email to everyone who has ever paid for a Glow order, on any of
// our websites, and does not have the Glow Lab app yet. It has them add the app, and the app signs them in by itself the
// first time it opens, because the link in the email is theirs alone (app-link.cjs). Nothing in the email comes from their
// order history: no products, amounts, dates or points. Owner only. Nothing is sent without a typed confirmation, nobody
// gets it twice, and everyone who unsubscribed is left out.
const crypto=require('node:crypto');
const KIND='year_in_glow_2026',ORIGIN='https://glowglps.com',IMG=ORIGIN+'/img/year-in-glow/';
const PER_PASS=40; // the mail service takes a few emails a second, so a big list goes out in passes
const clock=()=>Math.floor(Date.now()/1000),bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const F="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif",S="font-family:Georgia,'Times New Roman',serif";
const lower=v=>String(v||'').trim().toLowerCase(),key=e=>crypto.createHash('sha256').update(lower(e)).digest('hex');
const good=e=>/^[^\s<>@"]+@[^\s<>@"]+\.[a-z]{2,24}$/.test(e)&&e.length<=150&&!/\.(coml|con|cmo|comm)$/.test(e);
const DARK='#150c1c',GOLD='#ffd269';

function step(n,title,line,last){return `<tr><td width="58" valign="top" style="padding:16px 0 ${last?20:0}px 20px;"><table role="presentation" cellpadding="0" cellspacing="0" width="34"><tr><td width="34" height="34" align="center" valign="middle" bgcolor="${GOLD}" style="background-color:${GOLD};border-radius:17px;${F};font-size:16px;font-weight:800;color:#1b1206;">${n}</td></tr></table></td><td valign="top" style="padding:16px 20px ${last?20:0}px 0;${F};font-size:16px;line-height:1.5;color:#f3e6d2;"><strong style="color:#ffffff;font-size:17px;">${title}</strong><br>${line}</td></tr>`}
function content({first,footer,link}){
 const LINK=esc(link);
 const hello=first?esc(first)+', your':'Your',subject=(first?first+', your':'Your')+' Year in Glow is here ✨';
 const button=label=>`<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td align="center" bgcolor="${GOLD}" style="background-color:${GOLD};border-radius:999px;"><a href="${LINK}" style="display:inline-block;padding:18px 40px;${F};font-size:18px;font-weight:800;color:#1b1206;text-decoration:none;border-radius:999px;">${label}</a></td></tr></table>`;
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"><title>Your Year in Glow</title></head>
<body style="margin:0;padding:0;background-color:${DARK};" bgcolor="${DARK}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${DARK};">Your orders, your favorites and your Glow personality. Open it in the free Glow Lab app. No password needed.&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${DARK}" style="background-color:${DARK};"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td align="center" style="padding:34px 24px 0;"><div style="${S};font-size:13px;letter-spacing:6px;color:${GOLD};">GLOW&nbsp;LAB</div></td></tr>
<tr><td align="center" style="padding:34px 24px 6px;">
<div style="${F};font-size:12px;font-weight:800;letter-spacing:3px;color:#ffdc88;">&#10022;&nbsp; MADE FOR YOU</div>
<h1 style="margin:16px 0 0;${F};font-size:52px;line-height:1;font-weight:900;letter-spacing:-2px;color:#fffaf0;">${hello}&nbsp;Year<br><span style="${S};font-style:italic;font-weight:normal;letter-spacing:-1.5px;color:${GOLD};">in Glow</span></h1></td></tr>
<tr><td style="padding:22px 0 0;"><a href="${LINK}"><img src="${IMG}sunrise.jpg" width="600" alt="A golden bee flying over a field of wildflowers at sunrise" style="display:block;width:100%;height:auto;border:0;"></a></td></tr>
<tr><td align="center" style="padding:28px 34px 6px;${F};font-size:18px;line-height:1.6;color:#f3e6d2;">
<p style="margin:0 0 14px;">We made something for you. Follow one golden bee from sunrise to the northern lights, through the year you had with us.</p>
<p style="margin:0;color:#ffffff;font-weight:700;">Your first order. Your favorites. Your Glow personality.</p></td></tr>
<tr><td align="center" style="padding:26px 24px 8px;">${button('Watch my year')}</td></tr>
<tr><td align="center" style="padding:6px 30px 0;${F};font-size:15px;line-height:1.5;color:#cfbfab;">In the free Glow Lab app. No password needed.</td></tr>
<tr><td style="padding:34px 20px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#251930" style="background-color:#251930;border:1px solid #43314f;border-radius:22px;">
<tr><td colspan="2" style="padding:22px 20px 0;${F};font-size:12px;font-weight:800;letter-spacing:3px;color:#ffdc88;">HOW TO WATCH</td></tr>
${step(1,'Open this email on your phone','Tap <strong style="color:#ffffff;">Watch my year</strong>.')}
${step(2,'Add the free app','Tap <strong style="color:#ffffff;">Get the app</strong> and the page shows you where to tap. No app store needed.')}
${step(3,'Open Glow Lab on your home screen','You’re signed in automatically and your year is right there.',true)}
</table></td></tr>
<tr><td style="padding:30px 20px 0;"><img src="${IMG}peek.jpg" width="560" alt="Three scenes from the story: hot air balloons, lavender fields and the northern lights" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td align="center" style="padding:28px 34px 0;${F};font-size:16px;line-height:1.6;color:#f3e6d2;">
<p style="margin:0 0 14px;"><strong style="color:#ffffff;">Only you can see your story.</strong> At the end there’s a card you can share if you want to. It never shows what you ordered or what you spent.</p>
<p style="margin:0 0 14px;"><strong style="color:#ffffff;">This email is your key.</strong> It opens your own account, so please don’t forward it.</p>
<p style="margin:0;">Tell us which Glow personality you got: <strong style="color:${GOLD};">#my-year-in-glow</strong></p></td></tr>
<tr><td align="center" style="padding:30px 24px 0;">${button('Watch my year')}</td></tr>
<tr><td align="center" style="padding:34px 34px 38px;${F};font-size:16px;line-height:1.6;color:#f3e6d2;"><p style="margin:0 0 10px;">Thank you for being part of our year. Stuck on a step? Just reply and we’ll help you.</p>
<p style="margin:0;${S};font-style:italic;font-size:22px;color:#fffaf0;">Heather &amp; Jonah</p></td></tr>
<tr><td align="center" style="border-top:1px solid #3a2a46;padding:24px 28px 40px;${F};font-size:12.5px;line-height:1.7;color:#a8988f;">${esc(footer.reason)}<br>Glow Lab Protocols &middot; ${esc(footer.address)}<br><a href="${esc(footer.unsubscribe)}" style="color:#cfbfab;text-decoration:underline;">Unsubscribe from these emails</a></td></tr>
</table></td></tr></table></body></html>`;
 const text=[(first?first+', your':'Your')+' Year in Glow is here.','','We made something for you. Follow one golden bee from sunrise to the northern lights, through the year you had with us. Your first order. Your favorites. Your Glow personality.','','Watch my year: '+link,'','How to watch (no password needed):','1. Open this email on your phone and tap the link above.','2. Tap Get the app to add the free Glow Lab app. The page shows you where to tap. No app store needed.','3. Open Glow Lab on your home screen. You are signed in automatically and your year is right there.','','Only you can see your story. At the end there is a card you can share if you want to. It never shows what you ordered or what you spent.','This email is your key. It opens your own account, so please do not forward it.','Tell us which Glow personality you got: #my-year-in-glow','','Thank you for being part of our year. Stuck on a step? Just reply and we will help you.','','Heather & Jonah','Glow Lab Protocols','',footer.reason,'Unsubscribe from these emails: '+footer.unsubscribe,footer.address].join('\n');
 return{subject,html,text};
}

// Everyone with at least one real paid Glow order who does not have the app, once per email address. Zader Health customers, test orders and people
// who only started a checkout are not in it. Old-website orders have no email in them: the record's key is the SHA-256 of
// the email, so an address counts only when its own key matches.
async function audience(s,extra=[]){
 const customers=new Map((await s.list('customers')).map(c=>[c.id,c])),people=new Map(),was={live:0,older:0,no_email:0,bad_email:0,unsubscribed:0,has_app:0};
 const add=(email,name,from)=>{const e=lower(email);if(!good(e)){was.bad_email++;return}const k=key(e);if(!people.has(k)){people.set(k,{id:k,email:e,name:name||''});was[from]++}else if(!people.get(k).name&&name)people.get(k).name=name};
 for(const o of await(s.listLite||s.list).call(s,'orders')){
  if(o.is_test!==false||!(o.brand==='glow'||(o.brand==null&&/^GLP-/.test(o.id)))||!['paid','shipped'].includes(o.status)||o.payment_method==='vip_gift'||!o.paid)continue;
  add(o.customer?.email||customers.get(o.customer_id)?.email,o.customer?.name,'live')}
 const given=new Map();for(const e of Array.isArray(extra)?extra.slice(0,3000):[]){const v=lower(typeof e==='string'?e:e?.email);if(good(v))given.set(key(v),{email:v,name:typeof e==='string'?'':String(e.name||'')})}
 for(const r of await s.list('recap_history')){
  if(!(r.orders||[]).length||people.has(r.id))continue;
  const c=customers.get(r.id),g=given.get(r.id),email=g?.email||(c&&key(c.email)===r.id?c.email:'');
  if(email)add(email,g?.name||c?.name,'older');else was.no_email++}
 const off=new Set((await s.list('email_prefs')).filter(p=>p.unsubscribed).map(p=>p.id)),app=await require('./app-link.cjs').hasApp(s),list=[];
 for(const p of people.values())if(off.has(p.id.slice(0,40)))was.unsubscribed++;else if(app.has(p.id))was.has_app++;else list.push(p);
 return{list,counts:{...was,total:list.length}};
}
const first=n=>{const v=require('./store-email.cjs').greetName?.(n);return v&&v!=='there'?v:''};
// Returns {result, jobs}: jobs are the outbox ids to send right after this request.
async function route(s,body){
 const emails=require('./store-email.cjs'),growth=require('./growth.cjs'),mode=body.mode,expires=clock()+4*86400;
 const make=async(id,to,name,kind,test)=>{const link=await require('./app-link.cjs').create(s,{email:to,name,reason:kind}),c=content({first:first(name),footer:growth.footer(to),link});return emails.enqueue(s,{id,kind,to,related_id:test?'test':key(to),subject:(test?'[TEST] ':'')+c.subject,content:c,expires,brand:'glow'})};
 const mine=async()=>(await s.list('email_outbox')).filter(j=>j.kind===KIND),waiting=l=>l.filter(j=>['pending','retry'].includes(j.status)).map(j=>j.id);
 if(mode==='preview'){const a=await audience(s,body.extra);return{result:{ok:true,mode,...a.counts,ready:growth.ready()||'yes'},jobs:[]}}
 if(mode==='status'){const l=await mine(),by={};for(const j of l)by[j.status]=(by[j.status]||0)+1;return{result:{ok:true,mode,total:l.length,by_status:by},jobs:[]}}
 const no=growth.ready();if(no)bad(no==='needs_postal_address'?'Add the business mailing address in Settings first (STORE_POSTAL_ADDRESS). The law requires it in this kind of email.':'Connect automatic email in Settings first.',503);
 if(mode==='test'){const to=lower(body.test_to);if(!good(to))bad('Enter a test email address.');const id='year-in-glow-test-'+crypto.randomBytes(6).toString('hex');await make(id,to,body.test_name||'',KIND+'_test',true);return{result:{ok:true,mode,queued:1},jobs:[id]}}
 // One pass: up to PER_PASS people who have not been written to yet, plus anyone whose email had to be tried again. Run it
 // until left is 0. Only one pass is ever waiting, so order and shipping emails never queue behind this one.
 if(mode==='send'){const a=await audience(s,body.extra);if(body.confirm!=='SEND '+a.list.length)bad('Type SEND '+a.list.length+' to confirm.');
  const jobs=waiting(await mine());let queued=0,already=0,left=0;
  for(const p of a.list){const id='year-in-glow-2026-'+p.id;if(await s.get('email_outbox',id)){already++;continue}if(jobs.length>=PER_PASS){left++;continue}await make(id,p.email,p.name,KIND,false);jobs.push(id);queued++}
  return{result:{ok:true,mode,total:a.list.length,already,queued,left},jobs:jobs.slice(0,PER_PASS),audit:queued}}
 bad('Choose preview, test, send or status.');
}
module.exports={content,audience,route,KIND};
