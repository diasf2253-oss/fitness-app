/**
 * Settings rules — the twin of the checks the server makes on PUT /api/settings
 * (schemas.AppSettingsUpdate ranges + services/user_settings.settings_rule_error).
 * Local-first phones save settings on the device and sync later, so the
 * server's 422 never runs for them: these rules must hold here too.
 *
 * Also used by the UI (intro, Diet page) to know what to lock.
 */
import { MIN_CALORIES } from './startingTarget'
import {
  MAX_PCT, MAX_PROTEIN, MIN_PCT, MIN_PROTEIN, SAFE_MIN_PCT, isPctStep, isProteinStep, pctFromKg, ratioFromGrams,
} from './goalTargets'
import { AREA_KEYS, validAreas } from '../areas/areas'
import { CURRENCIES, GROUPS, PREFERENCE_EXCLUDES, PROTEIN_PREFS, STYLES, foodIndex } from './mealPlan'

/** Experience level that unlocks −1.0 %/week and 7 training days. */
export const VETERAN = '3plus'
/** A weekly goal (% of bodyweight) below this — a faster cut — needs VETERAN. */
export const SAFE_MIN_GOAL = SAFE_MIN_PCT
export const MIN_GOAL = MIN_PCT
export const MAX_GOAL = MAX_PCT
export const TRAINING_EXPERIENCE = ['new', 'lt1', '1to3', VETERAN]
export const INTRO_REASONS = ['lose_fat', 'build_muscle', 'get_stronger', 'get_healthier', 'exploring']
/** Interface languages (null = English). Same list as src/i18n LANGUAGES and the server's LANGUAGES. */
export const LANGUAGE_CODES = ['en', 'pt-BR', 'de']

export const isVeteran = experience => experience === VETERAN

/** Single-field problem in a (partial) settings body as [field, English detail], or null.
 *  The server's schema answers these with code "invalid" and params.fields. */
function fieldError(body) {
  const has = k => body[k] !== undefined && body[k] !== null
  if (has('calorie_target') && body.calorie_target < MIN_CALORIES)
    return ['calorie_target', `calorie_target must be at least ${MIN_CALORIES}`]
  if (has('calorie_floor') && body.calorie_floor < MIN_CALORIES)
    return ['calorie_floor', `calorie_floor must be at least ${MIN_CALORIES}`]
  if (has('goal_pct_per_week') && (body.goal_pct_per_week < MIN_GOAL || body.goal_pct_per_week > MAX_GOAL))
    return ['goal_pct_per_week', `goal_pct_per_week must be between ${MIN_GOAL} and ${MAX_GOAL}`]
  if (has('goal_pct_per_week') && !isPctStep(body.goal_pct_per_week))
    return ['goal_pct_per_week', 'goal_pct_per_week moves in steps of 0.25']
  if (has('protein_g_per_kg') && (body.protein_g_per_kg < MIN_PROTEIN || body.protein_g_per_kg > MAX_PROTEIN))
    return ['protein_g_per_kg', `protein_g_per_kg must be between ${MIN_PROTEIN} and ${MAX_PROTEIN}`]
  if (has('protein_g_per_kg') && !isProteinStep(body.protein_g_per_kg))
    return ['protein_g_per_kg', 'protein_g_per_kg moves in steps of 0.1']
  // Legacy fields (older screens): still range-checked, then converted to the ratios.
  if (has('goal_kg_per_week') && (body.goal_kg_per_week < -1.0 || body.goal_kg_per_week > 0.5))
    return ['goal_kg_per_week', 'goal_kg_per_week must be between -1 and 0.5']
  if (has('protein_target_g') && !(body.protein_target_g >= 0 && body.protein_target_g <= 600))
    return ['protein_target_g', 'protein_target_g must be 0–600']
  if (has('training_days_per_week') &&
      !(Number.isInteger(body.training_days_per_week) && body.training_days_per_week >= 0 && body.training_days_per_week <= 7))
    return ['training_days_per_week', 'training_days_per_week must be 0–7']
  if (has('training_experience') && !TRAINING_EXPERIENCE.includes(body.training_experience))
    return ['training_experience', `training_experience must be one of ${TRAINING_EXPERIENCE.join(', ')}`]
  if (has('intro_reason') && !INTRO_REASONS.includes(body.intro_reason))
    return ['intro_reason', `intro_reason must be one of ${INTRO_REASONS.join(', ')}`]
  if (has('language') && !LANGUAGE_CODES.includes(body.language))
    return ['language', `language must be one of ${LANGUAGE_CODES.join(', ')}`]
  if (has('enabled_areas') && !validAreas(body.enabled_areas))
    return ['enabled_areas', `enabled_areas must list at least one of ${AREA_KEYS.join(', ')}`]
  if (has('diet_plan')) {
    const e = dietPlanError(body.diet_plan)
    if (e) return ['diet_plan', e]
  }
  if (has('custom_foods')) {
    const e = customFoodsError(body.custom_foods)
    if (e) return ['custom_foods', e]
  }
  if (has('saved_meals')) {
    const m = body.saved_meals
    if (!Array.isArray(m) || m.length > 50 || m.some(x => !x.id || !x.name || String(x.name).length > 40
      || !Array.isArray(x.items) || !x.items.length || x.items.length > 20
      || x.items.some(it => !(it.amount > 0 && it.amount <= 5000) || !GROUPS.includes(it.role))))
      return ['saved_meals', 'invalid saved meals']
  }
  if (has('food_prices')) {
    const fp = body.food_prices
    if (typeof fp !== 'object' || Array.isArray(fp) || Object.keys(fp).length > 400
      || Object.values(fp).some(v => !(typeof v.price === 'number' && v.price >= 0 && v.price <= 100000) || !['kg', 'l', 'unit'].includes(v.per)))
      return ['food_prices', 'invalid prices']
  }
  if (has('currency') && !CURRENCIES.includes(body.currency)) return ['currency', `currency must be one of ${CURRENCIES.join(', ')}`]
  if (has('dietary_prefs') && (!Array.isArray(body.dietary_prefs) || body.dietary_prefs.some(x => !(x in PREFERENCE_EXCLUDES))))
    return ['dietary_prefs', 'unknown dietary preference']
  if (has('disliked_foods') && (!Array.isArray(body.disliked_foods) || body.disliked_foods.length > 100))
    return ['disliked_foods', 'at most 100 disliked foods']
  return null
}

const TAGS = ['meat', 'pork', 'fish', 'dairy', 'egg', 'gluten', 'nuts', 'soy']
const inRange = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi

/** English problem with custom foods, or null — twin of schemas.CustomFood. */
export function customFoodsError(list) {
  if (!Array.isArray(list) || list.length > 200) return 'at most 200 custom foods'
  for (const c of list) {
    if (!/^c_[a-z0-9]{4,20}$/.test(c.key || '')) return 'bad custom food key'
    if (!c.name || String(c.name).length > 40) return 'a custom food needs a name (≤ 40 characters)'
    if (!GROUPS.includes(c.group)) return 'unknown food group'
    if (c.unit != null && !['piece', 'slice', 'tbsp'].includes(c.unit)) return 'unknown unit'
    if (c.unit && !inRange(c.unit_g, 0.0001, 1000)) return 'a unit needs its weight in grams'
    if (!inRange(c.kcal, 0, 900)) return 'kcal must be 0–900 per 100 g'
    for (const k of ['protein_g', 'carbs_g', 'fat_g']) if (!inRange(c[k], 0, 100)) return `${k} must be 0–100 per 100 g`
    if (c.fiber_g != null && !inRange(c.fiber_g, 0, 100)) return 'fiber_g must be 0–100 per 100 g'
    if ((c.tags || []).some(t => !TAGS.includes(t))) return 'unknown tag'
  }
  return null
}

/** First food key a merged settings row uses that doesn't exist, or null (twin of diet_food_error). */
export function unknownFood(merged) {
  const known = foodIndex(merged.custom_foods || [])
  const used = []
  for (const t of merged.diet_plan?.templates || []) used.push(...(t.items || []).map(it => it.food))
  for (const m of merged.saved_meals || []) used.push(...(m.items || []).map(it => it.food))
  used.push(...Object.keys(merged.food_prices || {}))
  used.push(...(merged.disliked_foods || []))
  return used.find(k => !known[k]) ?? null
}

const DIET_FOOD_FIELDS = ['diet_plan', 'custom_foods', 'saved_meals', 'food_prices', 'disliked_foods']

/** English problem with a diet plan, or null — twin of schemas.DietPlan's checks. */
export function dietPlanError(plan) {
  if (typeof plan !== 'object' || Array.isArray(plan)) return 'diet_plan must be an object'
  const mode = plan.mode ?? 'none'
  if (!['none', 'preset', 'own'].includes(mode)) return 'mode must be none, preset or own'
  const meals = plan.meals_per_day ?? 3
  if (!Number.isInteger(meals) || meals < 2 || meals > 6) return 'meals_per_day must be 2–6'
  const names = plan.meal_names ?? []
  if (!Array.isArray(names) || names.length > 6 || names.some(n => n != null && (typeof n !== 'string' || n.length > 30)))
    return 'meal names are at most 30 characters'
  const templates = plan.templates ?? []
  if (!Array.isArray(templates) || templates.length > 7) return 'at most 7 day templates'
  for (const t of templates) {
    if (!t.id || String(t.id).length > 40 || !t.name || String(t.name).length > 40) return 'a template needs an id and a name (≤ 40 characters)'
    const days = t.weekdays ?? []
    if (days.length > 7 || new Set(days).size !== days.length || days.some(d => !Number.isInteger(d) || d < 0 || d > 6))
      return 'weekdays must be distinct numbers 0-6'
    if (t.style != null && !STYLES.includes(t.style)) return 'unknown template style'
    if (t.protein_pref != null && !PROTEIN_PREFS.includes(t.protein_pref)) return 'unknown protein preference'
    const items = t.items ?? []
    if (items.length > 80) return 'too many items'
    for (const it of items) {
      if (!Number.isInteger(it.meal) || it.meal < 0 || it.meal >= meals) return 'an item points at a meal past meals_per_day'
      if (typeof it.food !== 'string' || !it.food || it.food.length > 40) return 'unknown food'
      if (!(typeof it.amount === 'number' && it.amount > 0 && it.amount <= 5000)) return 'amount must be above 0'
      if (!GROUPS.includes(it.role)) return 'unknown role'
    }
  }
  return null
}

/** English text for each cross-field rule code (twin of SETTINGS_RULE_MESSAGES). */
export const SETTINGS_RULE_MESSAGES = {
  goal_needs_veteran: 'A goal faster than −0.75% of bodyweight a week needs 3+ years of training.',
  days_needs_veteran: 'Training 7 days a week needs 3+ years of training.',
  fat_below_minimum: "Fat can't go below {min} g a day.",
  unknown_food: "This plan uses a food that doesn't exist ({food}).",
}

/** The fat-minimum refusal for a save (only when fat is being changed), or null. */
export function fatMinimumError(body, fatMin) {
  if (body.fat_max_g == null || body.fat_max_g >= fatMin) return null
  return {
    code: 'fat_below_minimum',
    detail: SETTINGS_RULE_MESSAGES.fat_below_minimum.replace('{min}', fatMin),
    params: { min: fatMin },
  }
}

/** Code of the first broken cross-field rule in a merged settings row, or null
 *  (mirrors settings_rule_error). */
export function settingsRuleError(merged) {
  const veteran = isVeteran(merged.training_experience)
  if (merged.goal_pct_per_week != null && merged.goal_pct_per_week < SAFE_MIN_GOAL && !veteran)
    return 'goal_needs_veteran'
  if (merged.training_days_per_week === 7 && !veteran)
    return 'days_needs_veteran'
  return null
}

/**
 * An older screen's body still carrying kg/week or protein grams, turned into
 * the ratios (twin of user_settings.convert_legacy_changes). A ratio sent in
 * the same body wins; grams with no weight stay as the fallback grams.
 */
export function convertLegacyChanges(body, trendKg) {
  const out = { ...body }
  const kg = out.goal_kg_per_week
  delete out.goal_kg_per_week
  if (kg != null && out.goal_pct_per_week == null) out.goal_pct_per_week = pctFromKg(kg, trendKg, true)[0]
  const grams = out.protein_target_g
  delete out.protein_target_g
  if (grams != null && out.protein_g_per_kg == null) {
    if (trendKg) out.protein_g_per_kg = ratioFromGrams(grams, trendKg)[0]
    else out.protein_target_g = grams
  }
  return out
}

/** Everything the server would refuse for this save as { code, detail, params }, or null.
 *  `body` has already been through convertLegacyChanges (the handler does that after
 *  the field checks, so pass the raw body here and the converted one as `converted`). */
export function settingsSaveError(stored, body, converted = body) {
  const field = fieldError(body)
  if (field && (field[0] === 'calorie_target' || field[0] === 'calorie_floor'))
    return { code: 'calorie_min', detail: field[1], params: { min: MIN_CALORIES } }
  if (field) return { code: 'invalid', detail: field[1], params: { fields: [field[0]] } }
  const code = settingsRuleError({ ...stored, ...converted })
  if (code) return { code, detail: SETTINGS_RULE_MESSAGES[code], params: {} }
  if (DIET_FOOD_FIELDS.some(f => body[f] !== undefined)) {
    const food = unknownFood({ ...stored, ...body })
    if (food) return { code: 'unknown_food', detail: SETTINGS_RULE_MESSAGES.unknown_food.replace('{food}', food), params: { food } }
  }
  return null
}
