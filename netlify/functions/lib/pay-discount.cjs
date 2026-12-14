'use strict';
// Pay-by-Zelle discount (Jonah, 29 Nov 2026: "5% off for Zelle payments"). settings.zelle_discount_pct, 0 = off.
// It comes off the products after promo codes, member % and Glow Points. Never off shipping. Not on subscriptions.
// It is part of `discount`, so total = subtotal - discount + shipping still holds everywhere (reports, GoAffPro, refunds).
// Bitcoin gets the same % (Jonah, 8 Dec 2026: "5% off like Zelle").
const pctFor=(settings,method)=>{if(method!=='zelle'&&method!=='bitcoin')return 0;const p=Number(settings&&settings.zelle_discount_pct);return Number.isInteger(p)&&p>0&&p<=20?p:0};
const off=(pct,basis)=>pct>0&&basis>0?Math.round(basis*pct/100):0;
// What an order costs when paid with `method` (the payment screen shows each option its own amount).
function amountFor(o,method,settings){const old=o.payment_discount||0,basis=o.subtotal-((o.discount||0)-old);return o.total+old-off(pctFor(settings,method),basis)}
// Re-price an unpaid order when the customer pays another way than they picked at checkout.
function reprice(o,method,settings){const old=o.payment_discount||0,oldNet=o.subtotal-o.discount,basis=o.subtotal-(o.discount-old),p=pctFor(settings,method),now=off(p,basis);if(now===old)return false;
 o.discount+=now-old;o.total-=now-old;o.payment_discount=now;o.payment_discount_pct=now?p:0;const newNet=o.subtotal-o.discount;
 if(o.points_to_earn){const m=o.points_multiplier||(Math.floor(oldNet/100)?o.points_to_earn/Math.floor(oldNet/100):1);o.points_to_earn=Math.floor(Math.floor(newNet/100)*m)}
 if(o.commission){const bps=o.commission_bps??(oldNet?Math.round(o.commission*10000/oldNet):0);o.commission=Math.floor(newNet*bps/10000)}
 return true}
// Zelle + card (Jonah, 14 Dec 2026: "a partial payment method, so one that can take zelle then like the apple pay").
// The customer says how much they'll send by Zelle; the rest is paid by card / Apple Pay / Google Pay on Stripe first.
// The Zelle % comes off the Zelle part only ("5% off the Zelle part only"), never off shipping: products first.
//   t0 = the order total with no Zelle discount, basis = the products after other discounts, want = dollars they'll Zelle.
//   share = the part of t0 the Zelle covers; discount = pct of min(share, basis); zelle = share - discount; card = t0 - share.
//   So zelle + card = t0 - discount = the order total. Both parts are at least $1. null = the order is too small to split.
const SPLIT_MIN=100;
function split(t0,basis,pct,want){t0=Math.round(Number(t0)||0);basis=Math.max(0,Math.round(Number(basis)||0));if(t0<SPLIT_MIN*2)return null;
 const d=g=>off(pct,Math.min(g,basis)),maxShare=t0-SPLIT_MIN;let z=Number.isSafeInteger(Number(want))&&Number(want)>0?Number(want):Math.round(t0/200)*100;
 const maxZelle=maxShare-d(maxShare);z=Math.max(SPLIT_MIN,Math.min(z,maxZelle));
 let g=pct>0?Math.round(z*100/(100-pct)):z,best=null;for(let k=-3;k<=3&&g>0;k++){const c=g+k;if(c>=SPLIT_MIN&&c<=maxShare&&c-d(c)===z){best=c;break}}
 if(best===null){best=Math.min(maxShare,Math.max(SPLIT_MIN,z+d(Math.min(z,basis))))}
 const discount=d(best);return{zelle_cents:best-discount,card_cents:t0-best,discount,share_cents:best}}
module.exports={pctFor,off,amountFor,reprice,split};
