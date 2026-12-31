// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { TIERS } from '../RankEmblem'
import { DIVISION_UP, RANK_UPS } from './scenes'

// jsdom has no canvas: record that drawing happens, and refuse impossible numbers
// (a NaN or a negative radius throws in a real browser and would freeze the scene).
function fakeContext() {
  const calls = { drawImage: 0, depth: 0 }
  const gradient = { addColorStop: (at, color) => { if (!(at >= 0 && at <= 1) || /NaN|undefined/.test(color)) throw new Error(`bad stop ${at} ${color}`) } }
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get(target, key) {
      if (key in target) return target[key]
      return (...args) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(key)} got ${a}`)
        if (key === 'arc' && args[2] < 0) throw new Error('negative radius')
        if (key === 'ellipse' && (args[2] < 0 || args[3] < 0)) throw new Error('negative radius')
        if (key === 'createRadialGradient' && (args[2] < 0 || args[5] < 0)) throw new Error('negative radius')
        if (key === 'drawImage') calls.drawImage++
        if (key === 'save') calls.depth++
        if (key === 'restore') calls.depth--
        return /Gradient$/.test(String(key)) ? gradient : undefined
      }
    },
  })
  return { ctx, calls }
}

beforeAll(() => {
  vi.stubGlobal('Path2D', class { rect() {} moveTo() {} lineTo() {} closePath() {} })
  SVGElement.prototype.getTotalLength = () => 100
})

const pic = { body: {}, tinted: () => ({}) }
const base = { from: pic, to: pic, color: '#54a8e8', rim: '#a0d0f0', left: -43, top: -90, width: 150, height: 270 }

describe('rank-up scenes', () => {
  it('has one per tier, longer for higher tiers', () => {
    expect(RANK_UPS).toHaveLength(TIERS.length)
    expect(RANK_UPS[8].ms).toBeGreaterThan(RANK_UPS[0].ms)
    expect(DIVISION_UP.ms).toBeLessThan(1000)
  })

  it.each([...TIERS.flatMap((name, tier) => ['III', 'II', 'I'].map(d => [`${name} ${d}`, RANK_UPS[tier], tier, d])),
    ...TIERS.flatMap((name, tier) => [['III', 'II'], ['II', 'I'], ['III', 'I']]
      .map(([a, b]) => [`${name} step ${a} to ${b}`, DIVISION_UP, tier, b, a]))])(
    '%s draws cleanly at every moment and ends on the emblem', (_, scene, tier, toDivision, fromDivision) => {
      expect(scene.hit).toBeLessThan(scene.ms)
      expect(scene.name).toBeLessThan(scene.ms)
      const { ctx, calls } = fakeContext()
      for (let t = 0; t <= scene.ms; t += 7) scene.draw({ ...base, ctx, tier, toDivision, fromDivision }, t)
      calls.drawImage = 0
      scene.draw({ ...base, ctx, tier, toDivision, fromDivision }, scene.ms)
      expect(calls.drawImage).toBeGreaterThan(0)
      expect(calls.depth).toBe(0)
    })
})
