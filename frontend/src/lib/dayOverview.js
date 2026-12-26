/**
 * What a day's food was made of: totals, how much of it is known, and which
 * foods each nutrient came from. Pure math for the Overview page.
 */
import { buildBreakdown } from '../local/api/diet'
import { MEALS } from '../local/api/diary'
import { itemNutrition } from '../local/mealPlan'

export const MACRO_ROWS = [
  ['kcal', 'kcal'], ['protein_g', 'g'], ['carbs_g', 'g'], ['fat_g', 'g'],
  ['fiber_g', 'g'], ['sugar_g', 'g'], ['sat_fat_g', 'g'], ['sodium_mg', 'mg'],
]

/** Diary entries and the plan's ticked foods in one shape:
 *  { key, name, meal, grams, amounts } with amounts = what was eaten. */
export function eatenFoods({ entries, ticked, foods, nameOf, mealOf }) {
  return [
    ...ticked.filter(it => foods[it.food]).map((it, i) => {
      const { micros, ...macros } = itemNutrition(it, foods)
      const f = foods[it.food]
      return { key: `plan-${i}`, name: nameOf(it.food), meal: mealOf(it), grams: f.unit ? it.amount * f.unit_g : it.amount, amounts: { ...macros, ...micros } }
    }),
    ...[...entries].sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal)).map(e => ({
      key: e.id, name: e.name, meal: mealOf(e), entry: e, grams: ['quick', 'typed'].includes(e.source) ? null : e.grams,
      amounts: Object.fromEntries(Object.entries(e.nutrients).map(([k, v]) => [k, v * e.grams / 100])),
    })),
  ]
}

/** One nutrient over the day: { total, known, of, from: [{ name, amount, share }] }, biggest first.
 *  The same food eaten twice counts as one source. */
export function nutrientOf(eaten, key) {
  const byName = new Map()
  let known = 0
  for (const { name, amounts } of eaten) {
    if (amounts[key] == null) continue
    known += 1
    byName.set(name, (byName.get(name) || 0) + amounts[key])
  }
  const total = [...byName.values()].reduce((a, b) => a + b, 0)
  const from = [...byName].filter(([, amount]) => amount > 0)
    .map(([name, amount]) => ({ name, amount, share: amount / total }))
    .sort((a, b) => b.amount - a.amount)
  return { total, known, of: eaten.length, from }
}

/** Vitamins and minerals against their daily targets, each with where it came from. */
export function micronutrients(eaten, sex) {
  const keys = [...new Set(eaten.flatMap(e => Object.keys(e.amounts)))]
  const found = Object.fromEntries(keys.map(k => [k, nutrientOf(eaten, k)]))
  const keyOf = Object.fromEntries(keys.map(k => [k.slice(0, k.lastIndexOf('_')), k]))
  return buildBreakdown(Object.fromEntries(keys.map(k => [k, found[k].total])), sex)
    .map(row => ({ ...row, key: keyOf[row.name], ...found[keyOf[row.name]] }))
}
