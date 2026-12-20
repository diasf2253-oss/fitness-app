/**
 * Weight goal as % of bodyweight a week, protein as g per kg: the 1:1 twin of
 * backend/app/services/diet/goal_targets.py. Shared cases:
 * backend/tests/fixtures/goal_targets_cases.json (run by goalTargets.test.js).
 *
 *   kg/week = goal_pct_per_week / 100 × trend weight   (no weight ⇒ 0)
 *   protein = round(protein_g_per_kg × trend weight)   (no weight ⇒ the stored grams)
 *
 * The trend weight is the latest ISO-week average of real weigh-ins.
 */
import { weeklyAverages } from './api/weight_trend'

export const PCT_STEP = 0.25
export const MIN_PCT = -1.0
export const MAX_PCT = 1.0
/** Faster than this (i.e. −1.0 %) needs training_experience "3plus". */
export const SAFE_MIN_PCT = -0.75
export const DEFAULT_PCT = -0.5
/** The slider's stops → message key diet.goalLevels.<key>. */
export const GOAL_STOPS = [-1.0, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1.0]
const LEVEL_KEYS = ['aggressiveCut', 'moderateCut', 'easyCut', 'gentleCut', 'maintain', 'leanBulk', 'bulk', 'fastBulk', 'fastBulk']
export const goalLevelKey = pct => LEVEL_KEYS[GOAL_STOPS.indexOf(snapPct(pct))]

export const PROTEIN_STEP = 0.1
export const MIN_PROTEIN = 1.8
export const MAX_PROTEIN = 2.2
export const DEFAULT_PROTEIN = 2.0

// Guards x.5 cases against float noise so the server and the phone agree.
const EPS = 1e-9
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const plusZero = x => x + 0   // no −0 (Object.is(-0, 0) is false)

function roundHalfAway(x, places) {
  const f = 10 ** places
  return plusZero(Math.sign(x) * Math.floor(Math.abs(x) * f + 0.5 + EPS) / f)
}

const round1 = x => Math.round(x * 10) / 10

/** Nearest 0.25 step, inside −1.0…+1.0. */
export const snapPct = x => plusZero(clamp(Math.floor(x / PCT_STEP + 0.5 + EPS) * PCT_STEP, MIN_PCT, MAX_PCT))

/** Nearest 0.1 g/kg, inside 1.8…2.2. */
export const snapProtein = x => round1(clamp(Math.floor(x / PROTEIN_STEP + 0.5 + EPS) / 10, MIN_PROTEIN, MAX_PROTEIN))

export const isPctStep = x => Math.abs(x / PCT_STEP - Math.round(x / PCT_STEP)) < 1e-6
export const isProteinStep = x => Math.abs(x / PROTEIN_STEP - Math.round(x / PROTEIN_STEP)) < 1e-6

/** Weigh-in sources the trend weight ignores (twin of user_settings.trend_excluded_sources):
 *  every derived source in production; on staging, fictional 'sample' weigh-ins count. */
export function trendExcludedSources(staging) {
  return staging ? ['estimated'] : ['estimated', 'sample']
}

/** Latest ISO-week average of the given weigh-ins ({iso: kg}, real readings only), or null. */
export function trendWeight(weightByDate, todayIso) {
  const weeks = weeklyAverages(weightByDate, todayIso)
  return weeks.length ? weeks[weeks.length - 1].avg_kg : null
}

/** The signed kg/week the calorie engine works with; 0 with no weight yet. */
export function goalKgPerWeek(pct, trendKg) {
  if (!trendKg) return 0
  return roundHalfAway((pct / 100) * trendKg, 2)
}

/** Today's protein target in grams; the stored grams with no weight yet. */
export function proteinGrams(gPerKg, trendKg, fallbackG) {
  if (!trendKg) return fallbackG
  return Math.floor(gPerKg * trendKg + 0.5)
}

/** [goal %, clamped?] for a goal in kg/week (older data). Never flips a cut into a bulk. */
export function pctFromKg(kg, trendKg, veteran) {
  if (kg === 0) return [0, false]
  if (!trendKg) return [kg < 0 ? DEFAULT_PCT : 0.25, false]
  const stepped = Math.floor((kg / trendKg) * 100 / PCT_STEP + 0.5 + EPS) * PCT_STEP
  const pct = plusZero(clamp(stepped, veteran ? MIN_PCT : SAFE_MIN_PCT, MAX_PCT))
  return [pct, pct !== stepped]
}

/** [g/kg, clamped?] for a protein target in grams. No weight ⇒ 2.0. */
export function ratioFromGrams(grams, trendKg) {
  if (grams == null || !trendKg) return [DEFAULT_PROTEIN, false]
  const stepped = Math.floor(grams / trendKg / PROTEIN_STEP + 0.5 + EPS) / 10
  const ratio = round1(clamp(stepped, MIN_PROTEIN, MAX_PROTEIN))
  return [ratio, Math.abs(ratio - stepped) > 1e-9]
}

/**
 * The ratios of a settings row. A row pulled before the server had the new
 * columns has none yet: derive them from its kg/grams, like the migration.
 */
export function ratiosOf(row, trendKg) {
  return {
    goal_pct_per_week: row.goal_pct_per_week
      ?? pctFromKg(row.goal_kg_per_week ?? -0.5, trendKg, row.training_experience === '3plus')[0],
    protein_g_per_kg: row.protein_g_per_kg ?? ratioFromGrams(row.protein_target_g, trendKg)[0],
  }
}

/** {goal_pct_per_week, protein_g_per_kg, goal_kg_per_week, protein_target_g} for a row today. */
export function effectiveTargets(row, trendKg) {
  const r = ratiosOf(row, trendKg)
  return {
    ...r,
    goal_kg_per_week: goalKgPerWeek(r.goal_pct_per_week, trendKg),
    protein_target_g: proteinGrams(r.protein_g_per_kg, trendKg, row.protein_target_g ?? 180),
  }
}
