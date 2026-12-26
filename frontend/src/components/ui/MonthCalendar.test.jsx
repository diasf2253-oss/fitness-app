// @vitest-environment jsdom
/** The month grid opens on the chosen day's month and follows what's logged. */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let days = []
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn(() => Promise.resolve({ days })) }))

import { apiFetch } from '../../lib/api'
import MonthCalendar from './MonthCalendar'

beforeEach(() => { days = []; vi.clearAllMocks() })
afterEach(cleanup)

it('opens on the selected day’s month, not today’s', async () => {
  render(<MonthCalendar selected="2025-11-28" onSelect={() => {}} />)
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/calendar/2025/11'))
  expect(screen.getByRole('button', { name: '28' }).className).toMatch(/selected/)
})

it('marks a day as soon as something is logged on it', async () => {
  render(<MonthCalendar selected="2025-11-28" onSelect={() => {}} />)
  await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1))
  days = [{ date: '2025-11-28', has_weight: true, sessions: 0 }]
  window.dispatchEvent(new Event('health-data-changed'))
  await waitFor(() => expect(screen.getByRole('button', { name: '28' }).className).toMatch(/has-data/))
})
