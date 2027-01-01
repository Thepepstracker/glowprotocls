'use strict';
// App reminders that bring people back (Jonah, 24 Dec 2026).
const {test, after} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glow-nudge-'));
Object.assign(process.env, {STORE_LOCAL: '1', STORE_SQLITE_PATH: path.join(tmp, 'db.sqlite'), STORE_ADMIN_PASSWORD: 'app-nudges-owner-test-password', STORE_SESSION_SECRET: 'app-nudges-tests-session-secret-32-chars++', STORE_ORIGIN: 'http://127.0.0.1:8787'});
const {transaction} = require('../../netlify/functions/lib/store-db.cjs');
const N = require('../../netlify/functions/lib/app-nudges.cjs'), wp = require('../../netlify/functions/lib/web-push.cjs'), accounts = require('../../netlify/functions/lib/customer-accounts.cjs');
after(() => fs.rmSync(tmp, {recursive: true, force: true}));
const DAY = 86400, seven = Date.parse('2027-01-12T00:00:00Z') / 1000; // 7 PM Eastern, Jan 11
const on = {reorder: true, second: true, points: true};
const box = (id, ago, x = {}) => ({id, status: 'shipped', is_test: false, created: seven - ago * DAY, items: [{id: 1, quantity: 1}], track: {state: 'delivered', delivered_at: seven - (ago - 3) * DAY}, ...x});
const pick = (orders, x = {}) => N.pick({orders, points: 0, state: {}, on, t: seven, ...x});

test('the restock reminder follows each person’s own rhythm', () => {
  assert.equal(N.rhythm([box('a', 40), box('b', 28), box('c', 14)]), 13);
  assert.equal(N.rhythm([box('a', 4), box('b', 2)]), 7, 'never sooner than a week');
  assert.equal(N.rhythm([box('a', 200), box('b', 100)]), 30, 'never later than 30 days');
  assert.equal(pick([box('a', 40), box('b', 28), box('c', 14)])?.kind, 'reorder');
  assert.equal(pick([box('a', 38), box('b', 24), box('c', 10)]), null, 'not yet due');
  assert.equal(pick([box('a', 40), box('b', 28), box('c', 14)], {state: {reorder: 'c'}}), null, 'once per order');
  assert.equal(pick([box('a', 200), box('b', 100)]), null, 'gives up after 75 days');
});
test('nobody is reminded while a box is on its way, a payment is open, or twice in a week', () => {
  const due = [box('a', 40), box('b', 28), box('c', 14)];
  assert.equal(pick([...due.slice(0, 2), box('c', 14, {track: {state: 'in_transit'}})]), null);
  assert.equal(pick([...due, box('d', 1, {status: 'order_received', submitted_at: seven - DAY})]), null);
  assert.equal(pick([...due, box('d', 1, {status: 'order_received'})])?.kind, 'reorder', 'an abandoned checkout does not count');
  assert.equal(pick(due, {state: {last: seven - 3 * DAY}}), null);
  assert.equal(pick([due[0], due[1], box('c', 14, {reorder_reminded_at: seven - 2 * DAY})]), null, 'the reorder email just went out');
  assert.equal(pick(due, {on: {}}), null, 'every switch off: nothing');
});
test('first orders and unused points', () => {
  assert.equal(pick([box('a', 11)])?.kind, 'second'); assert.equal(pick([box('a', 8)]), null, 'arrived 5 days ago: too soon');
  assert.equal(pick([box('a', 60)]), null);
  assert.equal(pick([box('a', 60)], {points: 640})?.kind, 'points'); assert.equal(pick([box('a', 60)], {points: 99}), null);
  assert.equal(pick([box('a', 60)], {points: 640, state: {points_at: seven - 20 * DAY}}), null);
  assert.equal(pick([], {points: 640}), null, 'never bought: nothing');
});
test('the wording never names a product, a dose or a use', () => {
  for (const k of N.KINDS) { const m = N.COPY[k]({first: 'Maya', points: 640}); assert.ok(m.title.length <= 60 && m.body.length <= 160); assert.doesNotMatch(m.title + ' ' + m.body, /peptide|vial|\bmg\b|dose|inject|weight|health|undefined|NaN|small|family/i); }
  assert.match(N.COPY.points({first: '', points: 130}).title, /\$6\.50/); assert.equal(N.first('MAYA RIVERS'), 'Maya');
});
test('sends only when switched on, only to phones that chose Reminders, once', async () => {
  const id = accounts.hash('pat@example.com'), sent = [], send = async (who, m) => { const phones = await transaction(s => s.list('cust_push_subs')); for (const p of phones.filter(who)) sent.push([p.id, m]); };
  await transaction(async s => {
    await s.put('customers', id, {id, email: 'pat@example.com', name: 'pat sample', verified: true, auth_version: 1});
    await s.put('products', 1, {id: 1, name: 'KPV', active: true, stock: 5, brand: 'glow'});
    for (const o of [box('GLP-A', 40), box('GLP-B', 28), box('GLP-C', 14)]) await s.put('orders', o.id, {...o, customer_id: id, customer: {email: 'pat@example.com'}, total: 5000});
    await s.put('cust_push_subs', 'p1', {id: 'p1', customer_id: id, orders: true, deals: true, reminders: true}); await s.put('cust_push_subs', 'p2', {id: 'p2', customer_id: id, orders: true, deals: true});
  });
  assert.equal(await N.tick(send, seven), 0, 'off until Management turns it on');
  const a = await N.admin({on: {reorder: true, live: true}}, seven); assert.deepEqual(a.on, {live: true, reorder: true, second: false, points: false}); assert.equal(a.reminders, 1); assert.equal(a.deals, 2);
  assert.equal(await N.tick(send, seven - 3 * 3600), 0, 'not at 4 PM'); assert.equal(await N.tick(send, seven + 2 * 3600), 0, 'not at 9 PM');
  assert.equal(await N.tick(send, seven), 1); assert.equal(sent.length, 1); assert.equal(sent[0][0], 'p1');
  assert.equal(sent[0][1].title, 'Ready for a restock, Pat?'); assert.match(sent[0][1].url, /^\/store-next\/\?restore=order\.GLP-C\./);
  assert.equal(await N.tick(send, seven + 60), 0);
  await transaction(s => s.put('orders', 'GLP-D', {...box('GLP-D', 0, {created: seven + DAY, status: 'paid', track: null}), customer_id: id, total: 5000}));
  assert.deepEqual((await N.admin({}, seven + 2 * DAY)).stats.reorder, {sent: 1, ordered: 1});
});
test('a subscriber is never told to restock', async () => {
  const id = accounts.hash('sub@example.com'), sent = [];
  await transaction(async s => { await s.put('customers', id, {id, email: 'sub@example.com', name: 'Sub', verified: true}); for (const o of [box('GLP-E', 40), box('GLP-F', 28), box('GLP-G', 14)]) await s.put('orders', o.id, {...o, customer_id: id}); await s.put('cust_push_subs', 'p3', {id: 'p3', customer_id: id, reminders: true}); await s.put('subscriptions', 'SUB-1', {id: 'SUB-1', status: 'active', customer: {email: 'sub@example.com'}}); });
  await N.tick(async (w, m) => sent.push(m), seven); assert.equal(sent.length, 0);
});
test('the live alert: three minutes in, evenings, once a day, never for a live that was left running', async () => {
  const sent = [], send = async (w, m) => sent.push([w({deals: true}), w({deals: false, reminders: true}), m.title]), live = (id, at) => transaction(async s => { await s.put('live_sessions', id, {id, started_at: at}); await s.put('live_sessions', 'active', {id: 'active', live: id}); });
  const t = seven + 90 * 60; await live('L1', t);
  assert.equal(await N.liveTick(send, t + 60), 0); assert.equal(await N.liveTick(send, t + 200), 1); assert.deepEqual(sent, [[true, false, 'We’re live! 💛']]); assert.equal(await N.liveTick(send, t + 260), 0);
  await live('L2', t + 3600); assert.equal(await N.liveTick(send, t + 3600 + 200), 0, 'second live the same evening');
  await live('L3', seven + DAY - 6 * 3600); assert.equal(await N.liveTick(send, seven + DAY - 6 * 3600 + 300), 0, 'a 1 PM test live');
  await live('L4', t);
  assert.equal(!!(await transaction(s => N.liveOn(s, t + 3600))), true); assert.equal(await transaction(s => N.liveOn(s, t + 6 * 3600)), null);
});
test('an app that has not refreshed yet keeps the Reminders choice', async () => {
  const id = accounts.hash('pat@example.com'), tok = 'nudge-session-token', h = {cookie: 'glow_next_customer=' + tok}, sub = {endpoint: 'https://web.push.apple.com/abc', keys: {p256dh: 'x', auth: 'y'}};
  await transaction(s => s.put('customer_sessions', accounts.hash(tok), {customer_id: id, auth_version: 1, expires: Math.floor(Date.now() / 1000) + 999}));
  assert.equal((await wp.customerRoute('/account/push/subscribe', {subscription: sub, orders: true, deals: true}, h)).reminders, false, 'never on unless they chose it');
  await wp.customerRoute('/account/push/subscribe', {subscription: sub, reminders: true}, h);
  assert.equal((await wp.customerRoute('/account/push/subscribe', {subscription: sub, deals: true}, h)).reminders, true);
  assert.equal((await wp.customerRoute('/account/push/subscribe', {subscription: sub, reminders: false}, h)).reminders, false);
  assert.deepEqual(await wp.customerRoute('/account/push/status', {endpoint: sub.endpoint}, {}), {on: true, orders: true, deals: false, reminders: false});
});
