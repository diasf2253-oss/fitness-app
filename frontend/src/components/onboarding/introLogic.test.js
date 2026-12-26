import { describe, expect, it } from 'vitest'
import {
  canContinue, fmtRate, goalKg, goalLabel, goalPct, initialAnswers, planProteinGrams, planDefaults, restGapFor, settingsPayload,
  suggestsUpperLower, trainingDays, visibleSteps, withExperience, withGoal,
} from './introLogic'

const base = {
  ...initialAnswers, reason: 'lose_fat', goal: 'cut', experience: '1to3', speed: -0.5,   // % of bodyweight a week
  days: 4, sex: 'male', age: '25', height: '180', weight: '80', knowCalories: 'no',
}

describe('screens shown', () => {
  it('skips the speed screen for maintain and "not sure"', () => {
    expect(visibleSteps({ ...base, goal: 'maintain' })).not.toContain('speed')
    expect(visibleSteps({ ...base, goal: 'unsure' })).not.toContain('speed')
    expect(visibleSteps({ ...base, goal: 'bulk' })).toContain('speed')
  })
  it('starts with the areas, and asks diet preferences only with Diet on', () => {
    expect(visibleSteps(base)[0]).toBe('areas')
    expect(visibleSteps(base)).toContain('dietPrefs')
    expect(visibleSteps({ ...base, areas: ['health', 'training'] })).not.toContain('dietPrefs')
    expect(suggestsUpperLower({ ...base, days: 'unsure', areas: ['health', 'diet'] })).toBe(false)
  })
  it('shows Apple Health only when asked (iOS)', () => {
    expect(visibleSteps(base)).not.toContain('health')
    expect(visibleSteps(base, { showHealth: true }).at(-1)).toBe('health')
  })
})

describe('goal and days', () => {
  it('"not sure" goal means maintenance (0 kg/week)', () => {
    expect(goalPct(withGoal(base, 'unsure'))).toBe(0)
    expect(goalKg(withGoal(base, 'unsure'))).toBe(0)
  })
  it('"not sure" days means 4 and suggests Upper/Lower', () => {
    const a = { ...base, days: 'unsure' }
    expect(trainingDays(a)).toBe(4)
    expect(suggestsUpperLower(a)).toBe(true)
    expect(suggestsUpperLower(base)).toBe(false)
  })
  it('switching cut → bulk clears the speed', () => {
    expect(withGoal(base, 'bulk').speed).toBeNull()
  })
  it('rest-day gap: 3 or fewer days → 2, otherwise 1', () => {
    expect(restGapFor(0)).toBe(2)
    expect(restGapFor(3)).toBe(2)
    expect(restGapFor(4)).toBe(1)
  })
})

describe('locked choices', () => {
  const vet = { ...base, experience: '3plus', speed: -1.0, speedAck: true, days: 7, daysAck: true }

  it('lowering experience below 3+ clears −1.0 and 7 days', () => {
    const a = withExperience(vet, '1to3')
    expect(a.speed).toBeNull()
    expect(a.days).toBeNull()
    expect(a.speedAck).toBe(false)
    expect(a.daysAck).toBe(false)
  })
  it('keeps unlocked choices when experience drops', () => {
    const a = withExperience({ ...base, experience: '3plus' }, 'new')
    expect(a.speed).toBe(-0.5)
    expect(a.days).toBe(4)
  })
  it('−1.0 and 7 days need 3+ years and "I understand"', () => {
    expect(canContinue('speed', { ...base, speed: -1.0, speedAck: true })).toBe(false)
    expect(canContinue('speed', { ...vet, speedAck: false })).toBe(false)
    expect(canContinue('speed', vet)).toBe(true)
    expect(canContinue('days', { ...base, days: 7, daysAck: true })).toBe(false)
    expect(canContinue('days', { ...vet, daysAck: false })).toBe(false)
    expect(canContinue('days', vet)).toBe(true)
  })
})

describe('numbers', () => {
  it('accepts comma decimals for bodyweight', () => {
    expect(canContinue('weight', { ...base, weight: '82,5' })).toBe(true)
    expect(canContinue('weight', { ...base, weight: 'abc' })).toBe(false)
  })
  it('a typed calorie target below 1,600 is refused', () => {
    expect(canContinue('knowCalories', { ...base, knowCalories: 'yes', typedCalories: '1599' })).toBe(false)
    expect(canContinue('knowCalories', { ...base, knowCalories: 'yes', typedCalories: '1600' })).toBe(true)
  })
  it('plan defaults to the suggestion, or to the typed target', () => {
    // −0.5 % of 80 kg = −0.4 kg/week ⇒ −440 kcal/day on top of maintenance
    expect(planDefaults(base)).toEqual({ calories: '2360', protein: 2.0, upperLower: true })
    expect(planDefaults({ ...base, knowCalories: 'yes', typedCalories: '2000' }).calories).toBe('2000')
  })
  it('save payload carries everything, floor 1,600, onboarded', () => {
    const p = settingsPayload(base, { calories: '2360', protein: 2.0 })
    expect(p.tour_seen).toBe(false)   // the tour follows the intro
    expect(p).toMatchObject({
      intro_reason: 'lose_fat', training_experience: '1to3', training_days_per_week: 4,
      goal_pct_per_week: -0.5, sex: 'male', age: 25, height_cm: 180,
      calorie_target: 2360, protein_g_per_kg: 2.0, calorie_floor: 1600,
      streak_rest_gap: 1, onboarded: true,
    })
    // an edited calorie value under 1,600 becomes null — the screen won't let it through
    expect(settingsPayload(base, { calories: '1500', protein: 2.0 }).calorie_target).toBeNull()
    expect(p.goal_kg_per_week).toBeUndefined()
    expect(p.protein_target_g).toBeUndefined()
  })
  it('the % goal turns into kg/week at the weight typed in', () => {
    expect(goalKg({ ...base, speed: -0.75 })).toBe(-0.6)
    expect(goalKg({ ...base, weight: '' })).toBe(0)     // before the weight screen
    expect(fmtRate(-0.75)).toBe('−0.75% a week')
    expect(fmtRate(-0.75, 80)).toBe('−0.75% ≈ −0.6 kg/week')
    expect(goalLabel({ ...base, goal: 'bulk', speed: 0.25 })).toBe('Build muscle · +0.25% ≈ +0.2 kg/week')
  })
  it('protein is 2.0 g/kg by default and shows its grams', () => {
    expect(planProteinGrams(base, 2.0)).toBe(160)
    expect(planProteinGrams(base, 2.2)).toBe(176)
  })
})
