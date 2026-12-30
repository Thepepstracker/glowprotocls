'use strict';
// A UPS label prints 35 characters per address line and drops the rest without a word. Tinus Coetzer (28 Dec 2026) typed
// "9944 Walnut Street, Building 2 Apartment 1020" on one line; his label said "...BUILDING 2 APAR" and UPS missed him twice.
// So a long line moves its building / apartment part to the next line, and nothing the customer typed is ever cut.
const MAX=35;
const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
const UNIT=/(?:,\s*|\s+)(?=(?:(?:apartment|apt|unit|suite|ste|building|bldg|lot|floor|room|rm|trailer|trlr|space)\b\.?\s*#?\s*(?:\d[\w-]*|[a-z]\d*)\b|#\s*\w))/gi;
const SHORT=[[/\bapartment\b/gi,'Apt'],[/\bbuilding\b/gi,'Bldg'],[/\bsuite\b/gi,'Ste'],[/\btrailer\b/gi,'Trlr']];
const tidy=v=>v.replace(/^[\s,]+|[\s,]+$/g,'');
function wrap(v){const out=[];let rest=tidy(v);while(rest.length>MAX){let i=rest.lastIndexOf(' ',MAX);if(i<1)i=MAX;out.push(tidy(rest.slice(0,i)));rest=tidy(rest.slice(i))}if(rest)out.push(rest);return out}
function lines(address,address2){
 const a=clean(address),b=clean(address2);if(a.length<=MAX&&b.length<=MAX)return b?[a,b]:[a];
 let head=a,tail=b;
 if(a.length>MAX){const cut=[...a.matchAll(UNIT)].find(m=>m.index>0&&tidy(a.slice(0,m.index)).length<=MAX);
  if(cut){head=tidy(a.slice(0,cut.index));tail=[tidy(a.slice(cut.index)),b].filter(Boolean).join(', ')}
  else{const w=wrap(a);head=w[0];tail=[...w.slice(1),b].filter(Boolean).join(' ')}}
 if(tail.length>MAX)for(const [re,to] of SHORT)tail=tail.replace(re,to);
 return[head,...wrap(tail)]}
module.exports={lines,MAX};
