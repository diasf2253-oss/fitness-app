/**
 * The new-account intro's rules, kept out of the screens so they can be
 * tested on their own: which screens show, when Continue is allowed, what
 * happens to locked choices when experience drops, and what gets saved.
 */
import { parseDecimal } from '../../lib/num'
import { MIN_CALORIES, NOT_SURE_DAYS, startingTarget } from '../../local/startingTarget'
import { isVeteran } from '../../local/settingsRules'
import { DEFAULT_PROTEIN, goalKgPerWeek, proteinGrams } from '../../local/goalTargets'
import { formatNumber, getCurrentLanguage, t } from '../../i18n'
import { AREA_KEYS } from '../../areas/areas'
import { fmtPct, goalBoth } from '../../lib/goalFormat'

/** Stage names are message keys (translated where they're drawn). */
export const STAGES = ['intro.stages.goal', 'intro.stages.about', 'intro.stages.plan']

/** Every screen, in order, with the stage (0-2) it belongs to. */
const ALL_STEPS = [
  ['areas', 0],
  ['reason', 0], ['goal', 0], ['experience', 0], ['speed', 0], ['days', 0],
  ['sex', 1], ['age', 1], ['height', 1], ['weight', 1], ['dietPrefs', 1],
  ['knowCalories', 2], ['plan', 2], ['health', 2],
]
export const stageOf = step => ALL_STEPS.find(([id]) => id === step)[1]

/** Dietary preferences (intro + Settings); twin of schemas.DietaryPref and mealPlan PREFERENCE_EXCLUDES. */
export const DIETARY_PREFS = ['vegetarian', 'vegan', 'pescatarian', 'lactose_free', 'gluten_free', 'no_pork', 'nut_allergy']

/** Toggle one dietary preference on or off. */
export const togglePref = (list, key) => (list.includes(key) ? list.filter(k => k !== key) : [...list, key])

/** Weekly speeds in % of bodyweight; −1.0 % needs 3+ years of training. */
export const AGGRESSIVE_CUT = -1.0
export const SPEEDS = {
  cut: [-0.25, -0.5, -0.75, AGGRESSIVE_CUT],
  bulk: [0.25, 0.5, 0.75, 1.0],
}

/** Message key shown (with an "I understand" tick) for −1.0 %/week — here and on the Diet page. */
export const CUT_WARNING = 'intro.warnings.cut'
/** Message key shown (with an "I understand" tick) for 7 training days. */
export const DAYS_WARNING = 'intro.warnings.days'

export const initialAnswers = {
  areas: AREA_KEYS,    // the areas to show (at least one)
  reason: null,
  goal: null,          // 'cut' | 'maintain' | 'bulk' | 'unsure'
  experience: null,    // 'new' | 'lt1' | '1to3' | '3plus'
  speed: null,         // % of bodyweight a week, signed
  speedAck: false,     // "I understand" for −1.0
  days: null,          // 0-7 | 'unsure'
  daysAck: false,      // "I understand" for 7
  sex: null,
  age: '',
  height: '',
  weight: '',
  dietPrefs: [],       // dietary preferences (none = no restrictions)
  knowCalories: null,  // 'yes' | 'no'
  typedCalories: '',
}

/** The screens this person will see, given their answers so far. */
export function visibleSteps(answers, { showHealth = false } = {}) {
  return ALL_STEPS.map(([id]) => id).filter(id => {
    if (id === 'speed') return answers.goal === 'cut' || answers.goal === 'bulk'
    if (id === 'health') return showHealth
    if (id === 'dietPrefs') return answers.areas.includes('diet')
    return true
  })
}

/** Locked choices (−1.0 %/week, 7 days) need 3+ years of training. */
export const isLocked = (experience, { speed, days }) =>
  !isVeteran(experience) && (speed === AGGRESSIVE_CUT || days === 7)

/** Pick an experience level; dropping below 3+ clears any locked choice. */
export function withExperience(answers, experience) {
  const next = { ...answers, experience }
  if (!isVeteran(experience)) {
    if (next.speed === AGGRESSIVE_CUT) { next.speed = null; next.speedAck = false }
    if (next.days === 7) { next.days = null; next.daysAck = false }
  }
  return next
}

/** Pick a goal; a cut speed means nothing for a bulk (and vice versa). */
export function withGoal(answers, goal) {
  if (goal === answers.goal) return answers
  return { ...answers, goal, speed: null, speedAck: false }
}

/** The weekly goal in % of bodyweight (what gets saved). */
export function goalPct(answers) {
  return answers.goal === 'cut' || answers.goal === 'bulk' ? answers.speed : 0
}

/** That goal in kg/week at the weight typed in (0 before the weight screen). */
export const goalKg = answers => goalKgPerWeek(goalPct(answers), weightValue(answers))

export const trainingDays = answers => (answers.days === 'unsure' ? NOT_SURE_DAYS : answers.days)

/** Fewer training days ⇒ more rest days allowed before the streak breaks. */
export const restGapFor = days => (days <= 3 ? 2 : 1)

const int = s => {
  const n = parseDecimal(s)
  return n !== null && Number.isInteger(n) ? n : null
}
export const ageValue = a => { const n = int(a.age); return n !== null && n >= 13 && n <= 100 ? n : null }
export const heightValue = a => { const n = parseDecimal(a.height); return n !== null && n >= 100 && n <= 250 ? n : null }
export const weightValue = a => { const n = parseDecimal(a.weight); return n !== null && n >= 30 && n <= 300 ? n : null }
/** A typed calorie target, or null when it's missing or under 1,600. */
export const caloriesValue = s => { const n = int(s); return n !== null && n >= MIN_CALORIES && n <= 10000 ? n : null }

/** May the person press Continue on this screen? */
export function canContinue(step, a) {
  switch (step) {
    case 'reason': return a.reason !== null
    case 'goal': return a.goal !== null
    case 'experience': return a.experience !== null
    case 'speed':
      return a.speed !== null && !isLocked(a.experience, { speed: a.speed })
        && (a.speed !== AGGRESSIVE_CUT || a.speedAck)
    case 'days':
      return a.days !== null && !isLocked(a.experience, { days: a.days })
        && (a.days !== 7 || a.daysAck)
    case 'sex': return a.sex !== null
    case 'age': return ageValue(a) !== null
    case 'height': return heightValue(a) !== null
    case 'weight': return weightValue(a) !== null
    case 'knowCalories':
      return a.knowCalories === 'no' || (a.knowCalories === 'yes' && caloriesValue(a.typedCalories) !== null)
    default: return true
  }
}

/** The suggested targets from the formula (protein is always suggested). */
export function suggestion(a) {
  return startingTarget({
    sex: a.sex, age: ageValue(a), heightCm: heightValue(a), weightKg: weightValue(a),
    daysPerWeek: trainingDays(a), goalKgPerWeek: goalKg(a),
  })
}

/** Starting values for the Your plan screen. */
export function planDefaults(a) {
  const s = suggestion(a)
  const typed = a.knowCalories === 'yes' ? caloriesValue(a.typedCalories) : null
  // Protein is a ratio (g per kg, 1.8–2.2); 2.0 is the starting target's maths.
  return { calories: String(typed ?? s.calories), protein: DEFAULT_PROTEIN, upperLower: true }
}

/** The protein grams a ratio means at the weight typed in. */
export const planProteinGrams = (a, ratio) => proteinGrams(ratio, weightValue(a), null)

/** A weekly % goal in the current language — with its kg/week once the weight
 *  is known: −0.5 → "−0.5% a week", or "−0.5% ≈ −0.4 kg/week" at 80 kg. */
export function fmtRate(pct, weightKg = null) {
  return weightKg ? goalBoth(pct, goalKgPerWeek(pct, weightKg)) : t('goalFmt.pct', { pct: fmtPct(pct) })
}

export function goalLabel(a) {
  const g = goalPct(a)
  if (g === 0) return t('intro.goalLabel.maintain')
  return t(g < 0 ? 'intro.goalLabel.cut' : 'intro.goalLabel.bulk', { rate: fmtRate(g, weightValue(a)) })
}

/** One-line reasons shown under the calorie and protein numbers. */
export function planReasons(a) {
  const g = goalPct(a)
  const days = trainingDays(a)
  const goalPart = g === 0 ? t('intro.reasonsText.maintenance')
    : t(g < 0 ? 'intro.reasonsText.cut' : 'intro.reasonsText.bulk', { rate: fmtRate(g, weightValue(a)) })
  const calories = a.knowCalories === 'yes'
    ? t('intro.reasonsText.entered')
    : t('intro.reasonsText.based', { count: days, goal: goalPart })
  return { calories, protein: t('intro.reasonsText.protein', { weight: formatNumber(getCurrentLanguage(), weightValue(a)) }) }
}

/** The single PUT /api/settings body sent when the intro finishes. */
export function settingsPayload(a, plan) {
  const days = trainingDays(a)
  return {
    enabled_areas: a.areas,
    intro_reason: a.reason,
    training_experience: a.experience,
    training_days_per_week: days,
    goal_pct_per_week: goalPct(a),
    sex: a.sex,
    age: ageValue(a),
    height_cm: heightValue(a),
    calorie_target: caloriesValue(plan.calories),
    protein_g_per_kg: plan.protein,
    // The adaptive engine's default floor is 1,800 — it would push a
    // 1,600–1,790 start back up on the first Monday.
    calorie_floor: MIN_CALORIES,
    // Steers the generated meal plan (Diet page); editable in Settings.
    dietary_prefs: a.dietPrefs,
    streak_rest_gap: restGapFor(days),
    // The "how the app works" tour follows the intro once (see tourLogic.js).
    tour_seen: false,
    onboarded: true,
  }
}

/** The 4-day Upper/Lower suggestion applies only to "I'm not sure" days, with Training on. */
export const suggestsUpperLower = a => a.days === 'unsure' && a.areas.includes('training')
export const UPPER_LOWER_REQUEST = { days_per_week: 4, split_type: 'upper_lower', priority_muscles: [] }
