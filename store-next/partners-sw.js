// Glow Partners app (6 Dec 2026): new-sale alerts on the affiliate's phone, speed on a slow signal, and a no-signal screen.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = {title: 'Glow Influencers', body: e.data ? e.data.text() : ''}; }
  e.waitUntil((async () => {
    await self.registration.showNotification(m.title || 'Glow Influencers', {body: m.body || '', tag: m.tag || undefined, icon: '/img/store-app-192.png', badge: '/img/store-app-192.png', data: {url: m.url || '/store-next/partners.html?app=1'}});
    if (self.navigator && 'setAppBadge' in self.navigator) { try { const n = (await self.registration.getNotifications()).length; await self.navigator.setAppBadge(n); } catch {} }
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/store-next/partners.html?app=1', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const c of all) { if (c.url.includes('/store-next/partners') && 'focus' in c) { await c.focus(); return; } }
    return self.clients.openWindow(url);
  })());
});
const OFFLINE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Glow Influencers</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf7f2;font:17px -apple-system,system-ui,sans-serif;color:#1b1b1b;text-align:center}h1{font-size:22px;margin:0 0 8px}p{color:#6b6457;margin:0 0 22px;padding:0 30px}button{background:#141414;color:#fff;border:0;border-radius:12px;padding:14px 26px;font:600 16px system-ui}</style><div><h1>No connection</h1><p>Glow Influencers needs the internet. Check your Wi-Fi or signal.</p><button onclick="location.reload()">Try again</button></div>';
// Speed (Jonah, 6 Dec 2026: "Face ID + speed"). The app's own files (scripts, styles, fonts, icons, photos) still come from
// the network every time, so a change shows at once; but when the signal is slow or gone, this phone's last copy is used
// after 2.5 seconds, so the app still opens. Pages, prices, stock and orders are never cached.
const FILES = 'glow-files-v1', STATIC = /^\/(store-next\/(app\.js|influencers\.js|styles\.css|language\.js|referral\.js|pace\.js|brand-zader\.css|vendor\/[\w.-]+)|img\/[\w\/.-]+\.(png|jpe?g|webp|svg)|fonts\/[\w\/.-]+)$/;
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
