// pawnstorm service worker (D14, D8; A24, A30).
//
// 1. Cross-origin isolation shim: static hosts such as GitHub Pages cannot send COOP/COEP headers,
//    which multi-threaded inference needs. This worker adds them to the app's own responses.
// 2. Offline app shell: every file of this site the page loads is kept in this browser's Cache
//    Storage and served from there, so after one visit the app opens and plays with the network
//    off. Online, a page load also refreshes the cached copy in the background (the next load gets
//    a new version). Offline, nothing is fetched at all.
//
// Requests to other origins (model downloads from Hugging Face, a local model server) are never
// touched: they go straight out, and model files are kept by the app itself, not here.
const SHELL = `pawnstorm-shell-${new URL(self.location.href).searchParams.get('v') ?? 'dev'}`;

// on install, keep every file of the build (listed by the build in precache.json; absent in dev)
self.addEventListener('install', (e) => e.waitUntil((async () => {
  try {
    const res = await fetch('precache.json', { cache: 'no-store' });
    if (res.ok) {
      const files = await res.json();
      const cache = await caches.open(SHELL);
      await cache.addAll(files.map((f) => new URL(f, self.registration.scope).href));
    }
  } catch { /* offline or no list: files are kept as the page loads them */ }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('pawnstorm-shell-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

function isolated(res) {
  if (res.status === 0 || res.type === 'opaqueredirect') return res;
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function fromNetwork(req, key) {
  const res = await fetch(req);
  if (res.ok && res.status === 200 && res.type === 'basic') {
    const cache = await caches.open(SHELL);
    await cache.put(key, res.clone());
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  // navigations (any query, hash routes) share one cached page: the app shell
  const key = req.mode === 'navigate' ? new Request(new URL(self.registration.scope).href) : req;
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const hit = await cache.match(key);
    if (hit) {
      // refresh the page itself in the background when online; hashed assets never change
      if (req.mode === 'navigate' && self.navigator.onLine) e.waitUntil(fromNetwork(req, key).catch(() => undefined));
      return isolated(hit);
    }
    return isolated(await fromNetwork(req, key));
  })());
});
