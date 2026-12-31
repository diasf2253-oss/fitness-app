/**
 * Diet · Today — what's left to eat today, and what to tick off. With a meal
 * plan the day fills up by ticking its meals, and everything else goes in the
 * food diary. What's logged replaces Apple Health's total for the day.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import DayNav from '../../components/diet/DayNav'
import Diary from '../../components/diet/Diary'
import MealTracker from '../../components/diet/MealTracker'
import { ErrorBox } from '../../components/ui/States'
import Skeleton from '../../components/loading/Skeleton'
import WidgetLabel from '../../components/ui/WidgetLabel'
import { useT } from '../../i18n/I18nProvider'
import { apiFetch } from '../../lib/api'
import { MEAL_LOG_DAYS } from '../../local/api/diet'
import { addDays, todayIso } from '../../local/api/util'
import { defaultMealNameKeys, foodIndex } from '../../local/mealPlan'
import { useDiary } from './useDiary'
import { hasPlan, useDiet } from './useDiet'

/** `value` null = something was logged, but this isn't known. */
function MacroBar({ label, value, target, over }) {
  const { fmtNumber } = useT()
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0
  return (
    <div style={{ marginBottom: '0.7rem' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <WidgetLabel>{label}</WidgetLabel>
        <span className="tnum" style={{ fontSize: '0.82rem' }}>
          {value == null ? '–' : fmtNumber(Math.round(value))} <span className="muted">/ {fmtNumber(target)}</span>
        </span>
      </div>
      <div className="progress-bar-wrap">
        <div className={`progress-bar-fill${over ? ' over' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** The plan's meals to tick, with the names shown on the Plan page. */
function PlanMeals({ day, data, settings }) {
  const { t } = useT()
  const plan = settings.diet_plan
  const foods = useMemo(() => foodIndex(settings.custom_foods || []), [settings.custom_foods])
  const mealName = m => plan.meal_names?.[m] || t(`diet.plan.meal.${defaultMealNameKeys(plan.meals_per_day)[m]}`)
  return (
    <MealTracker day={day} plan={plan} foods={foods} e={data.energy} mealName={mealName} />
  )
}

/** The day on screen: today, until another day is picked. An installed app can
 *  stay open overnight, so check again whenever it comes back to the front. */
function useToday() {
  const [picked, setPicked] = useState(null)
  const [today, setToday] = useState(todayIso)
  useEffect(() => {
    const check = () => setToday(todayIso())
    const timer = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [])
  return [picked ?? today, d => setPicked(d === todayIso() ? null : d)]
}

export default function DietToday() {
  const { t, fmtNumber } = useT()
  const [day, setDay] = useToday()
  const { data, settings, setSettings, loading, error, setError } = useDiet()
  const { diary, error: diaryError, send } = useDiary(day)

  const follows = hasPlan(settings)
  const e = data?.energy
  const eaten = diary && { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, ...diary.nutrition }
  const left = eaten && e ? Math.round(e.calorie_target - eaten.calories) : null
  const proteinLeft = eaten && e && eaten.protein_g != null ? Math.max(0, Math.round(e.protein_target_g - eaten.protein_g)) : null

  /** Save a food of the user's own; true when it worked. */
  async function onNewFood(food) {
    try {
      setSettings(await apiFetch('/api/settings', {
        method: 'PUT', body: JSON.stringify({ custom_foods: [...(settings.custom_foods || []), food] }),
      }))
      return true
    } catch (err) { setError(err.message); return false }
  }

  return (
    <div className="page">
      <h1>{t('areas.tabs.today')}</h1>
      <DayNav day={day} onChange={setDay} />
      <ErrorBox error={error || diaryError} />
      {loading && <Skeleton kind="diet" />}

      {left !== null && (
        <div className="card">
          <div className="row" style={{ gap: '1.75rem', marginBottom: '1rem' }}>
            <div>
              <div className="stat-num" style={{ fontSize: '2.6rem' }}>{fmtNumber(Math.abs(left))}</div>
              <WidgetLabel>{t(left < 0 ? 'diet.today.kcalOver' : 'diet.today.kcalLeft')}</WidgetLabel>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: '2.6rem' }}>{proteinLeft == null ? '–' : `${fmtNumber(proteinLeft)} g`}</div>
              <WidgetLabel>{t('diet.today.proteinLeft')}</WidgetLabel>
            </div>
          </div>
          <MacroBar label={t('diet.today.calories')} value={eaten.calories} target={e.calorie_target} over={left < 0} />
          <MacroBar label={t('diet.today.protein')} value={eaten.protein_g} target={e.protein_target_g} />
          <MacroBar label={t('diet.today.fatCap')} value={eaten.fat_g} target={e.fat_target_g} over={eaten.fat_g > e.fat_target_g} />
          <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>
            {diary.nutrition ? t('diet.today.carbs', { n: eaten.carbs_g == null ? '–' : Math.round(eaten.carbs_g) }) : t('diary.nothing')}
          </p>
          {diary.nutrition?.source === 'apple_health' && (
            <p className="muted" style={{ fontSize: '0.8rem', margin: '0.4rem 0 0' }}>{t('diary.fromApple')}</p>
          )}
        </div>
      )}

      {data && settings && follows && day >= addDays(todayIso(), -MEAL_LOG_DAYS) && <PlanMeals day={day} data={data} settings={settings} />}
      {settings && diary && <Diary day={day} entries={diary.entries} customFoods={settings.custom_foods} send={send} onNewFood={onNewFood} />}
      {settings && !follows && (
        <p style={{ textAlign: 'center' }}>
          <Link className="on-scene tap" to="/diet/plan">{t('diet.today.makePlan')}</Link>
        </p>
      )}
    </div>
  )
}
