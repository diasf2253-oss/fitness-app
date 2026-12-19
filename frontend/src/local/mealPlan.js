/**
 * Diet planner math — 1:1 twin of backend/app/services/diet/meal_plan.py
 * (food library, day totals, preset generator, equal-calorie swaps, the carb
 * re-size when the calorie target moves). Same functions, same order of
 * operations, same test cases (mealPlan.test.js ⇄ tests/test_meal_plan.py).
 * Change both together. Read the Python docstring for the vocabulary
 * (food · item · role) and the owner's rulings.
 */
import foodData from '../data/foods.json'
import { buildBreakdown } from './api/diet'

export const GROUPS = ['protein', 'carb', 'veg', 'fruit', 'dairy', 'fat']
export const STYLES = ['normal', 'high_carb', 'low_carb']
export const PROTEIN_PREFS = ['any', 'meat', 'fish', 'plant']
export const MIN_MEALS = 2
export const MAX_MEALS = 6

export const FAT_MIN_G_PER_KG = 0.6
export const FAT_MIN_SHARE = 0.20

const STYLE_FAT_FACTOR = { normal: 1.0, high_carb: 0.75, low_carb: 1.35 }
const BREAKFAST_PROTEIN_SHARE = 0.6
const VEG_GRAMS = 150
const FIXED_ROLES = ['veg', 'fruit', 'dairy']
const BREAKFAST_DAIRY_GRAMS = 250

const BREAKFAST = {
  protein: ['egg', 'greek_yogurt', 'tofu'],
  carb: ['oats', 'bread_wholewheat', 'bread_white', 'quinoa', 'sweet_potato'],
  fruit: ['banana', 'apple', 'orange', 'papaya'],
  dairy: ['milk_skim', 'soy_milk'],
  fat: ['peanut_butter', 'butter', 'chia', 'avocado', 'olive_oil'],
}
const MAIN_PROTEIN = {
  any: ['chicken_breast', 'beef_ground_90', 'tilapia', 'chicken_thigh', 'pork_loin', 'salmon',
    'turkey_breast', 'tuna_canned'],
  meat: ['chicken_breast', 'beef_ground_90', 'turkey_breast', 'pork_loin', 'chicken_thigh', 'beef_sirloin'],
  fish: ['tilapia', 'salmon', 'tuna_canned', 'cod', 'sardines_canned', 'shrimp'],
  plant: ['tofu', 'tempeh', 'lentils', 'chickpeas', 'black_beans', 'kidney_beans'],
}
const MAIN_CARB = ['rice_white', 'potato', 'pasta', 'sweet_potato', 'rice_brown', 'quinoa']
const MAIN_VEG = ['mixed_veg', 'broccoli', 'green_beans', 'carrot', 'spinach', 'zucchini']
const MAIN_FAT = ['olive_oil', 'avocado']

export const PREFERENCE_EXCLUDES = {
  vegetarian: ['meat', 'pork', 'fish'],
  vegan: ['meat', 'pork', 'fish', 'dairy', 'egg'],
  pescatarian: ['meat', 'pork'],
  lactose_free: ['dairy'],
  gluten_free: ['gluten'],
  no_pork: ['pork'],
  nut_allergy: ['nuts'],
}

const LIB = Object.fromEntries(foodData.foods.map(f => [f.key, f]))
/** key -> food, in file order. */
export const library = () => LIB
export const foodList = foodData.foods

/** Food name in the current language (English fallback). */
export const foodName = (key, lang, foods = null) => {
  const f = (foods || LIB)[key]
  return f?.names[lang] || f?.names.en || key
}

const roundHalfUp = x => Math.floor(x + 0.5)

export function allowed(food, prefs = [], dislikes = []) {
  if (dislikes.includes(food.key)) return false
  const banned = new Set(prefs.flatMap(p => PREFERENCE_EXCLUDES[p] || []))
  return !food.tags.some(t => banned.has(t))
}

function firstAllowed(keys, prefs, dislikes) {
  for (const k of keys) if (LIB[k] && allowed(LIB[k], prefs, dislikes)) return k
  return null
}

export function gramsOf(item, foods = null) {
  const food = (foods || LIB)[item.food]
  return food.unit ? item.amount * food.unit_g : item.amount
}

export function roundAmount(food, grams) {
  if (food.unit === 'tbsp') return roundHalfUp(grams / food.unit_g * 2) / 2
  if (food.unit) return roundHalfUp(grams / food.unit_g)
  return roundHalfUp(grams / 10) * 10
}

export function itemNutrition(item, foods = null) {
  const food = (foods || LIB)[item.food]
  const f = gramsOf(item, foods) / 100.0
  const micros = {}
  for (const [k, v] of Object.entries(food.micros)) micros[k] = v * f
  return {
    kcal: food.kcal * f, protein_g: food.protein_g * f, carbs_g: food.carbs_g * f,
    fat_g: food.fat_g * f, fiber_g: food.fiber_g * f, micros,
  }
}

const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']

/** Summed kcal / macros / fibre (1 decimal) and raw micros for a list of items. */
export function totals(items, foods = null) {
  const out = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 }
  const micros = {}
  for (const it of items) {
    const n = itemNutrition(it, foods)
    for (const k of MACROS) out[k] += n[k]
    for (const [k, v] of Object.entries(n.micros)) micros[k] = (micros[k] || 0) + v
  }
  const rounded = {}
  for (const k of MACROS) rounded[k] = roundHalfUp(out[k] * 10) / 10
  rounded.micros = micros
  return rounded
}

export function microScore(items, sex) {
  const rows = buildBreakdown(totals(items).micros, sex)
  return rows.reduce((a, r) => a + (r.rda ? Math.min(r.amount / r.rda, 1.0) : 0), 0)
}

/**
 * What one portion is richest in: the top vitamins/minerals by share of the
 * daily target (at least 10%). Display-only (the meal rows), so it has no
 * server twin. Returns [{ nutrient, pct }].
 */
export function richIn(item, sex, foods = null, count = 2) {
  const rows = buildBreakdown(itemNutrition(item, foods).micros, sex)
  return rows
    .filter(r => r.rda && r.amount / r.rda >= 0.1)
    .map(r => ({ nutrient: r.name, pct: Math.round((r.amount / r.rda) * 100) }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, count)
}

export function nutrientGaps(items, sex, prefs = [], dislikes = []) {
  const rows = buildBreakdown(totals(items).micros, sex)
  const gaps = []
  for (const r of rows) {
    if (r.status !== 'low') continue
    let best = null
    let bestVal = 0
    for (const food of foodData.foods) {
      if (!allowed(food, prefs, dislikes) || food.kcal <= 0) continue
      let val = 0
      for (const [k, v] of Object.entries(food.micros)) {
        if (k.slice(0, k.lastIndexOf('_')) === r.name) val = v / food.kcal
      }
      if (val > bestVal) { best = food.key; bestVal = val }
    }
    gaps.push({ nutrient: r.name, pct: r.pct, suggest: best })
  }
  return gaps
}

export function fatMinimumG(weightKg, calorieTarget) {
  if (weightKg) return roundHalfUp(FAT_MIN_G_PER_KG * weightKg)
  return roundHalfUp(FAT_MIN_SHARE * calorieTarget / 9)
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

function det3(m) {
  return (m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))
}

function solve3(a, b) {
  const d = det3(a)
  if (Math.abs(d) < 1e-9) return null
  const out = []
  for (let col = 0; col < 3; col++) {
    const m = a.map(row => row.slice())
    for (let r = 0; r < 3; r++) m[r][col] = b[r]
    out.push(det3(m) / d)
  }
  return out
}

function sizeMeal(fixed, variable, kcal, protein, fat) {
  const rem = { kcal, protein_g: protein, fat_g: fat }
  for (const it of fixed) {
    const n = itemNutrition(it)
    for (const k of Object.keys(rem)) rem[k] -= n[k]
  }
  const perG = variable.map(v => ({
    kcal: LIB[v.food].kcal / 100.0, protein_g: LIB[v.food].protein_g / 100.0, fat_g: LIB[v.food].fat_g / 100.0,
  }))

  let grams = null
  if (variable.length === 3) {
    grams = solve3(
      [perG.map(p => p.protein_g), perG.map(p => p.fat_g), perG.map(p => p.kcal)],
      [rem.protein_g, rem.fat_g, rem.kcal],
    )
    if (grams !== null && Math.min(...grams) < 0) grams = null
  }
  if (grams === null) {
    const [pa, pb] = perG
    const det = pa.protein_g * pb.kcal - pb.protein_g * pa.kcal
    let g = null
    if (Math.abs(det) > 1e-9) {
      const ga = (rem.protein_g * pb.kcal - pb.protein_g * rem.kcal) / det
      const gb = (pa.protein_g * rem.kcal - rem.protein_g * pa.kcal) / det
      if (ga >= 0 && gb >= 0) g = [ga, gb]
    }
    if (g === null) {
      let ga = pa.protein_g ? Math.max(rem.protein_g, 0) / pa.protein_g : 0.0
      if (pa.kcal) ga = Math.min(ga, Math.max(rem.kcal, 0) / pa.kcal)
      const left = rem.kcal - ga * pa.kcal
      g = [ga, pb.kcal ? Math.max(left, 0) / pb.kcal : 0.0]
    }
    grams = [...g, ...Array(variable.length - 2).fill(0.0)]
  }

  const out = []
  variable.forEach((v, i) => {
    const amount = roundAmount(LIB[v.food], grams[i])
    if (amount > 0) out.push({ ...v, amount })
  })
  return out
}

function skeleton(meals, proteinPref, prefs, dislikes) {
  const rotate = (keys, i) => {
    const ok = keys.filter(k => LIB[k] && allowed(LIB[k], prefs, dislikes))
    return ok.length ? ok[i % ok.length] : null
  }
  const plan = []
  let fixed = []
  let variable = []
  const fruit = firstAllowed(BREAKFAST.fruit, prefs, dislikes)
  if (fruit) fixed.push({ meal: 0, food: fruit, amount: LIB[fruit].unit ? 1.0 : 150.0, role: 'fruit' })
  const dairy = firstAllowed(BREAKFAST.dairy, prefs, dislikes)
  if (dairy) fixed.push({ meal: 0, food: dairy, amount: BREAKFAST_DAIRY_GRAMS, role: 'dairy' })
  for (const role of ['protein', 'carb', 'fat']) {
    const k = firstAllowed(BREAKFAST[role], prefs, dislikes)
    if (k) variable.push({ meal: 0, food: k, amount: 0.0, role })
  }
  plan.push([fixed, variable])

  const proteins = MAIN_PROTEIN[proteinPref] || MAIN_PROTEIN.any
  for (let m = 1; m < meals; m++) {
    const i = m - 1
    const p = rotate(proteins, i) || rotate(MAIN_PROTEIN.plant, i)
    fixed = []
    variable = []
    const veg = rotate(MAIN_VEG, i)
    if (veg) fixed.push({ meal: m, food: veg, amount: VEG_GRAMS, role: 'veg' })
    for (const [role, key] of [['protein', p], ['carb', rotate(MAIN_CARB, i)], ['fat', firstAllowed(MAIN_FAT, prefs, dislikes)]]) {
      if (key) variable.push({ meal: m, food: key, amount: 0.0, role })
    }
    plan.push([fixed, variable])
  }
  return plan
}

function improveMicros(items, sex, prefs, dislikes) {
  items = items.map(it => ({ ...it }))
  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx]
    if (it.role !== 'veg' && it.role !== 'fruit') continue
    const grams = gramsOf(it)
    const taken = new Set(items.filter((o, j) => j !== idx && o.role === it.role).map(o => o.food))
    let bestItems = items
    let bestScore = microScore(items, sex)
    for (const food of foodData.foods) {
      if (food.group !== it.role || food.key === it.food || taken.has(food.key) || !allowed(food, prefs, dislikes)) continue
      const amount = roundAmount(food, grams)
      if (amount <= 0) continue
      const trial = [...items.slice(0, idx), { ...it, food: food.key, amount }, ...items.slice(idx + 1)]
      const score = microScore(trial, sex)
      if (score > bestScore + 1e-9) { bestItems = trial; bestScore = score }
    }
    items = bestItems
  }
  return items
}

/** A preset day: { items, gaps }. Calories split evenly over `meals`. */
export function generate({
  calorie_target, protein_g, fat_g, meals, style = 'normal', protein_pref = 'any',
  fat_min_g = 0, sex = 'male', prefs = [], dislikes = [],
}) {
  meals = Math.max(MIN_MEALS, Math.min(MAX_MEALS, Math.trunc(meals)))
  const fatDay = Math.max(fat_g * (STYLE_FAT_FACTOR[style] ?? 1.0), fat_min_g)
  const kcalMeal = calorie_target / meals
  const fatMeal = fatDay / meals
  const share = protein_g / meals
  const breakfastP = share * BREAKFAST_PROTEIN_SHARE
  const mainP = (protein_g - breakfastP) / (meals - 1)

  const skel = skeleton(meals, protein_pref, prefs, dislikes)
  const sizeAll = fixedByMeal => {
    const out = []
    skel.forEach(([, variable], m) => {
      const fixed = fixedByMeal[m]
      out.push(...fixed)
      if (variable.length >= 2) out.push(...sizeMeal(fixed, variable, kcalMeal, m === 0 ? breakfastP : mainP, fatMeal))
      else out.push(...variable.map(v => ({ ...v, amount: roundAmount(LIB[v.food], 100) })))
    })
    return out
  }

  let items = sizeAll(skel.map(([fixed]) => fixed))
  items = improveMicros(items, sex, prefs, dislikes)
  items = sizeAll(Array.from({ length: meals }, (_, m) =>
    items.filter(it => it.meal === m && FIXED_ROLES.includes(it.role))))
  items.sort((a, b) => a.meal - b.meal || GROUPS.indexOf(a.role) - GROUPS.indexOf(b.role))
  return { items, gaps: nutrientGaps(items, sex, prefs, dislikes) }
}

// ---------------------------------------------------------------------------
// Swaps and the carb re-size
// ---------------------------------------------------------------------------

/** Replace an item's food at about the same calories: { item, delta } (delta = new − old). */
export function swap(item, newFood, foods = null) {
  const food = (foods || LIB)[newFood]
  const old = itemNutrition(item, foods)
  const grams = food.kcal ? old.kcal / food.kcal * 100 : gramsOf(item, foods)
  let amount = roundAmount(food, grams)
  if (amount <= 0) amount = food.unit === 'tbsp' ? 0.5 : (food.unit ? 1.0 : 10.0)
  const next = { ...item, food: newFood, amount }
  const n = itemNutrition(next, foods)
  const delta = {}
  for (const k of ['kcal', 'protein_g', 'carbs_g', 'fat_g']) delta[k] = roundHalfUp(n[k] - old[k])
  return { item: next, delta }
}

export function swapOptions(item, prefs = [], dislikes = [], foods = null) {
  return Object.values(foods || LIB)
    .filter(f => f.group === item.role && f.key !== item.food && allowed(f, prefs, dislikes))
    .map(f => swap(item, f.key, foods))
}

/** The calorie target moved: spread the change evenly over the carb lines. */
export function resizeCarbs(items, oldKcal, newKcal, foods = null) {
  const lib = foods || LIB
  const carbs = items.map((it, i) => (it.role === 'carb' ? i : -1)).filter(i => i >= 0)
  if (!carbs.length || oldKcal === newKcal) return { items: items.map(it => ({ ...it })), changes: [] }
  const perLine = (newKcal - oldKcal) / carbs.length
  const out = items.map(it => ({ ...it }))
  const changes = []
  for (const i of carbs) {
    const it = out[i]
    const food = lib[it.food]
    const grams = food.kcal ? Math.max(gramsOf(it, lib) + perLine / (food.kcal / 100.0), 0) : gramsOf(it, lib)
    const amount = roundAmount(food, grams)
    if (amount !== it.amount) changes.push({ meal: it.meal, food: it.food, from: it.amount, to: amount })
    it.amount = amount
  }
  return { items: out.filter(it => it.amount > 0), changes }
}

// ---------------------------------------------------------------------------
// The stored plan (settings.diet_plan)
// ---------------------------------------------------------------------------

/** Which template a weekday (0 = Monday … 6 = Sunday) uses: the first that lists it, else the first. */
export function templateForDay(plan, weekday) {
  const ts = plan?.templates || []
  return ts.find(t => (t.weekdays || []).includes(weekday)) || ts[0] || null
}

/** Default meal-name keys (i18n diet.plan.meal.<key>) for a meal count. */
export function defaultMealNameKeys(n) {
  return {
    2: ['breakfast', 'dinner'],
    3: ['breakfast', 'lunch', 'dinner'],
    4: ['breakfast', 'lunch', 'snack', 'dinner'],
    5: ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack', 'dinner'],
    6: ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack', 'dinner', 'eveningSnack'],
  }[n] || []
}

// ---------------------------------------------------------------------------
// Phase 2 — custom foods and prices (twin of meal_plan.py's section)
// ---------------------------------------------------------------------------

export function customFoodEntry(c) {
  return {
    key: c.key, fdc_id: null, group: c.group,
    names: { en: c.name, 'pt-BR': c.name, de: c.name },
    unit: c.unit ?? null, unit_g: c.unit_g ?? null, tags: [...(c.tags || [])],
    kcal: c.kcal, protein_g: c.protein_g, carbs_g: c.carbs_g,
    fat_g: c.fat_g, fiber_g: c.fiber_g || 0, micros: {}, custom: true,
  }
}

/** The built-in library plus this user's custom foods (key -> food). */
export function foodIndex(customFoods) {
  if (!customFoods || !customFoods.length) return LIB
  const out = { ...LIB }
  for (const c of customFoods) out[c.key] = customFoodEntry(c)
  return out
}

export const CURRENCY_BY_LANGUAGE = { en: 'GBP', 'pt-BR': 'BRL', de: 'EUR' }
export const CURRENCIES = ['GBP', 'EUR', 'BRL', 'USD']
export const DAYS_PER_MONTH = 30

export const currencyFor = (currency, language) => currency || CURRENCY_BY_LANGUAGE[language || 'en'] || 'GBP'

/** What one line costs, or null when its food has no price. */
export function itemCost(item, prices, foods = null) {
  const p = (prices || {})[item.food]
  if (!p) return null
  const food = (foods || LIB)[item.food]
  if (p.per === 'unit') return food.unit ? p.price * item.amount : null
  return p.price * gramsOf(item, foods) / 1000.0
}

export function costSummary(items, prices, foods = null) {
  let total = 0
  let priced = 0
  let unpriced = 0
  for (const it of items) {
    const c = itemCost(it, prices, foods)
    if (c === null) unpriced += 1
    else { total += c; priced += 1 }
  }
  return { total: roundHalfUp(total * 100) / 100, priced, unpriced }
}

/** A fresh custom-food key, matching the server's ^c_[a-z0-9]{4,20}$. */
export const newCustomKey = () => `c_${Math.random().toString(36).slice(2, 10).padEnd(6, '0')}`
