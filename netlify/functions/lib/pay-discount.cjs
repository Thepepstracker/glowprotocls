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
module.exports={pctFor,off,amountFor,reprice};
