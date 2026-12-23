'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {summarize} = require('../../netlify/functions/lib/year-in-glow.cjs');

const seconds = iso => Date.parse(iso) / 1000;
const after = seconds('2027-01-02T05:00:00Z');
const recap = (orders, now = after) => summarize(orders, 'mine', 2026, now);
const line = (id, quantity = 1) => ({id, quantity, name: 'Product ' + id, price: 2750});
const order = (id, changes = {}) => ({
  id: 'GLP-' + id, customer_id: 'mine', brand: 'glow', status: 'shipped', is_test: false,
  created: seconds('2026-04-05T13:00:00Z'), total: 2750, shipping: 0, items: [line(1)],
  ...changes, paid: changes.paid ?? changes.created ?? seconds('2026-04-05T13:00:00Z')
});

test('empty year has no invented data, including for a missing session', () => {
  const empty = recap([]);
  assert.equal(empty.first, null);
  assert.equal(empty.last, null);
  assert.equal(empty.asOf, '2026-12-31');
  assert.equal(empty.orders + empty.items + empty.streak + empty.paid, 0);
  assert.deepEqual(empty.top, []);
  assert.deepEqual(empty.months, Array(12).fill(0));
  assert.deepEqual(empty.weekdays, Array(7).fill(0));
  assert.deepEqual(empty.hours, Array(24).fill(0));
  assert.deepEqual(recap(null), empty);
  for (const id of [null, undefined, '', ' ']) {
    assert.deepEqual(summarize([order(1, {customer_id: id})], id, 2026, after), empty);
  }
});

test('isolates customers, verified linked guest orders and Glow brand without copying private order fields', () => {
  const guest = order('A', {customer_id: null, customer: {email: 'private@example.com'}});
  const linked = order('B', {brand: undefined, customer: guest.customer, points_claimed_at: after,
    receipt: 'private', shipment: {tracking: 'private'}, staff_notes: ['private'], coupon: 'private'});
  const orders = [guest, linked, order(3, {customer_id: 'another', customer: guest.customer}),
    order(4, {brand: 'zader'}), order(5, {id: 'ZDR-5', brand: undefined}),
    order(6, {brand: 'peppuppy'}), order(7, {id: 'OTHER-7', brand: undefined})];
  assert.deepEqual(recap(orders), recap([order('B')]));
  const json = JSON.stringify(recap(orders));
  assert.doesNotMatch(json, /mine|private|GLP-|customer|another|tracking|coupon|receipt|staff_notes/);
});

test('excludes tests, incomplete payments, outstanding adjustments, canceled and duplicate orders', () => {
  const first = order(1);
  const rejected = [{is_test: true}, {is_test: undefined}, {status: 'canceled'}, {status: 'refunded'},
    {status: 'payment_submitted'}, {paid: 0}, {balance_due_cents: 50}, {refund_due_cents: 50},
    {refunded_cents: 2750}, {refunds: [{full: true, amount: 2750}]}];
  const all = [first, {...first}, ...rejected.map((o, i) => order(i + 2, o))];
  assert.deepEqual(recap(all), recap([first]));
});

test('uses Eastern dates, weekdays, daylight time and the current second for the cutoff', () => {
  const times = ['2026-01-01T04:59:59Z', '2026-01-01T05:00:00Z', '2026-06-07T04:30:00Z',
    '2026-06-08T03:59:59Z', '2027-01-01T04:59:59Z', '2027-01-01T05:00:00Z'];
  const orders = times.map((iso, i) => order(i, {created: seconds(iso)})).reverse();
  const r = recap(orders);
  assert.equal(r.orders, 4);
  assert.equal(r.first, '2026-01-01');
  assert.equal(r.last, '2026-12-31');
  assert.equal(r.hours[0], 2);
  assert.equal(r.hours[23], 2);
  assert.equal(r.weekdays[0], 2);
  assert.equal(r.weekdays[4], 2);
  const ytd = recap(orders, seconds(times[2]));
  assert.equal(ytd.orders, 2);
  assert.equal(ytd.asOf, '2026-06-07');
  assert.equal(ytd.last, ytd.asOf);
  assert.equal(recap([order(8, {paid: after})], seconds(times[2])).orders, 0);
});

test('counts streaks, repeat products and repeat orders, ranking frequency above quantity', () => {
  const orders = [[line(1, 10), line(2), line(2), line(3), line(4), line(5), line(6)],
    [line(2), line(3), line(4, 2)], [line(3)], [line(7)]]
    .map((items, i) => order(i, {created: seconds('2026-0' + [1, 2, 3, 6][i] + '-12T10:00:00Z'), items}));
  const r = recap(orders.reverse());
  assert.deepEqual(r.months, [1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
  assert.equal(r.streak, 3);
  assert.equal(r.activeMonths, 4);
  assert.equal(r.repeatProducts, 3);
  assert.equal(r.repeatOrders, 2);
  assert.equal(r.unique, 7);
  assert.equal(r.items, 22);
  assert.deepEqual(r.top.map(p => [p.name, p.orders, p.quantity]), [
    ['Product 3', 3, 3], ['Product 2', 2, 3], ['Product 4', 2, 3], ['Product 1', 1, 10], ['Product 5', 1, 1]
  ]);
});

test('partial refunds are netted once and redemptions are separate from price discounts', () => {
  const r = recap([
    order(1, {status: 'paid', total: 3050, shipping: 1500, discount: 1200, coupon_discount: 700,
      rewards_discount: 500, points_redeemed: 100, points_earned: 12,
      verified_payment_cents: 2750, refunded_cents: 300, refunds: [{amount: 300}]}),
    order(2, {total: 2750, refunds: [{amount: 200}, {amount: 50}], points_earned: 20, subscription_id: 'x'}),
    order(3, {digital: true, gift_only: true, total: 1000, items: [{...line(2), gift_card: true}]})
  ]);
  assert.equal(r.paid, 6250);
  assert.equal(r.largest, 2750);
  assert.equal(r.refunds, 550);
  assert.equal(r.partialRefunds, 2);
  assert.equal(r.discounts, 700);
  assert.equal(r.pointsEarned, 32);
  assert.equal(r.pointsUsed, 100);
  assert.equal(r.shipping, 1500);
  assert.equal(r.freeShipping, 1);
  assert.equal(r.subscriptions, 1);
});

test('free gifts stay out of favorites, fully redeemed purchases count, and bundles count once', () => {
  const gift = {...line(2), amount: 0, price: 0, gift: 'vip'};
  const r = recap([order(1, {total: 0, payment_method: 'vip_gift', items: [gift]}),
    order(2, {items: [{...line(1), units: 5}, gift]}),
    order(3, {total: 0, discount: 2750, rewards_discount: 2750, points_redeemed: 550})]);
  assert.equal(r.orders, 2);
  assert.equal(r.discounts, 0);
  assert.equal(r.paid, 2750);
  assert.deepEqual(r.top, [{name: 'Product 1', quantity: 2, orders: 2}]);
});

test('malformed rows and quantities cannot produce invalid totals or leak extra data', () => {
  const invalid = [null, {}, order('x', {id: null}), order(2, {total: -1}),
    order(3, {total: NaN}), order(4, {created: Infinity}), order(5, {created: 'bad'})];
  assert.deepEqual(recap(invalid), recap([]));
  const r = recap([order(1, {items: [null, {name: {}}, line(1, -2), line(2, 0.5), line(3, NaN),
    {...line(4), name: '  '}, line(5)], discount: -55, points_earned: 'bad', refunds: {amount: 500}})]);
  assert.deepEqual(r.top, [{name: 'Product 5', orders: 1, quantity: 1}]);
  assert.equal(r.discounts + r.pointsEarned + r.refunds, 0);
  assert.throws(() => summarize([], 'mine', 2026, NaN), RangeError);
});

const {readRecap}=require('../../netlify/functions/lib/year-in-glow.cjs');
const Art=require('../../store-next/glow-art.js');
const hdrs={'x-store-request':'1','x-glow-account':'mine'};
function service(customer,brand='glow'){
  const requests=[];
  const store={get:async()=>null,recapOrders:async id=>{requests.push(id);return [order(1),order(2,{customer_id:'other'})]}};
  return {requests,transaction:fn=>fn(store),brands:{fromHeaders:()=>({id:brand})},
    accounts:{session:async(db,h,required)=>{assert.equal(required,true);assert.equal(db,store);return customer}}};
}
test('recap checks the signed-in identity, store and same-origin header before retrieving any orders',async()=>{
  const a={id:'mine',verified:true};
  for(const [user,brand,headers,status] of [[null,'glow',hdrs,401],[{...a,verified:false},'glow',hdrs,401],[a,'zader',hdrs,404],[a,'glow',{},403],[a,'glow',{...hdrs,'x-glow-account':'other'},409]]){
    const deps=service(user,brand);
    await assert.rejects(readRecap(headers,deps),{status});assert.deepEqual(deps.requests,[]);
  }
  const deps=service(a);
  const got=await readRecap(hdrs,deps);
  assert.deepEqual(deps.requests,['mine']);assert.equal(got.status,200);
  assert.match(got.headers['Cache-Control'],/private, no-store/);assert.equal(got.headers.Vary,'Cookie');
  assert.equal(got.body.year,2026);assert.doesNotMatch(JSON.stringify(got.body),/mine|other|customer|GLP-/);
});
test('export and caption only contain opted-in highlights, never names, products, order IDs, dates or money',()=>{
  const data={...recap([order('private'),order('more')]),firstName:'PrivateName',email:'private@example.com'};
  const summary=Art.publicCard(data);
  assert.deepEqual(Object.keys(summary).sort(),['shape','type','year']);
  const chosen=Art.publicCard(data,true);
  assert.deepEqual(Object.keys(chosen).sort(),['activeMonths','items','orders','shape','type','year']);
  assert.equal(chosen.orders,2);
  for(const v of [summary,chosen]){
    assert.match(Art.caption(v),/#my-year-in-glow$/);
    assert.doesNotMatch(JSON.stringify(v)+Art.caption(v),/private|GLP-|Product|@|2026-|5500|\$/i);
  }
  assert.doesNotMatch(Art.caption(summary),/orders?|items?|months?/);
  assert.match(Art.caption(chosen),/2 orders, 2 items, 1 month/);
});
test('zero and one-order stories skip inapplicable chapters. Regular stories end in an opt-in share card',()=>{
  const none=recap([]),one=recap([order(1)]),repeat=recap([order(1),order(2),order(3)]);
  assert.deepEqual(Art.slides(none),['cover','welcome','type','share']);
  assert.equal(Art.publicCard(none,true).orders,undefined);
  assert.equal(Art.publicCard(one).type,'Newcomer');
  assert(!Art.slides(one).includes('months'));assert(Art.slides(one).includes('favorite'));
  assert(Art.slides(repeat).includes('rhythm'));assert.equal(Art.slides(repeat).at(-1),'share');
  assert.equal(Art.publicCard(repeat).type,'Loyalist');
});
test('repeat pairing is private, counts distinct baskets and ignores order of items',()=>{
  const items=[line(1),line(1),line(2),line(3)];
  assert.equal(recap([order('one',{items})]).duo,null);
  const s=recap([order('one',{items}),order('two',{items:[line(2),line(1)]})]);
  assert.deepEqual(s.duo,{names:['Product 1','Product 2'],orders:2});
  assert(Art.slides(s).includes('duo'));
  assert(!JSON.stringify(Art.publicCard(s,true)).includes('Product'));
});
test('quiz requires a clear winner and three unambiguous options',()=>{
  const s=recap([order('one',{items:[line(1),line(2),line(3)]}),order('two',{items:[line(1)]})]);
  assert.equal(Art.choices(s).length,3);
  assert.equal(Art.slides(s).indexOf('guess')+1,Art.slides(s).indexOf('favorite'));
  assert.equal(Art.choices(s).filter(x=>x==='Product 1').length,1);
  assert.deepEqual(Art.choices({...s,top:s.top.slice(0,2)}),[]);
  assert.deepEqual(Art.choices({...s,top:[s.top[0],{...s.top[1],orders:2},s.top[2]]}),[]);
  assert.deepEqual(Art.choices({...s,top:[s.top[0],s.top[1],s.top[1]]}),[]);
  assert.deepEqual(Art.choices({...s,top:[s.top[0],s.top[1],{...s.top[2],name:'A'.repeat(48)}]}),[]);
});
test('each personality gets a distinct public caption with the exact campaign tag',()=>{
  const people=['Fresh Start','Newcomer','Ritualist','Loyalist','Explorer','Timekeeper','Curator'];
  assert.equal(Art.hashtag,'#my-year-in-glow');
  const captions=people.map(type=>Art.caption({type,year:2026}));
  for(const [i,caption] of captions.entries()){
    assert(caption.includes(people[i]));assert(caption.includes('My Year in Glow'));
    assert.equal(caption.split('#').length,2);assert(caption.endsWith(Art.hashtag));
    assert(!/undefined|NaN|\$|https?:/.test(caption));
  }
  assert.equal(new Set(captions.map(t=>t.split('! ')[1])).size,people.length);
});
