const CACHE = 'yijian-__BUILD_VERSION__';
const PRECACHE = /*__PRECACHE__*/[];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('yijian-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => {
  if (event.data?.type !== 'PREPARE_OFFLINE' || !event.ports[0]) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      const response = await fetch('/engines/manifest.json');
      if (!response.ok) throw new Error('无法获取引擎清单');
      const manifest = await response.clone().json();
      const paths = manifest.map(asset => asset.path);
      paths.push('/engines/pikafish/worker.js', '/licenses/GPL-3.0.txt', '/licenses/NNUE-License.txt', '/licenses/THIRD-PARTY.txt', '/licenses/chess-js.txt', '/licenses/react.txt', '/licenses/lucide.txt');
      await cache.addAll(paths);
      await cache.put('/engines/manifest.json', response);
      event.ports[0].postMessage({ ok: true });
    } catch (error) { event.ports[0].postMessage({ ok: false, error: String(error) }); }
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      const path = new URL(request.url).pathname;
      if (response.ok && (path.startsWith('/engines/') || path.startsWith('/assets/') || path.startsWith('/licenses/'))) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      if (request.mode === 'navigate') return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
      throw error;
    }
  })());
});
