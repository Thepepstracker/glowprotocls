// Glow Admin phone app (Jonah, 14 Nov 2026). New-order alerts, the red number on the app icon, a heads-up to the open app
// (it plays the Glow bell and refreshes Today), and a friendly screen when there is no signal. Pages are never cached,
// so the dashboard is always the live one.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = {title: 'New order', body: e.data ? e.data.text() : ''}; }
  e.waitUntil((async () => {
    if (Number.isInteger(m.badge) && self.navigator && 'setAppBadge' in self.navigator) { try { m.badge > 0 ? await self.navigator.setAppBadge(m.badge) : await self.navigator.clearAppBadge(); } catch {} }
    const open = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const c of open) c.postMessage({type: 'glow-order', ...m});
    await self.registration.showNotification(m.title || 'New order', {
      body: m.body || '', tag: m.tag || undefined, renotify: true, icon: '/img/admin-app-192.png', badge: '/img/admin-app-192.png',
      data: {url: m.url || '/store-next/admin'}
    });
  })());
});
// Tap a notification → the exact place in the app it is about (Jonah, 13 Dec 2026). An open app gets the link and moves
// there itself (no reload, works when only the #part differs). With no app open, the app opens on that link; pages outside
// the app (Packing Check, Live) open through /store-next/admin?go=… so they stay inside the home-screen app.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const t = new URL(e.notification.data?.url || '/store-next/admin', self.location.origin);
  const path = t.origin === self.location.origin ? t.pathname + t.search + t.hash : '/store-next/admin';
  const inApp = path.startsWith('/store-next/admin');
  const openUrl = new URL(inApp ? path : '/store-next/admin?go=' + encodeURIComponent(path), self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const mine = all.filter(c => new URL(c.url).origin === self.location.origin);
    const c = mine.find(x => x.url.includes('/store-next/admin')) || mine.find(x => x.url.includes('/store-next/packing.html'));
    if (c) { try { await c.focus(); } catch {} c.postMessage({type: 'glow-open', url: path}); return; }
    if (mine[0] && 'navigate' in mine[0]) { try { await mine[0].focus(); return await mine[0].navigate(openUrl); } catch {} }
    return self.clients.openWindow(openUrl);
  })());
});
// No signal: show a simple page with a Try again button instead of the browser's error.
const OFFLINE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Glow Admin</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf7f2;font:17px -apple-system,system-ui,sans-serif;color:#1b1b1b;text-align:center}img{width:84px;height:84px;border-radius:20px;margin-bottom:18px}h1{font-size:22px;margin:0 0 8px}p{color:#6b6457;margin:0 0 22px;padding:0 30px}button{background:#141414;color:#fff;border:0;border-radius:12px;padding:14px 26px;font:600 16px system-ui}</style><div><img src="/img/admin-app-192.png" alt=""><h1>No connection</h1><p>Glow Admin needs the internet. Check your Wi-Fi or signal.</p><button onclick="location.reload()">Try again</button></div>';
// Speed (Jonah, 6 Dec 2026: "Face ID + speed"). The app's own files (scripts, styles, fonts, icons, photos) still come from
// the network every time, so a change shows at once; but when the signal is slow or gone, this phone's last copy is used
// after 2.5 seconds, so the app still opens. Pages, prices, stock and orders are never cached.
const FILES = 'glow-files-v1', STATIC = /^\/(store-next\/(app\.js|styles\.css|language\.js|referral\.js|pace\.js|brand-zader\.css|vendor\/[\w.-]+)|img\/[\w\/.-]+\.(png|jpe?g|webp|svg)|fonts\/[\w\/.-]+)$/;
function fileFirst(req) {
  return new Promise(resolve => {
    let done = false; const cached = caches.open(FILES).then(c => c.match(req)).catch(() => null);
    const t = setTimeout(async () => { const c = await cached; if (c && !done) { done = true; resolve(c); } }, 2500);
    fetch(req).then(r => { if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(FILES).then(c => c.put(req, copy)).catch(() => {}); } clearTimeout(t); if (!done) { done = true; resolve(r); } })
      .catch(async () => { clearTimeout(t); const c = await cached; if (!done) { done = true; resolve(c || Response.error()); } });
  });
}
const isFile = req => { if (req.method !== 'GET') return false; const u = new URL(req.url); return u.origin === self.location.origin && STATIC.test(u.pathname) && !u.search; };
self.addEventListener('fetch', e => {
  if (isFile(e.request)) return e.respondWith(fileFirst(e.request));
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, {headers: {'Content-Type': 'text/html; charset=utf-8'}})));
});
