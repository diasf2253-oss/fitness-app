/**
 * Settings rules — the twin of the checks the server makes on PUT /api/settings
 * (schemas.AppSettingsUpdate ranges + services/user_settings.settings_rule_error).
 * Local-first phones save settings on the device and sync later, so the
 * server's 422 never runs for them: these rules must hold here too.
 *
 * Also used by the UI (intro, Diet page) to know what to lock.
 */
import { MIN_CALORIES } from './startingTarget'

/** Experience level that unlocks −1.0 kg/week and 7 training days. */
export const VETERAN = '3plus'
/** A goal below this (a faster cut) needs VETERAN. */
export const SAFE_MIN_GOAL = -0.5
export const MIN_GOAL = -1.0
export const MAX_GOAL = 0.5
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
  if (has('goal_kg_per_week') && (body.goal_kg_per_week < MIN_GOAL || body.goal_kg_per_week > MAX_GOAL))
    return ['goal_kg_per_week', `goal_kg_per_week must be between ${MIN_GOAL} and ${MAX_GOAL}`]
  if (has('training_days_per_week') &&
      !(Number.isInteger(body.training_days_per_week) && body.training_days_per_week >= 0 && body.training_days_per_week <= 7))
    return ['training_days_per_week', 'training_days_per_week must be 0–7']
  if (has('training_experience') && !TRAINING_EXPERIENCE.includes(body.training_experience))
    return ['training_experience', `training_experience must be one of ${TRAINING_EXPERIENCE.join(', ')}`]
  if (has('intro_reason') && !INTRO_REASONS.includes(body.intro_reason))
    return ['intro_reason', `intro_reason must be one of ${INTRO_REASONS.join(', ')}`]
  if (has('language') && !LANGUAGE_CODES.includes(body.language))
    return ['language', `language must be one of ${LANGUAGE_CODES.join(', ')}`]
  return null
}

/** English text for each cross-field rule code (twin of SETTINGS_RULE_MESSAGES). */
export const SETTINGS_RULE_MESSAGES = {
  goal_needs_veteran: 'A goal faster than −0.5 kg/week needs 3+ years of training.',
  days_needs_veteran: 'Training 7 days a week needs 3+ years of training.',
}

/** Code of the first broken cross-field rule in a merged settings row, or null
 *  (mirrors settings_rule_error). */
export function settingsRuleError(merged) {
  const veteran = isVeteran(merged.training_experience)
  if (merged.goal_kg_per_week != null && merged.goal_kg_per_week < SAFE_MIN_GOAL && !veteran)
    return 'goal_needs_veteran'
  if (merged.training_days_per_week === 7 && !veteran)
    return 'days_needs_veteran'
  return null
}

/** Everything the server would refuse for this save as { code, detail, params }, or null. */
export function settingsSaveError(stored, body) {
  const field = fieldError(body)
  if (field && (field[0] === 'calorie_target' || field[0] === 'calorie_floor'))
    return { code: 'calorie_min', detail: field[1], params: { min: MIN_CALORIES } }
  if (field) return { code: 'invalid', detail: field[1], params: { fields: [field[0]] } }
  const code = settingsRuleError({ ...stored, ...body })
  return code ? { code, detail: SETTINGS_RULE_MESSAGES[code], params: {} } : null
}
