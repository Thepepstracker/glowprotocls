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

function summarize(orders, accountId, year = 2026, nowSeconds = Math.floor(Date.now() / 1000), catalog = []) {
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

  const products = new Map(), pairs = new Map(), seen = new Set(), history = [];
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
    history.push(lines);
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
  if (history.length && catalog.length) result.pick = suggestion(history, catalog);
  return result;
}

// Compare the same lifetime level points the account screen uses. A customer
// can keep an older tier after the thresholds change. Never infer it from
// the wallet balance. No customer identifiers or individual rows are cached.
const minAccounts = 100;
let comparison = null;
function placement(points,tier,distribution){
  if(!distribution || distribution.total < minAccounts)return {topPercent:null,tierPercent:null};
  const {total,scores,tiers}=distribution;
  let aheadOrTied=0;
  for(const [score,n] of scores)if(score>=points)aheadOrTied+=n;
  const peers=tiers.get(tier)||0;
  return {
    // Include the entire tie group, then round outward, never to a better rank.
    topPercent:points>0 && aheadOrTied>0 ? Math.ceil(aheadOrTied*100/total) : null,
    tierPercent:peers>=5 && total-peers>=5 ? Math.round(peers*1000/total)/10 : null
  };
}
async function loyalty(store,customer,accounts,levels,now) {
  if(!levels || !store.recapLedger || !store.recapVerified || !accounts.publicWallet)return null;
  const marker=await store.get('integrations','levels-v2');
  // A recap is read-only. Let the normal account workflow initialize levels.
  if(!count(marker?.from))return null;
  const cold=!comparison || comparison.source!==levels || comparison.from!==marker.from ||
    comparison.at>now || now-comparison.at>=900;
  const groups=new Map();
  if(cold){
    for(const id of await store.recapVerified())if(id)groups.set(id,[]);
  }else groups.set(customer.id,[]);
  if(!groups.has(customer.id))return null;
  for(const e of await store.recapLedger(cold?null:customer.id)){
    groups.get(e.customer_id)?.push(e);
  }
  let mine;
  const scores=new Map(),tiers=new Map();
  for(const [id,events] of groups){
    const lv=await levels.levelOf({
      get:async(kind,key)=>kind==='integrations'&&key==='levels-v2'?marker:null,
      list:async kind=>kind==='rewards_ledger'?events:[]
    },id);
    if(!valid(lv?.points)||!lv.tier?.name)return null;
    if(id===customer.id)mine=lv;
    if(cold){
      scores.set(lv.points,(scores.get(lv.points)||0)+1);
      tiers.set(lv.tier.name,(tiers.get(lv.tier.name)||0)+1);
    }
  }
  if(!mine)return null;
  if(cold)comparison={scores,tiers,total:groups.size,at:now,from:marker.from,source:levels};
  const wallet=accounts.publicWallet(await accounts.wallet(store,customer.id));
  return {
    tier:mine.tier.name,lifetime:mine.points,
    available:valid(wallet?.available)?wallet.available:null,
    next:mine.next?.name&&count(mine.next.needed_points)?{name:mine.next.name,needed:mine.next.needed_points}:null,
    ...placement(mine.points,mine.tier.name,comparison)
  };
}
const LIST_BEGAN='2026-11-05';
function vipInfo(member,now){
  if(member?.level!=='vip'||member.removed_at||(member.good_until!=null&&member.good_until<=now))return null;
  const history=Array.isArray(member.level_history)?member.level_history:[];
  const last=history.at(-1);
  const start=history.length?(last?.to==='vip'?last.at:null):member.since;
  if(!count(start)||start>now)return {since:null,days:null};
  // Calendar days in the shop time zone, even across daylight saving time.
  const since=localTime(start).date;
  // The list began on Nov 5, 2026 with every VIP already in Skool. For them that day is when we wrote them down, not
  // when they joined, so they are told they were here from the start instead of a day count that is too small.
  if(!history.length&&since<=LIST_BEGAN)return {since:null,days:null,founding:true};
  return {since,days:(Date.parse(localTime(now).date)-Date.parse(since))/86400000};
}


// Curated cosmetic and merchandise names only. No inference about diagnoses,
// treatment, usage, dosing or outcomes. Unknown products never become picks.
function family(name){
  const n=String(name||'').toLowerCase().replace(/\s+/g,' ').trim()
    .replace(/\s*[·|]\s*.*$/,'').replace(/\s*[-–(]?\s*\d+\s*ml\)?$/,'').trim();
  return ({
    __proto__:null,
    'glow eyes':'eye','glow eyes luxe with kpv':'eye','glow eyes roller':'eye','rose recovery mist':'mist',
    'plump lips':'lip','plump lips by glow protocol':'lip','plump protocol':'lip',
    'wintermint':'balm','wintermint lip balm':'balm','glow bee tee':'tee','glow gift card':null,
    'ready for a glow up zipper pouch':'pouch','glow lab protocols tote':'tote',
    'cu-hair 01':'hair','cu-hair 02':'hair','protocol 01':'face','protocol 02':'face',
    'copper serum with snap-8':'face','snap-8 serum':'face'
  })[n] || null;
}
function suggestion(history,catalog){
  if(!history.length)return null;
  const bought=new Set(),seenIds=new Set(),signals=new Map();
  const last=history.length-1;
  history.forEach((basket,i)=>{
    const inOrder=new Set();
    for(const [id,item] of basket){
      seenIds.add(id);
      const key=family(item.name),name=item.name.split(/\s*[·|]\s*/)[0].trim();
      const label=name.toLowerCase();
      if(!key||inOrder.has(label))continue;
      bought.add(key);inOrder.add(label);
      const prev=signals.get(label);
      signals.set(label,{key,name,orders:(prev?.orders||0)+1,index:i});
    }
  });
  const candidates=new Map();
  for(const p of catalog){
    const key=family(p.name);
    if(!key||bought.has(key)||seenIds.has('id:'+p.id)||seenIds.has('sku:'+p.sku))continue;
    if(!candidates.has(key))candidates.set(key,p.name.split(/\s*[·|]\s*/)[0].trim());
  }
  const pairs={eye:['mist','balm','lip','pouch'],mist:['eye','balm','pouch'],
    face:['mist','eye','pouch'],hair:['mist','pouch','tote'],lip:['balm','eye','pouch'],
    balm:['lip','pouch'],pouch:['tote','tee'],tote:['pouch','tee'],tee:['tote','pouch']};
  // A recent favorite wins a tie. The most recent basket gets an extra vote.
  const weight=a=>a.orders+(a.index===last?1:0);
  for(const f of [...signals.values()].sort((a,b)=>weight(b)-weight(a)||b.index-a.index)){
    for(const k of pairs[f.key]||[]){
      if(!candidates.has(k))continue;
      const source=f.name.split(/\s*[·|]\s*/)[0].trim();
      const why=f.orders>1?source+' was in '+f.orders+' of your '+history.length+' orders.':
        f.index===last?source+' was in your latest order.':'You picked '+source+' this year.';
      const note=({pouch:f.key==='eye'?'Even Glow Eyes deserves a little carry-on.':'Give your little favorites a home in your bag.',tote:'A little more room for the things you love.',
        eye:'A little roll-on moment for your morning.',mist:'A little spritz for your next slow morning.',
        balm:'A minty little extra for your pocket.',lip:'A little something for your makeup bag.',
        tee:'A little bee to take with you.'})[k];
      return {name:candidates.get(k),why,note};
    }
  }
  // When the order has no approved beauty connection, use only basket size
  // and suggest a carry accessory. Never name a sensitive product in the pitch.
  const many=history[last].size>=3;
  for(const k of many?['tote','pouch']:['pouch','tote']){
    if(candidates.has(k))return {name:candidates.get(k),
      why:many?'Your last bag had '+history[last].size+' different picks.':
        history.length>1?'You came back for '+history.length+' orders this year.':'Your first Glow order is in the books.',
      note:k==='tote'?'Room for your favorites, plus the rest of your day.':'A little zip-up home for the small things you love.'};
  }
  return null;
}
function approvedCatalog(all,brands,members,context){
  // The Luxe roller contains a peptide, so it counts as an eye product someone has but is never suggested.
  return all.filter(p=>p&&typeof p.name==='string'&&family(p.name)&&!/luxe|kpv/i.test(p.name)&&p.active&&
    brands.productBrand(p)==='glow'&&members.visible(context,p)&&!p.sold_out&&!p.ships_later&&
    !p.digital&&!p.gift_only&&!p.components?.length&&count(p.price)>0&&
    count(p.stock)>=(count(p.units)||1));
}

module.exports = {summarize,placement,vipInfo,loyalty,approvedCatalog};

// The session is authoritative. The header only detects a stale account
// page after a different person signs in on a second tab.
async function readRecap(headers, {transaction,accounts,brands,members,levels}) {
  const reject = (message,status) => { throw Object.assign(new Error(message),{status}); };
  if (brands.fromHeaders(headers).id !== 'glow') reject('Not available here.',404);
  if (headers['x-store-request'] !== '1') reject('Open this from My account.',403);
  const body = await transaction(async store => {
    const customer = await accounts.session(store,headers,true);
    if (!customer?.verified || !customer.id) reject('Please sign in again.',401);
    if (headers['x-glow-account'] !== customer.id) reject('Refresh your account first.',409);
    const now = Math.floor(Date.now() / 1000);
    const orders = withHistory(await store.recapOrders(customer.id),await store.get(HISTORY,customer.id),customer.id);
    const ctx = members ? await members.context(store,customer.email,'glow') : null;
    const catalog = orders.length && members ? approvedCatalog(await store.list('products'),brands,members,ctx) : [];
    const recap = summarize(orders,customer.id,2026,now,catalog);
    const vip = vipInfo(ctx?.member,now);
    if (vip) recap.vip = vip;
    const rewards = await loyalty(store,customer,accounts,levels,now);
    if (rewards) recap.rewards = rewards;
    return recap;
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
