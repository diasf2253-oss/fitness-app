// @vitest-environment jsdom
/**
 * Sync must never lose what a person did: changes made during an upload,
 * deletions, rows the server refused, and everything else when one push fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db', () => import('./testDb'))
vi.mock('../lib/supabase', () => ({ getAccessToken: () => 'token' }))
const { db, getMeta, reset, setMeta } = await import('./testDb')
const { countUnsent, syncNow, withOverlap } = await import('./sync')
const { dispatchLocal } = await import('./api')

const api = async (path, method = 'GET', body) =>
  (await dispatchLocal(path, { method, body: body && JSON.stringify(body) })).result

let pushes, pulls, onPush, pullTables
beforeEach(async () => {
  reset()
  pushes = []; pulls = []; pullTables = {}
  onPush = async () => ({})
  vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
    url = String(url)
    if (url.includes('/auth/me')) return Response.json({ id: 1, status: 'active' })
    if (url.includes('/sync/push')) {
      const { tables } = JSON.parse(opts.body)
      pushes.push(tables)
      const extra = await onPush(tables)
      if (extra instanceof Response) return extra
      return Response.json({ counts: Object.fromEntries(Object.keys(tables).map(k => [k, {}])), ...extra })
    }
    pulls.push(url)
    return Response.json({ tables: pullTables, server_time: '2026-12-30T12:00:00.000000' })
  }))
})

const set = (uuid, updated_at, more) => ({ uuid, session_exercise_uuid: 'se', updated_at, _dirty: 1, ...more })
const dirty = async table => (await db[table].where('_dirty').equals(1).toArray()).map(r => r.uuid)

describe('a slow server', () => {
  const slowServer = () => {
    vi.useFakeTimers()
    const fast = fetch
    vi.stubGlobal('fetch', (url, opts) => new Promise((resolve, reject) => {
      opts.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      setTimeout(() => resolve(fast(url, opts)), 6000)
    }))
  }
  afterEach(() => { vi.useRealTimers() })

  it('is waited for on a device that has nothing yet', async () => {
    slowServer()
    const done = syncNow()
    await vi.advanceTimersByTimeAsync(20000)
    expect((await done).reachable).toBe(true)
  })
  it('is left for later once the device has its own copy', async () => {
    await setMeta('last_sync_at', '2026-12-30T12:00:00')
    slowServer()
    const done = syncNow()
    await vi.advanceTimersByTimeAsync(20000)
    expect((await done).reachable).toBe(false)
  })
})

describe('push', () => {
  it('sends again what changed while the upload was running', async () => {
    await db.set.put(set('s1', '2026-01-01T00:00:00', { is_completed: false }))
    onPush = async () => {
      if (pushes.length > 1) return {}
      await db.set.put(set('s1', '2026-01-01T00:00:01', { is_completed: true }))
      await db.set.put(set('s2', '2026-01-01T00:00:01'))
      return {}
    }
    await syncNow()
    expect(await dirty('set')).toEqual(['s1', 's2'])
    await syncNow()
    expect(pushes[1].set.map(s => [s.uuid, s.is_completed])).toEqual([['s1', true], ['s2', undefined]])
    expect(await countUnsent()).toBe(0)
  })

  it('still fetches when the push fails, and keeps the changes', async () => {
    await db.set.put(set('s1', 'x'))
    onPush = async () => new Response('x', { status: 500 })
    pullTables = { split: [{ uuid: 'sp', name: 'PPL', updated_at: 'y' }] }
    const r = await syncNow()
    expect(r).toMatchObject({ reachable: true, pulled: 1 })
    expect(await dirty('set')).toEqual(['s1'])
    expect((await getMeta('last_sync_result')).error).toContain('500')
  })

  it('keeps a refused row, and sends a missing parent along next time', async () => {
    await db.tracker.put({ uuid: 't1', name: 'Mood', updated_at: 'a', _dirty: 0 })
    await db.tracker_log.put({ uuid: 'l1', tracker_uuid: 't1', updated_at: 'a', _dirty: 1 })
    await db.tracker_log.put({ uuid: 'l2', tracker_uuid: 'nowhere', updated_at: 'a', _dirty: 1 })
    onPush = async () => ({ rejected: pushes.length > 1 ? [] : [
      { table: 'tracker_log', key: 'l1', reason: 'missing_parent', parent: 't1' },
      { table: 'tracker_log', key: 'l2', reason: 'missing_parent', parent: 'nowhere' },
    ] })
    await syncNow()
    expect((await getMeta('last_sync_result')).rejected).toBe(2)
    await syncNow()
    expect(pushes[1].tracker.map(t => t.uuid)).toEqual(['t1'])
    expect(pushes[1].tracker_log.map(t => t.uuid)).toEqual(['l1'])   // l2 can't be shown anywhere: given up
    expect(await countUnsent()).toBe(0)
  })

  it("takes over the server's uuid for a tracker it already had", async () => {
    await db.tracker.put({ uuid: 'ours', name: 'Mood', updated_at: 'a', _dirty: 1 })
    await db.tracker_log.put({ uuid: 'l1', tracker_uuid: 'ours', updated_at: 'a', _dirty: 1 })
    onPush = async () => ({ renamed: { tracker: { ours: 'theirs' } } })
    await syncNow()
    expect((await db.tracker.toArray()).map(t => t.uuid)).toEqual(['theirs'])
    expect((await db.tracker_log.toArray())[0].tracker_uuid).toBe('theirs')
  })
})

describe('deletions', () => {
  it('tells the server about a deleted workout, with everything in it', async () => {
    const ex = await api('/api/exercises', 'POST', { name: 'Zercher' })
    const r = await api('/api/routines', 'POST', { name: 'R', exercises: [{ exercise_id: ex.id, position: 0 }] })
    const s = await api('/api/sessions', 'POST', { name: 'W', routine_id: r.id })
    await syncNow()
    await api(`/api/sessions/${s.id}`, 'DELETE')
    expect(await db.set.toArray()).toEqual([])
    await syncNow()
    const sent = pushes[1].tombstone.map(t => t.table_name).sort()
    expect(sent).toEqual(['session', 'session_exercise', 'set', 'set', 'set'])
    expect(await db.tombstone.toArray()).toEqual([])
  })

  it('does not bring back a row it deleted while the server has not heard yet', async () => {
    await db.activity.put({ uuid: 'a1', date: '2026-12-01', updated_at: 'a', _dirty: 0 })
    await api('/api/activities/a1', 'DELETE')
    onPush = async () => new Response('x', { status: 500 })
    pullTables = { activity: [{ uuid: 'a1', date: '2026-12-01', updated_at: 'b' }] }
    await syncNow()
    expect(await db.activity.toArray()).toEqual([])
    expect(await dirty('tombstone')).toEqual(['a1'])
  })

  it('removes what another device deleted', async () => {
    await db.session.put({ uuid: 's1', updated_at: 'a', _dirty: 0 })
    pullTables = { tombstone: [{ uuid: 's1', table_name: 'session' }, { uuid: 'x', table_name: 'settings' }] }
    await syncNow()
    expect(await db.session.toArray()).toEqual([])
  })
})

describe('routines and exercises', () => {
  it('takes along what this device had added to a workout deleted elsewhere', async () => {
    await db.session.put({ uuid: 'w', updated_at: 'a', _dirty: 0 })
    await db.session_exercise.put({ uuid: 'se', session_uuid: 'w', updated_at: 'a', _dirty: 0 })
    await db.set.put(set('offline', 'b'))
    await db.set.put({ ...set('other', 'b'), session_exercise_uuid: 'another' })
    pullTables = { tombstone: [{ uuid: 'w', table_name: 'session' }] }
    await syncNow()
    expect((await db.set.toArray()).map(r => r.uuid)).toEqual(['other'])
    expect(await db.session_exercise.toArray()).toEqual([])
  })

  it('saving a routine changes its rows instead of making new ones', async () => {
    const [a, b] = [await api('/api/exercises', 'POST', { name: 'A' }), await api('/api/exercises', 'POST', { name: 'B' })]
    const def = (ex, position, more) => ({ exercise_id: ex.id, position, ...more })
    const r = await api('/api/routines', 'POST', { name: 'R', exercises: [def(a, 0), def(b, 1)] })
    const again = await api(`/api/routines/${r.id}`, 'PUT', { exercises: [def(b, 0, { rest_seconds: 60 }), def(a, 1)] })
    expect(again.exercises.map(e => e.id)).toEqual([r.exercises[1].id, r.exercises[0].id])
    expect(again.exercises.map(e => e.rest_seconds)).toEqual([60, null])
    await api(`/api/routines/${r.id}`, 'PUT', { exercises: [def(a, 0)] })
    expect((await db.tombstone.toArray()).map(t => t.uuid)).toEqual([r.exercises[1].id])
  })

  it('hides a deleted exercise that is in use, and brings it back when made again', async () => {
    const [a, b] = [await api('/api/exercises', 'POST', { name: 'A' }), await api('/api/exercises', 'POST', { name: 'B' })]
    await api('/api/routines', 'POST', { name: 'R', exercises: [{ exercise_id: a.id, position: 0 }] })
    await api(`/api/exercises/${a.id}`, 'DELETE')
    await api(`/api/exercises/${b.id}`, 'DELETE')
    expect(await api('/api/exercises')).toEqual([])
    expect((await api('/api/routines'))[0].exercises[0].exercise.name).toBe('A')
    expect((await db.tombstone.toArray()).map(t => t.uuid)).toEqual([b.id])
    expect((await api('/api/exercises', 'POST', { name: 'A' })).id).toBe(a.id)
  })

  it('opens routines and workouts whose exercise is missing', async () => {
    const ex = await api('/api/exercises', 'POST', { name: 'A' })
    const r = await api('/api/routines', 'POST', { name: 'R', exercises: [{ exercise_id: ex.id, position: 0 }] })
    const s = await api('/api/sessions', 'POST', { name: 'W', routine_id: r.id })
    await db.exercise.delete(ex.id)
    expect((await api('/api/routines'))[0].exercises[0].exercise.name).toBe('Deleted exercise')
    expect((await api(`/api/sessions/${s.id}`)).exercises[0].exercise.id).toBe(ex.id)
  })
})

describe('withOverlap', () => {
  it('asks for two minutes more, with or without a time zone', () => {
    expect(withOverlap('2026-12-30T12:00:00.123456')).toBe('2026-12-30T11:58:00.123')
    expect(withOverlap('2026-12-30T12:00:00Z')).toBe('2026-12-30T11:58:00.000')
    expect(withOverlap(null)).toBe(null)
    expect(withOverlap('garbage')).toBe('garbage')
  })
  it('is used for the pull', async () => {
    await setMeta('auth_user_id', 1); await setMeta('last_sync_at', '2026-12-30T12:00:00'); await setMeta('sync_scope_version', 5)
    await syncNow()
    expect(decodeURIComponent(pulls[0])).toContain('since=2026-12-30T11:58:00.000')
  })
})
