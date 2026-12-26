// Offline copies of /exercise-videos/, including the byte ranges Safari asks for.
// Load it at the top of sw.js:  importScripts('/sw-exercise-videos.js')
const EXERCISE_VIDEO_CACHE = 'exercise-videos-2'

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith('/exercise-videos/')
  ) return
  event.stopImmediatePropagation() // sw.js must not answer the same request again
  event.respondWith(exerciseVideo(event.request, url.origin + url.pathname))
})

async function exerciseVideo(request, key) {
  const cache = await caches.open(EXERCISE_VIDEO_CACHE)
  let file = await cache.match(key)
  if (!file) {
    file = await fetch(key) // the whole file, whatever range was asked for
    const type = file.headers.get('content-type') || ''
    // A missing file can come back as the app's index.html: never keep that.
    if (file.status !== 200 || !/^(video|image)\/|^application\/json/.test(type)) return file
    await cache.put(key, file.clone())
  }

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '')
  if (!range || (!range[1] && !range[2])) return file

  const body = await file.blob()
  const last = body.size - 1
  const start = range[1] ? Number(range[1]) : Math.max(0, body.size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), last) : last
  if (start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${body.size}` } })
  }
  const headers = new Headers(file.headers) // keeps ETag and Last-Modified, which players compare between ranges
  headers.set('Content-Range', `bytes ${start}-${end}/${body.size}`)
  headers.set('Content-Length', String(end - start + 1))
  headers.set('Accept-Ranges', 'bytes')
  return new Response(body.slice(start, end + 1), { status: 206, headers })
}
