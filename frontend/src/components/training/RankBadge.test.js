import { expect, it } from 'vitest'
import { rankText } from './RankBadge'

const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)

it.each(['#7c6a52', '#b06b2c', '#b8c0c8', '#e3b341', '#45c2b1', '#54a8e8', '#a85cd6', '#e2556a', '#f4d35e'])(
  'tier colour %s is readable as text (4.5:1 on the lightest card)', hex => {
    expect((light(rankText(hex)) + 0.05) / 0.084).toBeGreaterThanOrEqual(4.5)
  })

it('leaves bright colours and missing ones alone', () => {
  expect(rankText('#f4d35e')).toBe('#f4d35e')
  expect(rankText(undefined)).toBe(undefined)
})
