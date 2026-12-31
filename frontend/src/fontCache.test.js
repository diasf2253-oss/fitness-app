import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('the offline worker saves the same font the page asks for', () => {
  const asked = readFileSync('index.html', 'utf8').match(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/)[0]
  expect(readFileSync('public/sw.js', 'utf8')).toContain(`'${asked}'`)
})
