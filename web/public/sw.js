// Keeps the app shell available offline. Built assets are cached forever because their names change on every build.
const SHELL = 'cc-gui-shell-v5'

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png', '/fonts/HostGrotesk-Variable.woff2', '/fonts/FragmentMono-Regular.woff2'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/ws') return
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone()
      if (res.ok) caches.open(SHELL).then(c => c.put(e.request, copy))
      return res
    })))
    return
  }
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(res => {
      const copy = res.clone()
      if (res.ok) e.waitUntil(copy.text().then(html => saveShell(html, res.headers)))
      return res
    }).catch(() => caches.match('/')))
    return
  }
  // Fonts, icons and the manifest rarely change: answer from the cache, then refresh it.
  if (url.pathname.startsWith('/fonts/') || /^\/(icon-[\w-]+\.png|manifest\.webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.open(SHELL).then(c => c.match(e.request).then(hit => {
      const net = fetch(e.request).then(res => { if (res.ok) c.put(e.request, res.clone()); return res })
      return hit || net
    })))
  }
})

// Keep the page for offline use, and drop built files the new page no longer uses, so the
// cache does not grow with every build.
async function saveShell (html, headers) {
  const c = await caches.open(SHELL)
  await c.put('/', new Response(html, { headers }))
  const used = new Set(Array.from(html.matchAll(/\/assets\/[^"']+/g), m => m[0]))
  for (const req of await c.keys()) {
    const p = new URL(req.url).pathname
    if (p.startsWith('/assets/') && !used.has(p)) await c.delete(req)
  }
}

self.addEventListener('notificationclick', e => {
  e.notification.close()
  // Focus the open app. If it cannot be focused, for example because Android has put it away,
  // open it again.
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of list) {
      try {
        if ('focus' in c) return await c.focus()
      } catch {}
    }
    return self.clients.openWindow(new URL('/', self.location.origin).href)
  })())
})
