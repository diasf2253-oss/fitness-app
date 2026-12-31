/** Diet · Overview — everything eaten on a day, what it adds up to, and which
 *  foods each nutrient came from. Second view: the 7-day average. */
import React, { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import DayNav from '../../components/diet/DayNav'
import { entryName } from '../../components/diet/Diary'
import FoodCredits from '../../components/diet/FoodCredits'
import MicroList from '../../components/diet/MicroList'
import NutrientBreakdown, { STATUS } from '../../components/health/NutrientBreakdown'
import { ErrorBox, Loading } from '../../components/ui/States'
import { useT } from '../../i18n/I18nProvider'
import { MACRO_ROWS, eatenFoods, micronutrients, nutrientOf } from '../../lib/dayOverview'
import { todayIso } from '../../local/api/util'
import { defaultMealNameKeys, foodIndex, foodName } from '../../local/mealPlan'
import { useDiary } from './useDiary'
import { useDiet } from './useDiet'

const SHOWN = 2      // names on the closed row; tapping shows them all

// "Chicken breast, baked, skin not eaten" -> "Chicken breast, baked"
const brief = name => name.split(', ').slice(0, 2).join(', ')

/** One nutrient: amount, bar (if it has a target), main sources; tap for all of them. */
function SourceRow({ label, unit, target, pct, color, data }) {
  const { t, fmtNumber } = useT()
  const [open, setOpen] = useState(false)
  const amount = v => `${fmtNumber(v >= 10 ? Math.round(v) : Math.round(v * 10) / 10)} ${unit}`
  if (!data.known) return (
    <div className="source-row"><span className="source-head"><span>{label}</span><span className="muted">{t('diary.overview.unknown')}</span></span></div>
  )
  return (
    <div className="source-row">
      <button type="button" className="source-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="source-head">
          <span>{label}</span>
          <span className="tnum">{amount(data.total)}{target != null && <span className="muted"> / {fmtNumber(target)}</span>}
            {pct != null && <strong style={{ color, marginLeft: '0.5rem' }}>{pct > 400 ? '>400' : pct}%</strong>}</span>
        </span>
        {pct != null && <span className="nutri-track"><span className="nutri-fill" style={{ display: 'block', width: `${Math.min(pct, 100)}%`, background: color }} /></span>}
        {!open && data.from.length > 0 && (
          <span className="source-from muted">{data.from.slice(0, SHOWN).map(f => `${brief(f.name)} ${Math.round(f.share * 100)}%`).join(' · ')}</span>
        )}
        {data.known < data.of && <span className="source-from muted">{t('diary.overview.known', { known: data.known, of: data.of })}</span>}
      </button>
      {open && (
        <ul className="source-list">
          {data.from.map(f => (
            <li key={f.name}><span>{f.name}</span><span className="tnum muted">{amount(f.amount)} · {Math.round(f.share * 100)}%</span></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function DayFoods({ eaten }) {
  const { t, fmtNumber } = useT()
  const meals = [...new Set(eaten.map(e => e.meal))]
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{t('diary.overview.eaten')}</h3>
      {meals.map(meal => (
        <section key={meal} className="source-meal">
          <h4 className="sheet-heading">{meal}</h4>
          <ul className="source-list">
            {eaten.filter(e => e.meal === meal).map(e => (
              <li key={e.key}>
                <span>{e.name}{e.grams != null && <span className="muted"> · {fmtNumber(Math.round(e.grams))} g</span>}</span>
                <span className="tnum muted">{fmtNumber(Math.round(e.amounts.kcal || 0))} kcal</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default function DietOverview() {
  const { t, term, lang, fmtNumber } = useT()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState('day')
  const asked = params.get('date')
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked || '') && asked <= todayIso() ? asked : todayIso()
  const { data, settings, error } = useDiet()
  const { diary, log, error: diaryError } = useDiary(day)

  const eaten = useMemo(() => {
    if (!diary || !log || !settings) return null
    const foods = foodIndex(settings.custom_foods || [])
    const plan = settings.diet_plan
    const planMeal = m => plan?.meal_names?.[m] || t(`diet.plan.meal.${defaultMealNameKeys(plan?.meals_per_day || 3)[m] || 'snack'}`)
    return eatenFoods({
      entries: diary.entries.map(e => ({ ...e, name: entryName(e, t) })),
      ticked: log.tracking ? log.items : [], foods,
      nameOf: key => foodName(key, lang, foods),
      mealOf: it => (it.food ? (it.extra ? t('diet.track.offPlan') : planMeal(it.meal)) : t(`diary.meal.${it.meal}`)),
    })
  }, [diary, log, settings, lang, t])

  const micros = eaten?.length ? micronutrients(eaten, settings.sex) : []
  const targets = data && { kcal: data.energy.calorie_target, protein_g: data.energy.protein_target_g, carbs_g: data.energy.carb_target_g, fat_g: data.energy.fat_target_g }
  const label = (group, name, fallback) => (term(group, name) === name ? fallback : term(group, name))
  const total = diary?.nutrition
  const grams = v => (v == null ? '–' : Math.round(v))   // null = not known

  return (
    <div className="page">
      <h1>{t('areas.tabs.overview')}</h1>
      <div className="segmented" role="group" aria-label={t('diary.overview.view')}>
        {['day', 'week'].map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t(`diary.overview.${v}`)}</button>)}
      </div>
      <ErrorBox error={error || diaryError} />

      {view === 'week' ? (data ? <NutrientBreakdown nutrients={data.nutrients} days={data.nutrient_days} /> : <Loading />) : (
        <>
          <DayNav day={day} onChange={d => setParams(d === todayIso() ? {} : { date: d }, { replace: true })} />
          {!eaten && !diaryError && <Loading />}
          {eaten?.length === 0 && (
            <div className="card">
              {total ? (
                <>
                  <p style={{ marginTop: 0 }}>{t('diary.overview.totalOnly', {
                    kcal: fmtNumber(Math.round(total.calories)), p: grams(total.protein_g), c: grams(total.carbs_g), f: grams(total.fat_g),
                  })}</p>
                  <p className="muted">{t('diary.overview.noFoods')}</p>
                  <MicroList micros={total.micros || {}} />
                </>
              ) : <p className="muted" style={{ margin: 0 }}>{t('diary.overview.empty')}</p>}
            </div>
          )}
          {eaten?.length > 0 && (
            <>
              <DayFoods eaten={eaten} />
              <div className="card">
                <h3 style={{ marginTop: 0 }}>{t('diary.overview.macros')}</h3>
                <p className="muted source-hint">{t('diary.overview.tap')}</p>
                {MACRO_ROWS.map(([key, unit]) => (
                  <SourceRow key={key} label={t(`diary.nutrient.${key}`)} unit={unit} target={targets?.[key]} data={nutrientOf(eaten, key)} />
                ))}
              </div>
              {['vitamin', 'mineral'].map(category => {
                const rows = micros.filter(n => n.category === category)
                return rows.length > 0 && (
                  <div className="card" key={category}>
                    <h3 style={{ marginTop: 0 }}>{t(`nutrients.${category}s`)}</h3>
                    {rows.map(n => (
                      <SourceRow key={n.name} label={label('nutrients', n.name, n.label)} unit={n.unit} target={n.rda} pct={n.pct}
                        color={(STATUS[n.status] || STATUS.meets).color}
                        data={{ ...n, total: n.amount, from: n.from.map(f => ({ ...f, amount: f.share * n.amount })) }} />
                    ))}
                  </div>
                )
              })}
            </>
          )}
        </>
      )}
      <FoodCredits />
    </div>
  )
}
