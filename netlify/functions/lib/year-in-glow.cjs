'use strict';

// Read-only projection of settled Glow orders. Pass the verified session's
// account ID, never an ID, email address or list of orders from the browser.
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23'
});

function localTime(seconds) {
  const fields = {};
  for (const part of eastern.formatToParts(seconds * 1000)) fields[part.type] = part.value;
  const {year, month, day, hour} = fields;
  return {
    date: [year, month, day].join('-'),
    month: Number(month) - 1,
    weekday: new Date(Date.UTC(+year, +month - 1, +day)).getUTCDay(),
    hour: Number(hour)
  };
}

const valid = n => Number.isSafeInteger(n) && n >= 0;
const count = n => valid(n) ? n : 0;
const zeros = n => Array(n).fill(0);

// Lines measure what was ordered, not units in a bundle or inferred product
// use. Partial cash refunds do not identify which items were kept.
function productsIn(order) {
  const lines = new Map();
  for (const item of Array.isArray(order.items) ? order.items : []) {
    if (!item || !count(item.quantity) || !count(item.amount ?? item.price)) continue;
    const name = typeof item.name === 'string' ? item.name.replace(/\s+/g, ' ').trim() : '';
    if (!name) continue;
    const key = count(item.id) ? 'id:' + item.id :
      typeof item.sku === 'string' && item.sku.trim() ? 'sku:' + item.sku.trim() :
        'name:' + name.toLowerCase();
    // Two lines for one product in the same cart count as one order.
    lines.set(key, {name, quantity: (lines.get(key)?.quantity || 0) + item.quantity});
  }
  return lines;
}

function summarize(orders, accountId, year = 2026, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!Number.isInteger(year) || year < 2000 || year > 9998 ||
      !valid(nowSeconds)) throw new RangeError('Invalid recap period');
  // January 1 is standard time in New York. Use the exact local boundaries
  // for the initial filter, then use Intl to account for DST within the year.
  const start = Date.UTC(year, 0, 1, 5) / 1000;
  const cutoff = Math.min(nowSeconds, Date.UTC(year + 1, 0, 1, 5) / 1000 - 1);
  const result = {
    year, asOf: localTime(cutoff).date, first: null, last: null,
    orders: 0, items: 0, unique: 0, repeatProducts: 0, repeatOrders: 0,
    activeMonths: 0, streak: 0, months: zeros(12), weekdays: zeros(7), hours: zeros(24),
    top: [], duo: null, paid: 0, discounts: 0, pointsEarned: 0, pointsUsed: 0,
    shipping: 0, freeShipping: 0, subscriptions: 0, largest: 0, refunds: 0, partialRefunds: 0,
    earlier: 0
  };
  if (!Array.isArray(orders) || typeof accountId !== 'string' || !accountId.trim()) return result;

  // Guest orders count after the store links them to the verified account.
  // Never match by the email in a checkout form. Glow and Zader share IDs.
  const mine = orders.filter(o =>
    o && o.customer_id === accountId && o.is_test === false &&
    typeof o.id === 'string' && o.id.trim() && !/^(ZDR|PEP)-/i.test(o.id) &&
    (o.brand === 'glow' || (o.brand == null && o.id.startsWith('GLP-'))) &&
    (o.status === 'paid' || o.status === 'shipped') && o.payment_method !== 'vip_gift' &&
    count(o.paid) && o.paid <= nowSeconds && !o.balance_due_cents && !o.refund_due_cents &&
    valid(o.created) && o.created >= start && o.created <= cutoff && valid(o.total)
  ).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));

  const products = new Map(), pairs = new Map(), seen = new Set();
  for (const o of mine) {
    if (seen.has(o.id)) continue;
    const refunds = Array.isArray(o.refunds) ? o.refunds : [];
    const refunded = valid(o.refunded_cents) ? o.refunded_cents :
      refunds.reduce((sum, r) => sum + count(r?.amount), 0);
    // refunds.cjs has already subtracted partial refunds from verified payment
    // and reduced points earned. Older orders can lack the verified field.
    const paid = o.verified_payment_cents ?? Math.max(0, o.total - refunded);
    if (!valid(paid) || refunds.some(r => r?.full) || (refunded && !paid)) continue;
    const lines = productsIn(o);
    if (!paid && (!lines.size || !count(o.discount))) continue;
    seen.add(o.id);
    const time = localTime(o.created);
    result.first ??= time.date;
    result.last = time.date;
    result.months[time.month]++;
    result.weekdays[time.weekday]++;
    result.hours[time.hour]++;
    result.orders++;
    result.paid += paid;
    result.largest = Math.max(result.largest, paid);
    result.refunds += refunded;
    if (refunded) result.partialRefunds++;
    // discount already contains the redeemed points and store credit.
    result.discounts += Math.max(0, count(o.discount) - count(o.rewards_discount));
    result.pointsEarned += count(o.points_earned);
    result.pointsUsed += count(o.points_redeemed);
    result.shipping += count(o.shipping);
    if (o.shipping === 0 && !o.digital && !o.gift_only) result.freeShipping++;
    if (o.subscription_id) result.subscriptions++;
    if (o.source) result.earlier++;

    // Count co-occurrence once per basket. Skip atypically large bulk
    // imports for this optional highlight so the pair count stays bounded.
    if (lines.size >= 2 && lines.size <= 60) {
      const keys = [...lines.keys()].sort();
      for (let left = 0; left < keys.length; left++) {
        for (let right = left + 1; right < keys.length; right++) {
          const id = JSON.stringify([keys[left], keys[right]]);
          pairs.set(id,(pairs.get(id) || 0) + 1);
        }
      }
    }
    let repeats = false;
    for (const [key, {name, quantity}] of lines) {
      const previous = products.get(key);
      if (previous) repeats = true;
      products.set(key, {
        name, quantity: (previous?.quantity || 0) + quantity, orders: (previous?.orders || 0) + 1
      });
      result.items += quantity;
    }
    if (repeats) result.repeatOrders++;
  }
  let run = 0;
  for (const n of result.months) {
    if (n) result.activeMonths++;
    run = n ? run + 1 : 0;
    result.streak = Math.max(result.streak, run);
  }
  for (const [id, orders] of pairs) {
    if (orders > (result.duo?.orders || 1)) {
      result.duo = {names: JSON.parse(id).map(key => products.get(key).name), orders};
    }
  }
  const ranked = [...products.values()];
  result.unique = ranked.length;
  result.repeatProducts = ranked.filter(p => p.orders > 1).length;
  result.top = ranked.sort((a, b) =>
    b.orders - a.orders || b.quantity - a.quantity || a.name.localeCompare(b.name, 'en')
  ).slice(0, 5);
  return result;
}

module.exports = {summarize};

// The session is authoritative. The header only detects a stale account
// page after a different person signs in on a second tab.
async function readRecap(headers, {transaction,accounts,brands}) {
  const reject = (message,status) => { throw Object.assign(new Error(message),{status}); };
  if (brands.fromHeaders(headers).id !== 'glow') reject('Not available here.',404);
  if (headers['x-store-request'] !== '1') reject('Open this from My account.',403);
  const body = await transaction(async store => {
    const customer = await accounts.session(store,headers,true);
    if (!customer?.verified || !customer.id) reject('Please sign in again.',401);
    if (headers['x-glow-account'] !== customer.id) reject('Refresh your account first.',409);
    const orders = await store.recapOrders(customer.id);
    return summarize(withHistory(orders,await store.get(HISTORY,customer.id),customer.id),customer.id,2026);
  });
  return {status:200,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'},body};
}
module.exports.readRecap = readRecap;

// Everyone who ever ordered (Jonah, 23 Dec 2026: "not just from the new store but from the whole time").
// Orders from the two earlier websites live in their own private collection, one record per customer, and are read ONLY
// here: they never reach Packing Check, sales totals, points, stock or emails. A record holds no name, email or address.
// Its key is the account ID, which is the SHA-256 of the lower-case email, so it opens only for someone who has verified
// that email. Same rule as the points moved from the old store.
const HISTORY = 'recap_history', SOURCES = {woo: /^WOO-\d{1,9}$/, netlify: /^GLP-[A-F0-9]{10}$/};
function withHistory(live, record, accountId) {
  const known = new Set(live.map(o => o.id)); // this store's own copy of an order always wins
  return live.concat((record?.orders || []).filter(o => !known.has(o.id)).map(o => ({
    ...o, customer_id: accountId, brand: 'glow', status: 'shipped', is_test: false
  })));
}
// The same product had other names on the older sites. Match it to today's product, so it counts as one favourite and
// shows today's name. The list is every old name found on glps.shop's 510 paid orders (read 23 Dec 2026).
const plain = v => String(v || '').toLowerCase()
  .replace(/tirzepatide/g, 'glp2t').replace(/retatrutide/g, 'glp3r').replace(/eloralintide/g, 'ellie').replace(/[^a-z0-9.]/g, '');
const RENAMED = [
  [/^glowprotocol01.*50ml/, 'Protocol 01 · 50 mL / 1.7 oz'], [/^glowprotocol01/, 'Protocol 01 · 15 mL / 0.5 oz'],
  [/^glowprotocol02/, 'Protocol 02 · 15 mL'], [/^glowprotocolsrecoverymist/, 'Rose Recovery Mist · 60 mL'],
  [/^cuhair01copper/, 'Cu-Hair 01 · 30 mL'], [/^cuhair02advanced/, 'Cu-Hair 02 · 30 mL'],
  [/^glowe?ye?sluxewithkpv$/, 'Glow Eyes Luxe with KPV · 0.34 fl oz / 10 mL'], [/^gloweyes$/, 'Glow Eyes · 0.34 fl oz / 10 mL'],
  [/^klowblend/, 'KLOW · 80 mg'], [/^(ss|glp)3110mg$/, 'Mito-31 · 10 mg'], [/^lipoc\.?wb12$/, 'Lipo-C with B-12 · 10 mL'],
  [/^fox04$/, 'FOX-04 · 10 mg'], [/^radianceresetduo$/, 'Radiance Reset Duo · 2-vial set'],
  [/^epithalon100mgbundle$/, 'Epithalon 100 mg Bundle · 2-vial set']
];
const shown = v => String(v || '').replace(/\s+/g, ' ').trim()
  .replace(/tirzepatide/ig, 'GLP-2T').replace(/retatrutide/ig, 'GLP-3R').slice(0, 120);
function catalogue(products) {
  const sku = new Map(), name = new Map();
  for (const p of products) {
    if (p.brand && p.brand !== 'glow') continue;
    if (p.sku) sku.set(String(p.sku).toLowerCase(), p);
    const k = plain(p.name); if (!name.has(k) || p.active !== false) name.set(k, p);
  }
  return item => {
    const key = plain(item.name), now = RENAMED.find(([old]) => old.test(key))?.[1];
    return name.get(plain(now)) || name.get(key) || sku.get(String(item.sku || '').toLowerCase()) || null;
  };
}
const bad = (m, status = 400) => { throw Object.assign(new Error(m), {status}); };
function historyRows(body, products) {
  const id = SOURCES[body.source]; if (!id) bad('Choose which older store these orders came from.');
  const rows = body.orders; if (!Array.isArray(rows) || !rows.length || rows.length > 3000) bad('Send 1 to 3,000 orders.');
  const find = catalogue(products), seen = new Set(), unmatched = new Map(), people = new Map();
  let cents = 0;
  for (const r of rows) {
    if (!r || !id.test(r.id) || seen.has(r.id)) bad('Order number missing, wrong or listed twice: ' + String(r?.id).slice(0, 30)); seen.add(r.id);
    if (!/^[a-f0-9]{64}$/.test(r.customer_id)) bad(r.id + ': no customer.');
    for (const k of ['created', 'paid', 'total']) if (!valid(r[k])) bad(r.id + ': ' + k + ' is not valid.');
    if (!r.created || !r.paid || !Array.isArray(r.items) || r.items.length > 100) bad(r.id + ': check its date and items.');
    const items = r.items.filter(i => i && count(i.quantity)).map(i => {
      const p = find(i); if (!p) { const n = shown(i.name); unmatched.set(n, (unmatched.get(n) || 0) + 1); }
      return {...(p ? {id: p.id} : {}), name: p ? p.name : shown(i.name), quantity: i.quantity, amount: count(i.amount)};
    });
    const o = {id: r.id, source: body.source, created: r.created, paid: r.paid, total: r.total, items};
    for (const k of ['discount', 'rewards_discount', 'shipping', 'points_earned', 'points_redeemed', 'refunded_cents']) o[k] = count(r[k]);
    cents += r.total;
    if (!people.has(r.customer_id)) people.set(r.customer_id, []); people.get(r.customer_id).push(o);
  }
  return {people, summary: {orders: rows.length, customers: people.size, total_cents: cents,
    unmatched: [...unmatched].sort((a, b) => b[1] - a[1]).map(([name, orders]) => ({name, orders}))}};
}
// Owner only (checked by store-core). A preview saves nothing. Importing one store again replaces that store's orders.
async function historyRoute(s, body) {
  if (body.action === 'remove') {
    if (!SOURCES[body.source] || body.confirm !== 'REMOVE ' + body.source) bad('Type REMOVE and the store to confirm.');
    let removed = 0;
    for (const r of await s.list(HISTORY)) {
      const keep = r.orders.filter(o => o.source !== body.source); removed += r.orders.length - keep.length;
      if (keep.length) await s.put(HISTORY, r.id, {...r, orders: keep}); else await s.remove(HISTORY, r.id);
    }
    return {ok: true, removed};
  }
  const {people, summary} = historyRows(body, await s.list('products'));
  if (body.action !== 'import') return {ok: true, preview: true, ...summary};
  if (body.confirm !== 'IMPORT ' + summary.orders) bad('Type IMPORT and the number of orders to confirm.');
  const old = new Map((await s.list(HISTORY)).map(r => [r.id, r]));
  for (const [id, r] of old) if (!people.has(id) && r.orders.some(o => o.source === body.source)) people.set(id, []);
  for (const [id, orders] of people) {
    const all = (old.get(id)?.orders || []).filter(o => o.source !== body.source).concat(orders);
    if (all.length) await s.put(HISTORY, id, {id, orders: all}); else await s.remove(HISTORY, id);
  }
  return {ok: true, imported: true, ...summary};
}
Object.assign(module.exports, {withHistory, historyRoute, plain});
