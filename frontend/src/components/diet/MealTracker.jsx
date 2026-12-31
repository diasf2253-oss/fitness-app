/**
 * Diet planner phase 3 — tick the plan's meals you ate, for today or any of the
 * last two months. Anything else goes in the food diary (Diary.jsx); off-plan
 * lines added here before the diary existed still show and count.
 *
 * Each change is one PUT /api/diet/log/{date} (services/diet/meal_log.py and
 * its on-device twin). With plan tracking on (Settings), the server writes
 * the day's nutrition from it as a manual entry, which beats Apple Health.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { parseDecimal } from '../../lib/num'
import WidgetLabel from '../ui/WidgetLabel'
import { useT } from '../../i18n/I18nProvider'
import { foodName, itemNutrition, resizeCarbs, templateForDay, totals } from '../../local/mealPlan'
import { HEALTH_DATA_CHANGED } from '../training/QuickLog'
import { Stat } from './MealPlanner'

const weekdayOf = iso => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7

export default function MealTracker({ day, plan, foods, e, mealName }) {
  const { t, lang, fmtNumber } = useT()
  const [log, setLog] = useState(null)
  const [error, setError] = useState(null)
  // The latest log, for writes started from an older render (a sheet's
  // callback, two quick taps) — so one change never undoes another.
  const latest = useRef(null)
  latest.current = log

  useEffect(() => {
    let live = true
    setLog(null)
    apiFetch(`/api/diet/log/${day}`).then(l => { if (live) setLog(l) }).catch(err => setError(err.message))
    return () => { live = false }
  }, [day])

  const tpl = useMemo(() => (log?.template_id && plan.templates.find(x => x.id === log.template_id))
    || templateForDay(plan, weekdayOf(day)), [log, plan, day])
  const planItems = useMemo(() => {
    if (!tpl) return []
    const moved = plan.based_on_kcal != null && plan.based_on_kcal !== e.calorie_target
    return moved ? resizeCarbs(tpl.items, plan.based_on_kcal, e.calorie_target, foods).items : tpl.items
  }, [tpl, plan.based_on_kcal, e.calorie_target, foods])

  if (!log || !tpl) return null
  const extras = log.items.filter(it => it.extra)
  const eaten = new Set(log.eaten)

  // Each change is a function of the latest log: (eaten, extras) -> [eaten, extras]
  async function change(fn) {
    const cur = latest.current
    const [nextEaten, nextExtras] = fn(cur.eaten, cur.items.filter(it => it.extra))
    latest.current = { ...cur, eaten: nextEaten, items: [...cur.items.filter(it => !it.extra), ...nextExtras] }
    await write(nextEaten, nextExtras)
  }

  async function write(nextEaten, nextExtras) {
    setError(null)
    // Snapshot what was eaten: the ticked meals' lines as sized today + off-plan food.
    const items = [
      ...planItems.filter(it => nextEaten.includes(it.meal)).map(it => ({ ...it, extra: false })),
      ...nextExtras,
    ]
    try {
      setLog(await apiFetch(`/api/diet/log/${day}`, {
        method: 'PUT', body: JSON.stringify({ template_id: tpl.id, eaten: nextEaten, items }),
      }))
      window.dispatchEvent(new Event(HEALTH_DATA_CHANGED))   // the day's totals moved
    } catch (err) { setError(err.message) }
  }
  const toggle = m => change((ea, ex) => [ea.includes(m) ? ea.filter(x => x !== m) : [...ea, m], ex])

  return (
    <div className="card">
      <h3 style={{ margin: '0 0 0.6rem' }}>{t('diet.track.title')}</h3>
      {error && <p className="error-text">{error}</p>}
      {!log.tracking && <p className="muted" style={{ fontSize: '0.8rem' }}>{t('diet.track.off')}</p>}
      <WidgetLabel>{tpl.name}</WidgetLabel>
      <div className="track-meals">
        {Array.from({ length: plan.meals_per_day }, (_, m) => {
          const mt = totals(planItems.filter(it => it.meal === m), foods)
          const on = eaten.has(m)
          return (
            <button key={m} type="button" className="track-meal" aria-pressed={on} onClick={() => toggle(m)}>
              <span className="track-meal-head">
                <span className="track-meal-name">{mealName(m)}</span>
                <span className="track-meal-check" aria-hidden="true">
                  {on && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>}
                </span>
              </span>
              <span className="meal-item-stats">
                <Stat value={fmtNumber(Math.round(mt.kcal))} label="kcal" strong />
                <Stat value={fmtNumber(Math.round(mt.protein_g))} label={t('diet.plan.macroP')} />
                <Stat value={fmtNumber(Math.round(mt.carbs_g))} label={t('diet.plan.macroC')} />
                <Stat value={fmtNumber(Math.round(mt.fat_g))} label={t('diet.plan.macroF')} />
              </span>
            </button>
          )
        })}
      </div>
      {extras.length > 0 && <WidgetLabel>{t('diet.track.offPlan')}</WidgetLabel>}
      {extras.map((it, i) => (
        <div key={`${i}-${it.food}`} className="track-extra">
          <span className="track-extra-name">{foodName(it.food, lang, foods)}</span>
          {foods[it.food] && (() => {
            const n = itemNutrition(it, foods)
            return (
              <span className="meal-item-stats track-extra-stats">
                <Stat value={fmtNumber(Math.round(n.kcal))} label="kcal" strong />
                <Stat value={fmtNumber(Math.round(n.protein_g))} label={t('diet.plan.macroP')} />
                <Stat value={fmtNumber(Math.round(n.carbs_g))} label={t('diet.plan.macroC')} />
                <Stat value={fmtNumber(Math.round(n.fat_g))} label={t('diet.plan.macroF')} />
              </span>
            )
          })()}
          <input type="text" inputMode="decimal" defaultValue={fmtNumber(it.amount)} style={{ width: '3.6rem', minHeight: 44, padding: '0.25rem 0.55rem', textAlign: 'right' }}
            aria-label={t('diet.plan.amount', { food: foodName(it.food, lang, foods) })}
            onBlur={ev => {
              const v = parseDecimal(ev.target.value)
              if (v != null && v > 0 && v <= 5000 && v !== it.amount) change((ea, ex) => [ea, ex.map((x, j) => (j === i ? { ...x, amount: v } : x))])
              else ev.target.value = fmtNumber(it.amount)
            }} />
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            {foods[it.food]?.unit ? t(`diet.plan.unit.${foods[it.food].unit}`, { count: it.amount }) : 'g'}
          </span>
          <button className="icon-btn" onClick={() => change((ea, ex) => [ea, ex.filter((_, j) => j !== i)])}
            aria-label={t('diet.plan.remove')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg>
          </button>
        </div>
      ))}
    </div>
  )
}
