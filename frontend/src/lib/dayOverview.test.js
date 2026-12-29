import { expect, it } from 'vitest'
import cases from '../../../backend/tests/fixtures/diary_cases.json'
import { dayTotal } from '../local/api/diary'
import { foodIndex } from '../local/mealPlan'
import { eatenFoods, micronutrients, nutrientOf } from './dayOverview'

const entry = (id, name, grams, nutrients) => ({ id, name, meal: 'lunch', grams, source: 'usda', nutrients })
const eaten = eatenFoods({
  entries: [entry('1', 'Rice', 200, { kcal: 130, iron_mg: 1, copper_mg: 0.1 }), entry('2', 'Beef', 100, { kcal: 250, iron_mg: 3 }),
    entry('3', 'Rice', 100, { kcal: 130, iron_mg: 1 }), entry('4', 'Bar', 50, { kcal: 400 })],
  ticked: [{ meal: 0, food: 'egg', amount: 2 }, { meal: 0, food: 'gone', amount: 1 }],
  foods: foodIndex([]), nameOf: k => k, mealOf: it => it.meal,
})

it('adds a nutrient up and says which foods it came from, biggest first', () => {
  const iron = nutrientOf(eaten, 'iron_mg')
  expect(iron.from.map(f => f.name)).toEqual(['Rice', 'Beef', 'egg'])      // both rice portions together
  expect(iron.from.reduce((s, f) => s + f.share, 0)).toBeCloseTo(1)
  expect([iron.known, iron.of]).toEqual([4, 5])                            // the bar doesn't list iron
  expect(nutrientOf(eaten, 'sugar_g')).toEqual({ total: 0, known: 0, of: 5, from: [] })
})

it('compares vitamins and minerals with their targets', () => {
  const rows = micronutrients(eaten, 'male')
  expect(rows.find(r => r.name === 'iron')).toMatchObject({ key: 'iron_mg', rda: 8, known: 4 })
  const copper = rows.find(r => r.name === 'copper')      // stored in mg, shown in µg
  expect(copper).toMatchObject({ unit: 'mcg', key: 'copper_mg' })
  expect(copper.amount).toBeGreaterThan(200)
})

it('the day total matches the server', () => {
  const t = dayTotal(cases.ticked, cases.entries, foodIndex([]))
  expect(t).toMatchObject({ calories: 634.6, protein_g: 20.8, carbs_g: 37.1, fat_g: 16.5 })
  expect(t.micros).toMatchObject({ sugar_g: 12, calcium_mg: 299.515, fiber_g: 0 })
})
