/** The drawn scenes: every one draws, and stays a cheap stack of finished pictures. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { alps } from './alps'
import { greenhouse } from './greenhouse'
import { ocean } from './ocean'
import { LANDSCAPE_W, PORTRAIT_W, dataUri } from './sceneKit'
import { PHASES, phaseForDate } from './useTimeOfDay'

const css = readFileSync('src/index.css', 'utf8')
const flat = nodes => nodes.flatMap(n => [n, ...(n.kids ? flat(n.kids) : [])])

describe.each([['ocean', ocean], ['alps', alps], ['greenhouse', greenhouse]])('%s', (_, draw) => {
  it.each(PHASES.flatMap(p => [[p, PORTRAIT_W], [p, LANDSCAPE_W]]))('%s at %i wide', (phase, w) => {
    const all = flat(draw(phase, w))
    const pictures = all.filter(n => n.svg)
    expect(pictures.length).toBeGreaterThan(5)
    for (const p of pictures) expect(p.svg).not.toMatch(/NaN|undefined|null|animate/)
    // Every moving part has its animation in the stylesheet
    for (const n of all) if (n.cls) expect(css, n.cls).toContain(`.${n.cls}`)
    // Weight guards: the whole drawing in memory, and the number of layers
    expect(pictures.reduce((s, p) => s + dataUri(p.svg).length, 0)).toBeLessThan(1_500_000)
    expect(pictures.length).toBeLessThan(260)
  })
  it('draws the same thing every time', () => {
    expect(JSON.stringify(draw('day'))).toBe(JSON.stringify(draw('day')))
  })
})

describe('time of day', () => {
  it.each([[4, 'night'], [5, 'dusk'], [8, 'dusk'], [9, 'day'], [16, 'day'], [17, 'dusk'], [20, 'dusk'], [21, 'night']])(
    '%i:00 is %s', (h, phase) => expect(phaseForDate(new Date(2026, 5, 1, h))).toBe(phase))
})
