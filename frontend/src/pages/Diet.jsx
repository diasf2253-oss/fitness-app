/**
 * Diet — adaptive calorie target (anchored weekly-trend step model), macro
 * targets, activity log, and the micronutrient RDA analysis. One GET /api/diet
 * drives everything; goal changes go through PUT /api/settings, activities
 * through /api/activities.
 */
import React, { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { Loading, ErrorBox, EmptyNote } from '../components/ui/States'
import PageHero from '../components/ui/PageHero'
import WidgetLabel from '../components/ui/WidgetLabel'
import NutrientBreakdown from '../components/health/NutrientBreakdown'
import MealPlanner from '../components/diet/MealPlanner'
import { CUT_WARNING } from '../components/onboarding/introLogic'
import { MAX_GOAL, MIN_GOAL, SAFE_MIN_GOAL, isVeteran } from '../local/settingsRules'
import {
  MAX_PROTEIN, MIN_PROTEIN, PCT_STEP, PROTEIN_STEP, goalKgPerWeek, proteinGrams,
} from '../local/goalTargets'
import { fmtPct, goalBoth, goalLevel, proteinReadout } from '../lib/goalFormat'
import { useT } from '../i18n/I18nProvider'
import { fmtDate, fmtNumber, t, term } from '../i18n'

function todayIso() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const fmtShort = iso => fmtDate(iso, { month: 'short', day: 'numeric' })
// Goal is a signed % of bodyweight a week: − cut · 0 maintain · + bulk. The kg
// it means today comes from the trend weight (null ⇒ no weigh-in yet).
const goalText = (pct, kg) => t('diet.goal.line', { level: goalLevel(pct), both: goalBoth(pct, kg) })
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const activityName = type => { const n = term('activities', type); return n === type ? cap(type) : n }

/** The server's English note about the adaptive engine, in the current language.
 * Its numbers are read back out of the English text; anything unrecognised shows as is. */
function noteText(note, e) {
  const min = note.match(/at least (\d+)|(\d+) are needed/)
  const minN = min ? Number(min[1] || min[2]) : null
  if (minN != null && note.startsWith('Gathering')) return t('diet.note.gathering', { min: minN, target: fmtNumber(e.calorie_target) })
  if (minN != null && note.startsWith('Holding')) return t('diet.note.holding', { count: e.entries_last_week ?? 0, min: minN })
  return note
}

const ACTIVITY_TYPES = ['football', 'judo', 'padel']

function Metric({ label, value }) {
  return (
    <div style={{ flex: 1, minWidth: 70 }}>
      <div className="stat-num" style={{ fontSize: '1.5rem' }}>{value}</div>
      <WidgetLabel>{label}</WidgetLabel>
    </div>
  )
}

export default function Diet() {
  const { t, fmtNumber } = useT()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [goalOpen, setGoalOpen] = useState(false)
  const [goal, setGoal] = useState(-0.5)        // % of bodyweight a week
  const [protein, setProtein] = useState(2.0)    // g per kg of trend weight
  const [fat, setFat] = useState(100)
  const [savingGoal, setSavingGoal] = useState(false)
  // 3+ years of training unlocks a cut faster than −0.75 %/week (server-enforced)
  const [veteran, setVeteran] = useState(false)
  const [settings, setSettings] = useState(null)
  const [fastCutAck, setFastCutAck] = useState(false)

  const [actType, setActType] = useState('football')
  const [actDate, setActDate] = useState(todayIso())
  const [actDur, setActDur] = useState(60)
  const [addingAct, setAddingAct] = useState(false)

  function load() {
    setLoading(true)
    apiFetch('/api/diet')
      .then(d => {
        setData(d)
        setGoal(d.energy.goal_pct_per_week)
        setProtein(d.energy.protein_g_per_kg)
        setFat(d.energy.fat_target_g)
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
    apiFetch('/api/settings')
      .then(s => { setVeteran(isVeteran(s.training_experience)); setSettings(s) })
      .catch(() => {})
  }
  useEffect(load, [])

  const minGoal = veteran ? MIN_GOAL : SAFE_MIN_GOAL
  const fastCut = goal < SAFE_MIN_GOAL

  async function saveGoal() {
    setSavingGoal(true)
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          goal_pct_per_week: Number(goal),
          protein_g_per_kg: Number(protein),
          fat_max_g: Number(fat),
        }),
      })
      setGoalOpen(false)
      load()
    } catch (err) { setError(err.message) } finally { setSavingGoal(false) }
  }

  async function addActivity(ev) {
    ev.preventDefault()
    setAddingAct(true)
    try {
      await apiFetch('/api/activities', {
        method: 'POST',
        body: JSON.stringify({ date: actDate, type: actType, duration_min: Number(actDur) }),
      })
      setActDur(60)
      load()
    } catch (err) { setError(err.message) } finally { setAddingAct(false) }
  }

  async function delActivity(id) {
    try { await apiFetch(`/api/activities/${id}`, { method: 'DELETE' }); load() }
    catch (err) { setError(err.message) }
  }

  const e = data?.energy
  const change = e?.weekly_change_kg
  // What the slider positions mean today, at the current trend weight
  const trend = e?.weight_trend_kg ?? null
  const goalKgNow = trend ? goalKgPerWeek(goal, trend) : null
  const proteinNow = trend ? proteinGrams(protein, trend, null) : null

  return (
    <div className="page">
      <PageHero
        meta={t('diet.meta')}
        live={e?.adaptive_ready}
        aside={e ? `${t('diet.floor', { n: fmtNumber(e.floor) })}${e.ceiling ? t('diet.ceiling', { n: fmtNumber(e.ceiling) }) : ''}` : null}
        title={<>{t('diet.title', { em: <em>{t('diet.titleEm')}</em> })}</>}
        lede={t('diet.lede')}
      />

      <ErrorBox error={error} />
      {loading && <Loading />}

      {data && (
        <>
          {/* ---- Energy ---- */}
          <div className="card">
            <div className="row" style={{ alignItems: 'baseline', gap: '0.5rem' }}>
              <div className="stat-num" style={{ fontSize: '2.6rem' }}>{fmtNumber(e.calorie_target)}</div>
              <span className="muted">{t('diet.dailyTarget')}</span>
            </div>
            <div className="inst" style={{ marginTop: 2 }}>{goalText(e.goal_pct_per_week, trend ? e.goal_kg_per_week : null)}</div>

            <hr className="rule" style={{ margin: '1rem 0' }} />

            <div className="row" style={{ gap: '0.75rem' }}>
              <Metric
                label={t('diet.weeklyChange')}
                value={change != null ? `${change > 0 ? '+' : ''}${fmtNumber(change)} kg` : '—'}
              />
              <Metric label={t('diet.trendWeight')} value={e.weight_trend_kg != null ? `${fmtNumber(e.weight_trend_kg)} kg` : '—'} />
              <Metric label={t('diet.intake7')} value={e.avg_intake_7d ? fmtNumber(e.avg_intake_7d) : '—'} />
            </div>

            <hr className="rule" style={{ margin: '1rem 0' }} />

            <div className="row" style={{ justifyContent: 'space-between', gap: '0.5rem' }}>
              <div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  {e.adaptive_ready
                    ? t('diet.adaptsMondays', { date: e.next_adapt ? fmtShort(e.next_adapt) : '—' })
                    : t('diet.gathering')}
                </div>
                {e.adaptive_ready && e.entries_last_week != null && (
                  <div className="muted" style={{ fontSize: '0.74rem', marginTop: 2 }}>
                    {t('diet.weighIns', { count: e.entries_last_week })}
                  </div>
                )}
              </div>
              <button className="secondary" onClick={() => setGoalOpen(o => !o)}>{t('diet.changeGoal')}</button>
            </div>

            {e.note && <p className="muted" style={{ fontSize: '0.8rem', marginTop: '0.75rem' }}>{noteText(e.note, e)}</p>}

            {goalOpen && (
              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--color-border)' }}>
                <WidgetLabel>{t('diet.weeklyGoal')}</WidgetLabel>
                <div style={{ margin: '0.5rem 0 0.25rem' }}>
                  <input
                    type="range" min={minGoal} max={MAX_GOAL} step={PCT_STEP}
                    value={goal}
                    onChange={ev => { setGoal(Number(ev.target.value)); setFastCutAck(false) }}
                    aria-label={t('diet.sliderAria')}
                    style={{ width: '100%', margin: 0 }}
                  />
                  <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                    {[[t('diet.presets.cut', { n: `${fmtPct(minGoal)}%` }), minGoal], [t('diet.presets.maintain'), 0], [t('diet.presets.bulk', { n: `${fmtPct(MAX_GOAL)}%` }), MAX_GOAL]].map(([label, v]) => (
                      <button
                        key={label}
                        className="secondary"
                        onClick={() => { setGoal(v); setFastCutAck(false) }}
                        style={{
                          background: 'transparent', border: 'none', boxShadow: 'none',
                          minHeight: 0, padding: '0.15rem 0', fontSize: '0.72rem',
                          color: 'var(--color-muted)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="tnum" style={{ textAlign: 'center', margin: '0.35rem 0 1rem', fontSize: '0.95rem' }}>
                  {t('diet.goalReadout', { level: goalLevel(goal), both: goalBoth(goal, goalKgNow) })}
                </div>
                {fastCut && (
                  <div className="intro-warning" role="note" style={{ margin: '0 0 1rem' }}>
                    <p>{t(CUT_WARNING)}</p>
                    <label className="intro-ack">
                      <input type="checkbox" checked={fastCutAck} onChange={ev => setFastCutAck(ev.target.checked)} />
                      {t('common.iUnderstand')}
                    </label>
                  </div>
                )}
                <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                  <label htmlFor="diet-protein">{t('diet.proteinG')}</label>
                  <input
                    id="diet-protein" type="range" min={MIN_PROTEIN} max={MAX_PROTEIN} step={PROTEIN_STEP}
                    value={protein} onChange={ev => setProtein(Number(ev.target.value))}
                    aria-label={t('diet.proteinAria')} style={{ width: '100%', margin: 0 }}
                  />
                  <div className="tnum" style={{ textAlign: 'center', marginTop: 4, fontSize: '0.95rem' }}>
                    {proteinReadout(protein, proteinNow)}
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>{t('diet.fatG')}</label>
                    <input type="number" inputMode="numeric" min={data.fat_min_g} value={fat} onChange={ev => setFat(ev.target.value)} />
                    <span className="muted" style={{ fontSize: '0.72rem' }}>{t('diet.fatMin', { n: fmtNumber(data.fat_min_g) })}</span>
                  </div>
                </div>
                <p className="muted" style={{ fontSize: '0.74rem', margin: '0 0 0.75rem' }}>
                  {t('diet.moves', { floor: fmtNumber(e.floor) })}
                </p>
                <div className="row" style={{ justifyContent: 'flex-end', gap: '0.5rem' }}>
                  <button className="secondary" onClick={() => setGoalOpen(false)}>{t('common.cancel')}</button>
                  <button onClick={saveGoal} disabled={savingGoal || (fastCut && !fastCutAck) || Number(fat) < data.fat_min_g}>{savingGoal ? t('common.saving') : t('diet.saveGoal')}</button>
                </div>
              </div>
            )}
          </div>

          {/* ---- Meal planner: "follow a diet?", or the plan itself ---- */}
          {settings && <MealPlanner data={data} settings={settings} onSettings={setSettings} />}

          {/* ---- Macro targets (the whole story when not following a plan) ---- */}
          {!(settings?.diet_plan && settings.diet_plan.mode !== 'none') && <div className="card">
            <div className="row" style={{ marginBottom: '0.75rem' }}>
              <h3 style={{ margin: 0, flex: 1 }}>{t('diet.macros.title')}</h3>
              <WidgetLabel>{t('diet.macros.perDay')}</WidgetLabel>
            </div>
            <div className="row" style={{ gap: '0.75rem' }}>
              <Metric label={t('diet.macros.protein')} value={`${e.protein_target_g} g`} />
              <Metric label={t('diet.macros.fat')} value={`${e.fat_target_g} g`} />
              <Metric label={t('diet.macros.carbs')} value={e.carb_target_g != null ? `${e.carb_target_g} g` : '—'} />
            </div>
            <p className="muted" style={{ fontSize: '0.76rem', marginTop: '0.75rem' }}>
              {t('diet.macros.note')}
            </p>
          </div>}

          {/* ---- Activity ---- */}
          <div className="card">
            <div className="row" style={{ marginBottom: '0.6rem' }}>
              <h3 style={{ margin: 0, flex: 1 }}>{t('diet.activity.title')}</h3>
              <WidgetLabel>{t('diet.activity.days')}</WidgetLabel>
            </div>
            <form onSubmit={addActivity} className="row" style={{ gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
              <select value={actType} onChange={ev => setActType(ev.target.value)} style={{ width: 'auto', flex: '1 1 110px' }}>
                {ACTIVITY_TYPES.map(a => <option key={a} value={a}>{activityName(a)}</option>)}
              </select>
              <input type="date" value={actDate} onChange={ev => setActDate(ev.target.value)} style={{ width: 'auto', flex: '1 1 130px' }} />
              <input type="number" inputMode="numeric" min="1" value={actDur} onChange={ev => setActDur(ev.target.value)} aria-label={t('diet.activity.duration')} style={{ width: 'auto', flex: '1 1 70px' }} />
              <button type="submit" disabled={addingAct} style={{ flex: '0 0 auto' }}>{addingAct ? '…' : t('diet.activity.add')}</button>
            </form>
            {data.activities.length === 0 ? (
              <EmptyNote>{t('diet.activity.empty')}</EmptyNote>
            ) : (
              data.activities.map(a => (
                <div key={a.id} className="row" style={{ padding: '0.4rem 0', borderBottom: '1px solid var(--color-border)' }}>
                  <div style={{ flex: 1 }}>
                    <span style={{ fontSize: '0.9rem' }}>{activityName(a.type)}</span>
                    <span className="muted" style={{ fontSize: '0.76rem', marginLeft: 8 }}>{t('diet.activity.line', { date: fmtShort(a.date), n: a.duration_min })}</span>
                  </div>
                  <span className="tnum muted" style={{ fontSize: '0.82rem', marginRight: 10 }}>~{fmtNumber(a.calories_est)} kcal</span>
                  <button className="secondary" onClick={() => delActivity(a.id)} aria-label={t('diet.activity.delete')}
                    style={{ minWidth: 32, minHeight: 32, padding: 0, borderRadius: '50%', fontSize: '1rem' }}>×</button>
                </div>
              ))
            )}
            <p className="muted" style={{ fontSize: '0.74rem', marginTop: '0.75rem' }}>
              {t('diet.activity.note')}
            </p>
          </div>

          {/* ---- Micronutrients ---- */}
          <NutrientBreakdown nutrients={data.nutrients} days={data.nutrient_days} />
        </>
      )}
    </div>
  )
}
