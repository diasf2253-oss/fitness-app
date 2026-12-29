/**
 * Turns the text read off a nutrition label into numbers. Knows the three
 * common layouts: European (kJ/kcal per 100 g, often a second column per
 * portion), Brazilian (100 g | portion | %VD) and American (one serving, %DV);
 * in English, Portuguese and German.
 *
 * The reader makes mistakes, so nothing here is trusted: whatever it returns
 * goes into a form the person checks, with `warnings` naming what looks off.
 */

// Order matters: "saturated fat" must be tried before "fat", "unsaturated" before both.
const ROWS = [
  [null, /trans[\s-]|poly|mono|unsaturat|insaturad|ungesättigt|ungesattigt|added sugar|adicionad|zugesetzt|cholest|colesterol/],
  ['sat_fat_g', /saturat|gesättigt|gesattigt|saturad/],
  ['sugar_g', /sugar|zucker|a[çcg][úu]car/],
  ['fiber_g', /fib(?:re|er|ra)|ballaststoff/],
  ['protein_g', /protein|proteín|eiwei[ßs]|eiweib/],
  ['carbs_g', /carbohydrate|carb\.|carboidrato|hidratos de carbono|kohlenhydrat/],
  ['fat_g', /\bfat\b|\bfett\b|gordura|lipid|lípid/],
  ['salt_g', /\bsalt\b|\bsalz\b|\bsal\b/],
  ['sodium_mg', /sodium|s[óoéeô]dio|natrium/],
]
const ENERGY = /energy|energie|energia|energétic|energetic|brennwert|calor|kcal|\bkj\b/
const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g']

const toNumber = s => Number(s.replace(',', '.'))

/**
 * The classic misreading: "7,0 g" seen as "7,09". Grams are always printed with
 * their unit, on the number or in the row's name, so a gram number that has
 * neither and ends in 9 really ends in a g.
 */
const ungluedG = a => (a.unit === null && /\d[.,]?\d*9$/.test(a.raw)
  ? { ...a, value: toNumber(a.raw.slice(0, -1).replace(/[.,]$/, '')), unit: 'g' } : a)

/** The amounts on a line, left to right; percentages are left out. */
function amounts(line) {
  const clean = line
    .replace(/(\d)\s*([.,])\s*(\d)/g, '$1$2$3')            // "3 ,5" -> "3,5"
    .replace(/\b[Oo](?=[.,]\d)/g, '0')                      // "O,5" -> "0,5"
    .replace(/(\d[.,])[oO]\b/g, '$10')                      // "1,O" -> "1,0"
    .replace(/([1-9])[.,](\d{3})(?=\s*k)/g, '$1$2')          // "1.523 kJ" -> 1523
    .replace(/<\s*/g, '')
  return [...clean.matchAll(/(\d+(?:[.,]\d+)?)\s*(%|kcal|kj|mg|g\b)?/gi)]
    .filter(m => m[2] !== '%')
    .map(m => ({ value: toNumber(m[1]), raw: m[1], unit: m[2]?.toLowerCase() ?? null }))
}

/** Which column holds "per 100 g", and the portion size, from the header lines. */
function readBasis(lines) {
  let column = null
  let serving = null
  for (const l of lines) {
    const sizes = [...l.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:g|ml)\b/g)].map(m => toNumber(m[1]))
    if (ROWS.some(([, re]) => re.test(l))) continue          // a nutrient's own row
    if (column === null && sizes.includes(100)) column = sizes.indexOf(100)
    if (serving === null && /serving|portion|porç|porc|\b(?:per|pro|je|por)\s*\d/.test(l)) {
      serving = sizes.find(s => s !== 100 && s > 0) ?? null
    }
  }
  return { column, serving }
}

function pickEnergy(line, column) {
  const all = amounts(line.replace(/\((?:kcal|kj)\)/g, ' '))
  const kcal = all.filter(a => a.unit === 'kcal')
  if (kcal.length) return (kcal[column] ?? kcal[0]).value
  // "Energy (kcal) 380 114 6%": the unit sits in the row's name, or it's American "Calories 230"
  if (/\(kcal\)|kcal|calorie/.test(line)) {
    const bare = all.filter(a => a.unit === null)
    if (bare.length) return (bare[column] ?? bare[0]).value
  }
  const kj = all.filter(a => a.unit === 'kj')
  return kj.length ? Math.round((kj[column] ?? kj[0]).value / 4.184) : null
}

export function parseLabel(text) {
  const lines = text.toLowerCase().replace(/\(9\)/g, '(g)').split('\n').map(l => l.trim()).filter(Boolean)
  const { column, serving } = readBasis(lines)
  const col = column ?? 0
  const out = { kcal: null, protein_g: null, carbs_g: null, sugar_g: null, fat_g: null, sat_fat_g: null, fiber_g: null, sodium_mg: null }
  let salt = null

  lines.forEach((line, i) => {
    const row = ROWS.find(([, re]) => re.test(line))
    if (!row) {
      if (out.kcal === null && ENERGY.test(line)) {
        // Energy is often split over two lines: kJ on the first, kcal below
        out.kcal = pickEnergy(line, col)
        const below = lines[i + 1] ?? ''
        if (!/kcal|calorie/.test(line) && /kcal/.test(below)) out.kcal = pickEnergy(below, col) ?? out.kcal
      }
      return
    }
    const [key] = row
    if (!key) return
    const inMg = /\(mg\)/.test(line)
    const found = amounts(line.replace(/\((?:m?g)\)/g, ' ')).filter(a => a.unit !== 'kcal' && a.unit !== 'kj')
      .map(a => (/\(m?g\)/.test(line) || key === 'sodium_mg' ? a : ungluedG(a)))
    const hit = found[col] ?? found[0]
    if (!hit) return
    if (key === 'salt_g') { salt ??= hit.value; return }
    if (key === 'sodium_mg') { out.sodium_mg ??= hit.unit === 'g' ? Math.round(hit.value * 1000) : hit.value; return }
    out[key] ??= hit.unit === 'mg' || inMg ? hit.value / 1000 : hit.value
  })
  if (out.sodium_mg === null && salt !== null) out.sodium_mg = Math.round(salt * 400)   // salt is 40 % sodium

  return { ...out, per: column !== null ? '100g' : 'serving', serving_g: serving, warnings: check(out, column !== null) }
}

/** What looks wrong. Label numbers must roughly add up: 4 kcal per g of protein and carbs, 9 per g of fat. */
export function check(v, per100) {
  const warnings = MACROS.filter(k => v[k] === null).map(k => `missing:${k}`)
  if (!warnings.length) {
    const sum = 4 * v.protein_g + 4 * v.carbs_g + 9 * v.fat_g + 2 * (v.fiber_g ?? 0)
    if (Math.abs(sum - v.kcal) > Math.max(25, 0.2 * v.kcal)) warnings.push('sum')
  }
  if (v.sugar_g !== null && v.carbs_g !== null && v.sugar_g > v.carbs_g) warnings.push('sugar')
  if (v.sat_fat_g !== null && v.fat_g !== null && v.sat_fat_g > v.fat_g) warnings.push('sat_fat')
  if (per100 && (v.protein_g ?? 0) + (v.carbs_g ?? 0) + (v.fat_g ?? 0) > 105) warnings.push('over100')
  return warnings
}
