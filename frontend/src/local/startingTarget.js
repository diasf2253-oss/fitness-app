/**
 * Starting calorie + protein target for a brand-new account — the 1:1 twin of
 * backend/app/services/diet/starting_target.py. Production phones run
 * local-first, so the intro computes its suggestion here, offline. Change one,
 * change both: the worked example is tested in both suites.
 *
 *   BMR (Mifflin-St Jeor) = 10·kg + 6.25·cm − 5·age + 5 (male) / − 161 (female)
 *   activity factor: 0–1 days → 1.2 · 2–3 → 1.375 · 4–5 → 1.55 · 6–7 → 1.725
 *   goal adjustment (kcal/day) = goal_kg_per_week × 7700 / 7
 *   calories = round-to-10(BMR × factor + adjustment), never below 1,600
 *   protein  = round(2 g × bodyweight kg)
 */

/** The lowest daily calorie target the app will ever save. */
export const MIN_CALORIES = 1600
/** "I'm not sure" on the training-days question means this many days. */
export const NOT_SURE_DAYS = 4
const KCAL_PER_KG = 7700

export function activityFactor(daysPerWeek) {
  if (daysPerWeek <= 1) return 1.2
  if (daysPerWeek <= 3) return 1.375
  if (daysPerWeek <= 5) return 1.55
  return 1.725
}

export function bmr(sex, weightKg, heightCm, age) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age
  return base + (sex === 'male' ? 5 : -161)
}

/** {calories, protein_g}. daysPerWeek null/undefined means "not sure" (4). */
export function startingTarget({ sex, age, heightCm, weightKg, daysPerWeek, goalKgPerWeek }) {
  const days = daysPerWeek == null ? NOT_SURE_DAYS : daysPerWeek
  const maintenance = bmr(sex, weightKg, heightCm, age) * activityFactor(days)
  const adjustment = (goalKgPerWeek * KCAL_PER_KG) / 7
  // Math.round is half-up; the Python twin uses floor(x + 0.5) to match.
  const calories = Math.max(MIN_CALORIES, Math.round((maintenance + adjustment) / 10) * 10)
  return { calories, protein_g: Math.round(2 * weightKg) }
}
