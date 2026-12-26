/** The day's food diary: what was eaten, meal by meal, and adding more. */
import React, { useState } from 'react'
import { useT } from '../../i18n/I18nProvider'
import { MEALS } from '../../local/api/diary'
import Modal from '../ui/Modal'
import AddFood from './AddFood'
import FoodAmount from './FoodAmount'

/** The meal it probably is, by the clock. */
export function mealNow(hour = new Date().getHours()) {
  if (hour >= 4 && hour < 11) return 'breakfast'
  if (hour >= 11 && hour < 15) return 'lunch'
  if (hour >= 18 && hour < 23) return 'dinner'
  return 'snack'
}

/** A diary entry's name; the two that aren't foods are named in the app's language. */
export const entryName = (e, t) => (e.source === 'typed' ? t('diary.typedTotal') : e.name)

export default function Diary({ day, entries, customFoods, send, onNewFood }) {
  const { t, fmtNumber } = useT()
  const [adding, setAdding] = useState(null)      // the meal being added to
  const [editing, setEditing] = useState(null)
  const kcal = list => fmtNumber(Math.round(list.reduce((sum, e) => sum + (e.nutrients.kcal || 0) * e.grams / 100, 0)))

  return (
    <div className="card diary">
      <button type="button" className="diary-add" onClick={() => setAdding(mealNow())}>{t('diary.addFood')}</button>
      {MEALS.map(meal => {
        const list = entries.filter(e => e.meal === meal)
        return (
          <section key={meal} className="diary-meal">
            <div className="diary-meal-head">
              <h3>{t(`diary.meal.${meal}`)}</h3>
              {list.length > 0 && <span className="tnum muted">{kcal(list)} kcal</span>}
              <button type="button" className="icon-btn" aria-label={t('diary.addTo', { meal: t(`diary.meal.${meal}`) })} onClick={() => setAdding(meal)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            </div>
            {list.map(e => (
              <button key={e.id} type="button" className="secondary food-row" onClick={() => setEditing(e)}>
                <span>{entryName(e, t)}{!['quick', 'typed'].includes(e.source) && <span className="muted"> · {fmtNumber(e.grams)} g</span>}</span>
                <span className="tnum muted">{kcal([e])} kcal</span>
              </button>
            ))}
          </section>
        )
      })}
      {adding && (
        <AddFood meal={adding} customFoods={customFoods} onNewFood={onNewFood} onClose={() => setAdding(null)}
          onAdd={async entry => { await send('POST', '', { ...entry, date: day }); setAdding(null) }} />
      )}
      {editing && (
        <Modal title={t('diary.change')} onClose={() => setEditing(null)}>
          <FoodAmount food={{ ...editing, name: entryName(editing, t) }} grams={editing.grams} meal={editing.meal} saveLabel={t('common.save')}
            onSave={async change => { await send('PUT', `/${editing.id}`, change); setEditing(null) }}
            onDelete={async () => { await send('DELETE', `/${editing.id}`); setEditing(null) }} />
        </Modal>
      )}
    </div>
  )
}
