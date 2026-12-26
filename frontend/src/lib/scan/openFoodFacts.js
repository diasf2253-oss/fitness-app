/**
 * Open Food Facts: packaged food by barcode, straight from the phone (their
 * limit is per person). One product at a time and always labelled as theirs:
 * the licence (ODbL) asks for credit, and that we don't blend it into our own
 * food files. Only the barcode is sent.
 */
import { parseDecimal } from '../num'

const FIELDS = 'code,product_name,brands,serving_size,nutrition_data_per,nutriments'

const num = v => (v === undefined || v === null || v === '' ? null : parseDecimal(String(v)))

// Many entries are worked out from a 30 g portion and arrive as 366.666666666667
const whole = v => (v === null ? null : Math.round(v))
const tenth = v => (v === null ? null : Math.round(v * 10) / 10)

/** Their answer -> our per-100 g numbers. Missing stays null: unknown is not zero. */
export function fromProduct(p) {
  const n = p.nutriments || {}
  const kj = num(n['energy-kj_100g']) ?? num(n.energy_100g)
  const sodium = num(n.sodium_100g)
  return {
    name: (p.product_name || '').trim() || null,
    brand: (p.brands || '').split(',')[0].trim() || null,
    serving: p.serving_size || null,
    kcal: whole(num(n['energy-kcal_100g']) ?? (kj === null ? null : kj / 4.184)),
    protein_g: tenth(num(n.proteins_100g)), carbs_g: tenth(num(n.carbohydrates_100g)), sugar_g: tenth(num(n.sugars_100g)),
    fat_g: tenth(num(n.fat_100g)), sat_fat_g: tenth(num(n['saturated-fat_100g'])), fiber_g: tenth(num(n.fiber_100g)),
    sodium_mg: sodium === null ? null : whole(sodium * 1000),
  }
}

/** The product, or null when they don't have it. Throws when they can't be reached. */
export async function lookupBarcode(code, signal) {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, { signal })
  if (res.status === 404) return null
  if (res.status === 429) throw new Error('Too many lookups, wait a minute')
  if (!res.ok) throw new Error(`Open Food Facts answered ${res.status}`)
  const body = await res.json()
  return body.status === 1 && body.product ? fromProduct(body.product) : null
}
