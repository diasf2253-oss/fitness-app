// @vitest-environment jsdom
/**
 * ensureFirstSync — a fresh device waits for its first sync before the app
 * shows, an already-synced device passes straight through, and an offline or
 * slow first open is never locked out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const meta = new Map()
vi.mock('./db', () => ({
  db: { tables: [], table: () => ({ where: () => ({ equals: () => ({ toArray: async () => [] }) }) }) },
  getMeta: async k => meta.get(k),
  setMeta: async (k, v) => { meta.set(k, v) },
}))
let token = null
vi.mock('../lib/supabase', () => ({ getAccessToken: () => token }))

const { ensureFirstSync, hasSyncedFor, syncShared } = await import('./sync')

beforeEach(() => { meta.clear(); token = null })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('hasSyncedFor', () => {
  it('needs a finished sync for this same account', async () => {
    expect(await hasSyncedFor(1)).toBe(false)
    meta.set('auth_user_id', 1)
    expect(await hasSyncedFor(1)).toBe(false)          // linked, never pulled
    meta.set('last_sync_at', '2026-12-20T10:00:00Z')
    expect(await hasSyncedFor(1)).toBe(true)
    expect(await hasSyncedFor(2)).toBe(false)          // someone else signed in
  })
})

describe('ensureFirstSync', () => {
  it('returns at once on a device that already synced for this account', async () => {
    meta.set('auth_user_id', 7); meta.set('last_sync_at', 'x')
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    expect(await ensureFirstSync(7)).toBe('already')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('runs and waits for the first full sync on a fresh device', async () => {
    token = 'tok'
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (String(url).includes('/api/auth/me')) return new Response(JSON.stringify({ id: 7, status: 'active' }))
      if (String(url).includes('/api/sync/pull')) {
        expect(String(url)).not.toContain('since=')     // a full pull, not incremental
        return new Response(JSON.stringify({ tables: {}, server_time: '2026-12-20T10:00:00Z' }))
      }
      throw new Error(`unexpected ${url}`)
    }))
    expect(await ensureFirstSync(7)).toBe('synced')
    expect(await hasSyncedFor(7)).toBe(true)
  })

  it('lets an offline / signed-out first open in instead of waiting', async () => {
    token = 'tok'
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    expect(await ensureFirstSync(7)).toBe('unreachable')
  })

})

describe('syncShared', () => {
  it('shares one pass between callers that arrive together', async () => {
    token = 'tok'
    const fetchSpy = vi.fn(async url => {
      if (String(url).includes('/api/auth/me')) return new Response(JSON.stringify({ id: 3, status: 'active' }))
      return new Response(JSON.stringify({ tables: {}, server_time: 't' }))
    })
    vi.stubGlobal('fetch', fetchSpy)
    const [a, b] = await Promise.all([syncShared(), syncShared()])
    expect(a).toBe(b)
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('/api/sync/pull'))).toHaveLength(1)
  })
})

// Last on purpose: its never-answering server leaves a pass running.
describe('ensureFirstSync — slow server', () => {
  it('gives up waiting after the time limit', async () => {
    vi.useFakeTimers()
    token = 'tok'
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))   // server never answers
    const p = ensureFirstSync(7, 5000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await p).toBe('timeout')
  })
})
