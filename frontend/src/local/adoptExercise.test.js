// @vitest-environment jsdom
/**
 * An exercise made on the phone can turn out to be one the shared library also
 * has. The pull must move the phone's workouts and routines onto the server's
 * uuid — left on the old one, the server would drop everything logged later.
 */
import { beforeEach, expect, it, vi } from 'vitest'

const rows = { exercise: [], session_exercise: [], routine_exercise: [] }
const key = { exercise: 'uuid', session_exercise: 'uuid', routine_exercise: 'uuid' }
const collection = (name, test) => ({
  toArray: async () => (rows[name] || []).filter(test),
  modify: async patch => (rows[name] || []).filter(test).forEach(r => Object.assign(r, patch)),
})
const table = name => ({
  where: field => ({ equals: v => collection(name, r => r[field] === v) }),
  filter: test => collection(name, test),
  get: async id => (rows[name] || []).find(r => r[key[name]] === id),
  put: async row => { rows[name] = [...rows[name].filter(r => r.uuid !== row.uuid), row] },
  delete: async id => { rows[name] = rows[name].filter(r => r.uuid !== id) },
})
vi.mock('./db', () => ({
  db: { tables: [], table: n => table(n), get exercise() { return table('exercise') } },
  getMeta: async () => undefined,
  setMeta: async () => {},
}))
vi.mock('../lib/supabase', () => ({ getAccessToken: () => 'token' }))
const { syncNow } = await import('./sync')

const SHARED = { uuid: 'server-fs', name: 'Front Squat', is_custom: false, updated_at: '2026-12-23T10:00:00' }

beforeEach(() => {
  rows.exercise = [
    { uuid: 'phone-fs', name: 'Front Squat', is_custom: true, updated_at: '2026-12-24T10:00:00' },
    { uuid: 'mine', name: 'My Lift', is_custom: true, updated_at: '2026-12-24T10:00:00' },
  ]
  rows.session_exercise = [{ uuid: 'se-1', exercise_uuid: 'phone-fs', _dirty: 0 }, { uuid: 'se-2', exercise_uuid: 'mine' }]
  rows.routine_exercise = [{ uuid: 're-1', exercise_uuid: 'phone-fs' }]
  vi.stubGlobal('fetch', vi.fn(async url => ({
    ok: true,
    json: async () => (String(url).includes('/auth/me')
      ? { id: 1, status: 'active' }
      : { server_time: 'now', tables: { exercise: [SHARED] } }),
  })))
})

it("moves workouts and routines onto the server's exercise", async () => {
  await syncNow()
  expect(rows.exercise.map(e => e.uuid).sort()).toEqual(['mine', 'server-fs'])
  expect(rows.session_exercise.map(r => r.exercise_uuid)).toEqual(['server-fs', 'mine'])
  expect(rows.routine_exercise[0].exercise_uuid).toBe('server-fs')
})

it('sends an already-pushed exercise again with a new workout that uses it', async () => {
  // The first push went through but its pull never arrived: the exercise is
  // clean here, yet the server doesn't know its uuid.
  rows.session_exercise = [{ uuid: 'se-9', exercise_uuid: 'phone-fs', _dirty: 1 }]
  await syncNow()
  const push = fetch.mock.calls.find(([url]) => String(url).includes('/sync/push'))
  const { tables } = JSON.parse(push[1].body)
  expect(tables.session_exercise.map(r => r.uuid)).toEqual(['se-9'])
  expect(tables.exercise.map(e => e.uuid)).toEqual(['phone-fs'])
  expect(tables.exercise[0]).not.toHaveProperty('_dirty')
})
