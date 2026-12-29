import { describe, expect, it } from 'vitest'
import { parseLabel } from './labelText'

describe('reading a nutrition label', () => {
  it('European, per 100 g first, with a portion column', () => {
    const v = parseLabel(`Nutrition information   per 100 g   per 40 g
Energy   1.523 kJ / 361 kcal   609 kJ / 144 kcal
Fat   6,5 g   2,6 g
of which saturates   1,2 g   0,5 g
Carbohydrate   58 g   23 g
of which sugars   O,9 g   0,4 g
Fibre   10 g   4,0 g
Protein   13 g   5,2 g
Salt   0,02 g   0,01 g`)
    expect(v).toMatchObject({ kcal: 361, fat_g: 6.5, sat_fat_g: 1.2, carbs_g: 58, sugar_g: 0.9, fiber_g: 10, protein_g: 13, sodium_mg: 8, per: '100g', serving_g: 40, warnings: [] })
  })

  it('German, portion column first, energy over two lines', () => {
    const v = parseLabel(`Nährwerte   pro Portion 30 g   pro 100 g
Brennwert   470 kJ   1567 kJ
112 kcal   373 kcal
Fett   2,1 g   7,0 g
davon gesättigte Fettsäuren   0,4 g   1,3 g
einfach ungesättigte Fettsäuren   0,7 g   2,4 g
Kohlenhydrate   17,6 g   58,7 g
davon Zucker   0,3 g   1,0 g
Ballaststoffe   3,0 g   10,0 g
Eiweiß   4,1 g   13,5 g
Salz   0,01 g   0,05 g`)
    expect(v).toMatchObject({ kcal: 373, fat_g: 7, sat_fat_g: 1.3, carbs_g: 58.7, sugar_g: 1, fiber_g: 10, protein_g: 13.5, sodium_mg: 20, serving_g: 30, warnings: [] })
  })

  it('Brazilian, units in the row names and %VD last', () => {
    const v = parseLabel(`INFORMAÇÃO NUTRICIONAL
Porção: 30 g (3 colheres)
100 g   30 g   %VD*
Valor energético (kcal)   380   114   6%
Carboidratos (g)   57   17   6%
Açúcares totais (g)   1,0   0,3
Açúcares adicionados (g)   0   0   0%
Proteínas (g)   14   4,2   8%
Gorduras totais (g)   8,0   2,4   4%
Gorduras saturadas (g)   1,5   0,5   3%
Gorduras trans (g)   0   0   0%
Fibras alimentares (g)   9,1   2,7   11%
Sódio (mg)   5   2   0%`)
    expect(v).toMatchObject({ kcal: 380, carbs_g: 57, sugar_g: 1, protein_g: 14, fat_g: 8, sat_fat_g: 1.5, fiber_g: 9.1, sodium_mg: 5, per: '100g', serving_g: 30, warnings: [] })
  })

  it('American, one serving', () => {
    const v = parseLabel(`Nutrition Facts
8 servings per container
Serving size 2/3 cup (55g)
Calories 230
Total Fat 8g 10%
Saturated Fat 1g 5%
Trans Fat 0g
Cholesterol 0mg 0%
Sodium 160mg 7%
Total Carbohydrate 37g 13%
Dietary Fiber 4g 14%
Total Sugars 12g
Includes 10g Added Sugars 20%
Protein 3g`)
    expect(v).toMatchObject({ kcal: 230, fat_g: 8, sat_fat_g: 1, sodium_mg: 160, carbs_g: 37, fiber_g: 4, sugar_g: 12, protein_g: 3, per: 'serving', serving_g: 55, warnings: [] })
  })

  it('undoes a "g" read as a 9, but keeps real nines', () => {
    const v = parseLabel(`pro100g pro30g
1567 kj/ 470k) /
373 kcal     112 kcal
Fett   7.09   2,19
davon gesättigte Fettsäuren — 1,39   0,49
Kohlenhydrate   58,7 g   17,69
davon Zucker   9   0,39
Ballaststoffe   0,9 g   3,09
Eiweiß   13,59   4,19`)
    expect(v).toMatchObject({ kcal: 373, fat_g: 7, sat_fat_g: 1.3, carbs_g: 58.7, sugar_g: 9, fiber_g: 0.9, protein_g: 13.5, serving_g: 30 })
    // Accents are often lost or misread
    expect(parseLabel('100 g 30 g\nAgucares totais (g) 1,2 0,3\nSédio (mg) 5 2')).toMatchObject({ sugar_g: 1.2, sodium_mg: 5 })
    expect(parseLabel('100 g 30 g\nGorduras totais (9)   9,9   2,4')).toMatchObject({ fat_g: 9.9 })
  })

  it('says what is missing or cannot be right, and never fills in a zero', () => {
    expect(parseLabel('Fat 6 g').warnings).toEqual(['missing:kcal', 'missing:protein_g', 'missing:carbs_g'])
    expect(parseLabel('blurry nonsense').fiber_g).toBeNull()
    // "5,2 g" read as "52 g"
    expect(parseLabel('per 100 g\n361 kcal\nFat 65 g\nCarbohydrate 58 g\nProtein 13 g').warnings).toEqual(['sum', 'over100'])
  })
})
