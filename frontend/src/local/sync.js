/**
 * Sync client — talks to the /api/sync endpoints when it can reach them
 * (and a session is active); silently does nothing when it can't. Called
 * on app open, so being online and logged in is all it takes to stay in
 * sync.
 *
 * Auth: the signed-in user's Supabase access token as a bearer header,
 * exactly like the rest of the app — see src/lib/api.js and src/lib/supabase.js.
 * The probe step doubles as the reachability check AND the "who am I" check
 * (GET /api/auth/me), since sync can't proceed without an active account.
 *
 * Multi-user local-first: this device's IndexedDB is wiped whenever the
 * logged-in user differs from whoever it last synced as (see
 * ensureLocalDbMatchesUser) — switching accounts on a shared device drops
 * any local unsynced changes for the previous account. Acceptable because
 * each person installs the PWA on their own device.
 *
 * Protocol (see backend/app/routers/sync.py + app/services/sync.py):
 *   1. GET  /api/auth/me — reachability + identity probe (short timeout)
 *   2. POST /api/sync/push     — send locally-dirty rows; server merges
 *      last-write-wins with health source precedence
 *   3. GET  /api/sync/pull?since=<last server_time> — fetch what changed
 *      server-side; merge into IndexedDB with the same rules
 *   4. Remember the server_time for the next incremental pull
 *
 * A failed push never stops the pull, and a row the server didn't store stays
 * marked and is sent again. Deletions travel as `tombstone` rows (db.js
 * removeRows); a deletion always wins over an edit.
 *
 * Tables mirror app/services/sync.py SYNC_TABLES: parents before children so the
 * server can resolve FK uuids on push, and rows land locally in an order
 * that keeps references intact.
 */
import { db, getMeta, setMeta } from './db'
import { clearEmptiedDays } from './api/diary'
import { writeBlocked } from './weights'
import { reportSyncStep } from './syncProgress'
import { apiUrl } from '../lib/env'
import { getAccessToken } from '../lib/supabase'

const PROBE_TIMEOUT_MS = 3000

/** Fired on `window` after a successful sync pass, so views reading
 *  IndexedDB can refresh once the pulled rows have actually landed. */
export const SYNC_COMPLETE_EVENT = 'local-sync-complete'

// Bump when SYNC_TABLES widens: a device that last synced under a narrower
// scope must do one full pull (since=null) to backfill the new tables —
// its incremental cursor predates them.
const SYNC_SCOPE_VERSION = 5

// table name -> { key, health } (health tables get source-precedence checks)
const SYNC_TABLES = {
  exercise: { key: 'uuid' },
  split: { key: 'uuid' },
  routine: { key: 'uuid' },
  routine_exercise: { key: 'uuid' },
  session: { key: 'uuid' },
  session_exercise: { key: 'uuid' },
  set: { key: 'uuid' },
  routine_note: { key: 'uuid' },
  activity: { key: 'uuid' },
  plan_item: { key: 'uuid' },
  tracker: { key: 'uuid' },
  tracker_log: { key: 'uuid' },
  weight_log: { key: 'date', health: true },
  steps_log: { key: 'date', health: true },
  sleep_log: { key: 'date', health: true },
  nutrition_day: { key: 'date', health: true },
  food_entry: { key: 'uuid' },
  settings: { key: 'singleton' },
}

/** The signed-in user's bearer header ({} when signed out). */
async function authHeaders() {
  const token = await getAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** Reachability + identity probe. Returns the current user (from
 * /api/auth/me) or null when offline/unreachable/not signed in, or when the
 * account isn't active yet (pending approval has nothing to sync). */
async function probeUser(timeoutMs) {
  const headers = await authHeaders()
  if (!headers.Authorization) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const r = await fetch(apiUrl('/api/auth/me'), { headers, signal: controller.signal })
    if (!r.ok) return null
    const me = await r.json()
    return me.status === 'active' ? me : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Wipes every local table when the logged-in user differs from whoever
 * this device last synced as — see the module docstring. */
async function ensureLocalDbMatchesUser(userId) {
  const stored = await getMeta('auth_user_id')
  if (stored && stored !== userId) {
    await Promise.all(db.tables.map(t => t.clear()))
  }
  await setMeta('auth_user_id', userId)
}

/** Tables whose rows other rows point at by uuid: table -> [child, field]. */
const CHILDREN = {
  exercise: [['session_exercise', 'exercise_uuid'], ['routine_exercise', 'exercise_uuid']],
  tracker: [['tracker_log', 'tracker_uuid']],
}
const PARENT_TABLES = ['exercise', 'routine', 'session', 'session_exercise', 'tracker']

/**
 * Always send the user's own exercises along with the workouts/routines that
 * use them, even if already pushed. If the server linked one to a same-named
 * shared exercise and the pull that tells us so never arrived, it doesn't know
 * our uuid — and would drop the rows. It ignores a copy it already has.
 */
async function addReferencedExercises(tables) {
  const sent = new Set((tables.exercise || []).map(ex => ex.uuid))
  const used = new Set([...(tables.session_exercise || []), ...(tables.routine_exercise || [])]
    .map(row => row.exercise_uuid))
  for (const uuid of used) {
    if (!uuid || sent.has(uuid)) continue
    const ex = await db.exercise.get(uuid)
    if (!ex?.is_custom) continue
    const { _dirty, id, ...row } = ex
    ;(tables.exercise ||= []).push(row)
  }
}

/** Send what changed here. Returns { pushed, rejected }. */
async function pushDirty() {
  const tables = {}
  let total = 0
  for (const name of Object.keys(SYNC_TABLES)) {
    const dirty = await db.table(name).where('_dirty').equals(1).toArray()
    if (dirty.length === 0) continue
    // _dirty is local bookkeeping; settings' local pk stays off the wire too
    tables[name] = dirty.map(({ _dirty, id, ...row }) => row)
    total += dirty.length
  }
  const deleted = await db.table('tombstone').where('_dirty').equals(1).toArray()
  if (total + deleted.length === 0) return { pushed: 0, rejected: 0 }
  if (deleted.length) tables.tombstone = deleted.map(({ _dirty, ...row }) => row)
  await addReferencedExercises(tables)

  const r = await fetch(apiUrl('/api/sync/push'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
    body: JSON.stringify({ tables }),
  })
  if (!r.ok) throw new Error(`push failed: HTTP ${r.status}`)
  const answer = await r.json()
  const rejected = answer.rejected || []
  await markSent(tables, answer, rejected)
  await applyRenames(answer.renamed || {})
  await prepareRetry(rejected)
  return { pushed: total + deleted.length, rejected: rejected.length }
}

/**
 * Take the "still to send" mark off exactly what the server has now: not off a
 * row it refused, and not off one changed while the upload was running. A set
 * ticked in that second has a newer updated_at than the copy we sent.
 */
async function markSent(tables, { counts }, rejected) {
  const refused = new Set(rejected.map(x => `${x.table}|${x.key}`))
  for (const [name, rows] of Object.entries(tables)) {
    if (counts && !counts[name]) continue   // a server that doesn't know this table
    if (name === 'tombstone') {
      for (const { uuid } of rows) await db.table(name).delete(uuid)
      continue
    }
    const { key } = SYNC_TABLES[name]
    const idOf = row => (key === 'singleton' ? 1 : row[key])
    const sent = new Map(rows.map(row => [idOf(row), row.updated_at]))
    await db.table(name).where('_dirty').equals(1).modify(row => {
      const id = idOf(row)
      if (sent.has(id) && sent.get(id) === row.updated_at && !refused.has(`${name}|${id}`)) row._dirty = 0
    })
  }
}

/** The server stored a row under a uuid it already had for the same thing (a
 *  tracker of that name, made on another device). Use its uuid here too, or it
 *  won't recognise what is logged on ours next. */
async function applyRenames(renamed) {
  for (const [name, pairs] of Object.entries(renamed)) {
    if (!SYNC_TABLES[name]) continue
    for (const [ours, theirs] of Object.entries(pairs)) {
      const row = await db.table(name).get(ours)
      if (!row || ours === theirs) continue
      if (!(await db.table(name).get(theirs))) {
        if (name === 'exercise') continue   // a library exercise not here yet: the pull brings it
        await db.table(name).put({ ...row, uuid: theirs })
      }
      for (const [child, field] of CHILDREN[name] || []) {
        await db.table(child).filter(r => r[field] === ours).modify({ [field]: theirs })
      }
      await db.table(name).delete(ours)
    }
  }
}

/** A row whose parent the server doesn't have: send the parent along next time.
 *  If this device doesn't have it either, no screen can show the row, so stop
 *  sending it. */
async function prepareRetry(rejected) {
  for (const { table, key, reason, parent } of rejected) {
    if (reason !== 'missing_parent' || !SYNC_TABLES[table]) continue
    let found = false
    for (const name of PARENT_TABLES) {
      const row = parent && await db.table(name).get(parent)
      if (!row) continue
      found = true
      await db.table(name).put({ ...row, _dirty: 1 })
    }
    if (found) continue
    const orphan = await db.table(table).get(key)
    if (orphan) await db.table(table).put({ ...orphan, _dirty: 0 })
  }
}

/**
 * The server matches exercises by name as well as uuid, so an exercise made on
 * this phone can turn out to be one the shared library also has. The server
 * then keeps its own row — and would drop later workouts logged against ours,
 * whose uuid it never stored. Move everything here onto the server's uuid.
 */
async function adoptServerExercise(incoming) {
  const twins = (await db.exercise.where('name').equals(incoming.name).toArray())
    .filter(ex => ex.uuid !== incoming.uuid)
  for (const twin of twins) {
    for (const table of ['session_exercise', 'routine_exercise']) {
      await db.table(table).filter(row => row.exercise_uuid === twin.uuid)
        .modify({ exercise_uuid: incoming.uuid })
    }
    await db.exercise.delete(twin.uuid)
  }
}

async function applyTable(name, rows, deletedHere) {
  const spec = SYNC_TABLES[name]
  let applied = 0
  for (const incoming of rows) {
    if (deletedHere.has(incoming.uuid)) continue   // deleted here, server not told yet
    let existing
    if (spec.key === 'singleton') existing = await db.settings.get(1)
    else if (spec.key === 'date') existing = await db.table(name).get(incoming.date)
    else existing = await db.table(name).get(incoming.uuid)

    // Same merge rules as the server: precedence first, then last-write-wins
    if (spec.health && existing && writeBlocked(existing, incoming.source)) continue
    if (existing && existing.updated_at && incoming.updated_at <= existing.updated_at) continue

    const row = { ...incoming, _dirty: 0 }
    if (spec.key === 'singleton') row.id = 1
    await db.table(name).put(row)
    if (name === 'exercise') await adoptServerExercise(row)
    applied++
  }
  return applied
}

/** What only exists inside something else: table -> [child, field]. */
const PARTS = {
  routine: ['routine_exercise', 'routine_uuid'],
  session: ['session_exercise', 'session_uuid'],
  session_exercise: ['set', 'session_exercise_uuid'],
  tracker: ['tracker_log', 'tracker_uuid'],
}

/** Delete a row and what is inside it: this device may have added a part (a set,
 *  offline) that the device which deleted the whole never knew about. */
async function dropWithParts(table, uuid) {
  const [child, field] = PARTS[table] || []
  if (child) {
    for (const row of await db.table(child).filter(r => r[field] === uuid).toArray()) {
      await dropWithParts(child, row.uuid)
    }
  }
  await db.table(table).delete(uuid)
}

/** What other devices deleted. */
async function applyTombstones(rows) {
  for (const { uuid, table_name } of rows) {
    if (SYNC_TABLES[table_name]?.key === 'uuid') await dropWithParts(table_name, uuid)
  }
  return rows.length
}

/** Ask for a little more than what is new: a row saved by the server in the
 *  same moment as our last pull could have been missed. Rows we already have
 *  are ignored, so this costs nothing. */
const OVERLAP_MS = 2 * 60 * 1000
export function withOverlap(since) {
  const ms = since ? Date.parse(/Z|[+-]\d\d:\d\d$/.test(since) ? since : `${since}Z`) : NaN
  return Number.isNaN(ms) ? since : new Date(ms - OVERLAP_MS).toISOString().replace('Z', '')
}

async function pullSince(lastSync) {
  const since = withOverlap(lastSync)
  const qs = since ? `?since=${encodeURIComponent(since)}` : ''
  const r = await fetch(apiUrl(`/api/sync/pull${qs}`), { headers: await authHeaders() })
  if (!r.ok) throw new Error(`pull failed: HTTP ${r.status}`)
  const body = await r.json()
  reportSyncStep(2)

  const deletedHere = new Set((await db.table('tombstone').where('_dirty').equals(1).toArray()).map(t => t.uuid))
  let applied = 0
  for (const name of Object.keys(SYNC_TABLES)) {   // parents before children
    if (body.tables[name]) applied += await applyTable(name, body.tables[name], deletedHere)
  }
  if (body.tables.tombstone) applied += await applyTombstones(body.tables.tombstone)
  if (body.tables.food_entry) await clearEmptiedDays(body.tables.food_entry)
  return { applied, serverTime: body.server_time }
}

/** How many rows on this device the server doesn't have yet. */
export async function countUnsent() {
  const counts = await Promise.all([...Object.keys(SYNC_TABLES), 'tombstone']
    .map(name => db.table(name).where('_dirty').equals(1).count()))
  return counts.reduce((a, b) => a + b, 0)
}

/** For Settings: how much is waiting, and how the last sync went. */
export async function syncState() {
  return { unsent: await countUnsent(), last: (await getMeta('last_sync_result')) ?? null }
}

/**
 * Full sync pass. Returns a small result object for the UI, or
 * { reachable: false } when the API isn't reachable or nobody active is
 * signed in — never throws for that, only when the pull fails. A failed push is
 * noted (`last_sync_result.error`, shown in Settings) and tried again next time.
 */
export async function syncNow() {
  reportSyncStep(0)
  // A device with nothing on it yet waits longer for a slow server: giving up
  // would open the app empty and show an existing account the new-account intro.
  const user = await probeUser(await getMeta('last_sync_at') ? PROBE_TIMEOUT_MS : FIRST_SYNC_TIMEOUT_MS)
  if (!user) return { reachable: false }
  await ensureLocalDbMatchesUser(user.id)
  reportSyncStep(1)

  let pushed = 0, rejected = 0, error = null
  try {
    ({ pushed, rejected } = await pushDirty())
  } catch (e) {
    error = String(e?.message || e)
    console.warn('[sync] push failed, pulling anyway:', e)
  }
  const scopeCurrent = (await getMeta('sync_scope_version')) === SYNC_SCOPE_VERSION
  const since = scopeCurrent ? await getMeta('last_sync_at') : null
  const { applied, serverTime } = await pullSince(since)
  await setMeta('last_sync_at', serverTime)
  await setMeta('sync_scope_version', SYNC_SCOPE_VERSION)
  await setMeta('last_sync_result', { at: serverTime, pushed, pulled: applied, rejected, error })
  reportSyncStep(3)
  // Tell the UI the local tables just changed underneath it. Without this the
  // health-sync banner, which reads IndexedDB, keeps showing whatever it saw
  // at mount — on a cold open that is an empty DB, so a perfectly synced
  // phone flashes "No health data yet" until something else re-renders.
  window.dispatchEvent(new CustomEvent(SYNC_COMPLETE_EVENT, {
    detail: { pushed, pulled: applied },
  }))
  return { reachable: true, pushed, pulled: applied }
}

// ---------------------------------------------------------------------------
// One sync at a time + "wait for the first sync" on a fresh device
// ---------------------------------------------------------------------------

let running = null

/**
 * syncNow(), but never two at once: a caller that arrives while a pass is
 * running gets that same pass. main.jsx (open/resume) and the first-sync
 * wait below both go through here.
 */
export function syncShared() {
  if (!running) running = syncNow().finally(() => { running = null })
  return running
}

/** Has this device finished at least one sync for this account? */
export async function hasSyncedFor(userId) {
  return (await getMeta('auth_user_id')) === userId && !!(await getMeta('last_sync_at'))
}

/** How long a fresh device waits for its first sync before opening anyway. */
export const FIRST_SYNC_TIMEOUT_MS = 20000

/**
 * On a device that has never synced for this account (a new phone, a new
 * browser, a fresh sign-in, a staging preview), the local copy is empty — so
 * every screen would open empty, and settings would even look like a brand-new
 * account (onboarded=false ⇒ the intro would show and overwrite real settings).
 * Call this before showing the app: it returns at once if this device already
 * synced for this account; otherwise it runs the first sync and waits for it,
 * capped at `timeoutMs` so an offline or slow first open still gets in.
 *
 * Resolves to 'already' | 'synced' | 'unreachable' | 'failed' | 'timeout'
 * (never rejects).
 */
export async function ensureFirstSync(userId, timeoutMs = FIRST_SYNC_TIMEOUT_MS) {
  try {
    if (await hasSyncedFor(userId)) return 'already'
  } catch {
    return 'failed'   // IndexedDB unavailable — nothing to wait for
  }
  let timer
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), timeoutMs) })
  const first = syncShared().then(r => (r.reachable ? 'synced' : 'unreachable'), () => 'failed')
  try {
    return await Promise.race([first, timeout])
  } finally {
    clearTimeout(timer)
  }
}
