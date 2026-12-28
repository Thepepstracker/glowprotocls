'use strict';
// Signature + insurance on one box (Jonah, 28 Dec 2026, for a $2,857 first order: "the signature required and the insurance").
// Staff turn it on for an order on its Packing Check card. While it is on:
//  - no automatic buyer touches the order (the 1-4 PM run or the every-minute worker), so it can never get a plain label;
//  - "Buy label" asks Shippo for a signature and insurance, shows the full price, and the owner approves it;
//  - if Shippo's answer does not confirm both, nothing is bought.
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const MAX_INSURE=1000000; // Shippo's own insurance stops at $10,000
const money=c=>'$'+(c/100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
const on=o=>!!(o&&o.protect&&o.protect.signature===true);
// What the products cost her: the order total without shipping and tax.
const value=o=>Math.max(0,(Number(o.total)||0)-(Number(o.shipping)||0)-(Number(o.tax)||0));
function num(v,min,max,name){const n=Number(v);if(v===''||v==null||!Number.isFinite(n)||n<min||n>max)fail(name+' must be from '+min+' to '+max+'.');return Math.round(n*10)/10}
function make(o,body,{actor,at}){
 const p=body.parcel||{},parcel={length:num(p.length,1,48,'Box length'),width:num(p.width,1,48,'Box width'),height:num(p.height,1,48,'Box height'),weight_lb:num(p.weight_lb,0.1,70,'Box weight')};
 const out={signature:true,parcel,by:actor,at};
 if(body.insure===true){const cents=value(o);if(cents<100)fail('This order has no value to insure.');if(cents>MAX_INSURE)fail('Shippo insures up to $10,000. This order is '+money(cents)+'.');
  const content=String(body.content||'').replace(/\s+/g,' ').trim().slice(0,100);if(content.length<4)fail('Say what is in the box, for the insurance. It has to be true or a claim can be refused.');
  out.insure_cents=cents;out.content=content}
 return out}
// The part of Shippo's shipment request that asks for both.
const extra=o=>!on(o)?{}:{extra:{signature_confirmation:'STANDARD',...(o.protect.insure_cents?{insurance:{amount:(o.protect.insure_cents/100).toFixed(2),currency:'USD',content:o.protect.content}}:{})}};
// Shippo's answer has to say yes to both. '' when it does, else the reason nothing is bought.
function problem(o,shipment,rate){if(!on(o))return '';const x=shipment?.extra||{},want=o.protect.insure_cents||0;
 if(String(x.signature_confirmation||'').toUpperCase()!=='STANDARD')return 'Shippo did not confirm the signature.';
 if(want&&Math.round(Number(x.insurance?.amount)*100)!==want)return 'Shippo did not confirm insurance for '+money(want)+'.';
 if(want&&!(feeCents(rate)>0))return 'Shippo did not add the insurance to this service.';
 return ''}
// Already inside the label price (Shippo: "Do not add this field").
const feeCents=rate=>Math.round((Number(rate?.included_insurance_price)||0)*100);
const summary=(o,rate)=>({signature:true,insured_cents:o.protect.insure_cents||0,insurance_fee_cents:o.protect.insure_cents?feeCents(rate):0,content:o.protect.content||''});
module.exports={on,value,make,extra,problem,feeCents,summary,money};
