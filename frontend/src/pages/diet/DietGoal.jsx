/**
 * Diet · Goal — the weekly goal and what it asks for: the adaptive calorie
 * target (anchored weekly-trend step model), protein and fat, and the
 * weigh-ins that drive it. Changes go through PUT /api/settings.
 */
import React, { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { ErrorBox } from '../../components/ui/States'
import Skeleton from '../../components/loading/Skeleton'
import PageHero from '../../components/ui/PageHero'
import WidgetLabel from '../../components/ui/WidgetLabel'
import WeightCard from '../../components/health/WeightCard'
import { openQuickLog } from '../../components/training/QuickLog'
import { useDashboard } from '../../lib/useDashboard'
import { useDiet } from './useDiet'
import { CUT_WARNING } from '../../components/onboarding/introLogic'
import { MAX_GOAL, MIN_GOAL, SAFE_MIN_GOAL, isVeteran } from '../../local/settingsRules'
import {
  MAX_PROTEIN, MIN_PROTEIN, PCT_STEP, PROTEIN_STEP, goalKgPerWeek, proteinGrams,
} from '../../local/goalTargets'
import { fmtPct, goalBoth, goalLevel, proteinReadout } from '../../lib/goalFormat'
import { useT } from '../../i18n/I18nProvider'
import { fmtDate, fmtNumber, t } from '../../i18n'

const fmtShort = iso => fmtDate(iso, { month: 'short', day: 'numeric' })
// Goal is a signed % of bodyweight a week: − cut · 0 maintain · + bulk. The kg
// it means today comes from the trend weight (null ⇒ no weigh-in yet).
const goalText = (pct, kg) => t('diet.goal.line', { level: goalLevel(pct), both: goalBoth(pct, kg) })

/** The server's English note about the adaptive engine, in the current language.
 * Its numbers are read back out of the English text; anything unrecognised shows as is. */
function noteText(note, e) {
  const min = note.match(/at least (\d+)|(\d+) are needed/)
  const minN = min ? Number(min[1] || min[2]) : null
  if (minN != null && note.startsWith('Gathering')) return t('diet.note.gathering', { min: minN, target: fmtNumber(e.calorie_target) })
  if (minN != null && note.startsWith('Holding')) return t('diet.note.holding', { count: e.entries_last_week ?? 0, min: minN })
  return note
}

function Metric({ label, value }) {
  return (
    <div style={{ flex: 1, minWidth: 70 }}>
      <div className="stat-num" style={{ fontSize: '1.3rem', whiteSpace: 'nowrap' }}>{value}</div>
      <WidgetLabel>{label}</WidgetLabel>
    </div>
  )
}

export default function DietGoal() {
  const { t, fmtNumber } = useT()
  const { data, settings, loading, error, setError, load } = useDiet()
  const { data: dash } = useDashboard()
  const veteran = isVeteran(settings?.training_experience)   // unlocks a cut faster than −0.75 %/week (server-enforced)

  const [goalOpen, setGoalOpen] = useState(false)
  const [goal, setGoal] = useState(-0.5)        // % of bodyweight a week
  const [protein, setProtein] = useState(2.0)    // g per kg of trend weight
  const [fat, setFat] = useState(100)
  const [savingGoal, setSavingGoal] = useState(false)
  const [fastCutAck, setFastCutAck] = useState(false)

  // The form starts from what's saved. While it's open it belongs to the person
  // editing: a weigh-in reloads `data`, and must not undo their choices.
  useEffect(() => {
    if (!data || goalOpen) return
    setGoal(data.energy.goal_pct_per_week)
    setProtein(data.energy.protein_g_per_kg)
    setFat(data.energy.fat_target_g)
  }, [data, goalOpen])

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
      await load()         // first, so closing the form re-reads the new values
      setGoalOpen(false)
    } catch (err) { setError(err.message) } finally { setSavingGoal(false) }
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
        aside={e ? `${t('diet.floor', { n: fmtNumber(e.floor) })}${e.ceiling ? t('diet.ceiling', { n: fmtNumber(e.ceiling) }) : ''}` : null}
        title={t('areas.tabs.goal')}
        lede={t('diet.goalLede')}
      />

      <ErrorBox error={error} />
      {loading && <Skeleton kind="cards" />}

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

          {/* ---- Macro targets ---- */}
          <div className="card">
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
          </div>

          {/* ---- The weigh-ins that drive the target ---- */}
          {dash && <WeightCard weight={dash.weight} onLog={() => openQuickLog('weight')} />}
        </>
      )}
    </div>
  )
}
