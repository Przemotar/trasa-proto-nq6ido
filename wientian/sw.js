// Offline for a live map-first guide. The page fills one cache per version (proto.js, "keep"), the worker serves from it.
// Files carry their content hash in the name or the query, so any cache of this guide that has the URL is right.
// The page itself is network-first (4 s), so a new version is seen at once online; offline the last complete version opens.
const PRE = 'live:' + new URL(self.registration.scope).pathname + ':';
const mine = async () => (await caches.keys()).filter((k) => k.startsWith(PRE)).sort().reverse();
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
async function stored(url) { for (const k of await mine()) { const r = await (await caches.open(k)).match(url); if (r) return r; } return null; }
async function page() {
  const all = await mine();
  for (const k of all) { const c = await caches.open(k); if (await c.match('complete')) { const r = await c.match('./'); if (r) return r; } }
  return stored('./');
}
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== self.location.origin || !u.href.startsWith(self.registration.scope) || u.searchParams.has('net')) return;
  if (q.mode === 'navigate') {
    e.respondWith((async () => {
      const net = fetch(q, { cache: 'no-store' }).then((r) => (r.ok ? r : Promise.reject(new Error(r.status))));
      try { return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]); } catch (err) { return (await page()) || net.catch(() => Response.error()); }
    })());
    return;
  }
  e.respondWith(stored(q.url).then((r) => r || fetch(q)));
});
