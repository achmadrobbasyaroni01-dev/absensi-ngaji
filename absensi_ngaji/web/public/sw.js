/* Service worker - Absensi Ngaji PWA
 *
 * Strategi aman:
 * - Navigasi same-origin: network-first, fallback cache shell (hanya app shell, TIDAK data pribadi).
 * - Aset statis same-origin (`/_next/static`, `/icons`, manifest, dll.): cache-first.
 * - Cross-origin (mis. Supabase API/Auth): TIDAK di-cache sama sekali.
 * - Permintaan non-GET: TIDAK di-cache.
 * - Permintaan dengan header Authorization: TIDAK di-cache.
 * - `/supabase-test` (server-rendered berisi info sesi user): TIDAK di-cache.
 * - Data aplikasi disimpan di IndexedDB, bukan Cache Storage API.
 */
const CACHE = 'absensi-ngaji-v4'
const PRECACHE = ['/login', '/icons/Icon-192.png', '/icons/Icon-512.png']

// Rute server-rendered yang bisa berisi data pribadi user — jangan simpan di cache.
const NO_CACHE_PATHS = ['/supabase-test']

function isNoCachePath(url) {
  return NO_CACHE_PATHS.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'))
}

function isStaticAsset(url) {
  if (url.pathname.startsWith('/_next/static/')) return true
  if (url.pathname.startsWith('/icons/')) return true
  if (url.pathname === '/sw.js') return true
  if (url.pathname === '/manifest.webmanifest' || url.pathname === '/manifest.json') return true
  if (url.pathname === '/favicon.ico') return true
  return false
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request

  // Hanya GET; jangan cache mutasi.
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Cross-origin (Supabase, CDN, dll.): biarkan browser, tidak simpan cache.
  if (url.origin !== self.location.origin) return

  // Jangan cache endpoint berisi data pribadi/sesi.
  if (isNoCachePath(url)) return

  // Jangan cache permintaan bertoken.
  if (request.headers.get('authorization')) return

  // Jangan cache payload data Next.js (RSC) — hanya shell statis + navigasi.
  if (request.headers.get('RSC') === '1' || request.headers.get('Next-Router-State-Tree')) return

  // Aset statis: cache-first.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached
        return fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined)
            }
            return response
          })
          .catch(() => cached ?? new Response('', { status: 504 }))
      })
    )
    return
  }

  // Navigasi: network-first, fallback ke shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Hanya simpan app shell, bukan halaman berisi data pribadi server-rendered.
          if (response.ok && !isNoCachePath(url)) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined)
          }
          return response
        })
        .catch(async () => {
          // Hanya sajikan respons tersimpan untuk URL yang SAMA.
          // Menyajikan shell rute lain (khususnya /login) membuat halaman login
          // langsung me-redirect ke dashboard dan menghasilkan loop
          // login <-> dashboard saat berpindah menu.
          const cached = await caches.match(request)
          if (cached) return cached
          return new Response(
            '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sedang offline</title></head><body style="font-family:system-ui,sans-serif;padding:24px;color:#111827"><h1 style="font-size:18px">Sedang offline</h1><p style="font-size:14px;color:#4b5563">Halaman ini belum tersimpan di perangkat. Buka aplikasi sekali saat online, lalu coba lagi.</p></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
        })
    )
    return
  }

  // Selain itu: jangan cache (default ke jaringan). Data pribadi tidak disimpan di cache.
  // Tetap coba cache shell bila offline untuk aset yang sama-origin.
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(request)
      return cached ?? new Response('', { status: 504 })
    })
  )
})
