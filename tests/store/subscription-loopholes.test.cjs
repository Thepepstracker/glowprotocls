'use strict';
// Subscribe & save, 24 Dec 2026: the ways around the rules that were still open, each one closed here.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const S=require('../../netlify/functions/lib/subscriptions.cjs');
const T=1797000000,D=86400;
const BAC={id:4,name:'BAC Water · 3 mL',price:300,regular_price:300,black_friday:'fixed'},VIAL={id:26,name:'Vial',price:4500,regular_price:6499,black_friday:'pct'},P=[BAC,VIAL];
const settings={shipping_cents:1500,free_shipping_cents:25000,black_friday:{on:true}};
const price=(items,n=1,box_min=true)=>S.priceFor(items,P,null,n,{settings,box_min});
const door={address:'17886 Palm Road',address2:'',zip:'92503'},me={id:'a1',email:'a@example.test',door:S.doorOf(door)};
const sub=o=>({id:'SUB-A',customer_id:'a1',customer:{email:'a@example.test',phone:'(951) 555-0100',...door},status:'canceled',canceled_by:'customer',canceled_at:T-D,source_order:'O1',orders:['O1'],...o});
const box=(id,cents)=>({id,status:'shipped',paid:1,subtotal:cents,subscription_discount:0});

test('cheap items do not buy free shipping or bigger perks',()=>{
 for(const [n,cents] of [[3,900],[5,1500],[12,3600]]){const r=price([{id:4,quantity:n}]);assert.equal(r.price_cents,cents);assert.equal(r.shipping_cents,1500,n+' waters');assert.equal(r.points_multiplier,2);assert.equal(r.tier.early_access,false);assert.equal(r.box_short_cents,7500-cents)}
});
test('a real box keeps its perks, right at the minimum and above it',()=>{
 const r=price([{id:26,quantity:2}],2);assert.equal(r.price_cents,9000);assert.equal(r.box_short_cents,0);
 const five=price([{id:26,quantity:2},{id:4,quantity:3}],2);assert.equal(five.tier.id,'T4');assert.equal(five.shipping_cents,0);assert.equal(five.points_multiplier,3);
 const edge=S.priceFor([{id:9,quantity:3}],[{id:9,name:'x',price:2500,regular_price:2500,black_friday:'fixed'}],null,1,{settings,box_min:true});assert.equal(edge.price_cents,7500);assert.equal(edge.shipping_cents,0);
});
test('subscriptions from before the rule keep their perks',()=>{const r=price([{id:4,quantity:3}],2,false);assert.equal(r.shipping_cents,0);assert.equal(r.tier.id,'T3')});
test('a tiny 2nd box does not end the 90-day wait; a real one does',()=>{
 const x=sub({orders:['O1','O2']});
 assert.equal(S.startBlock([x],[box('O1',20000),box('O2',900)],me,T).kind,'cooldown');
 assert.equal(S.startBlock([x],[box('O1',20000),box('O2',10000)],me,T),null);
});
test('canceling by email (the team cancels it) waits the same 90 days; a refunded first box does not',()=>{
 assert.equal(S.startBlock([sub({canceled_by:'staff'})],[box('O1',9000)],me,T).kind,'cooldown');
 assert.equal(S.startBlock([sub({canceled_by:'staff'})],[{...box('O1',9000),status:'canceled'}],me,T),null);
});
test('one door however it is typed; the next apartment is a different door',()=>{
 const other=d=>({id:'a2',email:'b@example.test',door:S.doorOf(d)}),o=[box('O1',9000)];
 assert.equal(S.startBlock([sub()],o,other({address:'17886 palm rd.',zip:'92503-7512'}),T).kind,'cooldown');
 const apt=sub({customer:{email:'a@example.test',address:'12 North Peach Street Apt 4',zip:'30107'}});
 assert.equal(S.startBlock([apt],o,other({address:'12 N Peach St',address2:'#4',zip:'30107'}),T).kind,'cooldown');
 assert.equal(S.startBlock([apt],o,other({address:'12 N Peach St',address2:'#5',zip:'30107'}),T),null);
});
test('the first box can be cheaper; the price of the next ones is known up front',()=>{
 assert.equal(price([{id:26,quantity:2}],1).price_cents,7798);assert.equal(price([{id:26,quantity:2}],2).price_cents,9000);
});
test('the checkbox, bag and terms say what later packages cost',()=>{
 const root=path.join(__dirname,'../..'),app=fs.readFileSync(path.join(root,'store-next/app.js'),'utf8'),terms=fs.readFileSync(path.join(root,'terms.html'),'utf8');
 assert.match(app,/today, then \$\{subMoney\(subNext\(q\)\)\}/);assert.doesNotMatch(app,/today, then \$\{subMoney\(q\.total_cents\)\}/);
 assert.match(terms,/\$75 or more of products/);assert.match(terms,/2nd full package/);assert.match(terms,/Glow Points can be used on your first package only/);
});
