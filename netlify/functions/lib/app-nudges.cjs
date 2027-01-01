'use strict';
// Reminders in the Glow Lab app that bring people back (Jonah, 24 Dec 2026: "Bring people back, like the notifications and
// the user interface"). Four kinds, each with its own switch in Management → Grow → Growth. EVERY SWITCH STARTS OFF:
//   live     "We're live": a few minutes after Start live is pressed on the Live Show page. To "Deals & live shows" phones.
//   reorder  their own buying rhythm (the middle gap between their orders, 7 to 30 days) has come round again.
//   second   someone whose only order arrived a week ago.
//   points   points worth $5 or more, and no order for three weeks.
// The last three go only to phones that chose "Reminders" in the app, 6 to 8 PM Eastern (most orders come in from 8 PM), at
// most one a week per person, never while a box is still on its way and never to someone on a subscription. Wording never names a
// product: alerts show on a locked phone.
const {transaction} = require('./store-db.cjs');
const DAY = 86400, now = () => Math.floor(Date.now() / 1000), lower = e => String(e || '').trim().toLowerCase();
const KINDS = ['live', 'reorder', 'second', 'points'];
const RULES = {from: 18, to: 20, gap_days: 7, reorder_min: 7, reorder_max: 30, reorder_give_up: 75, arrived_days: 3, second_after: 7, second_max: 45, points_min: 100, points_quiet: 21, points_again: 30,
  live_from: 17, live_to: 23, live_wait: 180, live_late: 2700, live_fresh: 5 * 3600, back_days: 3};
const SET = 'app-nudges';
const first = n => { const f = String(n || '').trim().split(/\s+/)[0].replace(/[^\p{L}'-]/gu, '').slice(0, 20); return !f ? '' : f === f.toLowerCase() || f === f.toUpperCase() ? f[0].toUpperCase() + f.slice(1).toLowerCase() : f; };
const dollars = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
const etHour = t => Number(new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23'}).format(new Date(t * 1000)));
const etDay = t => new Date(t * 1000).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});

// The wording, in one place, so Management shows exactly what goes out.
const COPY = {
  live: () => ({title: 'We’re live! 💛', body: 'Heather is live right now. Come say hi and shop along with us.'}),
  reorder: x => ({title: `Ready for a restock${x.first ? ', ' + x.first : ''}?`, body: 'Your last order is saved. One tap puts it back in your bag.'}),
  second: x => ({title: `${x.first ? x.first + ', your' : 'Your'} first order was just the start 💛`, body: x.points > 0 ? `You have ${x.points.toLocaleString('en-US')} Glow Points to use, worth ${dollars(x.points * 5)}. Come see what’s new.` : 'Thank you for being here. Come see what’s new in the store.'}),
  points: x => ({title: `You have ${dollars(x.points * 5)} in Glow Points ✨`, body: `${x.first ? x.first + ', your' : 'Your'} ${x.points.toLocaleString('en-US')} points are ready to use on your next order.`})
};
const SAMPLE = {first: 'Maya', points: 640};

const config = async s => { const c = await s.get('integrations', SET) || {}; return {id: SET, on: Object.fromEntries(KINDS.map(k => [k, c.on?.[k] === true])), last_live: c.last_live || '', live_day: c.live_day || '', live_log: c.live_log || []}; };

// The day a box arrived, as a time (0 = not known to have arrived).
function arrived(o) {
  if (o.track?.state === 'delivered' && o.track.delivered_at) return o.track.delivered_at;
  if (o.delivery?.delivered_date) return Date.parse(o.delivery.delivered_date + 'T17:00:00Z') / 1000;
  return o.delivery?.delivered === true ? Number(o.delivery.delivered_at) || 0 : 0;
}
// Middle gap, in days, between the days they ordered. Two orders on one day count once.
function rhythm(orders) {
  const days = [...new Set(orders.map(o => etDay(o.created || 0)))].sort().map(d => Date.parse(d + 'T12:00:00Z') / 864e5);
  if (days.length < 2) return RULES.reorder_max;
  const g = days.slice(1).map((d, i) => d - days[i]).sort((a, b) => a - b), m = g.length >> 1, mid = g.length % 2 ? g[m] : (g[m - 1] + g[m]) / 2;
  return Math.min(RULES.reorder_max, Math.max(RULES.reorder_min, Math.round(mid)));
}
// Which reminder (if any) fits this person right now. Pure, so the rules can be tested.
function pick({orders, points, state = {}, on, t}) {
  const alive = orders.filter(o => !['canceled', 'expired'].includes(o.status) && (o.status !== 'order_received' || o.submitted_at));
  const mine = alive.filter(o => ['paid', 'shipped'].includes(o.status)).sort((a, b) => (b.created || 0) - (a.created || 0));
  if (!mine.length || alive.length !== mine.length) return null;
  if (t - (state.last || 0) < RULES.gap_days * DAY) return null;
  const boxes = mine.filter(o => !o.digital), last = mine[0], quiet = t - (last.created || 0);
  // A box from the last 30 days that has not arrived yet: say nothing. Older ones without a delivery record do not block forever.
  if (boxes.some(o => !arrived(o) && t - (o.created || 0) < 30 * DAY)) return null;
  if (t - (last.reorder_reminded_at || 0) < RULES.gap_days * DAY) return null;
  const got = Math.max(0, ...boxes.map(arrived));
  if (on.reorder && boxes.length >= 2 && boxes[0] === last && state.reorder !== last.id && quiet >= rhythm(boxes) * DAY && quiet <= RULES.reorder_give_up * DAY && t - got >= RULES.arrived_days * DAY) return {kind: 'reorder', order: last.id};
  if (on.second && mine.length === 1 && boxes.length === 1 && state.second !== last.id && got && t - got >= RULES.second_after * DAY && t - got <= RULES.second_max * DAY) return {kind: 'second', order: last.id};
  if (on.points && points >= RULES.points_min && quiet >= RULES.points_quiet * DAY && t - (state.points_at || 0) >= RULES.points_again * DAY) return {kind: 'points', order: ''};
  return null;
}

// One pass, about once a minute. Each reminder is written down before it is sent, so nobody gets it twice.
async function tick(send, t = now()) {
  let sent = await liveTick(send, t);
  const h = etHour(t); if (h < RULES.from || h >= RULES.to) return sent;
  const due = await transaction(async s => {
    const cfg = await config(s); if (!cfg.on.reorder && !cfg.on.second && !cfg.on.points) return [];
    const ids = new Set((await s.list('cust_push_subs')).filter(x => x.reminders === true && x.customer_id).map(x => x.customer_id)); if (!ids.size) return [];
    const growth = require('./growth.cjs'), accounts = require('./customer-accounts.cjs');
    const orders = (await (s.listLite ? s.listLite('orders') : s.list('orders'))).filter(o => o.is_test === false && (o.brand || 'glow') === 'glow');
    const subs = (await s.list('subscriptions')).filter(x => ['active', 'paused', 'pending_first_payment'].includes(x.status));
    const out = [];
    for (const id of ids) {
      if (out.length >= 40) break;
      const a = await s.get('customers', id); if (!a) continue;
      const mail = lower(a.email), theirs = o => o.customer_id === id || (a.verified === true && !!mail && lower(o.customer?.email) === mail);
      if (subs.some(theirs)) continue;
      const w = await accounts.wallet(s, id), points = Math.max(0, (w.balance || 0) - (w.reserved || 0)), state = await s.get('app_nudges', id) || {id, log: []};
      const p = pick({orders: orders.filter(theirs), points, state, on: cfg.on, t}); if (!p) continue;
      let url = '/store-next/';
      if (p.kind === 'reorder') {
        const o = await s.get('orders', p.order), r = o ? await growth.bagItems(s, o.items) : {items: []};
        // Nothing from that order is in stock today: try again another evening.
        if (!r.items.length) continue;
        url += '?restore=' + growth.makeRef('order', o.id, 21) + '#bag';
      }
      state.last = t; if (p.kind === 'points') state.points_at = t; else state[p.kind] = p.order;
      state.log = [...(state.log || []), {kind: p.kind, at: t}].slice(-20); await s.put('app_nudges', id, state);
      out.push({id, m: {...COPY[p.kind]({first: first(a.name), points}), url, tag: 'nudge-' + p.kind}});
    }
    return out;
  });
  for (const d of due) { await send(x => x.customer_id === d.id && x.reminders === true, d.m); sent++; }
  return sent;
}
// The live that is on now, if it was started recently (a live that nobody ended must not say "live" the next morning).
async function liveOn(s, t = now()) { const a = await s.get('live_sessions', 'active'), L = a?.live ? await s.get('live_sessions', a.live) : null; return L && !L.ended_at && t - L.started_at < RULES.live_fresh ? L : null; }
// Three minutes after Start live (a live started and stopped by mistake never alerts anyone), once a day, evenings only.
async function liveTick(send, t = now()) {
  const go = await transaction(async s => {
    const cfg = await config(s); if (!cfg.on.live) return false;
    const L = await liveOn(s, t), h = etHour(t); if (!L || cfg.last_live === L.id || cfg.live_day === etDay(t) || h < RULES.live_from || h >= RULES.live_to) return false;
    const age = t - L.started_at; if (age < RULES.live_wait || age > RULES.live_late) return false;
    cfg.last_live = L.id; cfg.live_day = etDay(t); cfg.live_log = [...cfg.live_log, t].slice(-60); await s.put('integrations', SET, cfg); return true;
  });
  if (!go) return 0;
  await send(x => x.deals === true, {...COPY.live(), url: '/store-next/', tag: 'live'}); return 1;
}

// Management: the switches, the exact wording, how many phones each reaches, and who ordered afterwards.
async function admin(body, t = now()) {
  return transaction(async s => {
    const cfg = await config(s);
    if (body?.on) { for (const k of KINDS) if (typeof body.on[k] === 'boolean') cfg.on[k] = body.on[k]; await s.put('integrations', SET, cfg); }
    const phones = await s.list('cust_push_subs'), since = t - 30 * DAY, orders = (await (s.listLite ? s.listLite('orders') : s.list('orders'))).filter(o => o.is_test === false && ['paid', 'shipped'].includes(o.status));
    const stats = Object.fromEntries(KINDS.map(k => [k, {sent: 0, ordered: 0}]));
    for (const p of await s.list('app_nudges')) {
      const a = await s.get('customers', p.id), mail = lower(a?.email);
      for (const l of p.log || []) { if (l.at < since || !stats[l.kind]) continue; stats[l.kind].sent++; if (orders.some(o => (o.customer_id === p.id || (mail && lower(o.customer?.email) === mail)) && o.created >= l.at && o.created <= l.at + RULES.back_days * DAY)) stats[l.kind].ordered++; }
    }
    stats.live.sent = cfg.live_log.filter(x => x >= since).length;
    return {on: cfg.on, phones: phones.length, reminders: phones.filter(x => x.reminders === true).length, deals: phones.filter(x => x.deals === true).length, stats, samples: Object.fromEntries(KINDS.map(k => [k, COPY[k](SAMPLE)]))};
  });
}
module.exports = {KINDS, RULES, COPY, config, pick, rhythm, arrived, tick, liveTick, liveOn, admin, first};
