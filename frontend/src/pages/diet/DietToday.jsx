/**
 * Diet · Today — what's left to eat today, and what to tick off. With a meal
 * plan the day fills up by ticking its meals; without one, by typing the
 * day's totals (or from Apple Health).
 */
import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import MealTracker from '../../components/diet/MealTracker'
import { NutritionLog } from '../../components/health/DayLog'
import { ErrorBox, Loading } from '../../components/ui/States'
import WidgetLabel from '../../components/ui/WidgetLabel'
import { useAreas } from '../../areas/AreasContext'
import { useT } from '../../i18n/I18nProvider'
import { todayIso } from '../../local/api/util'
import { defaultMealNameKeys, foodIndex } from '../../local/mealPlan'
import { useDashboard } from '../../lib/useDashboard'
import { hasPlan, useDiet } from './useDiet'

function MacroBar({ label, value, target, over }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0
  return (
    <div style={{ marginBottom: '0.7rem' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <WidgetLabel>{label}</WidgetLabel>
        <span className="tnum" style={{ fontSize: '0.82rem' }}>
          {Math.round(value)} <span className="muted">/ {target}</span>
        </span>
      </div>
      <div className="progress-bar-wrap">
        <div className={`progress-bar-fill${over ? ' over' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** The plan's meals to tick, with the names shown on the Plan page. */
function PlanMeals({ data, settings }) {
  const { t } = useT()
  const plan = settings.diet_plan
  const foods = useMemo(() => foodIndex(settings.custom_foods || []), [settings.custom_foods])
  const mealName = m => plan.meal_names?.[m] || t(`diet.plan.meal.${defaultMealNameKeys(plan.meals_per_day)[m]}`)
  return (
    <MealTracker plan={plan} settings={settings} foods={foods} e={data.energy} mealName={mealName}
      prefs={settings.dietary_prefs || []} dislikes={settings.disliked_foods || []} />
  )
}

export default function DietToday() {
  const { t, fmtNumber, fmtDate } = useT()
  const { data, settings, loading, error } = useDiet()
  const { data: dash, error: dashError } = useDashboard()

  const { areas } = useAreas()
  const follows = hasPlan(settings)
  // Ticked meals only count while meal tracking is on; otherwise the day is typed in
  const typed = data && settings && (!follows || settings.plan_tracking === false)

  const e = data?.energy
  const eaten = dash?.nutrition_today
  const left = eaten && e ? Math.round(e.calorie_target - (eaten.calories || 0)) : null
  const proteinLeft = eaten && e ? Math.max(0, Math.round(e.protein_target_g - (eaten.protein_g || 0))) : null

  return (
    <div className="page">
      <h1>{t('areas.tabs.today')}</h1>
      <p className="muted" style={{ marginBottom: '1.25rem' }}>
        {fmtDate(new Date(), { weekday: 'long', month: 'long', day: 'numeric' })}
      </p>
      <ErrorBox error={error || dashError} />
      {loading && <Loading />}

      {left !== null && (
        <div className="card">
          <div className="row" style={{ gap: '1.75rem', marginBottom: '1rem' }}>
            <div>
              <div className="stat-num" style={{ fontSize: '2.6rem' }}>{fmtNumber(Math.abs(left))}</div>
              <WidgetLabel>{t(left < 0 ? 'diet.today.kcalOver' : 'diet.today.kcalLeft')}</WidgetLabel>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: '2.6rem' }}>{fmtNumber(proteinLeft)} g</div>
              <WidgetLabel>{t('diet.today.proteinLeft')}</WidgetLabel>
            </div>
          </div>
          <MacroBar label={t('diet.today.calories')} value={eaten.calories || 0} target={e.calorie_target} over={left < 0} />
          <MacroBar label={t('diet.today.protein')} value={eaten.protein_g || 0} target={e.protein_target_g} />
          <MacroBar label={t('diet.today.fatCap')} value={eaten.fat_g || 0} target={e.fat_target_g} over={eaten.fat_g > e.fat_target_g} />
          <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>
            {eaten.logged ? t('diet.today.carbs', { n: Math.round(eaten.carbs_g) }) : t('diet.today.empty')}
          </p>
        </div>
      )}

      {data && settings && follows && <PlanMeals data={data} settings={settings} />}
      {typed && <NutritionLog date={todayIso()} pickDay={!areas.includes('health')} />}
      {typed && !follows && (
        <p style={{ textAlign: 'center' }}>
          <Link className="on-scene" to="/diet/plan">{t('diet.today.makePlan')}</Link>
        </p>
      )}
    </div>
  )
}
