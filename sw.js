// Offline support. The page is always asked for online first, so a new version shows up
// as soon as there is a network; the saved copy is used when there is none, or after 3 seconds.
// Change the number in PAGES only if the list of FILES changes.
const PAGES = 'pantry-pages-1', PHOTOS = 'pantry-photos-1', MAX_PHOTOS = 200;
const FILES = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const HOME = new URL('./', self.location).href;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(PAGES).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('pantry-') && k !== PAGES && k !== PHOTOS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const update = async (key, request) => {
  const res = await fetch(request, { cache: 'no-cache' });
  if (res.ok && !res.redirected) await (await caches.open(PAGES)).put(key, res.clone());
  return res;
};
const page = async e => {
  const online = update(HOME, HOME);
  e.waitUntil(online.catch(() => {}));                       // keep saving even if the copy is shown first
  const slow = new Promise(r => setTimeout(r, 3000));
  const first = await Promise.race([online.catch(() => null), slow]);
  if (first?.ok) return first;
  return await caches.match(HOME, { cacheName: PAGES }) ?? online;
};
const file = async e => {
  const saved = await caches.match(e.request, { cacheName: PAGES }), online = update(e.request, e.request);
  e.waitUntil(online.catch(() => {}));
  return saved ?? online;
};
// Photos are saved only when the server allows a readable copy: unreadable ones count
// for several MB each in Chrome's storage quota.
const photo = async e => {
  const cache = await caches.open(PHOTOS), url = e.request.url, saved = await cache.match(url);
  if (saved) return saved;
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(cache.put(url, copy).then(() => cache.keys()).then(keys => Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PHOTOS)).map(k => cache.delete(k)))).catch(() => {}));
    }
    return res;
  } catch { return fetch(e.request); }
};

self.addEventListener('fetch', e => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== 'GET') return;
  if (r.mode === 'navigate') { if ([HOME, HOME + 'index.html'].includes(url.origin + url.pathname)) e.respondWith(page(e)); }
  else if (FILES.slice(1).some(f => new URL(f, HOME).href === url.href)) e.respondWith(file(e));
  else if (r.destination === 'image' && /(^|\.)open(food|beauty|petfood|products)facts\.org$/.test(url.hostname)) e.respondWith(photo(e));
  // Everything else, product lookups included, goes straight to the network
});
