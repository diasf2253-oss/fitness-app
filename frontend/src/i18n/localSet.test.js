import { afterEach, expect, it } from 'vitest'
import { loadLanguage, localSet, setCurrentLanguage } from './index'

afterEach(() => setCurrentLanguage('en'))

it("writes a set's weight the way the language does", async () => {
  expect(localSet('77.5 kg × 6')).toBe('77.5 kg × 6')
  await loadLanguage('de')
  setCurrentLanguage('de')
  expect(localSet('77.5 kg × 6')).toBe('77,5 kg × 6')
  expect(localSet(null)).toBe('')
})
