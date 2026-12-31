/**
 * Quick-log sheet — log today's weight, steps or sleep in one or two taps.
 *
 * Apple Health sync is paused (a web app can't read HealthKit, and the Shortcut
 * route wasn't seamless), so manual entry is the data path. This sheet is the
 * fast lane; pages/Log.jsx stays as the full form (nutrition, in-bed time).
 *
 * Usage (no hook needed):  openQuickLog('weight' | 'steps' | 'sleep')
 * <QuickLogHost /> is mounted once in App.jsx.
 *
 * Saves go to the existing date-keyed upserts (POST /api/health/weight|steps|
 * sleep, source='manual'; offline twins in src/local/api/health.js), then fire
 * HEALTH_DATA_CHANGED so the open page and the weigh-in nudge refresh.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAreas } from '../../areas/AreasContext'
import { apiFetch } from '../../lib/api'
import { parseDecimal } from '../../lib/num'
import Modal from '../ui/Modal'
import { t } from '../../i18n'

export const HEALTH_DATA_CHANGED = 'health-data-changed'
const METRICS = [
  { key: 'weight', label: 'quickLog.metrics.weight' },
  { key: 'steps', label: 'quickLog.metrics.steps' },
  { key: 'sleep', label: 'quickLog.metrics.sleep' },
]

let showSheet = null   // set by the mounted <QuickLogHost>

export function openQuickLog(metric = 'weight') {
  showSheet?.(metric)
}

function localIso(offsetDays = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

const round1 = n => Math.round(n * 10) / 10

function Stepper({ label, onStep, children }) {
  return (
    <div className="ql-stepper">
      <button type="button" className="ql-step" onClick={() => onStep(-1)} aria-label={t('quickLog.decrease', { what: label })}>−</button>
      {children}
      <button type="button" className="ql-step" onClick={() => onStep(1)} aria-label={t('quickLog.increase', { what: label })}>+</button>
    </div>
  )
}

/** The sheet's body — exported for tests. */
export function QuickLogForm({ initialMetric = 'weight', onDone }) {
  const { areas } = useAreas()
  const [metric, setMetric] = useState(initialMetric)
  const [date, setDate] = useState(localIso(0))
  const [weight, setWeight] = useState('')
  const [weightEstimated, setWeightEstimated] = useState(false)
  const [steps, setSteps] = useState('')
  const [sleepH, setSleepH] = useState('')
  const [sleepM, setSleepM] = useState('')
  const typed = useRef(new Set())   // fields changed by hand since the day was picked
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)

  // Prefill weight with the day's reading — or, for a day never tracked, the
  // interpolated estimate (flagged), exactly like pages/Log.jsx.
  useEffect(() => {
    let cancelled = false
    apiFetch(`/api/health/weight/estimate?date=${date}`)
      .then(r => {
        if (cancelled) return
        setWeight(r?.weight_kg != null ? String(r.weight_kg) : '')
        setWeightEstimated(r?.weight_kg != null && !!r.estimated)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [date])

  // Steps and sleep already saved for the day; empty when there are none (a
  // made-up 7 h 30 would be one tap away from becoming a real night).
  useEffect(() => {
    let cancelled = false
    typed.current = new Set()
    setSteps(''); setSleepH(''); setSleepM('')
    apiFetch(`/api/day/${date}`)
      .then(day => {
        if (cancelled || !day) return
        if (day.steps != null && !typed.current.has('steps')) setSteps(String(day.steps))
        if (day.sleep && !typed.current.has('sleep')) showSleep(day.sleep.asleep_minutes)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [date])

  function showSleep(minutes) {
    setSleepH(String(Math.floor(minutes / 60)))
    setSleepM(String(minutes % 60).padStart(2, '0'))
  }

  function typeSleep(setter, value) {
    typed.current.add('sleep')
    setter(value)
  }

  function stepWeight(dir) {
    const base = parseDecimal(weight) ?? 0
    setWeight(String(round1(Math.max(0, base + dir * 0.1))))
    setWeightEstimated(false)
  }

  function stepSleep(dir) {
    typed.current.add('sleep')
    // From empty, the first tap starts at a usual night instead of at 0:15
    if (sleepH === '' && sleepM === '') return showSleep(7 * 60 + 30)
    showSleep(Math.max(0, Math.min(24 * 60, (Number(sleepH) || 0) * 60 + (Number(sleepM) || 0) + dir * 15)))
  }

  function request() {
    if (metric === 'weight') {
      const kg = parseDecimal(weight)
      if (kg == null || kg <= 0) throw new Error(t('quickLog.errors.weight'))
      return ['/api/health/weight', {
        date, weight_kg: kg, source: weightEstimated ? 'estimated' : 'manual',
      }]
    }
    if (metric === 'steps') {
      const n = parseDecimal(steps)
      if (n == null || n < 0) throw new Error(t('quickLog.errors.steps'))
      return ['/api/health/steps', { date, steps: Math.round(n) }]
    }
    const minutes = (Number(sleepH) || 0) * 60 + (Number(sleepM) || 0)
    if (minutes <= 0) throw new Error(t('quickLog.errors.sleep'))
    // In-bed time defaults to asleep time (same rule as the full log page)
    return ['/api/health/sleep', { date, asleep_minutes: minutes, in_bed_minutes: minutes }]
  }

  async function save(e) {
    e?.preventDefault()
    setError(null)
    let path, body
    try { [path, body] = request() } catch (err) { setError(err.message); return }
    setBusy(true)
    try {
      await apiFetch(path, { method: 'POST', body: JSON.stringify(body) })
      window.dispatchEvent(new Event(HEALTH_DATA_CHANGED))
      setSaved(true)
      setTimeout(() => onDone?.(), 650)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const isToday = date === localIso(0)
  const isYesterday = date === localIso(-1)

  return (
    <form onSubmit={save} className="col" style={{ gap: '0.9rem' }}>
      <div className="ql-tabs" role="tablist" aria-label={t('quickLog.what')}>
        {METRICS.map(m => (
          <button key={m.key} type="button" role="tab" aria-selected={metric === m.key}
            className={`ql-tab${metric === m.key ? ' on' : ''}`}
            onClick={() => { setMetric(m.key); setError(null) }}>
            {t(m.label)}
          </button>
        ))}
      </div>

      <div className="row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
        <button type="button" className={`range-chip${isToday ? ' on' : ''}`} onClick={() => setDate(localIso(0))}>{t('common.today')}</button>
        <button type="button" className={`range-chip${isYesterday ? ' on' : ''}`} onClick={() => setDate(localIso(-1))}>{t('common.yesterday')}</button>
        <input type="date" aria-label={t('quickLog.day')} className="ql-date" value={date} max={localIso(0)}
          onChange={e => e.target.value && setDate(e.target.value)} />
      </div>

      {metric === 'weight' && (
        <div>
          <Stepper label={t('quickLog.weightStep')} onStep={stepWeight}>
            <div className="ql-big">
              <input aria-label={t('quickLog.weightAria')} className="ql-input" type="text" inputMode="decimal"
                placeholder="80.0" value={weight}
                onChange={e => { setWeight(e.target.value); setWeightEstimated(false) }} />
              <span className="ql-unit">kg</span>
            </div>
          </Stepper>
          {weightEstimated && (
            <p className="muted ql-hint">{t('quickLog.estimatedHint')}</p>
          )}
        </div>
      )}

      {metric === 'steps' && (
        <div className="ql-big">
          <input aria-label={t('quickLog.stepsAria')} className="ql-input" type="number" inputMode="numeric"
            placeholder="9000" value={steps} onChange={e => { typed.current.add('steps'); setSteps(e.target.value) }} autoFocus />
          <span className="ql-unit">{t('quickLog.stepsUnit')}</span>
        </div>
      )}

      {metric === 'sleep' && (
        <Stepper label={t('quickLog.sleepStep')} onStep={stepSleep}>
          <div className="ql-big">
            <input aria-label={t('quickLog.hoursAria')} className="ql-input ql-input-sm" type="number" inputMode="numeric"
              min="0" max="24" placeholder="7" value={sleepH} onChange={e => typeSleep(setSleepH, e.target.value)} />
            <span className="ql-unit">h</span>
            <input aria-label={t('quickLog.minutesAria')} className="ql-input ql-input-sm" type="number" inputMode="numeric"
              min="0" max="59" placeholder="30" value={sleepM} onChange={e => typeSleep(setSleepM, e.target.value)} />
            <span className="ql-unit">m</span>
          </div>
        </Stepper>
      )}

      {error && <p className="set-error" role="alert" style={{ padding: 0 }}>{error}</p>}

      <button type="submit" disabled={busy || saved} style={{ width: '100%' }}>
        {saved ? t('common.saved') : busy ? t('common.saving') : t(`quickLog.save.${metric}`)}
      </button>
      {areas.includes('health') && (
        <Link to={`/calendar?date=${date}`} className="muted ql-more" onClick={() => onDone?.()}>
          {t('quickLog.more')}
        </Link>
      )}
    </form>
  )
}

export function QuickLogHost() {
  const [metric, setMetric] = useState(null)
  useEffect(() => {
    showSheet = m => setMetric(m)
    return () => { showSheet = null }
  }, [])
  if (!metric) return null
  return (
    <Modal title={t('quickLog.title')} onClose={() => setMetric(null)}>
      <QuickLogForm key={metric} initialMetric={metric} onDone={() => setMetric(null)} />
    </Modal>
  )
}
