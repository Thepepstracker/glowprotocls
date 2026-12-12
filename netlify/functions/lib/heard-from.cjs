'use strict';
// Where they heard about us (Jonah, 12 Dec 2026: "a questionnaire (one question while signing up for your account) about
// where you heard us from" + "yes do it" to a breakdown in Management). The sign-up form has asked since 14 Nov 2026
// (customer-accounts.cjs signupProfile); accounts made at checkout are asked on the choose-your-password page.
// This adds up the answers: accounts per answer (all time, last 7 and 30 days), how many of them bought, their orders and
// what they spent. Orders are matched to the account by email. Glow store only; test, comped and unpaid orders don't count.
const SOURCES=[['live','A Glow live show'],['tiktok','TikTok'],['facebook','Facebook'],['instagram','Instagram'],['skool','The Skool community'],['google','Google search'],['friend','A friend or family member'],['other','Somewhere else']];
const DAY=86400;
const paid=o=>o&&o.is_test===false&&!o.comped&&!o.legacy_import&&(o.brand||'glow')==='glow'&&Number.isFinite(o.paid)&&o.paid>0&&['paid','shipped'].includes(o.status);
const mail=v=>String(v||'').trim().toLowerCase();
function summarize(customers,orders,t=Math.floor(Date.now()/1000)){
 const spend=new Map();for(const o of orders){if(!paid(o))continue;const e=mail(o.customer?.email);if(!e)continue;const x=spend.get(e)||{orders:0,cents:0};x.orders++;x.cents+=Math.max(0,Math.round(Number(o.total)||0));spend.set(e,x)}
 const row=(key,label)=>({key,label,accounts:0,week:0,month:0,buyers:0,orders:0,spent_cents:0});
 const rows=new Map(SOURCES.map(([k,l])=>[k,row(k,l)])),none=row('none','Not asked (made before 14 Nov, or at checkout)'),others=new Map();
 let first=0;
 for(const c of customers){const k=c.heard_from&&rows.has(c.heard_from)?c.heard_from:'none',r=k==='none'?none:rows.get(k),at=Number(c.created)||0;
  r.accounts++;if(at>=t-7*DAY)r.week++;if(at>=t-30*DAY)r.month++;
  const s=spend.get(mail(c.email));if(s){r.buyers++;r.orders+=s.orders;r.spent_cents+=s.cents}
  if(k!=='none'&&at&&(!first||at<first))first=at;
  if(k==='other'){const w=String(c.heard_other||'').trim().replace(/\s+/g,' ').slice(0,80);if(w){const n=w.toLowerCase();const o=others.get(n)||{text:w,count:0};o.count++;others.set(n,o)}}}
 const answered=[...rows.values()],total=answered.reduce((n,r)=>n+r.accounts,0);
 for(const r of [...answered,none]){r.share=total&&r!==none?Math.round(r.accounts/total*1000)/10:null;r.avg_cents=r.buyers?Math.round(r.spent_cents/r.buyers):0}
 answered.sort((a,b)=>b.accounts-a.accounts||b.spent_cents-a.spent_cents);
 return{answered_total:total,asked_since:first||null,rows:answered,none,other_answers:[...others.values()].sort((a,b)=>b.count-a.count).slice(0,15),generated_at:t};
}
async function summary(s,brand='glow'){
 if(brand!=='glow')return{answered_total:0,rows:[],none:null,other_answers:[],note:'The question is on the Glow sign-up only.'};
 const customers=await s.list('customers'),orders=await (s.listLite?s.listLite('orders'):s.list('orders'));
 return summarize(customers.map(c=>({email:c.email,created:c.created,heard_from:c.signup?.heard_from||'',heard_other:c.signup?.heard_other||''})),orders);
}
module.exports={SOURCES,summarize,summary};
