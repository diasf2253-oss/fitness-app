/**
 * Test helper: an in-memory stand-in for the parts of Dexie the app uses
 * (vitest has no IndexedDB). In a test file:
 *   vi.mock('./db', () => import('./testDb'))      // path as seen from the test
 *   import { db, reset } from './testDb'
 * Rows are copied in and out, like the real thing, so a test can't pass by
 * changing an object the database only appears to have stored.
 */
const KEYS = {
  weight_log: 'date', steps_log: 'date', sleep_log: 'date', nutrition_day: 'date',
  settings: 'id', sync_meta: 'key',
}
const NAMES = [
  'exercise', 'split', 'routine', 'routine_exercise', 'session', 'session_exercise', 'set',
  'routine_note', 'activity', 'plan_item', 'tracker', 'tracker_log', 'weight_log', 'steps_log',
  'sleep_log', 'nutrition_day', 'food_entry', 'settings', 'sync_meta', 'tombstone',
]

class Collection {
  constructor(table, test) { this.table = table; this.test = test }
  rows() { return [...this.table.rows.values()].filter(this.test) }
  async toArray() { return structuredClone(this.rows()) }
  async first() { return (await this.toArray())[0] }
  async count() { return this.rows().length }
  async delete() { for (const r of this.rows()) this.table.rows.delete(r[this.table.key]) }
  async modify(change) {
    for (const r of this.rows()) typeof change === 'function' ? change(r) : Object.assign(r, change)
  }
}

class Table {
  constructor(name) { this.name = name; this.key = KEYS[name] || 'uuid'; this.rows = new Map() }
  async get(k) {
    if (k && typeof k === 'object') return this.filter(r => Object.entries(k).every(([f, v]) => r[f] === v)).first()
    const row = this.rows.get(k)
    return row && structuredClone(row)
  }
  async put(row) { this.rows.set(row[this.key], structuredClone(row)) }
  async bulkPut(rows) { for (const r of rows) await this.put(r) }
  async delete(k) { this.rows.delete(k) }
  async clear() { this.rows.clear() }
  async toArray() { return structuredClone([...this.rows.values()]) }
  filter(test) { return new Collection(this, test) }
  where(field) {
    return {
      equals: v => new Collection(this, r => r[field] === v),
      anyOf: list => new Collection(this, r => list.includes(r[field])),
      aboveOrEqual: v => new Collection(this, r => r[field] >= v),
    }
  }
}

export const db = Object.fromEntries(NAMES.map(n => [n, new Table(n)]))
db.table = name => db[name]
db.tables = NAMES.map(n => db[n])

export const reset = () => db.tables.forEach(t => t.rows.clear())
export const newUuid = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString().replace('Z', '') + '000'
export const getMeta = async key => (await db.sync_meta.get(key))?.value ?? null
export const setMeta = async (key, value) => db.sync_meta.put({ key, value })
export async function removeRows(table, uuids) {
  for (const uuid of uuids) {
    await db.tombstone.put({ uuid, table_name: table, deleted_at: nowIso(), _dirty: 1 })
    await db.table(table).delete(uuid)
  }
}
