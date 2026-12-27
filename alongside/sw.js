// Keeps the app shell on the device so it opens fast and installs as an app.
const CACHE = 'alongside-v1'
self.addEventListener('install', e => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)
  if (url.origin !== location.origin && !fonts) return
  // Pages and code: try the network first so updates show up, fall back to the copy on the device.
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone()
          caches.open(CACHE).then(c => c.put(req, copy))
        }
        return res
      })
      .catch(() => caches.match(req, {ignoreSearch: true}))
  )
})
