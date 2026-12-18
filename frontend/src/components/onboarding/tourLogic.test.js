import { describe, expect, it } from 'vitest'
import { TOUR_STEPS, TOUR_TARGET_BY_ROUTE, cardPosition, shouldShowTour, visibleRect } from './tourLogic'

const phone = { width: 390, height: 844 }
const desktop = { width: 1440, height: 900 }
const card = { width: 320, height: 150 }

describe('when the tour shows', () => {
  it('only when the intro marked it "not yet"', () => {
    expect(shouldShowTour({ tour_seen: false })).toBe(true)
    expect(shouldShowTour({ tour_seen: true })).toBe(false)
  })
  it('never for accounts that predate it (null / missing)', () => {
    expect(shouldShowTour({ tour_seen: null })).toBe(false)
    expect(shouldShowTour({})).toBe(false)
    expect(shouldShowTour(undefined)).toBe(false)
  })
})

describe('tour stops', () => {
  it('every stop has a nav link to point at', () => {
    const targets = new Set(Object.values(TOUR_TARGET_BY_ROUTE))
    expect(TOUR_STEPS.map(s => s.target)).toEqual(['home', 'workout', 'diet', 'history', 'settings'])
    for (const s of TOUR_STEPS) expect(targets.has(s.target)).toBe(true)
  })
})

describe('where the tip card goes', () => {
  it('phone bottom bar: above the tab, kept on screen', () => {
    const tab = { top: 790, left: 0, width: 78, height: 54 }    // leftmost tab
    const p = cardPosition(tab, phone, card)
    expect(p.top + card.height).toBeLessThanOrEqual(tab.top)
    expect(p.left).toBeGreaterThanOrEqual(12)
    expect(p.left + card.width).toBeLessThanOrEqual(phone.width - 12)
  })
  it('rightmost tab never pushes the card off the right edge', () => {
    const p = cardPosition({ top: 790, left: 312, width: 78, height: 54 }, phone, card)
    expect(p.left + card.width).toBeLessThanOrEqual(phone.width - 12)
  })
  it('desktop sidebar link: beside it, vertically centred on it', () => {
    const link = { top: 200, left: 16, width: 200, height: 36 }
    const p = cardPosition(link, desktop, card)
    expect(p.left).toBeGreaterThan(link.left + link.width)
    expect(p.top).toBe(200 + 18 - 75)
  })
  it('element near the top: card below it', () => {
    const p = cardPosition({ top: 40, left: 100, width: 80, height: 40 }, phone, card)
    expect(p.top).toBeGreaterThanOrEqual(80)
  })
  it('nothing to point at: centred', () => {
    const p = cardPosition(null, phone, card)
    expect(p).toEqual({ top: (844 - 150) / 2, left: (390 - 320) / 2 })
  })
})

describe('visibleRect', () => {
  const el = r => ({ getBoundingClientRect: () => r })
  it('skips the hidden copy (sidebar on a phone) and takes the visible one', () => {
    const hidden = el({ top: 0, left: 0, width: 0, height: 0 })
    const shown = el({ top: 790, left: 78, width: 78, height: 54 })
    expect(visibleRect([hidden, shown])).toEqual({ top: 790, left: 78, width: 78, height: 54 })
  })
  it('null when none is visible', () => {
    expect(visibleRect([])).toBeNull()
  })
})
