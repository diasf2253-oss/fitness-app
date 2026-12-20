// @vitest-environment jsdom
/** RankEmblem — overall-rank averaging, colour shading, and rendering. */
import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import RankEmblem, { TIERS, nextDivision, overallRank, shade } from './RankEmblem'

afterEach(cleanup)

const COLORS = Object.fromEntries(TIERS.map(t => [t, '#e3b341']))
const payload = parts => ({ tiers: TIERS, tier_colors: COLORS, body_parts: parts })

describe('overallRank', () => {
  it('returns null when nothing is ranked', () => {
    expect(overallRank(payload([{ muscle: 'Chest', ranked: false }]))).toBeNull()
    expect(overallRank(null)).toBeNull()
  })

  it('averages ladder positions across ranked muscles only', () => {
    // Gold III (step 9) + Gold I (step 11) → step 10 = Gold II; unranked ignored
    const r = overallRank(payload([
      { muscle: 'Chest', ranked: true, tier: 'Gold', division: 'III' },
      { muscle: 'Back', ranked: true, tier: 'Gold', division: 'I' },
      { muscle: 'Calves', ranked: false },
    ]))
    expect(r).toMatchObject({ tier: 'Gold', division: 'II', n: 2 })
  })

  it('crosses tier boundaries correctly', () => {
    // Silver I (8) + Platinum III (12) → 10 = Gold II
    const r = overallRank(payload([
      { muscle: 'A', ranked: true, tier: 'Silver', division: 'I' },
      { muscle: 'B', ranked: true, tier: 'Platinum', division: 'III' },
    ]))
    expect(`${r.tier} ${r.division}`).toBe('Gold II')
  })
})

describe('overallRank — exact position + LP', () => {
  const part = (tier, division, lp, muscle = tier + division) => ({ muscle, ranked: true, tier, division, lp })

  it('takes the floor of the mean position and turns the fraction into LP', () => {
    // Gold III 50 LP (9.5) + Gold III 0 LP (9.0) → 9.25 → Gold III, 25 LP
    const r = overallRank(payload([part('Gold', 'III', 50), part('Gold', 'III', 0)]))
    expect(r).toMatchObject({ tier: 'Gold', division: 'III', lp: 25 })
    expect(r.position).toBeCloseTo(9.25)
  })

  it('crosses tier boundaries with LP', () => {
    // Silver I 80 (8.8) + Platinum III 20 (12.2) → 10.5 → Gold II, 50 LP
    const r = overallRank(payload([part('Silver', 'I', 80), part('Platinum', 'III', 20)]))
    expect(r).toMatchObject({ tier: 'Gold', division: 'II', lp: 50 })
  })

  it('no longer rounds up: a 5.6 average is Bronze I 60 LP, not Silver III', () => {
    // Bronze I 10 (5.1) + Silver III 10 (6.1) → 5.6
    const r = overallRank(payload([part('Bronze', 'I', 10), part('Silver', 'III', 10)]))
    expect(r).toMatchObject({ tier: 'Bronze', division: 'I', lp: 60 })
  })

  it('matches the demo account (7 ranked parts → Silver III, 36 LP)', () => {
    const r = overallRank(payload([
      part('Gold', 'I', 82, 'Chest'), part('Bronze', 'I', 67, 'Back'),
      part('Platinum', 'II', 30, 'Shoulders'), part('Bronze', 'III', 85, 'Quads'),
      part('Silver', 'II', 44, 'Hamstrings'), part('Wood', 'II', 36, 'Glutes'),
      part('Wood', 'II', 6, 'Calves'),
    ]))
    expect(r).toMatchObject({ tier: 'Silver', division: 'III', lp: 36, n: 7 })
    expect(r.parts.map(p => p.muscle)).toEqual(['Chest', 'Back', 'Shoulders', 'Quads', 'Hamstrings', 'Glutes', 'Calves'])
  })

  it('caps at Olympian I 100 LP and never shows 100 LP below the top', () => {
    expect(overallRank(payload([part('Olympian', 'I', 100)]))).toMatchObject({ tier: 'Olympian', division: 'I', lp: 100 })
    // 9.996 would round to 100 LP → shown as 99 so the division and LP agree
    const r = overallRank(payload([part('Gold', 'III', 99.6)]))
    expect(r).toMatchObject({ tier: 'Gold', division: 'III', lp: 99 })
  })

  it('treats a missing LP as 0 and ignores float fuzz at a boundary', () => {
    expect(overallRank(payload([part('Gold', 'II', null)]))).toMatchObject({ tier: 'Gold', division: 'II', lp: 0 })
    // Gold III 70 LP (9.7) + Gold II 30 LP (10.3) → exactly 10 → Gold II, 0 LP (not Gold III 100)
    const r = overallRank(payload([part('Gold', 'III', 70, 'a'), part('Gold', 'II', 30, 'b')]))
    expect(r).toMatchObject({ tier: 'Gold', division: 'II', lp: 0 })
  })
})

describe('nextDivision', () => {
  it('steps III → II → I → next tier III, and stops at the top', () => {
    expect(nextDivision('Gold', 'III')).toEqual({ tier: 'Gold', division: 'II' })
    expect(nextDivision('Gold', 'I')).toEqual({ tier: 'Platinum', division: 'III' })
    expect(nextDivision('Olympian', 'I')).toBeNull()
  })
})

describe('shade', () => {
  it('lightens toward white and darkens toward black', () => {
    expect(shade('#808080', 1)).toBe('#ffffff')
    expect(shade('#808080', -1)).toBe('#000000')
    expect(shade('#808080', 0)).toBe('#808080')
  })
})

describe('<RankEmblem>', () => {
  it('renders every tier with an accessible label and division pips', () => {
    for (const t of TIERS) {
      const { container } = render(<RankEmblem tier={t} division="I" color="#45c2b1" />)
      expect(screen.getByRole('img', { name: `${t} I` })).toBeTruthy()
      // division I = 3 pips
      expect(container.querySelectorAll('g[data-pips] polygon')).toHaveLength(3)
      cleanup()
    }
  })

  it('renders a locked placeholder when unranked', () => {
    render(<RankEmblem />)
    expect(screen.getByRole('img', { name: 'Unranked' })).toBeTruthy()
  })
})

describe('<RankEmblem> detail levels + shimmer', () => {
  it('only shimmers Diamond and up, only at full size, only when asked', () => {
    const shimmers = props => {
      const { container } = render(<RankEmblem division="II" color="#54a8e8" {...props} />)
      const n = container.querySelectorAll('.rank-shimmer').length
      cleanup()
      return n
    }
    expect(shimmers({ tier: 'Diamond', size: 96, shimmer: true })).toBe(1)
    expect(shimmers({ tier: 'Olympian', size: 96, shimmer: true })).toBe(1)
    expect(shimmers({ tier: 'Gold', size: 96, shimmer: true })).toBe(0)       // below Diamond
    expect(shimmers({ tier: 'Diamond', size: 22, shimmer: true })).toBe(0)    // small badge
    expect(shimmers({ tier: 'Diamond', size: 96 })).toBe(0)                   // not requested
  })

  it('draws far fewer shapes in the lite (small) version', () => {
    const count = size => {
      const { container } = render(<RankEmblem tier="Wood" division="I" color="#7c6a52" size={size} />)
      const n = container.querySelectorAll('path, polygon, ellipse, line, rect, circle').length
      cleanup()
      return n
    }
    expect(count(22)).toBeLessThan(count(96) / 3)
  })

  it('draws the locked plaque with a padlock when unranked', () => {
    const { container } = render(<RankEmblem size={96} />)
    expect(container.querySelector('rect')).toBeTruthy()   // padlock body
    expect(container.querySelector('[data-pips]')).toBeNull()
  })
})
