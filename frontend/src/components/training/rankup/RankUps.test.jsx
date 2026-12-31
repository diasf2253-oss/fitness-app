// @vitest-environment jsdom
/** Which rank-ups a workout earned, and the overlay that plays them. */
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let stage
vi.mock('./RankUpStage', () => ({ default: props => { stage = props; return <p>{props.to.tier} {props.to.division}</p> } }))
vi.mock('../../../lib/audio', () => ({ playRankUp: vi.fn() }))
vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }))
import { apiFetch } from '../../../lib/api'
import { sessionRankEntry, resolveConfig } from '../../../local/api/ranks'
import { SessionRankSummary } from '../SessionRanks'
import RankUps, { rankUpsOf } from './RankUps'

const ex = (exercise_id, tier, division, lp, lp_gained, more) => ({
  exercise_id, exercise_name: `Lift ${exercise_id}`, trained: true, ranked: true, tier, division, lp, lp_gained,
  color: '#123456', first_rank: false, ...more,
})
const climb = e => { const [up] = rankUpsOf([e]); return up && `${up.from.tier} ${up.from.division} > ${up.to.tier} ${up.to.division}` }

beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('rankUpsOf', () => {
  it('works out where the exercise came from', () => {
    expect(climb(ex(1, 'Diamond', 'II', 10, 30))).toBe('Diamond III > Diamond II')
    expect(climb(ex(1, 'Platinum', 'III', 0, 1))).toBe('Gold I > Platinum III')
    expect(climb(ex(1, 'Platinum', 'II', 20, 500))).toBe('Silver I > Platinum II')
  })
  it('is only a climb when a division was passed, never a first rank', () => {
    expect(climb(ex(1, 'Gold', 'II', 60, 40))).toBeUndefined()
    expect(climb(ex(1, 'Gold', 'II', 60, 0))).toBeUndefined()
    expect(climb(ex(1, 'Gold', 'II', 60, null, { first_rank: true }))).toBeUndefined()
    expect(climb(ex(1, 'Gold', 'II', 10, 40, { trained: false }))).toBeUndefined()
    expect(climb(ex(1, null, null, null, null, { ranked: false }))).toBeUndefined()
  })
  it('keeps the three biggest, new tiers last', () => {
    const ups = rankUpsOf([ex(1, 'Silver', 'III', 5, 10), ex(2, 'Titan', 'I', 5, 10), ex(3, 'Gold', 'III', 5, 10), ex(4, 'Wood', 'II', 5, 10)])
    expect(ups.map(u => u.id)).toEqual([2, 1, 3])
  })
  it('agrees with the real rank rules', () => {
    const base = { name: 'Barbell Bench Press', group: 'Chest', equipment: 'barbell', bodyweight: 80, sex: 'male', cfg: resolveConfig(null) }
    let compared = 0
    for (let kg = 40; kg < 160; kg += 7) {
      const old = sessionRankEntry({ ...base, session1rm: kg })
      const now = sessionRankEntry({ ...base, previous1rm: kg, session1rm: kg + 12 })
      if (old.lp === 100) continue   // rounded up to the next division's 0
      const moved = old.tier !== now.tier || old.division !== now.division
      expect(climb({ ...now, exercise_id: 1, trained: true })).toBe(moved ? `${old.tier} ${old.division} > ${now.tier} ${now.division}` : undefined)
      compared++
    }
    expect(compared).toBeGreaterThan(10)
  })
})

describe('<RankUps>', () => {
  const ups = rankUpsOf([ex(1, 'Gold', 'III', 5, 10), ex(2, 'Titan', 'III', 5, 10)])
  const show = () => { const onClose = vi.fn(); render(<RankUps ups={ups} onClose={onClose} />); return onClose }

  it('plays them in turn and closes by itself', () => {
    const onClose = show()
    expect(screen.getByText('Gold III')).toBeTruthy()
    act(() => stage.onDone()); act(() => vi.advanceTimersByTime(1300))
    expect(screen.getByText('Titan III')).toBeTruthy()
    act(() => vi.advanceTimersByTime(10000))
    expect(onClose).not.toHaveBeenCalled()   // the second one is still playing
    act(() => stage.onDone()); act(() => vi.advanceTimersByTime(1300))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
  it('a tap goes on, Skip and Escape end it', () => {
    const onClose = show()
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.getByText('Titan III')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

it.each([[10, true], [2, false]])('the finish screen with +%i LP plays one: %s', async (gained, plays) => {
  apiFetch.mockImplementation(async url => (url === '/api/ranks' ? { body_parts: [] } : { lp_gained: gained, exercises: [ex(1, 'Gold', 'III', 5, gained)] }))
  render(<SessionRankSummary sessionId={9} />)
  await act(async () => { await vi.advanceTimersByTimeAsync(10) })     // the data arrives
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expect(!!screen.queryByRole('dialog')).toBe(plays)
  if (plays) fireEvent.click(screen.getByRole('dialog'))
  expect(screen.queryByRole('dialog')).toBeNull()
})
