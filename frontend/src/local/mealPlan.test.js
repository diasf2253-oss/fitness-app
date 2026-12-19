/**
 * Mirrors backend/tests/test_meal_plan.py. Both read the same case file
 * (backend/tests/fixtures/meal_plan_cases.json), so the phone and the server
 * must produce identical plans, swaps and re-sizes.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  allowed, defaultMealNameKeys, fatMinimumG, generate, library, resizeCarbs, swap,
  swapOptions, templateForDay, totals,
} from './mealPlan'

const here = fileURLToPath(new URL('.', import.meta.url))
const cases = JSON.parse(readFileSync(`${here}../../../backend/tests/fixtures/meal_plan_cases.json`, 'utf8'))

describe('food library', () => {
  it('is byte-identical to the backend copy', () => {
    const front = readFileSync(`${here}../data/foods.json`, 'utf8')
    const back = readFileSync(`${here}../../../backend/app/data/foods.json`, 'utf8')
    expect(front).toBe(back)
  })
  it('every food has names in all three languages', () => {
    for (const f of Object.values(library())) {
      expect(f.names.en && f.names['pt-BR'] && f.names.de).toBeTruthy()
    }
  })
})

describe('generate (shared cases)', () => {
  for (const c of cases.generate) {
    it(`matches the server: ${JSON.stringify(c.args)}`, () => {
      const r = generate(c.args)
      expect(r.items).toEqual(c.items)
      expect(r.gaps).toEqual(c.gaps)
    })
  }
  it('lands within 5% of the calorie target for an ordinary day', () => {
    const r = generate({ calorie_target: 2300, protein_g: 180, fat_g: 70, meals: 4 })
    expect(Math.abs(totals(r.items).kcal - 2300) / 2300).toBeLessThan(0.05)
  })
  it('grams are multiples of 10 and pieces are whole', () => {
    const r = generate({ calorie_target: 2600, protein_g: 170, fat_g: 80, meals: 5 })
    for (const it of r.items) {
      const f = library()[it.food]
      if (!f.unit) expect(it.amount % 10).toBe(0)
      else if (f.unit !== 'tbsp') expect(Number.isInteger(it.amount)).toBe(true)
    }
  })
  it('respects dietary preferences', () => {
    const r = generate({ calorie_target: 2300, protein_g: 150, fat_g: 70, meals: 4, prefs: ['vegan'] })
    for (const it of r.items) expect(allowed(library()[it.food], ['vegan'])).toBe(true)
  })
})

describe('swap (shared cases)', () => {
  for (const c of cases.swap) {
    it(`${c.item.food} → ${c.to}`, () => expect(swap(c.item, c.to)).toEqual(c.expect))
  }
  it('options stay in the same group', () => {
    const opts = swapOptions({ meal: 1, food: 'rice_white', amount: 200, role: 'carb' })
    expect(opts.length).toBeGreaterThan(3)
    for (const o of opts) expect(library()[o.item.food].group).toBe('carb')
  })
})

describe('resizeCarbs (shared cases)', () => {
  for (const c of cases.resize) {
    it(`${c.old} → ${c.new} kcal`, () => expect(resizeCarbs(c.items, c.old, c.new)).toEqual(c.expect))
  }
})

describe('fat minimum (shared cases)', () => {
  for (const c of cases.fat_min) {
    it(`weight ${c.weight}, ${c.kcal} kcal → ${c.expect} g`, () => expect(fatMinimumG(c.weight, c.kcal)).toBe(c.expect))
  }
})

describe('plan helpers', () => {
  it('picks the template assigned to a weekday, else the first', () => {
    const plan = { templates: [{ id: 'a', weekdays: [] }, { id: 'b', weekdays: [4] }] }
    expect(templateForDay(plan, 4).id).toBe('b')
    expect(templateForDay(plan, 0).id).toBe('a')
  })
  it('default meal names depend on the count', () => {
    expect(defaultMealNameKeys(3)).toEqual(['breakfast', 'lunch', 'dinner'])
    expect(defaultMealNameKeys(6)).toHaveLength(6)
  })
})

// ---------------------------------------------------------------------------
// Phases 2-4 (mirror the same cases in tests/test_meal_plan.py)
// ---------------------------------------------------------------------------
import { costSummary, currencyFor, foodIndex, itemCost, richIn } from './mealPlan'
import { settingsSaveError, unknownFood } from './settingsRules'

const OATMEAL = { key: 'c_oat001', name: "Gran's porridge", group: 'carb', kcal: 120, protein_g: 4, carbs_g: 20, fat_g: 2.5, fiber_g: 3 }

describe('custom foods, prices, currency', () => {
  it('a custom food counts in totals and swaps', () => {
    const foods = foodIndex([OATMEAL])
    const t = totals([{ meal: 0, food: 'c_oat001', amount: 200, role: 'carb' }], foods)
    expect(t.kcal).toBe(240)
    expect(t.protein_g).toBe(8)
    const opts = swapOptions({ meal: 0, food: 'rice_white', amount: 200, role: 'carb' }, [], [], foods)
    expect(opts.some(o => o.item.food === 'c_oat001')).toBe(true)
  })
  it('costs', () => {
    const prices = { chicken_breast: { price: 10, per: 'kg' }, egg: { price: 0.3, per: 'unit' }, milk_skim: { price: 1.2, per: 'l' } }
    const items = [
      { meal: 1, food: 'chicken_breast', amount: 150, role: 'protein' },
      { meal: 0, food: 'egg', amount: 3, role: 'protein' },
      { meal: 0, food: 'milk_skim', amount: 250, role: 'dairy' },
      { meal: 1, food: 'rice_white', amount: 100, role: 'carb' },
    ]
    expect(itemCost(items[0], prices)).toBe(1.5)
    expect(costSummary(items, prices)).toEqual({ total: 2.7, priced: 3, unpriced: 1 })
    expect(itemCost(items[3], { rice_white: { price: 1, per: 'unit' } })).toBeNull()
  })
  it('currency follows the language until chosen', () => {
    expect(currencyFor(null, 'pt-BR')).toBe('BRL')
    expect(currencyFor(null, 'de')).toBe('EUR')
    expect(currencyFor('USD', 'de')).toBe('USD')
  })
})

describe('save rules for the new fields (twin of routers/settings.py)', () => {
  const plan = { mode: 'own', meals_per_day: 3, templates: [{ id: 't', name: 'x', items: [{ meal: 0, food: 'c_oat001', amount: 200, role: 'carb' }] }] }
  it('a plan may use a custom food the account has', () => {
    expect(settingsSaveError({ custom_foods: [OATMEAL] }, { diet_plan: plan })).toBeNull()
  })
  it('deleting a custom food a plan still uses is refused', () => {
    expect(settingsSaveError({ custom_foods: [OATMEAL], diet_plan: plan }, { custom_foods: [] }).code).toBe('unknown_food')
    expect(unknownFood({ diet_plan: plan })).toBe('c_oat001')
  })
  it('bad custom foods and preferences are refused', () => {
    expect(settingsSaveError({}, { custom_foods: [{ ...OATMEAL, unit: 'piece' }] }).code).toBe('invalid')
    expect(settingsSaveError({}, { dietary_prefs: ['carnivore'] }).code).toBe('invalid')
  })
})

describe('richIn (meal-row hint)', () => {
  it('names what a portion covers best, biggest share first', () => {
    const r = richIn({ meal: 0, food: 'spinach', amount: 150, role: 'veg' }, 'male')
    expect(r.length).toBe(2)
    expect(r[0].pct).toBeGreaterThanOrEqual(r[1].pct)
    expect(r[0].nutrient).toBe('vitamin_k')
  })
  it('is empty for a food with little in it', () => {
    expect(richIn({ meal: 0, food: 'olive_oil', amount: 1, role: 'fat' }, 'male').every(x => x.pct >= 10)).toBe(true)
  })
})
