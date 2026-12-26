// @vitest-environment jsdom
/**
 * Diet · Goal — the goal panel reads the weekly goal as % of bodyweight with
 * its kg/week, protein as g/kg with today's grams, and saves the ratios.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const energy = (over = {}) => ({
  calorie_target: 2300, goal_pct_per_week: -0.75, goal_kg_per_week: -0.62, protein_g_per_kg: 2.0,
  protein_target_g: 164, fat_target_g: 80, carb_target_g: 300, adaptive_ready: false,
  weekly_change_kg: null, last_adapted: null, next_adapt: '2026-12-21', entries_last_week: null,
  floor: 1600, ceiling: null, weight_trend_kg: 82.0, avg_intake_7d: null, avg_intake_14d: null, note: null,
  ...over,
})
let diet

vi.mock('../../lib/api', () => ({
  apiFetch: vi.fn((path, opts) => {
    if (path === '/api/diet') return Promise.resolve(diet)
    if (path === '/api/settings' && !opts) return Promise.resolve({ training_experience: '1to3', diet_plan: null })
    if (path === '/api/dashboard') return new Promise(() => {})
    return Promise.resolve({})
  }),
}))

import { apiFetch } from '../../lib/api'
import DietGoal from './DietGoal'

function renderDiet(e) {
  diet = { energy: e, nutrients: [], nutrient_days: 0, activities: [], diet_plan: null, fat_min_g: 50 }
  render(<MemoryRouter><DietGoal /></MemoryRouter>)
}

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('Diet — goal as % and protein as g/kg', () => {
  it('shows the goal level with % and kg together', async () => {
    renderDiet(energy())
    expect(await screen.findByText('Moderate cut · −0.75% ≈ −0.6 kg/week')).toBeTruthy()
  })

  it('asks for a weigh-in when there is no weight yet', async () => {
    renderDiet(energy({ weight_trend_kg: null, goal_kg_per_week: 0, goal_pct_per_week: -0.5, protein_target_g: 180 }))
    expect(await screen.findByText('Easy cut · −0.5% a week · add a weigh-in to see kg')).toBeTruthy()
  })

  it('the sliders read live and save the ratios', async () => {
    renderDiet(energy())
    fireEvent.click(await screen.findByText('Change goal'))
    // Not a veteran: the slider stops at −0.75 %
    const goal = screen.getByLabelText('Weekly bodyweight goal (% of bodyweight per week)')
    expect(goal.min).toBe('-0.75')
    fireEvent.change(goal, { target: { value: '0.5' } })
    expect(screen.getByText('Bulk · +0.5% ≈ +0.4 kg/week')).toBeTruthy()

    const protein = screen.getByLabelText('Protein, grams per kg of bodyweight')
    expect(screen.getByText('2.0 g/kg = 164 g today')).toBeTruthy()
    fireEvent.change(protein, { target: { value: '2.2' } })
    expect(screen.getByText('2.2 g/kg = 180 g today')).toBeTruthy()

    fireEvent.click(screen.getByText('Save goal'))
    await waitFor(() => {
      const put = apiFetch.mock.calls.find(([p, o]) => p === '/api/settings' && o?.method === 'PUT')
      expect(JSON.parse(put[1].body)).toEqual({ goal_pct_per_week: 0.5, protein_g_per_kg: 2.2, fat_max_g: 80 })
    })
  })

  it('a weigh-in logged while the form is open keeps the unsaved choice', async () => {
    renderDiet(energy())
    fireEvent.click(await screen.findByText('Change goal'))
    const goal = screen.getByLabelText('Weekly bodyweight goal (% of bodyweight per week)')
    fireEvent.change(goal, { target: { value: '0.5' } })
    diet = { ...diet, energy: energy({ weight_trend_kg: 90 }) }
    window.dispatchEvent(new Event('health-data-changed'))
    await screen.findByText('2.0 g/kg = 180 g today')   // the new weight has arrived
    expect(goal.value).toBe('0.5')
  })
})
