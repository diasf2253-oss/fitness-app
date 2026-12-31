// @vitest-environment jsdom
/**
 * Numbers that must not claim more than we know. Twin of
 * backend/tests/test_honest_numbers.py, on the same cases.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import cases from '../../../../backend/tests/fixtures/honest_numbers_cases.json'

vi.mock('../db', () => import('../testDb'))
vi.mock('../../lib/supabase', () => ({ getAccessToken: () => null }))
const { db, reset } = await import('../testDb')
const { dispatchLocal } = await import('./index')
const { estimateMaintenance } = await import('./diet')
const { dayTotal } = await import('./diary')
const { addDays, localDay, todayIso } = await import('./util')
const { isoWeekStart } = await import('./weight_trend')

const api = async (path, method = 'GET', body) =>
  (await dispatchLocal(path, { method, body: body && JSON.stringify(body) })).result
const homeZone = process.env.TZ
beforeEach(reset)
afterEach(() => { if (homeZone === undefined) delete process.env.TZ; else process.env.TZ = homeZone })

describe('estimateMaintenance', () => {
  const byDay = rows => Object.fromEntries(rows.map(([ago, v]) => [addDays('2026-12-30', -ago), v]))
  it.each(cases.maintenance)('$name', ({ kg, kcal, expect: want }) => {
    expect(estimateMaintenance(byDay(kg), byDay(kcal), '2026-12-30')).toBe(want)
  })
})

describe('dayTotal', () => {
  it.each(cases.day_total)('$name', ({ entries, expect: want }) => {
    expect(dayTotal([], entries, {})).toEqual(want)
  })
})

describe('the person\'s own day', () => {
  it.each(cases.local_day)('$zone $moment → $day', async ({ zone, moment, day }) => {
    process.env.TZ = zone
    expect(localDay(moment)).toBe(day)
    await db.session.put({ uuid: 's', name: 'W', started_at: moment })
    await db.session_exercise.put({ uuid: 'se', session_uuid: 's', exercise_uuid: 'e', position: 0 })
    await db.set.put({ uuid: 'x', session_exercise_uuid: 'se', weight_kg: 80, reps: 5, is_completed: true, set_number: 1 })
    expect((await api(`/api/day/${day}`)).sessions).toHaveLength(1)
    const [y, m] = day.split('-').map(Number)
    expect((await api(`/api/calendar/${y}/${m}`)).days.filter(d => d.sessions).map(d => d.date)).toEqual([day])
    expect((await api('/api/streak')).last_workout_date).toBe(day)
    expect((await api('/api/stats/exercise/e/history'))[0].date).toBe(day)
  })
})

describe('averages and the calorie target', () => {
  it('ignore estimated weigh-ins', async () => {
    const week = isoWeekStart(todayIso())
    const weigh = (date, source) => db.weight_log.put({ date, weight_kg: 80, source })
    for (const i of [0, 2, 4]) await weigh(addDays(week, -14 + i), 'manual')
    await weigh(addDays(week, -1), 'manual')
    for (const i of [1, 3]) await weigh(addDays(week, -7 + i), 'estimated')
    const { energy } = await api('/api/diet')
    expect([energy.calorie_target, energy.entries_last_week, energy.last_adapted]).toEqual([2300, 1, null])
  })

  it('leave out today and unknown protein', async () => {
    const t = todayIso()
    const eat = (date, calories, protein_g) => db.nutrition_day.put({ date, calories, protein_g, source: 'manual' })
    await eat(t, 300, 5); await eat(addDays(t, -1), 2300, null); await eat(addDays(t, -2), 2300, 200)
    const { current } = await api('/api/insights/weekly')
    expect([current.calories_avg, current.protein_avg_g]).toEqual([2300, 200])
    await db.settings.put({ id: 1, calorie_target: 2300, protein_target_g: 180 })
    const { diet } = await api('/api/report')
    expect([diet.logged_days, diet.calorie_pct, diet.protein_days, diet.protein_pct]).toEqual([2, 100, 1, 100])
    expect((await api('/api/diet')).energy.avg_intake_7d).toBe(2300)
  })

  it('show a day logged with calories only as unknown macros', async () => {
    const e = await api('/api/diet/diary', 'POST', {
      date: todayIso(), meal: 'snack', name: 'Quick', grams: 100, source: 'quick', nutrients: { kcal: 500 },
    })
    const { nutrition_today: n } = await api('/api/dashboard')
    expect([n.calories, n.protein_g, n.carbs_g, n.fat_g]).toEqual([500, null, null, null])
    await api(`/api/diet/diary/${e.id}`, 'DELETE')
    expect((await api('/api/dashboard')).nutrition_today.logged).toBe(false)
  })
})

it('of two equally good sets, names the heavier one', async () => {
  await db.exercise.put({ uuid: 'e', name: 'Barbell Bench Press', primary_muscle_group: 'Chest', equipment: 'barbell' })
  await db.weight_log.put({ date: '2026-12-01', weight_kg: 80, source: 'manual' })
  await db.session_exercise.put({ uuid: 'se', session_uuid: 's', exercise_uuid: 'e', position: 0 })
  // 100 × 6 and 90 × 10 both estimate 120 kg
  for (const [i, w, reps] of [[1, 90, 10], [2, 100, 6]]) {
    await db.set.put({ uuid: `x${i}`, session_exercise_uuid: 'se', set_number: i, weight_kg: w, reps, is_completed: true })
  }
  const chest = (await api('/api/ranks')).body_parts.find(b => b.muscle === 'Chest')
  expect(JSON.stringify(chest)).toContain('100 kg × 6')
})
