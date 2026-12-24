'use strict';
// A personal link that signs a customer in (Jonah, 23 Dec 2026: "they open the app and it automatically logs them in from the
// email being sent to their inbox"). Only the inbox it was sent to has the link, so opening it proves the email address the
// same way a password-setup email does.
//
// An iPhone home-screen app keeps its own sign-in, apart from Safari. So the link travels three ways, and any one is enough:
//   1. Tapping "Get the app" signs the browser in. Newer iPhones copy that sign-in into the app when it is added.
//   2. The page's app manifest starts the app at a address that carries the link (tools/sevalla/server.cjs).
//   3. The page address itself carries it, for phones that save the page instead of the manifest.
//
// Safety: 32 random bytes, only the hash is stored, 14 days, once in an app and at most 3 times in a browser. Opening the
// link never uses it up (mail scanners open links): it takes a tap in the browser, or a real home-screen app. A link sent
// before the customer changed their password stops working.
const crypto = require('node:crypto');
const accounts = require('./customer-accounts.cjs'), brands = require('./brands.cjs'), {transaction} = require('./store-db.cjs');
const now = () => Math.floor(Date.now() / 1000), DAY = 86400;
const KIND = 'app_links', LASTS = 14 * DAY, WEB_USES = 3, STAY = 90 * DAY, TOKEN = /^[A-Za-z0-9_-]{43}$/;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const GONE = 'This link was already used or has expired. Sign in with the email you order with.';

// Inside a transaction. Returns the address to put in the email.
async function create(s, {email, name, reason}) {
  const address = accounts.email(email), id = accounts.hash(address), token = crypto.randomBytes(32).toString('base64url');
  const a = await s.get('customers', id);
  await s.put(KIND, accounts.hash(token), {id: accounts.hash(token), customer_id: id, email: address, name: String(name || '').slice(0, 150), reason,
    // Set only for an account that already had a password or sign-in, so changing it cancels the link.
    version: a?.verified ? a.auth_version || 0 : null, created: now(), expires: now() + LASTS, app: null, web: 0});
  return 'https://glowglps.com/store-next/?hi=' + token;
}
// Someone signed in on the website taps "Watch it in the app": give them the same kind of link for their own account.
async function mine(h) {
  if (brands.fromHeaders(h).id !== 'glow') fail('Not available here.', 404);
  const who = await transaction(s => accounts.session(s, h, true));
  await accounts.rate('app-link-new', who.id, 10, 3600);
  return {status: 200, headers: {}, body: {path: await transaction(async s => new URL(await create(s, {email: who.email, name: who.name, reason: 'website'}))).then(u => u.pathname + u.search)}};
}
async function redeem(body, h) {
  const token = String(body.token || ''), app = body.where === 'app';
  if (brands.fromHeaders(h).id !== 'glow') fail('Not available here.', 404);
  if (!TOKEN.test(token)) fail(GONE, 410);
  await accounts.rate('app-link', String(h['x-nf-client-connection-ip'] || h['x-forwarded-for'] || 'local').split(',')[0].trim(), 30, 900);
  return transaction(async s => {
    const r = await s.get(KIND, accounts.hash(token)), here = await accounts.session(s, h);
    // Already signed in here: keep that. If it is the same person, this app has what it needs and the link is spent.
    if (here) {
      if (r && app && !r.app && here.id === r.customer_id) { r.app = now(); await s.put(KIND, r.id, r); await seen(s, here); }
      return {status: 200, headers: {}, body: {ok: true, kept: true}};
    }
    if (!r || r.expires <= now() || (app ? r.app : r.web >= WEB_USES)) fail(GONE, 410);
    let a = await s.get('customers', r.customer_id);
    if (r.version !== null && (!a || (a.auth_version || 0) !== r.version)) fail(GONE, 410);
    if (!a) a = {id: r.customer_id, email: r.email, name: r.name, created: now(), verified: false, auth_version: 0, password: null, signup: {via: 'app_link', at: now()}};
    if (!a.verified) { a.verified = true; a.verified_at = a.verified_at || now(); a.auth_version = (a.auth_version || 0) + 1; delete a.setup; }
    if (!a.name && r.name) a.name = r.name;
    await s.put('customers', a.id, a);
    if (app) { r.app = now(); await seen(s, a); } else r.web++;
    await s.put(KIND, r.id, r);
    // These customers may have no password yet, so this sign-in lasts 90 days instead of 7.
    return {status: 200, headers: {'Set-Cookie': await accounts.newSession(s, a, STAY)}, body: {ok: true}};
  });
}
// Remember who has the app, so an email about getting the app leaves them out. Once a day is enough.
async function seen(s, a) { if ((a.app_seen_at || 0) > now() - DAY) return; a.app_seen_at = now(); await s.put('customers', a.id, a); }
async function hasApp(s) {
  const ids = new Set((await s.list('cust_push_subs')).map(x => x.customer_id).filter(Boolean));
  for (const c of await s.list('customers')) if (c.app_seen_at) ids.add(c.id);
  return ids;
}
module.exports = {create, mine, redeem, seen, hasApp, TOKEN, KIND};
