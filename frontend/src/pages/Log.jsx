/**
 * Log — manual entry/correction for a day's health data (Phase 2).
 * Pick a date, then save weight, steps, sleep, or nutrition. Saves are
 * date-keyed upserts with source='manual', so correcting a day is just
 * re-saving it (last write wins). The quick-log sheet (components/QuickLog)
 * is the fast lane for weight/steps/sleep; this page is the full form.
 */
import React, { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { ErrorBox } from '../components/ui/States'
import { parseDecimal } from '../lib/num'
import { useT } from '../i18n/I18nProvider'

// Local calendar date (toISOString alone would shift near midnight)
function localToday() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/**
 * Card wrapper with a Save button that reflects request state.
 * `onSave` must return a promise (the apiFetch call).
 */
function LogCard({ title, onSave, children }) {
  const { t } = useT()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState(null)

  async function handleSave() {
    setSaving(true)
    setError(null)
    try {
      await onSave()
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="card">
      <div className="row">
        <h3 style={{ flex: 1, margin: 0 }}>{title}</h3>
        <button onClick={handleSave} disabled={saving} style={{ minWidth: 92, padding: '0.45rem 1rem' }}>
          {saved ? t('log.saved') : saving ? t('common.saving') : t('common.save')}
        </button>
      </div>
      <ErrorBox error={error} />
      <div className="col" style={{ marginTop: '0.6rem' }}>{children}</div>
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div className="form-group" style={{ margin: 0 }}>
      <label>{label}</label>
      {children}
    </div>
  )
}

export default function Log() {
  const { t } = useT()
  const navigate = useNavigate()
  // The dashboard calendar links here with ?date=YYYY-MM-DD ("Edit ›")
  const [searchParams] = useSearchParams()
  const [date, setDate] = useState(searchParams.get('date') || localToday())

  const [weight, setWeight] = useState('')
  const [weightEstimated, setWeightEstimated] = useState(false)
  const [steps, setSteps] = useState('')
  const [asleepH, setAsleepH] = useState('')
  const [inBedH, setInBedH] = useState('')
  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')

  const required = (value, name) => {
    const n = parseDecimal(value)
    if (n === null) throw new Error(t('log.required', { what: t(`log.what.${name}`) }))
    return n
  }

  // Prefill the weight field with the day's real reading, or — for a day
  // never tracked — an interpolated estimate flagged as such. Refetches when
  // the date changes; typing a value clears the "estimate" flag.
  // (apiFetch serves this from the on-device DB in local-first mode.)
  useEffect(() => {
    let cancelled = false
    apiFetch(`/api/health/weight/estimate?date=${date}`)
      .then(r => {
        if (cancelled) return
        setWeight(r.weight_kg != null ? String(r.weight_kg) : '')
        setWeightEstimated(r.weight_kg != null && !!r.estimated)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [date])

  return (
    <div className="page">
      <div className="row">
        <button className="secondary" onClick={() => navigate(-1)}>{t('log.back')}</button>
        <span className="spacer" />
      </div>

      <h1 style={{ marginTop: '0.5rem' }}>{t('log.title', { em: <em>{t('log.titleEm')}</em> })}</h1>
      <p className="muted" style={{ marginBottom: '1.25rem' }}>
        {t('log.lede')}
      </p>

      <div className="card">
        <Field label={t('log.date')}>
          <input type="date" value={date} max={localToday()} onChange={e => setDate(e.target.value)} />
        </Field>
      </div>

      <LogCard
        title={t('log.weight')}
        onSave={() => apiFetch('/api/health/weight', {
          method: 'POST',
          body: JSON.stringify({
            date,
            weight_kg: required(weight, 'weight'),
            source: weightEstimated ? 'estimated' : 'manual',
          }),
        })}
      >
        <Field label={t('log.weightKg')}>
          <input type="text" inputMode="decimal" placeholder="84.0"
            value={weight}
            onChange={e => { setWeight(e.target.value); setWeightEstimated(false) }} />
          {weightEstimated && (
            <span className="muted" style={{ fontSize: '0.75rem', marginTop: 4 }}>
              {t('log.estimateNote')}
            </span>
          )}
        </Field>
      </LogCard>

      <LogCard
        title={t('log.steps')}
        onSave={() => apiFetch('/api/health/steps', {
          method: 'POST',
          body: JSON.stringify({ date, steps: Math.round(required(steps, 'steps')) }),
        })}
      >
        <Field label={t('log.steps')}>
          <input type="number" inputMode="numeric" placeholder="10000"
            value={steps} onChange={e => setSteps(e.target.value)} />
        </Field>
      </LogCard>

      <LogCard
        title={t('log.sleep')}
        onSave={() => {
          const asleep = required(asleepH, 'asleep')
          // In-bed defaults to asleep time when left blank
          const inBed = parseDecimal(inBedH) ?? asleep
          return apiFetch('/api/health/sleep', {
            method: 'POST',
            body: JSON.stringify({
              date,
              asleep_minutes: Math.round(asleep * 60),
              in_bed_minutes: Math.round(inBed * 60),
            }),
          })
        }}
      >
        <div className="form-row">
          <Field label={t('log.asleepH')}>
            <input type="text" inputMode="decimal" placeholder="7.5"
              value={asleepH} onChange={e => setAsleepH(e.target.value)} />
          </Field>
          <Field label={t('log.inBedH')}>
            <input type="text" inputMode="decimal" placeholder="8"
              value={inBedH} onChange={e => setInBedH(e.target.value)} />
          </Field>
        </div>
      </LogCard>

      <LogCard
        title={t('log.nutrition')}
        onSave={() => apiFetch('/api/nutrition', {
          method: 'POST',
          body: JSON.stringify({
            date,
            calories: required(calories, 'calories'),
            protein_g: required(protein, 'protein'),
            carbs_g: required(carbs, 'carbs'),
            fat_g: required(fat, 'fat'),
          }),
        })}
      >
        <div className="form-row">
          <Field label={t('log.caloriesKcal')}>
            <input type="number" inputMode="numeric" placeholder="2400"
              value={calories} onChange={e => setCalories(e.target.value)} />
          </Field>
          <Field label={t('log.proteinG')}>
            <input type="number" inputMode="numeric" placeholder="180"
              value={protein} onChange={e => setProtein(e.target.value)} />
          </Field>
        </div>
        <div className="form-row">
          <Field label={t('log.carbsG')}>
            <input type="number" inputMode="numeric" placeholder="250"
              value={carbs} onChange={e => setCarbs(e.target.value)} />
          </Field>
          <Field label={t('log.fatG')}>
            <input type="number" inputMode="numeric" placeholder="80"
              value={fat} onChange={e => setFat(e.target.value)} />
          </Field>
        </div>
      </LogCard>
    </div>
  )
}
