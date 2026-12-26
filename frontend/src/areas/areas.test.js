import { describe, expect, it } from 'vitest'
import {
  AREAS, AREA_KEYS, areaForPath, enabledAreas, homeOf, isSceneDimmed, openingArea, toggleArea, validAreas,
} from './areas'

describe('which areas are on', () => {
  it('null, missing or unreadable means all three', () => {
    for (const v of [null, undefined, [], ['sleep'], 'diet', ['diet', 'diet']]) {
      expect(enabledAreas({ enabled_areas: v })).toEqual(AREA_KEYS)
      expect(validAreas(v)).toBe(false)
    }
  })
  it('keeps the switcher order whatever order was saved', () => {
    expect(enabledAreas({ enabled_areas: ['diet', 'health'] })).toEqual(['health', 'diet'])
  })
  it('the last area can never be switched off', () => {
    expect(toggleArea(['health', 'diet'], 'health')).toEqual(['diet'])
    expect(toggleArea(['diet'], 'diet')).toEqual(['diet'])
    expect(toggleArea(['diet'], 'health')).toEqual(['health', 'diet'])
  })
})

describe('which area opens', () => {
  it('always Health while it is on', () => {
    expect(openingArea(AREA_KEYS, 'diet')).toBe('health')
  })
  it('Health off: the one last used, or the first that is on', () => {
    expect(openingArea(['training', 'diet'], 'diet')).toBe('diet')
    expect(openingArea(['training', 'diet'], null)).toBe('training')
    expect(openingArea(['training', 'diet'], 'health')).toBe('training')
  })
})

describe('which area a page belongs to', () => {
  it('every tab maps back to its own area', () => {
    for (const k of AREA_KEYS) {
      expect(AREAS[k].tabs).toHaveLength(4)
      for (const p of [...AREAS[k].tabs, ...AREAS[k].more]) expect(areaForPath(p.to)).toBe(k)
    }
  })
  it('exercise pages are Training; shared pages have no area', () => {
    expect(areaForPath('/exercise/12')).toBe('training')
    for (const p of ['/settings', '/admin', '/login', '/', '/dietary']) expect(areaForPath(p)).toBeNull()
  })
})

describe('scene strength', () => {
  it('full on each first page, dimmed elsewhere and mid-workout', () => {
    for (const k of AREA_KEYS) expect(isSceneDimmed(homeOf(k))).toBe(false)
    expect(isSceneDimmed('/workout', true)).toBe(true)
    for (const p of ['/history', '/diet/plan', '/settings']) expect(isSceneDimmed(p)).toBe(true)
  })
})
