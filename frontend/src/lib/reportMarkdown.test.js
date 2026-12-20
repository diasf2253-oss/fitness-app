/** The Report download follows the app language (the API's /markdown stays English). */
import { afterEach, describe, expect, it } from 'vitest'
import { setCurrentLanguage } from '../i18n'
import { localizedReportMarkdown } from './reportMarkdown'

const REPORT = {
  period: 'weekly', start: '2026-12-12', end: '2026-12-18',
  prs: { count: 1, items: [{ exercise: 'Barbell Squat', estimated_1rm: 142.5, previous_best: 140, best_set: '120 × 5' }] },
  streak: { current: 3, longest: 9, at_risk: false },
  bodyweight: { start_avg: 82.4, end_avg: 82.1, change_kg: -0.3, direction: 'down' },
  diet: { calorie_pct: 86, calorie_on_target: 6, protein_pct: 71, protein_on_target: 5, logged_days: 7 },
  sleep: { avg_hours: 7.4, nights: 7, change_h: 0.2 },
  plan: { calorie_target: 2300, goal_pct_per_week: 0.25, goal_kg_per_week: 0.21, next_adapt: '2026-12-21',
    volume_flags: [{ muscle: 'chest', count: 6, status: 'under', low: 10, high: 20 }] },
}

afterEach(() => setCurrentLanguage('en'))

describe('the goal in the report', () => {
  it('shows % and kg together, Brazilian format too', () => {
    setCurrentLanguage('pt-BR')
    expect(localizedReportMarkdown({ ...REPORT, plan: { ...REPORT.plan, goal_pct_per_week: -0.75, goal_kg_per_week: -0.62 } }))
      .toContain('−0,75% ≈ −0,6 kg/semana')
  })
  it('asks for a weigh-in when there is no weight (kg 0 with a non-zero %)', () => {
    expect(localizedReportMarkdown({ ...REPORT, plan: { ...REPORT.plan, goal_pct_per_week: -0.5, goal_kg_per_week: 0 } }))
      .toContain('−0.5% a week · add a weigh-in to see kg')
  })
})

describe('localizedReportMarkdown', () => {
  it('English reads like before, with the goal direction right', () => {
    const md = localizedReportMarkdown(REPORT)
    expect(md).toMatch(/^# Weekly report/)
    expect(md).toContain('- Current: **3** workouts in a row')
    expect(md).toContain('+0.25% ≈ +0.2 kg/week')
    expect(md).toContain('- Chest: 6 sets — **under** target (10–20)')
  })

  it('German uses German words and number formats', () => {
    setCurrentLanguage('de')
    const md = localizedReportMarkdown(REPORT)
    expect(md).toMatch(/^# Wochenbericht/)
    expect(md).toContain('- 82,4 kg → 82,1 kg (▼ 0,3 kg, Wochenschnitt)')
    expect(md).toContain('**2.300 kcal**')
    expect(md).toContain('+0,25 % ≈ +0,2 kg/Woche')
    expect(md).toContain('- Brust: 6 Sätze — **unter** dem Ziel (10–20)')
  })
})
