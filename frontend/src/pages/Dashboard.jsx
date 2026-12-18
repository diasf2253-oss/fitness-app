/**
 * Dashboard — home screen (Phase 2, v1).
 * One call to GET /api/dashboard renders every widget: nutrition vs
 * targets, weight trend with 7-day moving average, steps, sleep, and
 * training (week volume + recent PRs).
 * Every widget renders a quiet empty state until data exists. Health data is
 * logged by hand for now (quick-log sheet, or the full Log page) — Apple
 * Health sync is paused until a native app exists.
 */
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { Loading, ErrorBox, EmptyNote, NoHealthDataNote } from '../components/ui/States'
import MonthCalendar from '../components/ui/MonthCalendar'
import WidgetLabel from '../components/ui/WidgetLabel'
import WeightCard from '../components/health/WeightCard'
import GoalBarCard from '../components/health/GoalBarCard'
import { HEALTH_DATA_CHANGED, openQuickLog } from '../components/training/QuickLog'
import CheckIn from '../components/health/CheckIn'
import { useT } from '../i18n/I18nProvider'
import { t as tNow, term } from '../i18n'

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

// Daily goals the Steps / Sleep bars fill toward.
const STEP_GOAL = 9000
const SLEEP_GOAL_H = 8
/** 7.4 → "7h 24m" */
const fmtHours = h => { const m = Math.round(h * 60); return tNow('dashboard.hours', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') }) }

// Local calendar date (toISOString alone would shift near midnight)
function localTodayIso() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/**
 * DayDetail — everything recorded on the calendar-selected day.
 * Lives in the dashboard rail under the month calendar.
 */
function DayDetail({ date }) {
  const { t, fmtNumber, fmtDate } = useT()
  const [detail, setDetail] = useState(null)

  function load() {
    apiFetch(`/api/day/${date}`).then(setDetail).catch(() => setDetail(null))
  }

  useEffect(() => {
    setDetail(null)
    load()
  }, [date])

  const title = fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })

  const hasAnything = detail && (
    detail.sessions.length > 0 || detail.weight_kg != null ||
    detail.steps != null || detail.sleep || detail.nutrition ||
    (detail.trackers || []).length > 0
  )

  const Row = ({ label, children }) => (
    <div className="row" style={{ justifyContent: 'space-between', padding: '0.22rem 0' }}>
      <span className="muted" style={{ fontSize: '0.8rem' }}>{label}</span>
      <span className="tnum" style={{ fontSize: '0.82rem' }}>{children}</span>
    </div>
  )

  return (
    <div className="card">
      <div className="row" style={{ marginBottom: '0.4rem' }}>
        <h3 style={{ margin: 0, flex: 1 }}>{title}</h3>
        <Link to={`/log?date=${date}`} style={{ fontSize: '0.75rem' }}>{t('day.edit')}</Link>
      </div>

      {!detail && <p className="muted" style={{ fontSize: '0.8rem' }}>{t('common.loading')}</p>}

      {/* Plan section killed per workbook H8 (grade D) */}

      {detail && detail.sessions.map(s => (
        <div key={s.id} style={{ padding: '0.35rem 0', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '0.88rem', fontWeight: 500 }}>{s.name}</div>
          <div className="muted" style={{ fontSize: '0.75rem' }}>
            {t('day.sessionLine', { volume: fmtNumber(Math.round(s.total_volume_kg)), count: s.completed_sets })}
            {s.duration_minutes != null && t('day.minutes', { n: s.duration_minutes })}
          </div>
        </div>
      ))}

      {detail && (
        <div style={{ marginTop: '0.35rem' }}>
          {detail.weight_kg != null && (
            <Row label={t('day.weight')}>
              {fmtNumber(detail.weight_kg)} kg
              {detail.weight_estimated && (
                <span className="muted" style={{ marginLeft: 5, fontSize: '0.7rem' }}>{t('day.est')}</span>
              )}
            </Row>
          )}
          {detail.steps != null && <Row label={t('day.steps')}>{fmtNumber(detail.steps)}</Row>}
          {detail.sleep && <Row label={t('day.sleep')}>{fmtNumber(Math.round(detail.sleep.asleep_minutes / 6) / 10)} h</Row>}
          {detail.nutrition && (
            <Row label={t('day.intake')}>
              {t('day.macros', {
                kcal: fmtNumber(Math.round(detail.nutrition.calories)), p: Math.round(detail.nutrition.protein_g),
                c: Math.round(detail.nutrition.carbs_g), f: Math.round(detail.nutrition.fat_g),
              })}
            </Row>
          )}
          {(detail.trackers || []).map(tr => (
            tr.kind === 'text' ? (
              <div key={tr.name} style={{ padding: '0.3rem 0' }}>
                <span className="muted" style={{ fontSize: '0.8rem' }}>{tr.name}</span>
                <div className="serif-italic" style={{ fontSize: '0.85rem', marginTop: 2 }}>
                  {tr.value_text}
                </div>
              </div>
            ) : (
              <Row key={tr.name} label={tr.name}>
                {tr.kind === 'habit'
                  ? (tr.value_num >= 1 ? t('day.done') : '—')
                  : tr.kind === 'scale'
                    ? `${tr.value_num}/5`
                    : `${fmtNumber(tr.value_num)}${tr.unit ? ` ${tr.unit}` : ''}`}
              </Row>
            )
          ))}
        </div>
      )}

      {detail && !hasAnything && (
        <p className="muted" style={{ fontSize: '0.8rem', padding: '0.4rem 0' }}>
          {t('day.nothing')}
        </p>
      )}
    </div>
  )
}

// Micronutrient display: canonical keys are unit-suffixed (sodium_mg).
// Order roughly: fibre/sugars → fats → minerals → vitamins → misc.
const MICRO_ORDER = [
  'fiber', 'sugar', 'sat_fat', 'mono_fat', 'poly_fat', 'cholesterol',
  'sodium', 'potassium', 'calcium', 'magnesium', 'iron', 'zinc',
  'vitamin_a', 'vitamin_c', 'vitamin_d', 'vitamin_e', 'vitamin_k',
  'vitamin_b6', 'vitamin_b12', 'thiamin', 'riboflavin', 'niacin',
  'folate', 'caffeine', 'water',
]
// Names: micros.<name> in the message files (unknown names fall back to the raw key).
const MICRO_UNITS = { g: 'g', mg: 'mg', ug: 'µg', ml: 'ml' }

function microEntries(micros) {
  return Object.entries(micros)
    .map(([key, value]) => {
      const idx = key.lastIndexOf('_')
      const name = key.slice(0, idx)
      return {
        key,
        label: term('micros', name) === name ? name.replace(/_/g, ' ') : term('micros', name),
        unit: MICRO_UNITS[key.slice(idx + 1)] || '',
        value,
        order: MICRO_ORDER.indexOf(name),
      }
    })
    .sort((a, b) => (a.order === -1 ? 99 : a.order) - (b.order === -1 ? 99 : b.order))
}

function MicroList({ micros }) {
  const { t, fmtNumber } = useT()
  const [open, setOpen] = useState(false)
  const entries = microEntries(micros)
  if (entries.length === 0) return null
  return (
    <div style={{ marginTop: '0.4rem' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          background: 'transparent', boxShadow: 'none', color: 'var(--color-muted)',
          padding: '0.3rem 0', minHeight: 0, fontSize: '0.72rem',
          letterSpacing: '0.1em', textTransform: 'uppercase',
        }}
      >
        {t('dashboard.micros', { n: entries.length })} {open ? '▴' : '▾'}
      </button>
      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.3rem 1.25rem', marginTop: '0.4rem' }}>
          {entries.map(e => (
            <div key={e.key} className="row" style={{ justifyContent: 'space-between', gap: '0.4rem' }}>
              <span className="muted" style={{ fontSize: '0.78rem' }}>{e.label}</span>
              <span className="tnum" style={{ fontSize: '0.78rem' }}>
                {fmtNumber(e.value)} {e.unit}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function Dashboard() {
  const { t, fmtNumber, fmtDate } = useT()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedDay, setSelectedDay] = useState(localTodayIso())

  useEffect(() => {
    // In local-first mode apiFetch serves this from the on-device DB,
    // so the dashboard works with no server reachable.
    const load = () => apiFetch('/api/dashboard')
      .then(setData)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
    load()
    // Re-fetch after a quick-log save so the cards update in place
    window.addEventListener(HEALTH_DATA_CHANGED, load)
    return () => window.removeEventListener(HEALTH_DATA_CHANGED, load)
  }, [])

  const now = new Date()
  const dateLabel = fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })
  const hour = now.getHours()
  const greeting = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
  const greetingWord = t(`dashboard.greeting.${greeting}Word`)

  const nut = data?.nutrition_today
  const targets = data?.targets

  return (
    <div className="page wide">
      {/* Editorial hero — quiet, dated, personal */}
      <span className="badge dot">{dateLabel}</span>
      <h1 style={{ fontSize: '2.4rem', marginTop: '0.9rem' }}>
        {t(`dashboard.greeting.${greeting}`, { word: <em>{greetingWord}</em> })}
      </h1>
      <p className="muted" style={{ marginBottom: '1.5rem' }}>
        {t('dashboard.lede', { link: <Link to="/insights">{t('dashboard.insightsLink')}</Link> })}
      </p>

      <ErrorBox error={error} />
      {loading && <Loading />}

      {data && (
        <div className="dash-grid">
          <div className="dash-widgets">
          {/* ---- Daily check-in (trackers) ---- */}
          <CheckIn />

          {/* ---- Nutrition today ---- */}
          <div className="card">
            <div className="row" style={{ marginBottom: '0.75rem' }}>
              <h3 style={{ margin: 0, flex: 1 }}>{t('dashboard.intake.title')}</h3>
              {nut.logged && (
                <span className="tnum muted" style={{ fontSize: '0.8rem' }}>
                  {t('dashboard.intake.carbs', { n: Math.round(nut.carbs_g) })}
                </span>
              )}
            </div>
            {nut.logged ? (
              <>
                <MacroBar label={t('dashboard.intake.calories')} value={nut.calories} target={targets.calorie_target} over={nut.calories > targets.calorie_target} />
                <MacroBar label={t('dashboard.intake.protein')} value={nut.protein_g} target={targets.protein_target_g} />
                <MacroBar label={t('dashboard.intake.fatCap')} value={nut.fat_g} target={targets.fat_max_g} over={nut.fat_g > targets.fat_max_g} />
                <MicroList micros={nut.micros || {}} />
              </>
            ) : (
              <EmptyNote>{t('dashboard.intake.empty', { link: <Link to="/log">{t('states.logManually')}</Link> })}</EmptyNote>
            )}
          </div>

          {/* ---- Training ---- */}
          <div className="card">
            <div className="row" style={{ marginBottom: '0.6rem' }}>
              <h3 style={{ margin: 0, flex: 1 }}>{t('dashboard.training.title')}</h3>
              <WidgetLabel>{t('dashboard.training.last7')}</WidgetLabel>
            </div>
            <div className="row" style={{ justifyContent: 'space-around', textAlign: 'center', marginBottom: '0.5rem' }}>
              <div>
                <div className="stat-num" style={{ fontSize: '1.8rem' }}>{fmtNumber(Math.round(data.training.week_volume_kg))}</div>
                <WidgetLabel>{t('dashboard.training.volume')}</WidgetLabel>
              </div>
              <div>
                <div className="stat-num" style={{ fontSize: '1.8rem' }}>{data.training.sessions_this_week}</div>
                <WidgetLabel>{t('dashboard.training.sessions')}</WidgetLabel>
              </div>
              {data.streak && (
                <div>
                  <div className="stat-num" style={{ fontSize: '1.8rem', color: data.streak.at_risk ? 'var(--color-warning)' : undefined }}>
                    {data.streak.current}
                  </div>
                  <WidgetLabel>{t(data.streak.at_risk ? 'dashboard.training.atRisk' : 'dashboard.training.streak')}</WidgetLabel>
                </div>
              )}
            </div>
            {data.training.recent_prs.length > 0 ? (
              <>
                <hr />
                {data.training.recent_prs.map((pr, i) => (
                  <div key={i} className="row" style={{ padding: '0.3rem 0' }}>
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: '0.9rem' }}>{pr.exercise_name}</span>
                      <span className="muted" style={{ fontSize: '0.75rem', marginLeft: 6 }}>{term('prs', pr.kind)}</span>
                    </div>
                    <span className="text-success tnum" style={{ fontWeight: 600, fontSize: '0.9rem' }}>{pr.value}</span>
                  </div>
                ))}
              </>
            ) : (
              data.training.sessions_this_week === 0 && (
                <EmptyNote>{t('dashboard.training.empty', { link: <Link to="/workout">{t('dashboard.training.startOne')}</Link> })}</EmptyNote>
              )
            )}
          </div>

          {/* ---- Weight trend ---- */}
          <WeightCard weight={data.weight} onLog={() => openQuickLog('weight')} />

          {/* ---- Steps: fill a 9k bar each day ---- */}
          <GoalBarCard
            label={t('dashboard.steps')}
            points={data.steps.map(p => ({ date: p.date, value: p.steps }))}
            goal={STEP_GOAL}
            goalLabel="9k"
            unit={t('dashboard.stepsUnit')}
            logLabel={t('goalBar.logSteps')}
            formatValue={v => fmtNumber(Math.round(v))}
            storageKey="steps_range_days"
            empty={<NoHealthDataNote text={t('states.noSteps')} log="steps" />}
            onLog={() => openQuickLog('steps')}
          />

          {/* ---- Sleep: fill an 8h bar each night ---- */}
          <GoalBarCard
            label={t('dashboard.sleep')}
            points={data.sleep.map(p => ({ date: p.date, value: p.asleep_hours }))}
            goal={SLEEP_GOAL_H}
            goalLabel="8h"
            unit={t('dashboard.asleep')}
            logLabel={t('goalBar.logSleep')}
            formatValue={fmtHours}
            storageKey="sleep_range_days"
            empty={<NoHealthDataNote text={t('states.noSleep')} log="sleep" />}
            onLog={() => openQuickLog('sleep')}
          />

          </div>

          {/* ---- Right rail: calendar + selected-day detail ---- */}
          <aside className="rail">
            <MonthCalendar selected={selectedDay} onSelect={setSelectedDay} />
            <DayDetail date={selectedDay} />
          </aside>
        </div>
      )}
    </div>
  )
}
