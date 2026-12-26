import { afterEach, expect, it, vi } from 'vitest'
import { fromProduct, lookupBarcode } from './openFoodFacts'

afterEach(() => vi.unstubAllGlobals())
const answer = (status, body) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ status, ok: status < 400, json: () => Promise.resolve(body) })))

it('reads per-100 g numbers, sodium in mg, and leaves unknown ones empty', () => {
  const v = fromProduct({ product_name: ' Oats ', brands: 'Acme, Other', nutriments: { 'energy-kj_100g': 1523, proteins_100g: 13, fat_100g: '6.5', sodium_100g: 0.008 } })
  expect(v).toMatchObject({ name: 'Oats', brand: 'Acme', kcal: 364, protein_g: 13, fat_g: 6.5, sodium_mg: 8, carbs_g: null, fiber_g: null })
})

it('a product they do not have is null; being unreachable is an error', async () => {
  answer(404, {})
  expect(await lookupBarcode('123')).toBeNull()
  answer(200, { status: 0 })
  expect(await lookupBarcode('123')).toBeNull()
  answer(503, {})
  await expect(lookupBarcode('123')).rejects.toThrow('503')
})
