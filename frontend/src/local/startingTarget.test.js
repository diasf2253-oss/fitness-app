/**
 * Mirrors backend/tests/test_intro.py — the formula must give identical
 * numbers on the phone and on the server.
 */
import { describe, expect, it } from 'vitest'
import { startingTarget } from './startingTarget'
import { settingsRuleError, settingsSaveError } from './settingsRules'

const t = (sex, age, heightCm, weightKg, daysPerWeek, goalKgPerWeek) =>
  startingTarget({ sex, age, heightCm, weightKg, daysPerWeek, goalKgPerWeek })

describe('startingTarget (mirrors starting_target.py)', () => {
  it('worked example: male 25y 80 kg 180 cm, 4 days, −0.5 → 2,250 kcal / 160 g', () => {
    expect(t('male', 25, 180, 80, 4, -0.5)).toEqual({ calories: 2250, protein_g: 160 })
  })
  it('never goes below 1,600 (small female on a −1.0 cut)', () => {
    expect(t('female', 30, 155, 50, 0, -1.0)).toEqual({ calories: 1600, protein_g: 100 })
  })
  it('"not sure" days means 4', () => {
    expect(t('male', 25, 180, 80, null, -0.5)).toEqual(t('male', 25, 180, 80, 4, -0.5))
  })
  it('activity bands and bulk', () => {
    expect(t('male', 25, 180, 80, 6, 0.25)).toEqual({ calories: 3390, protein_g: 160 })
    expect(t('female', 40, 165, 60, 2, 0)).toEqual({ calories: 1750, protein_g: 120 })
  })
  it('protein rounds half up', () => {
    expect(t('male', 25, 180, 82.25, 4, 0).protein_g).toBe(165)
  })
})

describe('settings rules (mirror the server 422s)', () => {
  it('fast cut and 7 days need 3+ years', () => {
    expect(settingsRuleError({ goal_kg_per_week: -1.0, training_experience: '1to3' })).toBeTruthy()
    expect(settingsRuleError({ goal_kg_per_week: -1.0, training_experience: '3plus' })).toBeNull()
    expect(settingsRuleError({ training_days_per_week: 7, training_experience: null })).toBeTruthy()
    expect(settingsRuleError({ training_days_per_week: 7, training_experience: '3plus' })).toBeNull()
  })
  it('checks the stored experience on a partial save', () => {
    const stored = { training_experience: '3plus', goal_kg_per_week: -0.75 }
    expect(settingsSaveError(stored, { goal_kg_per_week: -1.0 })).toBeNull()
    expect(settingsSaveError(stored, { training_experience: '1to3' })).toBeTruthy()
    expect(settingsSaveError(stored, { training_experience: '1to3', goal_kg_per_week: -0.5 })).toBeNull()
  })
  it('calories never below 1,600 on any save', () => {
    expect(settingsSaveError({}, { calorie_target: 1599 })).toBeTruthy()
    expect(settingsSaveError({}, { calorie_floor: 1599 })).toBeTruthy()
    expect(settingsSaveError({}, { calorie_target: 1600, calorie_floor: 1600 })).toBeNull()
  })
  it('ranges and enums', () => {
    const vet = { training_experience: '3plus' }
    expect(settingsSaveError(vet, { goal_kg_per_week: -1.01 })).toBeTruthy()
    expect(settingsSaveError(vet, { goal_kg_per_week: 0.51 })).toBeTruthy()
    expect(settingsSaveError({}, { training_days_per_week: 8 })).toBeTruthy()
    expect(settingsSaveError({}, { training_experience: 'decade' })).toBeTruthy()
    expect(settingsSaveError({}, { intro_reason: 'fame' })).toBeTruthy()
  })
  it('language: en, pt-BR or de only (mirrors the server 422)', () => {
    for (const language of ['en', 'pt-BR', 'de']) expect(settingsSaveError({}, { language })).toBeNull()
    for (const language of ['fr', 'pt', 'PT-BR', '']) expect(settingsSaveError({}, { language })).toBeTruthy()
  })
})
