/**
 * Food search on the phone: no server, works offline once loaded.
 *
 * Our own short list (data/foods.json) and the user's foods come first; then
 * the big database that matches the app's language, a file in public/foods/
 * built by scripts/build_food_databases.py and fetched the first time someone
 * searches.
 */
import { foodList } from '../local/mealPlan'

const VERSION = 1   // same number as in scripts/build_food_databases.py
export const DATABASE = { en: 'usda', de: 'bls', 'pt-BR': 'taco' }
const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']

/** Lower case, no accents, no punctuation: "Feijão, preto" -> "feijao preto". */
export const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/ß/g, 'ss').replace(/[^a-z0-9%]+/g, ' ').trim()

const loading = {}
/** The big database for a language: [{ source, source_id, name, portions, nutrients() }]. */
export function loadDatabase(lang) {
  const source = DATABASE[lang] || 'usda'
  loading[source] ??= fetch(`/foods/${source}-${VERSION}.json`)
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
    .then(({ keys, foods }) => foods.map(row => ({
      source, source_id: String(row[0]), name: row[1], portions: row[2] || [], kcal: row[3], text: plain(row[1]),
      // null = the source doesn't know: leave it out, it is not zero
      get nutrients() { return Object.fromEntries(keys.map((k, i) => [k, row[i + 3]]).filter(([, v]) => v != null)) },
    })))
    .catch(err => { delete loading[source]; throw err })   // offline: let the next search try again
  return loading[source]
}

/** Our own list plus the user's foods, in the same shape. `unitName(unit)` names a piece/slice/tbsp. */
export function ownFoods(customFoods, lang, unitName) {
  const portion = f => (f.unit ? [[`1 ${unitName(f.unit)}`, f.unit_g]] : [])
  const values = f => Object.fromEntries(MACROS.map(k => [k, f[k]]).filter(([, v]) => v != null))
  return [
    ...(customFoods || []).map(f => ({
      source: 'custom', source_id: f.key, name: f.name, portions: portion(f), kcal: f.kcal, text: plain(f.name), nutrients: values(f),
    })),
    ...foodList.map(f => {
      const name = f.names[lang] || f.names.en
      return { source: 'library', source_id: f.key, name, portions: portion(f), kcal: f.kcal, text: plain(name), nutrients: { ...values(f), ...f.micros } }
    }),
  ]
}

/** How well a name fits, or -1. Every typed word must be in it. */
function score(text, words) {
  const names = text.split(' ')
  const joined = text.replace(/ /g, '')
  let points = 0
  for (const w of words) {
    if (names.includes(w)) points += 30
    else if (names.some(n => n.startsWith(w))) points += 18
    else if (w.length > 2 && joined.includes(w)) points += 6      // Haferflocken = "Hafer Flocken"
    else return -1
  }
  if (names[0] === words[0]) points += 14
  else if (names[0].startsWith(words[0])) points += 8
  return points - Math.min(names.length, 14)                       // plain foods before long descriptions
}

export function searchFoods(foods, query, limit = 40) {
  const words = plain(query).split(' ').filter(Boolean)
  if (!words.length) return []
  return foods
    .map(food => ({ food, points: score(food.text, words) + (food.source === 'custom' ? 12 : food.source === 'library' ? 8 : 0) }))
    .filter(x => score(x.food.text, words) >= 0)
    .sort((a, b) => b.points - a.points || a.food.name.length - b.food.name.length)
    .slice(0, limit).map(x => x.food)
}
