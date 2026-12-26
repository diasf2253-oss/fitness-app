/** Searches the real shipped food files, so a rebuild that breaks them shows here. */
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { loadDatabase, ownFoods, plain, searchFoods } from './foodSearch'

vi.stubGlobal('fetch', async url => ({ ok: true, json: async () => JSON.parse(readFileSync(`public${url}`, 'utf8')) }))
const own = lang => ownFoods([{ key: 'c_oat1', name: 'Müsli da casa', kcal: 400, protein_g: 10, carbs_g: 60, fat_g: 9 }], lang, u => u)
const find = async (lang, q) => searchFoods([...own(lang), ...await loadDatabase(lang)], q)

it('ignores accents and punctuation', () => {
  expect(plain('Feijão, preto (cozido)')).toBe('feijao preto cozido')
})

it.each([
  ['en', 'banana', /^banana/i], ['en', 'whole egg raw', /egg/i], ['en', 'rice cooked', /rice.*cooked/i],
  ['de', 'haferflocken', /^hafer ?flocken/i], ['de', 'vollmilch', /^vollmilch/i],
  ['pt-BR', 'feijao preto', /^feijão,? preto/i], ['pt-BR', 'arroz cozido', /^arroz.*cozido/i], ['pt-BR', 'pao frances', /^pão/i],
])('%s: "%s" finds it first', async (lang, q, first) => {
  expect((await find(lang, q))[0].name).toMatch(first)
})

it('the user’s own foods come up', async () => {
  expect((await find('pt-BR', 'musli'))[0]).toMatchObject({ source: 'custom', source_id: 'c_oat1' })
  expect(await find('en', 'zzzz')).toEqual([])
  expect(await find('en', '  ')).toEqual([])
})

it('leaves out what a source doesn’t know instead of saying zero', async () => {
  const egg = (await loadDatabase('pt-BR')).find(f => f.name === 'Ovo, de galinha, inteiro, cru')
  expect(egg.nutrients).toMatchObject({ kcal: 143, protein_g: 13 })
  expect(egg.nutrients).not.toHaveProperty('sugar_g')
  expect(egg.nutrients).not.toHaveProperty('fiber_g')
})
