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

export const isVeteran = experience => experience === VETERAN

/** Single-field problem in a (partial) settings body, or null. */
function fieldError(body) {
  const has = k => body[k] !== undefined && body[k] !== null
  if (has('calorie_target') && body.calorie_target < MIN_CALORIES)
    return `calorie_target must be at least ${MIN_CALORIES}`
  if (has('calorie_floor') && body.calorie_floor < MIN_CALORIES)
    return `calorie_floor must be at least ${MIN_CALORIES}`
  if (has('goal_kg_per_week') && (body.goal_kg_per_week < MIN_GOAL || body.goal_kg_per_week > MAX_GOAL))
    return `goal_kg_per_week must be between ${MIN_GOAL} and ${MAX_GOAL}`
  if (has('training_days_per_week') &&
      !(Number.isInteger(body.training_days_per_week) && body.training_days_per_week >= 0 && body.training_days_per_week <= 7))
    return 'training_days_per_week must be 0–7'
  if (has('training_experience') && !TRAINING_EXPERIENCE.includes(body.training_experience))
    return `training_experience must be one of ${TRAINING_EXPERIENCE.join(', ')}`
  if (has('intro_reason') && !INTRO_REASONS.includes(body.intro_reason))
    return `intro_reason must be one of ${INTRO_REASONS.join(', ')}`
  return null
}

/** Cross-field problem in a merged settings row, or null (mirrors settings_rule_error). */
export function settingsRuleError(merged) {
  const veteran = isVeteran(merged.training_experience)
  if (merged.goal_kg_per_week != null && merged.goal_kg_per_week < SAFE_MIN_GOAL && !veteran)
    return 'A goal faster than −0.5 kg/week needs 3+ years of training.'
  if (merged.training_days_per_week === 7 && !veteran)
    return 'Training 7 days a week needs 3+ years of training.'
  return null
}

/** Everything the server would refuse for this save, or null. */
export function settingsSaveError(stored, body) {
  return fieldError(body) || settingsRuleError({ ...stored, ...body })
}
