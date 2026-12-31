// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({ apiFetch: vi.fn() }))

import { apiFetch } from '../../lib/api'
import { LpLine, SessionRankSummary, useRises } from './SessionRanks'

const RANKED = {
  exercise_id: 1, exercise_name: 'Bench', trained: true, ranked: true, reason: null, tier: 'Gold', division: 'II', lp: 40,
  color: '#e3b341', first_rank: false, lp_gained: 0, new_best: false, percent_of_best: null,
}
const line = extra => render(<LpLine rank={{ ...RANKED, ...extra }} rises={0} />).container.textContent

afterEach(cleanup)

describe('LpLine', () => {
  it('says what the workout did for the exercise', () => {
    expect(line({})).toBe('Gold II40 LP')
    expect(line({ lp_gained: 12, new_best: true, percent_of_best: 101 })).toBe('Gold II40 LP+12 LP')
    expect(line({ percent_of_best: 96 })).toBe('Gold II40 LP96% of your best')
    expect(line({ new_best: true, percent_of_best: 100 })).toBe('Gold II40 LPNew best')    // beaten by less than 1 LP
    expect(line({ first_rank: true, lp_gained: null })).toBe('Gold II40 LPFirst rank')
  })
  it('says why an exercise has no rank', () => {
    expect(line({ ranked: false, reason: 'bodyweight', lp_gained: null })).toBe('Bodyweight exercise: not ranked')
  })
})

it('replays the animation only when the rank rises', () => {
  const Probe = ({ rank }) => <output>{useRises(rank)}</output>
  const { rerender, container } = render(<Probe rank={undefined} />)
  const show = rank => { rerender(<Probe rank={rank} />); return container.textContent }
  expect(show(RANKED)).toBe('0')                              // just loaded
  expect(show({ ...RANKED, lp: 52 })).toBe('1')
  expect(show(RANKED)).toBe('1')                              // set unticked
  expect(show({ ...RANKED, division: 'I', lp: 3 })).toBe('2') // promoted
})

it('lists what was trained with the workout\'s total', async () => {
  apiFetch.mockImplementation(async url => (url === '/api/ranks' ? { body_parts: [] } : {
    lp_gained: 12,
    exercises: [
      { ...RANKED, lp_gained: 12 },
      { ...RANKED, exercise_id: 2, exercise_name: 'Push-Up', ranked: false, reason: 'bodyweight', lp_gained: null },
      { ...RANKED, exercise_id: 3, exercise_name: 'Skipped', trained: false },
    ],
  }))
  render(<SessionRankSummary sessionId={9} />)
  await waitFor(() => expect(screen.getByText('+12')).toBeTruthy())
  expect(screen.getByText('+12 LP')).toBeTruthy()
  expect(screen.getByText('Bodyweight exercise: not ranked')).toBeTruthy()
  expect(screen.queryByText('Skipped')).toBeNull()
})
