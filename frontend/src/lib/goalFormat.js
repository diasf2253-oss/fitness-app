/**
 * How the weekly goal (% of bodyweight) and protein (g per kg) read on screen,
 * in the current language — Diet page, intro and Report share these so the
 * same number always reads the same way.
 *
 *   goalBoth(-0.75, -0.62)  → "−0.75% ≈ −0.6 kg/week"
 *   goalBoth(-0.5, null)    → "−0.5% a week · add a weigh-in to see kg"
 *   proteinReadout(2, 164)  → "2.0 g/kg = 164 g today"
 */
import { fmtNumber, t } from '../i18n'
import { goalLevelKey } from '../local/goalTargets'

const sign = x => (x > 0 ? '+' : x < 0 ? '−' : '')

/** "−0.75" / "+1" / "0" — the % without its unit. */
export const fmtPct = pct => `${sign(pct)}${fmtNumber(Math.abs(pct), { maximumFractionDigits: 2 })}`

/** "−0.6" — kg/week to one decimal, signed. */
export const fmtKg = kg => `${sign(kg)}${fmtNumber(Math.abs(kg), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`

/** The % with its kg/week equivalent; without a weight, a nudge to add one. */
export function goalBoth(pct, kg) {
  if (kg == null) return t('goalFmt.pctOnly', { pct: fmtPct(pct) })
  return t('goalFmt.both', { pct: fmtPct(pct), kg: fmtKg(kg) })
}

/** A report's plan goal: kg is 0 there when there's no weigh-in yet (shown as
 *  "add a weigh-in"); an answer from before the % existed shows its kg. */
export function planGoalText(plan) {
  const { goal_pct_per_week: pct, goal_kg_per_week: kg } = plan
  if (pct == null) return t('units.kgPerWeek', { value: fmtKg(kg) })
  if (!pct) return goalLevel(0)
  return goalBoth(pct, kg === 0 ? null : kg)
}

/** "Easy cut", "Maintain", "Lean bulk"… for a slider stop. */
export const goalLevel = pct => t(`goalFmt.levels.${goalLevelKey(pct)}`)

/** "2.0 g/kg = 164 g today", or "2.0 g/kg · add a weigh-in" with no weight. */
export function proteinReadout(ratio, grams) {
  const r = fmtNumber(ratio, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return grams == null ? t('goalFmt.proteinNoWeight', { ratio: r }) : t('goalFmt.protein', { ratio: r, grams: fmtNumber(grams) })
}
