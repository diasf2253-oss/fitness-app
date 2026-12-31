/**
 * The food diary on the device: twin of backend/app/services/diet/diary.py
 * (read its docstring for the rules). A day's nutrition = the plan's ticked
 * meals + the diary's entries, written as a manual row, so logged foods win
 * over Apple Health.
 */
import { db, getMeta, newUuid, nowIso } from '../db'
import { foodIndex, totals } from '../mealPlan'
import { canonicalMicros, getSettings } from './diet'
import { upsertByDate } from './health'
import { LocalApiError, addDays, notFound, todayIso } from './util'

const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']
const RECENT_DAYS = 90
const RECENT_FOODS = 40
export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack']
const SOURCES = ['library', 'custom', 'usda', 'bls', 'taco', 'off', 'quick']

const roundHalfUp = x => Math.floor(x + 0.5)

async function entriesFor(day) {
  return (await db.food_entry.where('date').equals(day).toArray())
    .filter(e => !e.deleted)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.uuid < b.uuid ? -1 : 1))
}

const allTicked = (s, day) => (s.meal_log || {})[day]?.items || []
const tickedOn = (s, day) => (s.plan_tracking === false ? [] : allTicked(s, day))

/** What was eaten that day, as a nutrition_day row's fields. */
export function dayTotal(ticked, entries, foods) {
  const known = ticked.filter(it => foods[it.food])
  const t = totals(known, foods)
  const micros = { ...t.micros }
  // A macro no food of the day says anything about stays null: a day logged
  // with calories only has unknown protein, not 0 g.
  const macros = Object.fromEntries(MACROS.map(k => [k, known.length || k === 'kcal' ? t[k] : null]))
  for (const e of entries) {
    const f = (e.grams || 0) / 100
    for (const [k, v] of Object.entries(e.nutrients || {})) {
      if (typeof v !== 'number' || !Number.isFinite(v)) continue
      if (k in macros) macros[k] += v * f
      else micros[k] = (micros[k] || 0) + v * f
    }
  }
  for (const k of MACROS) if (macros[k] !== null) macros[k] = roundHalfUp(macros[k] * 10) / 10
  for (const k of Object.keys(micros)) micros[k] = roundHalfUp(micros[k] * 1000) / 1000
  if (macros.fiber_g !== null) micros.fiber_g = macros.fiber_g
  return { calories: macros.kcal, protein_g: macros.protein_g, carbs_g: macros.carbs_g, fat_g: macros.fat_g, micros }
}

const newEntry = fields => {
  const now = nowIso()
  return { uuid: newUuid(), created_at: now, updated_at: now, deleted: false, source_id: null, _dirty: 1, ...fields }
}

/** One of the entries made here: `typed` or `replaced`. The uuid is fixed per
 *  user and day, as on the server, so two devices don't each add one. */
async function putOwnEntry(kind, day, fields) {
  const user = await getMeta('auth_user_id')
  await db.food_entry.put(newEntry({ ...(user && { uuid: `${kind}-${user}-${day}` }), date: day, meal: 'snack', grams: 100, ...fields }))
}

const rowValues = row => Object.fromEntries(Object.entries(
  { ...row.micros, kcal: row.calories, protein_g: row.protein_g, carbs_g: row.carbs_g, fat_g: row.fat_g },
).filter(([, v]) => v != null))

/** Nothing is logged any more: drop the diary's total, and put back the one it replaced. */
async function emptyDay(day) {
  const row = await db.nutrition_day.get(day)
  if (row?.source !== 'manual') return
  await db.nutrition_day.delete(day)
  const old = (await db.food_entry.where('date').equals(day).toArray()).find(e => e.source === 'replaced')
  if (!old) return
  const { kcal, protein_g = null, carbs_g = null, fat_g = null, ...micros } = old.nutrients
  await upsertByDate('nutrition_day', day, { calories: kcal, protein_g, carbs_g, fat_g, micros }, old.source_id)
}

/** Write the day's nutrition again from what is logged; with nothing logged any
 *  more, empty the day. */
export async function refreshDay(s, day) {
  const ticked = tickedOn(s, day)
  const entries = await entriesFor(day)
  if (ticked.length || entries.length) {
    const row = await db.nutrition_day.get(day)
    if (row && row.source !== 'manual') {
      await putOwnEntry('replaced', day, { name: 'Replaced total', source: 'replaced', source_id: row.source, nutrients: rowValues(row), deleted: true })
    }
    await upsertByDate('nutrition_day', day, dayTotal(ticked, entries, foodIndex(s.custom_foods || [])), 'manual')
  } else await emptyDay(day)
}

/** After a pull: a day another device emptied keeps no total here either (the
 *  server dropped its row, but sync doesn't pass that on). A total typed in
 *  after the last delete stays. */
export async function clearEmptiedDays(pulled) {
  const s = await getSettings()
  for (const day of new Set(pulled.filter(r => r.deleted).map(r => r.date))) {
    const total = await db.nutrition_day.get(day)
    if (total?.source !== 'manual' || tickedOn(s, day).length || (await entriesFor(day)).length) continue
    const last = pulled.filter(r => r.date === day).map(r => r.updated_at).sort().at(-1)
    if (total.updated_at <= last) await emptyDay(day)
  }
}

const present = ({ uuid, date, meal, name, grams, source, source_id, nutrients }) =>
  ({ id: uuid, date, meal, name, grams, source, source_id: source_id ?? null, nutrients })

async function readDiary(day) {
  return { date: day, entries: (await entriesFor(day)).map(present), nutrition: (await db.nutrition_day.get(day)) ?? null }
}

const invalid = field => new LocalApiError(422, `${field} is not valid`, 'invalid', { fields: [field] })
const checkGrams = g => { if (!(g > 0 && g <= 5000)) throw invalid('grams') }
const checkMeal = m => { if (!MEALS.includes(m)) throw invalid('meal') }

/** A total typed in by hand would vanish under the first logged food, so it
 *  becomes an entry of its own first. */
async function keepTypedTotal(s, day) {
  if (tickedOn(s, day).length || (await entriesFor(day)).length) return
  const row = await db.nutrition_day.get(day)
  if (row?.source !== 'manual') return
  // With tracking off, a total that is just the ticked meals wasn't typed in
  // (keeping it would count them twice once tracking is on again).
  const items = allTicked(s, day)
  if (items.length && Math.abs(dayTotal(items, [], foodIndex(s.custom_foods || [])).calories - row.calories) < 1) return
  await putOwnEntry('total', day, { name: 'Earlier total', source: 'typed', nutrients: canonicalMicros(rowValues(row)) })
}

/** The meal log is about to forget this day. If it also has diary entries, a
 *  later change would add it up again without its ticked meals: keep their sum. */
export async function keepOldTicks(s, day, items) {
  if (!items?.length || !(await entriesFor(day)).length) return
  await putOwnEntry('plan', day, { name: 'Earlier total', source: 'typed', nutrients: rowValues(dayTotal(items, [], foodIndex(s.custom_foods || []))) })
}

async function addFood(body) {
  const { date, meal, name, grams, source, source_id = null, nutrients } = body
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > addDays(todayIso(), 1)) throw invalid('date')
  checkMeal(meal)
  checkGrams(grams)
  if (!name || name.length > 200) throw invalid('name')
  if (!SOURCES.includes(source)) throw invalid('source')
  if (!(nutrients?.kcal >= 0) || Object.values(nutrients).some(v => !(v >= 0 && v <= 1e6))) throw invalid('nutrients')
  const s = await getSettings()
  await keepTypedTotal(s, date)
  const entry = newEntry({ date, meal, name, grams, source, source_id, nutrients })
  await db.food_entry.put(entry)
  await refreshDay(s, date)
  return present(entry)
}

async function changeFood(id, change) {
  const entry = await db.food_entry.get(id)
  if (!entry || entry.deleted) throw notFound('food_entry')
  const next = { ...entry, ...change, updated_at: nowIso(), _dirty: 1 }
  await db.food_entry.put(next)
  await refreshDay(await getSettings(), entry.date)
  return present(next)
}

async function recentFoods() {
  const since = addDays(todayIso(), -RECENT_DAYS)
  const rows = (await db.food_entry.where('date').aboveOrEqual(since).toArray())
    .filter(e => !e.deleted && !['quick', 'typed'].includes(e.source))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const seen = new Map()
  for (const e of rows) {
    const key = `${e.source}:${e.source_id || e.name}`
    if (!seen.has(key)) seen.set(key, present(e))
  }
  return [...seen.values()].slice(0, RECENT_FOODS)
}

export const diaryRoutes = [
  { method: 'GET', pattern: /^\/api\/diet\/diary\/(\d{4}-\d{2}-\d{2})$/, handler: m => readDiary(m[1]) },
  { method: 'GET', pattern: /^\/api\/diet\/recent$/, handler: recentFoods },
  { method: 'POST', pattern: /^\/api\/diet\/diary$/, handler: (_m, _q, body) => addFood(body) },
  {
    method: 'PUT', pattern: /^\/api\/diet\/diary\/([^/]+)$/,
    handler: (m, _q, { grams, meal }) => {
      if (grams !== undefined) checkGrams(grams)
      if (meal !== undefined) checkMeal(meal)
      return changeFood(m[1], { ...(grams !== undefined && { grams }), ...(meal !== undefined && { meal }) })
    },
  },
  {
    method: 'DELETE', pattern: /^\/api\/diet\/diary\/([^/]+)$/,
    handler: async m => { await changeFood(m[1], { deleted: true }); return null },
  },
]
