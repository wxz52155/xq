const CACHE = 'yijian-__BUILD_VERSION__';
const PRECACHE = /*__PRECACHE__*/[];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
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
      const audioResponse = await fetch('/audio/manifest.json');
      if (!audioResponse.ok) throw new Error('无法获取音效清单');
      const audioManifest = await audioResponse.clone().json();
      const paths = [...manifest.map(asset => asset.path), ...audioManifest.assets.map(asset => asset.path), '/audio/ATTRIBUTION.txt'];
      paths.push('/engines/pikafish/worker.js', '/licenses/GPL-3.0.txt', '/licenses/NNUE-License.txt', '/licenses/THIRD-PARTY.txt', '/licenses/chess-js.txt', '/licenses/react.txt', '/licenses/lucide.txt');
      await cache.addAll(paths);
      await cache.put('/engines/manifest.json', response);
      await cache.put('/audio/manifest.json', audioResponse);
      event.ports[0].postMessage({ ok: true });
    } catch (error) { event.ports[0].postMessage({ ok: false, error: String(error) }); }
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin || new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) {
      // Safari media playback requests byte ranges; offline assets are full 200s.
      const range = request.headers.get('Range');
      if (range && new URL(request.url).pathname.startsWith('/audio/') && cached.status === 200) {
        const bytes = await cached.arrayBuffer(), match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (match && (match[1] || match[2])) {
          const start = match[1] ? Number(match[1]) : Math.max(0, bytes.byteLength - Number(match[2]));
          const end = match[1] && match[2] ? Math.min(Number(match[2]), bytes.byteLength - 1) : bytes.byteLength - 1;
          if (start > end || start >= bytes.byteLength) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.byteLength}` } });
          const headers = new Headers(cached.headers);
          headers.set('Content-Range', `bytes ${start}-${end}/${bytes.byteLength}`);
          headers.set('Content-Length', String(end - start + 1)); headers.set('Accept-Ranges', 'bytes');
          return new Response(bytes.slice(start, end + 1), { status: 206, headers });
        }
        return new Response(bytes, { headers: cached.headers });
      }
      return cached;
    }
    try {
      const response = await fetch(request);
      const path = new URL(request.url).pathname;
      if (response.status === 200 && (path.startsWith('/engines/') || path.startsWith('/assets/') || path.startsWith('/licenses/') || path.startsWith('/audio/'))) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      if (request.mode === 'navigate') return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
      throw error;
    }
  })());
});
