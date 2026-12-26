// @vitest-environment jsdom
/** Diet · Today — there is always a way to record what was eaten. */
import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

let settings
let areas = ['health', 'training', 'diet']
vi.mock('../../areas/AreasContext', () => ({ useAreas: () => ({ areas }) }))
vi.mock('../../components/diet/MealTracker', () => ({ default: () => <div>meals to tick</div> }))
vi.mock('../../lib/api', () => ({
  apiFetch: vi.fn(path => {
    if (path === '/api/settings') return Promise.resolve(settings)
    if (path === '/api/diet') return Promise.resolve({ energy: { calorie_target: 2300, protein_target_g: 160, fat_target_g: 80 } })
    return new Promise(() => {})
  }),
}))

import DietToday from './DietToday'

const plan = { mode: 'preset', meals_per_day: 3 }
const show = () => render(<MemoryRouter><DietToday /></MemoryRouter>)
afterEach(() => { cleanup(); areas = ['health', 'training', 'diet'] })

it('with a plan and tracking on, the meals are ticked', async () => {
  settings = { diet_plan: plan }
  show()
  expect(await screen.findByText('meals to tick')).toBeTruthy()
  expect(screen.queryByText('Nutrition')).toBeNull()
})

it('with tracking off, the day can still be typed in', async () => {
  settings = { diet_plan: plan, plan_tracking: false }
  show()
  expect(await screen.findByText('Nutrition')).toBeTruthy()
  expect(screen.queryByLabelText('Day')).toBeNull()
})

it('without Health (no Calendar) a past day can be picked', async () => {
  settings = { diet_plan: null }
  areas = ['diet']
  const { container } = show()
  await screen.findByText('Nutrition')
  expect(container.querySelector('input[type=date]')).toBeTruthy()
})
