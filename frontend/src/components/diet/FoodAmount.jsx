/** How much of a food, and for which meal. Used to add a food and to change one. */
import React, { useState } from 'react'
import { useT } from '../../i18n/I18nProvider'
import { parseDecimal } from '../../lib/num'
import { MEALS } from '../../local/api/diary'
import { Stat } from './MealPlanner'

export function MealPicker({ meal, onChange }) {
  const { t } = useT()
  return (
    <div className="segmented" role="group" aria-label={t('diary.mealLabel')}>
      {MEALS.map(m => <button key={m} type="button" aria-pressed={m === meal} onClick={() => onChange(m)}>{t(`diary.meal.${m}`)}</button>)}
    </div>
  )
}

export default function FoodAmount({ food, grams: startGrams, meal: startMeal, saveLabel, onSave, onDelete }) {
  const { t, fmtNumber } = useT()
  // No thousands separator: "1,200" would be read back as 1.2
  const plain = g => fmtNumber(g, { useGrouping: false })
  const [text, setText] = useState(plain(startGrams))
  const [meal, setMeal] = useState(startMeal)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const fixed = ['quick', 'typed'].includes(food.source)      // just numbers: there is no weight to change
  const grams = fixed ? startGrams : parseDecimal(text)
  const ok = grams > 0 && grams <= 5000
  const n = food.nutrients
  const value = k => (n[k] == null ? '–' : fmtNumber(Math.round(n[k] * (ok ? grams : 0) / 100)))

  async function run(fn) {
    setBusy(true); setError(null)
    try { await fn() } catch (err) { setError(err.message); setBusy(false) }
  }

  return (
    <form onSubmit={ev => { ev.preventDefault(); if (ok && !busy) run(() => onSave({ grams, meal })) }}>
      <p style={{ margin: '0 0 0.8rem' }}>
        <strong>{food.name}</strong>
        {food.brand && <span className="muted"> · {food.brand}</span>}
      </p>
      {!fixed && (
        <>
          <div className="form-group">
            <label htmlFor="food-grams">{t('diary.grams')}</label>
            <input id="food-grams" type="text" inputMode="decimal" value={text} onFocus={ev => ev.target.select()} onChange={ev => setText(ev.target.value)} />
          </div>
          <div className="portion-chips">
            {(food.portions || []).map(([label, g]) => (
              <button key={label} type="button" className="secondary" onClick={() => setText(plain(g))}>{label} · {fmtNumber(g)} g</button>
            ))}
          </div>
        </>
      )}
      <div className="meal-item-stats" style={{ margin: '0.4rem 0 1rem' }}>
        <Stat value={value('kcal')} label="kcal" strong />
        <Stat value={value('protein_g')} label={t('diet.plan.macroP')} />
        <Stat value={value('carbs_g')} label={t('diet.plan.macroC')} />
        <Stat value={value('fat_g')} label={t('diet.plan.macroF')} />
      </div>
      <MealPicker meal={meal} onChange={setMeal} />
      {error && <p className="error-text" role="alert">{error}</p>}
      <button type="submit" disabled={!ok || busy} style={{ width: '100%' }}>{saveLabel}</button>
      {onDelete && <button type="button" className="secondary" disabled={busy} style={{ width: '100%', marginTop: '0.6rem' }} onClick={() => run(onDelete)}>{t('common.delete')}</button>}
    </form>
  )
}
