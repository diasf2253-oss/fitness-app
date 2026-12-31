/** public/sw.js: opening the app must not wait for a slow network. */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const code = readFileSync('public/sw.js', 'utf8')
let handlers, store, network

/** Open the app through the real fetch handler; network = [ms, answer | Error]. */
function open() {
  let answer
  const pending = []
  handlers.fetch({
    request: { url: 'https://app.test/health', method: 'GET', mode: 'navigate' },
    respondWith: p => { answer = p },
    waitUntil: p => pending.push(p),
  })
  return { answer, saved: () => Promise.all(pending) }
}
const page = text => ({ ok: true, text, clone: () => page(text) })

beforeEach(() => {
  vi.useFakeTimers()
  handlers = {}; store = new Map()
  const cache = { put: async (k, v) => { store.set(k, v) } }
  const self = { location: { origin: 'https://app.test' }, addEventListener: (name, fn) => { handlers[name] = fn } }
  const caches = { open: async () => cache, match: async k => store.get(k) }
  const fetch = () => new Promise((resolve, reject) => {
    const [ms, result] = network
    setTimeout(() => (result instanceof Error ? reject(result) : resolve(result)), ms)
  })
  new Function('self', 'caches', 'fetch', 'importScripts', code)(self, caches, fetch, () => {})
})
afterEach(() => { vi.useRealTimers() })

it('shows the newest version when the network is quick', async () => {
  store.set('/', page('old')); network = [100, page('new')]
  const { answer } = open()
  await vi.advanceTimersByTimeAsync(100)
  expect((await answer).text).toBe('new')
})

it('shows the saved copy when it is slow, and keeps the late answer for next time', async () => {
  store.set('/', page('old')); network = [8000, page('new')]
  const { answer, saved } = open()
  await vi.advanceTimersByTimeAsync(1300)
  expect((await answer).text).toBe('old')
  await vi.advanceTimersByTimeAsync(8000)
  await saved()
  expect(store.get('/').text).toBe('new')
})

it('opens offline', async () => {
  store.set('/', page('old')); network = [10, new Error('offline')]
  const { answer } = open()
  await vi.advanceTimersByTimeAsync(10)
  expect((await answer).text).toBe('old')
})

it('waits for the network on a first visit', async () => {
  network = [8000, page('new')]
  const { answer } = open()
  await vi.advanceTimersByTimeAsync(8000)
  expect((await answer).text).toBe('new')
})
