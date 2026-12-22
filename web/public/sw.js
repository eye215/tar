// 앱 껍데기만 캐시한다. /api 응답(상담 내용)은 절대 저장하지 않는다.
const CACHE = 'byeolnyang-shell-v1'
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE)
  const res = await fetch('/', { cache: 'reload' })
  const html = await res.clone().text()
  await cache.put('/', res)
  await cache.addAll([...html.matchAll(/(?:src|href)="(\/(?:assets|icon)[^"]*)"/g)].map(m => m[1]).concat('/card-back.svg'))
  self.skipWaiting()
})()))
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(res => { if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put('/', copy))) } return res }).catch(() => caches.match('/')))
  } else if (/^\/(assets\/|icon|card-back)/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then(hit => hit ?? fetch(e.request).then(res => { if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))) } return res })))
  }
})
