/**
 * The phone's goal/protein maths against the server's own cases
 * (backend/tests/fixtures/goal_targets_cases.json): every line must agree.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  GOAL_STOPS, effectiveTargets, goalKgPerWeek, goalLevelKey, pctFromKg, proteinGrams,
  ratioFromGrams, ratiosOf, snapPct, snapProtein, trendExcludedSources, trendWeight,
} from './goalTargets'
import { DERIVED_SOURCES } from './weights'

const here = fileURLToPath(new URL('.', import.meta.url))
const cases = JSON.parse(readFileSync(`${here}../../../backend/tests/fixtures/goal_targets_cases.json`, 'utf8'))

describe('shared cases', () => {
  it.each(cases.goal_kg)('% → kg: %o', c => expect(goalKgPerWeek(c.pct, c.trend)).toBe(c.kg))
  it.each(cases.protein_grams)('g/kg → grams: %o', c => expect(proteinGrams(c.ratio, c.trend, c.fallback)).toBe(c.grams))
  it.each(cases.pct_from_kg)('kg → %: %o', c => expect(pctFromKg(c.kg, c.trend, c.veteran)).toEqual([c.pct, c.clamped]))
  it.each(cases.ratio_from_grams)('grams → g/kg: %o', c => expect(ratioFromGrams(c.grams, c.trend)).toEqual([c.ratio, c.clamped]))
  it.each(cases.snap_pct)('snap %s %%', (x, out) => expect(snapPct(x)).toBe(out))
  it.each(cases.snap_protein)('snap %s g/kg', (x, out) => expect(snapProtein(x)).toBe(out))
  it.each(cases.trend_weight)('trend weight: %o', c => expect(trendWeight(c.weights, c.today)).toBe(c.trend))
})

describe('slider stops', () => {
  it('names every stop', () => {
    expect(GOAL_STOPS.map(goalLevelKey)).toEqual([
      'aggressiveCut', 'moderateCut', 'easyCut', 'gentleCut', 'maintain', 'leanBulk', 'bulk', 'fastBulk', 'fastBulk',
    ])
  })
})

describe('rows from before the ratios existed', () => {
  it('derives the ratios from kg and grams, like the migration', () => {
    expect(ratiosOf({ goal_kg_per_week: -0.25, protein_target_g: 170 }, 81)).toEqual({ goal_pct_per_week: -0.25, protein_g_per_kg: 2.1 })
  })
  it('keeps stored ratios', () => {
    expect(ratiosOf({ goal_pct_per_week: 0.5, protein_g_per_kg: 1.8, goal_kg_per_week: -1 }, 80))
      .toEqual({ goal_pct_per_week: 0.5, protein_g_per_kg: 1.8 })
  })
  it('a weigh-in that moves the trend moves both numbers', () => {
    const row = { goal_pct_per_week: -0.5, protein_g_per_kg: 2.0, protein_target_g: 180 }
    expect(effectiveTargets(row, 90)).toMatchObject({ goal_kg_per_week: -0.45, protein_target_g: 180 })
    expect(effectiveTargets(row, 80)).toMatchObject({ goal_kg_per_week: -0.4, protein_target_g: 160 })
    expect(effectiveTargets(row, null)).toMatchObject({ goal_kg_per_week: 0, protein_target_g: 180 })
  })
})

describe('which weigh-ins count (twin of trend_excluded_sources)', () => {
  it('production: real only', () => expect(trendExcludedSources(false)).toEqual(DERIVED_SOURCES))
  it('staging: fictional sample weigh-ins count, estimated never', () => expect(trendExcludedSources(true)).toEqual(['estimated']))
})
