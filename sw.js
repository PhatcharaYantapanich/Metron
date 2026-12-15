// Metron service worker — offline app shell + notification clicks.
// Kairos has its own worker at …/Kairos/ on the same site: cache names start with 'metron-' so the
// two never clear each other's copies.
const VERSION = '202612150426';
const SHELL = `metron-shell-${VERSION}`;
const RUNTIME = 'metron-runtime';
const ASSETS = ['./', 'index.html', `app.js?v=${VERSION}`, `app.css?v=${VERSION}`, `config.js?v=${VERSION}`, 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'badge-96.png', 'icon.svg', 'ai-QNRYIS57.js', 'apps-ZQGILTNM.js', 'chunk-5G5XCBNE.js', 'chunk-F5SQ77CK.js', 'chunk-HVAX6JMZ.js', 'chunk-IEVMN5QU.js', 'chunk-MEMXJX34.js', 'chunk-NBH7H5TH.js', 'chunk-NCDU6MOR.js', 'chunk-O7NOJQQS.js', 'chunk-OAEEGGX2.js', 'chunk-OKTM7X2D.js', 'chunk-UB7LIJ56.js', 'chunk-WOT6VMZA.js', 'chunk-ZHJOA5KO.js', 'cloud-UNOZ2OMP.js', 'index.esm-LDREX42H.js', 'index.esm-TI5LQOE5.js', 'index.esm-YNXKZZ3P.js', 'money-MAEFZS5V.js', 'notifs-GV5GS23J.js', 'parse-BTNPDKIQ.js', 'state-2BFH3LGU.js', 'state-TW4M5CSF.js'];

self.addEventListener('install', (e) => {
  // one missing file must not leave the whole offline copy empty (addAll is all-or-nothing)
  e.waitUntil(caches.open(SHELL).then((c) => Promise.allSettled(ASSETS.map((a) => c.add(new Request(a, { cache: 'reload' }))))).catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('metron-shell-') && k !== SHELL).map((k) => caches.delete(k)));
    // drop old build chunks from the runtime cache (they would pile up with every update)
    try {
      const rt = await caches.open(RUNTIME);
      const keep = new Set(ASSETS.map((a) => new URL(a, self.registration.scope).pathname));
      for (const req of await rt.keys()) { const u = new URL(req.url); if (u.origin === self.location.origin && /\/(App|chunk|cloud|index\.esm|[a-z]+)-[A-Z0-9]{8}\.js$/.test(u.pathname) && !keep.has(u.pathname)) await rt.delete(req); }
    } catch {}
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data?.type === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // never cache API / auth traffic
  if (/googleapis\.com$|google\.com$|firebaseio|firestore|identitytoolkit|securetoken|gstatic\.com$/.test(url.hostname) && !/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return;
  if (url.pathname.includes('/__/auth/')) return;
  // fonts: cache-first
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(RUNTIME).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // navigations: network-first, fall back to the cached shell (offline)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => { if (res.ok) caches.open(SHELL).then((c) => c.put('index.html', res.clone())); return res; })
      .catch(async () => (await caches.match('index.html')) || (await caches.match('./'))));
    return;
  }
  // app assets: cache-first (versioned), then network
  e.respondWith(caches.match(req, { ignoreSearch: false }).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok && url.pathname.match(/\.(png|webp|svg|js|css|webmanifest)$/)) caches.open(RUNTIME).then((c) => c.put(req, res.clone()));
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }))));
});

// a tap on a money reminder: focus Metron (or open it) on the page the reminder points to
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data || {}).url || './';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = all.find((c) => new URL(c.url).pathname.startsWith(new URL(self.registration.scope).pathname)) || null;
    if (client) {
      await client.focus();
      client.postMessage({ type: 'open-url', url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
