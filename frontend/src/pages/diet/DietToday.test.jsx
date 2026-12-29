// @vitest-environment jsdom
/** Diet · Today — there is always a way to record what was eaten, on any day. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { addDays, todayIso } from '../../local/api/util'

let settings
let nutrition
let entries
vi.mock('../../components/diet/MealTracker', () => ({ default: ({ day }) => <div>meals to tick {day}</div> }))
vi.mock('../../local/sync', () => ({ SYNC_COMPLETE_EVENT: 'synced' }))
vi.mock('../../lib/api', () => ({
  apiFetch: vi.fn((path, opts) => {
    if (opts?.method) return Promise.resolve(null)
    if (path === '/api/settings') return Promise.resolve(settings)
    if (path === '/api/diet') return Promise.resolve({ energy: { calorie_target: 2300, protein_target_g: 160, fat_target_g: 80 } })
    if (path.startsWith('/api/diet/diary/')) return Promise.resolve({ date: path.slice(-10), entries, nutrition })
    if (path.startsWith('/api/diet/log/')) return Promise.resolve({ items: [], tracking: true })
    if (path === '/api/diet/recent') return Promise.resolve([])
    return new Promise(() => {})
  }),
}))

import { apiFetch } from '../../lib/api'
import DietToday from './DietToday'

const plan = { mode: 'preset', meals_per_day: 3 }
const oats = { id: 'e1', meal: 'breakfast', name: 'Oats', grams: 50, source: 'usda', source_id: '1', nutrients: { kcal: 380, protein_g: 13 } }
const show = () => render(<MemoryRouter><DietToday /></MemoryRouter>)
afterEach(() => { cleanup(); vi.clearAllMocks(); nutrition = null; entries = [] })
nutrition = null; entries = []
Element.prototype.animate ??= () => ({ cancel() {}, set onfinish(fn) { fn() } })
window.matchMedia ??= () => ({ matches: false })

it('with a plan, meals are ticked and other food can be added', async () => {
  settings = { diet_plan: plan }
  show()
  expect(await screen.findByText(/meals to tick/)).toBeTruthy()
  expect(screen.getByText('Add food')).toBeTruthy()
})

it('without a plan the diary shows the day, and says when Apple Health would be replaced', async () => {
  settings = { diet_plan: null }
  entries = [oats]
  nutrition = { calories: 1900, protein_g: 100, carbs_g: 200, fat_g: 60, source: 'apple_health' }
  show()
  expect(await screen.findByText('Oats')).toBeTruthy()
  expect(await screen.findByText('400')).toBeTruthy()          // 2300 - 1900
  expect(screen.getByText(/from Apple Health/)).toBeTruthy()
})

it('a past day can be opened, and food goes to that day', async () => {
  settings = { diet_plan: null }
  show()
  fireEvent.click(await screen.findByLabelText('Day before'))
  fireEvent.click(await screen.findByLabelText('Add to Lunch'))
  fireEvent.click(await screen.findByText('Just numbers'))
  fireEvent.change(screen.getByLabelText('Calories (kcal)'), { target: { value: '512,5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await vi.waitFor(() => expect(apiFetch.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(true))
  const [path, { body }] = apiFetch.mock.calls.find(([, o]) => o?.method === 'POST')
  expect(path).toBe('/api/diet/diary')
  // The macros were left empty: unknown, so not sent as 0
  expect(JSON.parse(body)).toMatchObject({ date: addDays(todayIso(), -1), meal: 'lunch', source: 'quick', nutrients: { kcal: 512.5 } })
  expect(Object.keys(JSON.parse(body).nutrients)).toEqual(['kcal'])
})

it('changing an entry saves its new weight', async () => {
  settings = { diet_plan: null }
  entries = [oats]
  show()
  fireEvent.click(await screen.findByText('Oats'))
  fireEvent.change(await screen.findByLabelText('Weight (g)'), { target: { value: '80' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/diet/diary/e1', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ grams: 80, meal: 'breakfast' }) })))
})

it('an amount over 1,000 g survives opening and saving', async () => {
  settings = { diet_plan: null }
  entries = [{ ...oats, grams: 1200 }]
  show()
  fireEvent.click(await screen.findByText('Oats'))
  fireEvent.click(screen.getByRole('button', { name: 'Snack' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/diet/diary/e1', expect.objectContaining({ body: JSON.stringify({ grams: 1200, meal: 'snack' }) })))
})

it('moves on to the new day when the app was left open overnight', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date('2026-12-20T22:00:00'))
    settings = { diet_plan: null }
    show()
    await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/diet/diary/2026-12-20'))
    vi.setSystemTime(new Date('2026-12-21T07:00:00'))
    fireEvent(document, new Event('visibilitychange'))
    await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/diet/diary/2026-12-21'))
  } finally { vi.useRealTimers() }
})
