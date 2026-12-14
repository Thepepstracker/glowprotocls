'use strict';
// Glow Gift Cards (Jonah, 14 Dec 2026: "make gift certificates" · sold on the site).
//  - Products whose SKU is gift-card-<dollars> (gift-card-25, -50, -100, -250). Checkout on their own, no shipping,
//    no promo codes, no Glow Points spent or earned, no Zelle %, no affiliate commission (it pays out when the card is spent).
//  - When the order is paid (markPaid), each card gets its own code GLOW-XXXX-XXXX, emailed to the person it is for
//    (or the buyer), and the buyer gets a copy. A gift-card-only order is then done: status shipped, "Sent by email".
//  - The person signs in and types the code under My account → Redeem a gift card. It becomes store credit
//    (store_credit points, 5¢ each), which has no 35% cap and is used first at checkout.
//  - A code only works while its order is still paid (a canceled, refunded or un-paid order stops it), and only once.
// Stored in gift_cards/<code>.
const crypto=require('crypto');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{const e=new Error(m);e.status=status;throw e};
const SKU=/^gift-card-(\d{1,4})$/i;
const isGift=p=>!!p&&SKU.test(String(p.sku||''));
const CODE=/^GLOW-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const part=()=>Array.from({length:4},()=>ABC[crypto.randomInt(ABC.length)]).join('');
const newCode=()=>'GLOW-'+part()+'-'+part();
const norm=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^GLOW/,'');
const tidy=v=>{const n=norm(v);return n.length===8?'GLOW-'+n.slice(0,4)+'-'+n.slice(4):String(v||'').trim().toUpperCase()};
const looksLike=v=>CODE.test(tidy(v));
const clean=(v,n)=>String(v??'').replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const emailOf=v=>{const e=String(v||'').trim().toLowerCase();return /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/.test(e)?e:''};
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const first=n=>clean(n,60).split(' ')[0]||'';
const NOT_ALONE='Gift cards check out by themselves. Please place the gift card as its own order, then shop for the rest.';
const COUPON_NOTE='That is a gift card code. Sign in, go to My account, and add it under "Redeem a gift card". It then works as store credit here.';

// Checkout: who the card is for. Blank email = it goes to the buyer.
function recipient(v,buyer){const to=v&&typeof v==='object'?v:{};const email=emailOf(to.email);if(String(to.email||'').trim()&&!email)fail('Check the email address for the person the gift card is for.');
 return{email:email||'',name:clean(to.name,80),message:clean(to.message,300),buyer_name:clean(buyer?.name,80)}}
const giftLines=o=>(o.items||[]).filter(i=>i.gift_card);
const giftOnly=o=>giftLines(o).length>0&&giftLines(o).length===(o.items||[]).length;

function cardEmail(g,o,emails){const to=g.to_email||g.buyer_email,forBuyer=!g.to_email||g.to_email===g.buyer_email,from=g.from_name||'Someone';
 const shop=emails.configuration().origin+'/store-next/',acct=emails.configuration().origin+'/store-next/account';
 return{to,subject:(forBuyer?'Your Glow Lab gift card · ':from+' sent you a Glow Lab gift card · ')+money(g.amount_cents),
  content:emails.template(forBuyer?'Your Glow Lab gift card is here.':first(from)+' sent you a Glow Lab gift card!',[
   ...(g.to_name?['Hi '+first(g.to_name)+',']:[]),
   ...(forBuyer?[]:[from+' sent you a gift card to spend on anything at Glow Lab.']),
   ...(g.message?['“'+g.message+'”'+(forBuyer?'':' — '+first(from))]:[]),
   'Amount: '+money(g.amount_cents),
   'Gift card code: '+g.code,
   'How to use it: sign in to your Glow Lab account (or make a free one with this email), open My account, and type the code under "Redeem a gift card". It turns into store credit that you can spend on any order.',
   'The code works once. Keep this email until you add it to your account.'],acct,'Redeem my gift card',shop,'Visit the store',{eyebrow:'Glow Lab gift card'})}}
function buyerCopy(o,cards,emails){const lines=cards.map(g=>money(g.amount_cents)+' to '+(g.to_email&&g.to_email!==g.buyer_email?g.to_email:'you'));
 return{to:o.customer.email,subject:'Your Glow Lab gift card order '+o.id+' · sent',
  content:emails.template('Payment received · your gift card is sent.',['Hi '+(first(o.customer?.name)||'there')+',','Thank you! We received your payment of '+money(o.total)+' for order '+o.id+'.',...lines.map(l=>'Sent by email: '+l),cards.some(g=>g.to_email&&g.to_email!==g.buyer_email)?'We emailed the gift card code straight to the person it is for. Ask them to check their spam folder if they don’t see it.':'Your gift card code is in a separate email.','There is nothing to ship for a gift card.'],emails.viewLink(o),'View your order',null,null,{eyebrow:'Order '+o.id})}}

// Called from markPaid inside the same transaction. Safe to call again: codes are made once per order line.
async function issue(s,o){const lines=giftLines(o);if(!lines.length||o.gift_cards_issued)return[];const emails=require('./store-email.cjs');
 const to=o.gift_card_to||{},cards=[];let n=0;
 for(const line of lines)for(let q=0;q<(line.quantity||1);q++){n++;let code=newCode();while(await s.get('gift_cards',code))code=newCode();
  const g={code,amount_cents:line.price,order_id:o.id,product_id:line.id,buyer_email:String(o.customer?.email||'').toLowerCase(),from_name:to.buyer_name||clean(o.customer?.name,80),to_email:to.email||'',to_name:to.name||'',message:to.message||'',created:now(),is_test:o.is_test!==false};
  await s.put('gift_cards',code,g);cards.push(g)}
 o.gift_cards_issued=now();o.gift_cards=cards.map(g=>({amount_cents:g.amount_cents,to:g.to_email||g.buyer_email,last4:g.code.slice(-4)}));
 if(giftOnly(o)){const t=now();o.digital=true;o.status='shipped';o.tracking='';o.shipment={carrier:'email',carrier_name:'Sent by email',service:'Email',tracking:'',label_url:null,label_created_at:0};o.delivery={...(o.delivery||{}),delivered:true,delivered_at:t,state:'delivered',source:'email'}}
 if(o.is_test===false){for(const g of cards){const m=cardEmail(g,o,emails);await emails.enqueue(s,{id:'gift-card-'+g.code,kind:'gift_card',brand:o.brand,to:m.to,related_id:o.id,subject:m.subject,content:m.content,expires:now()+7*86400})}}
 return cards}
// The order email when a gift-card-only order is paid (store-email queueUpdate asks for it).
function paidEmail(o){const emails=require('./store-email.cjs');const cards=(o.gift_cards||[]).map(g=>({amount_cents:g.amount_cents,to_email:g.to,buyer_email:String(o.customer?.email||'').toLowerCase()}));return buyerCopy(o,cards,emails)}

// My account → Redeem a gift card.
async function redeem(s,a,raw,accounts){const code=tidy(raw);if(!CODE.test(code))fail('That doesn’t look like a gift card code. It looks like GLOW-AB12-CD34.');
 const g=await s.get('gift_cards',code);if(!g)fail('We couldn’t find that gift card code. Check the letters and try again.',404);
 if(g.redeemed_by){fail(g.redeemed_by===a.id?'You already added this gift card. It’s in your store credit.':'This gift card code was already used.',409)}
 if(g.void)fail('This gift card is no longer active. Reply to your gift card email and we will help.',409);
 const o=await s.get('orders',g.order_id);if(!o||!['paid','shipped'].includes(o.status)||o.refund_due_cents||o.refunded_cents>0)fail('This gift card isn’t active yet. Reply to your gift card email and we will help.',409);
 const points=Math.round(g.amount_cents/5);
 const ok=await accounts.event(s,a.id,'gift:'+code,'store_credit',points,0,null,'Gift card '+code.slice(0,4)+'-…'+code.slice(-4)+' · '+money(g.amount_cents));if(!ok)fail('This gift card was already added.',409);
 g.redeemed_by=a.id;g.redeemed_email=a.email;g.redeemed_at=now();await s.put('gift_cards',code,g);
 return{amount_cents:g.amount_cents,points,credit_left:await accounts.creditLeft(s,a.id)}}

async function route(path,body,h,method,{transaction,accounts}){
 if(path==='/account/gift-card/redeem'&&method==='POST'){const pre=await transaction(s=>accounts.session(s,h,true));await accounts.rate('gift-redeem',pre.id,12,3600);
  const out=await transaction(async s=>{const a=await accounts.session(s,h,true);return redeem(s,a,body?.code,accounts)});
  return{status:200,headers:{'Cache-Control':'no-store'},body:{ok:true,...out,message:money(out.amount_cents)+' gift card added. It’s now store credit, used first on your next order.'}}}
 return null}
// Management: every card, newest first.
async function adminList(s){return(await s.list('gift_cards')).sort((a,b)=>(b.created||0)-(a.created||0)).map(g=>({code:g.code,amount_cents:g.amount_cents,order_id:g.order_id,buyer_email:g.buyer_email,to_email:g.to_email,created:g.created,redeemed_email:g.redeemed_email||null,redeemed_at:g.redeemed_at||null,void:!!g.void,is_test:!!g.is_test}))}

module.exports={SKU,isGift,CODE,looksLike,tidy,recipient,giftLines,giftOnly,issue,paidEmail,redeem,route,adminList,NOT_ALONE,COUPON_NOTE};
