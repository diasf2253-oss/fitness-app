import { describe, expect, it } from 'vitest'
import {
  BASE, LANDSCAPE, PORTRAIT, STRENGTH, hill, isQuietRoute, mix, pathTop,
  phaseForDate, phaseForHour, sceneColors, sceneVars, strengthForPath, treeline,
} from './forestScene'

const at = (h, m = 0) => new Date(2026, 11, 20, h, m)

describe('time of day', () => {
  it.each([
    [at(4, 59), 'night'],
    [at(5, 0), 'dawn'],
    [at(8, 59), 'dawn'],
    [at(9, 0), 'day'],
    [at(16, 59), 'day'],
    [at(17, 0), 'dusk'],
    [at(20, 59), 'dusk'],
    [at(21, 0), 'night'],
    [at(0, 0), 'night'],
  ])('%s → %s', (date, phase) => {
    expect(phaseForDate(date)).toBe(phase)
  })

  it('covers every hour with one of the four phases', () => {
    for (let h = 0; h < 24; h++) expect(['dawn', 'day', 'dusk', 'night']).toContain(phaseForHour(h))
  })
})

describe('colour maths', () => {
  it('mix is a straight per-channel blend', () => {
    expect(mix('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mix('#000000', '#ffffff', 1)).toBe('#ffffff')
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')   // 127.5 rounds up
    expect(mix('#111a19', '#6f8ec4', 0.5)).toBe('#40546f')
  })

  it('derives every layer from the base at strength 0.55 (night)', () => {
    const c = sceneColors('night', 0.55)
    expect(c.skyTop).toBe(mix(BASE, '#0e1518', 0.77))
    expect(c.glow).toBe('#6f8ec4')
    expect(c.glowOp).toBeCloseTo(0.165)
    expect(c.farHill).toBe(mix(BASE, '#6f8ec4', 0.11))
    expect(c.farTrees).toBe(mix(BASE, '#6f8ec4', 0.077))
    expect(c.midTrees).toBe(mix(BASE, '#6f8ec4', 0.0385))
    expect(c.nearTrees).toBe(mix(BASE, '#060a09', 0.4125))
    expect(c.mist1).toBeCloseTo(0.088)
    expect(c.mist2).toBeCloseTo(0.055)
    expect(c.stars).toBeCloseTo(0.55)
    expect(c.moon).toBeCloseTo(0.55)
    expect(c.sun).toBe(0)
  })

  it('caps the sky mix at 1 for strong scenes', () => {
    expect(sceneColors('day', 1).skyTop).toBe('#15211e')
  })

  it('shows the sun only at dawn and dusk, the moon and stars only at night', () => {
    for (const p of ['dawn', 'dusk']) {
      const c = sceneColors(p, STRENGTH)
      expect(c.sun).toBeCloseTo(0.45 * STRENGTH)
      expect(c.moon).toBe(0)
      expect(c.stars).toBe(0)
    }
    const day = sceneColors('day', STRENGTH)
    expect([day.sun, day.moon, day.stars]).toEqual([0, 0, 0])
  })

  it('exposes the colours as CSS custom properties', () => {
    const v = sceneVars('dusk', STRENGTH)
    expect(v['--scene-glow']).toBe('#e3a35a')
    expect(Object.keys(v).every(k => k.startsWith('--scene-'))).toBe(true)
  })
})

describe('busy screens', () => {
  it('Workout and Diet get half strength', () => {
    expect(strengthForPath('/workout')).toBeCloseTo(STRENGTH * 0.5)
    expect(strengthForPath('/diet')).toBeCloseTo(STRENGTH * 0.5)
    expect(isQuietRoute('/workout')).toBe(true)
  })

  it('every other screen gets the normal strength', () => {
    for (const p of ['/', '/history', '/log', '/ranks', '/settings', '/dietary']) {
      expect(strengthForPath(p)).toBe(STRENGTH)
    }
  })
})

describe('geometry', () => {
  it('is deterministic (same seed → same trees)', () => {
    const o = { seed: 29, base: 820, minH: 70, maxH: 330, step: 30, jitter: 12, edge: 130 }
    expect(treeline(o)).toBe(treeline(o))
    expect(PORTRAIT.paths.near).toBe(treeline(o))
    expect(PORTRAIT.paths.far).toBe(hill(640, 40, 7))
  })

  it('keeps the middle of the phone scene low (content stays clear)', () => {
    // The near treeline is tall only at the edges: nothing in the middle
    // third rises above the far hills' height band.
    expect(pathTop(PORTRAIT.paths.near)).toBeLessThan(pathTop(PORTRAIT.paths.mid))   // edges tower over the mid treeline
    const pts = PORTRAIT.paths.near.match(/-?\d+(\.\d+)?/g).map(Number)
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] > 140 && pts[i] < 250) expect(pts[i + 1]).toBeGreaterThan(700)
    }
  })

  it('the desktop scene has more trees of the same size', () => {
    const count = d => (d.match(/ L/g) || []).length
    expect(count(LANDSCAPE.paths.mid)).toBeGreaterThan(count(PORTRAIT.paths.mid) * 3)
    expect(LANDSCAPE.W).toBe(1440)
    expect(LANDSCAPE.H).toBe(900)
  })
})
