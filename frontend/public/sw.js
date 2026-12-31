/**
 * Service worker — versioned offline app shell (P2/P5).
 *
 * Makes the installed PWA open and run with no server reachable. The key is
 * PRE-caching the app's code at install time: we fetch index.html, parse out
 * its hashed JS/CSS URLs, add every page's own file (/precache.json, written by
 * the build), and cache them all up front. (The previous version
 * only cached '/', so with the server off the page loaded but its JavaScript
 * bundle was missing → "load failed".) In local-first mode the data comes
 * from IndexedDB, so with the shell + code cached the app is fully standalone.
 * /api/* is never cached: reads reach a live server or are answered locally.
 *
 * Releases: bump VERSION (the "tracker 1.0.x" scheme). A new worker installs
 * on the next online open, precaches, drops old caches on activate, and takes
 * over.
 *
 * Push: the server sends a "rest over" push when a rest timer ends (see
 * backend/app/services/push.py) — it arrives here even with the phone locked
 * and the app closed. iOS requires every push to show a notification.
 */
// Exercise clips: own cache + the partial requests Safari makes for video.
// Must load before the fetch handler below (it answers /exercise-videos/ itself).
importScripts('/sw-exercise-videos.js')

const VERSION = 'tracker-1.0.29'

// How long opening the app waits for the network before using the saved copy
const SHELL_WAIT_MS = 1200

// How-to steps of the exercises (public/exercise-media/) are cached
// as they are seen, in their own cache so a release doesn't throw them away.
// The food databases (public/foods/) share it: their names carry a version.
// Bump the number when REPDB_COMMIT changes in scripts/fetch-exercise-media.mjs.
const MEDIA_CACHE = 'exercise-media-2'

// The font (Inter, from Google): kept so text looks the same offline. This
// address must be the one in index.html.
const FONT_CACHE = 'fonts-1'
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,300..700&display=swap'
const FONT_HOSTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']

// The style sheet lists one file per alphabet; our languages need the Latin ones.
async function saveFont() {
  const cache = await caches.open(FONT_CACHE)
  const res = await fetch(FONT_CSS)
  if (!res.ok) return
  const css = await res.clone().text()
  await cache.put(FONT_CSS, res)
  const files = [...css.matchAll(/\/\* latin(?:-ext)? \*\/[^}]*?url\((https:[^)]+)\)/g)].map((m) => m[1])
  await cache.addAll([...new Set(files)])
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION)
    const font = saveFont().catch(() => { /* saved on a later visit instead */ })
    try {
      // Precache the shell + every hashed asset it references, so ONE online
      // visit makes the whole app launchable offline.
      const res = await fetch('/', { cache: 'reload' })
      const html = await res.clone().text()
      await cache.put('/', res)
      const urls = new Set(['/manifest.webmanifest'])
      for (const m of html.matchAll(/(?:src|href)="(\/[^"']+\.(?:js|css))"/g)) {
        urls.add(m[1])
      }
      await cache.addAll([...urls])
      // The pages are files of their own (the build lists them, vite.config.js)
      const list = await (await fetch('/precache.json', { cache: 'reload' })).json()
      await cache.addAll(list.filter((u) => !urls.has(u)))
    } catch (e) {
      // Best-effort: the fetch handler still cache-fills on later online visits.
    }
    await font
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k !== VERSION && ![MEDIA_CACHE, FONT_CACHE, EXERCISE_VIDEO_CACHE].includes(k)).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)

  // Data is never served from HTTP cache — the app handles offline itself
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) return

  // App navigation: freshest shell when online, cached shell when not, or when
  // the network takes too long (weak signal in a gym). The answer that comes
  // late is still saved, for the next opening.
  if (event.request.mode === 'navigate') {
    const fresh = fetch(event.request).then(async (resp) => {
      if (resp.ok) await (await caches.open(VERSION)).put('/', resp.clone())
      return resp
    })
    event.waitUntil(fresh.catch(() => {}))
    event.respondWith((async () => {
      const saved = await caches.match('/')
      if (!saved) return fresh
      const late = new Promise((resolve) => setTimeout(() => resolve(saved), SHELL_WAIT_MS))
      return Promise.race([fresh.catch(() => saved), late])
    })())
    return
  }

  // Exercise media: cache-first in its own cache. A missing file is answered
  // with the app's HTML page (SPA fallback), so check the type before keeping.
  if (url.origin === self.location.origin && /^\/(exercise-media|foods)\//.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA_CACHE)
      const hit = await cache.match(event.request)
      if (hit) return hit
      const resp = await fetch(event.request)
      const type = resp.headers.get('content-type') || ''
      if (resp.ok && /^(image\/|application\/json)/.test(type)) {
        event.waitUntil(cache.put(event.request, resp.clone()))
      }
      return resp
    })())
    return
  }

  // The font: the saved copy first; the style sheet is refreshed behind it.
  if (FONT_HOSTS.includes(url.origin)) {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE)
      const hit = await cache.match(event.request, { ignoreVary: true })
      const fresh = () => fetch(event.request).then(async (resp) => {
        if (resp.ok) await cache.put(event.request, resp.clone())
        return resp
      })
      if (!hit) return fresh()
      if (url.origin === FONT_HOSTS[0]) event.waitUntil(fresh().catch(() => {}))
      return hit
    })())
    return
  }

  // Same-origin assets: cache-first (hashed filenames make this safe),
  // caching new ones as they're fetched
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then(
        (hit) => hit || fetch(event.request).then((resp) => {
          if (resp.ok) {
            const copy = resp.clone()
            caches.open(VERSION).then((cache) => cache.put(event.request, copy))
          }
          return resp
        })
      )
    )
  }
})

// "Rest over" (and any future) push → show it. `tag` makes a newer rest
// alert replace an older one instead of stacking up.
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { /* plain text push */ }
  const title = data.title || 'Rest over'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.type || 'rest-done',
    renotify: true,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: '/workout' },
  }))
})

// Tapping the notification brings the app forward on the workout.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || '/workout'
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus()
        if ('navigate' in client && !new URL(client.url).pathname.startsWith(target)) {
          try { await client.navigate(target) } catch (e) { /* not controlled yet */ }
        }
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})
