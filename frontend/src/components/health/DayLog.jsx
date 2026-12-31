/**
 * Add or correct one day's weight, steps, sleep and nutrition. Each card saves
 * on its own as a manual entry, so saving a day again simply replaces it. The
 * quick-log sheet is the fast lane; this is the full form.
 */
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../../lib/api'
import { ErrorBox } from '../ui/States'
import { parseDecimal } from '../../lib/num'
import { useT } from '../../i18n/I18nProvider'
import { useAreas } from '../../areas/AreasContext'
import { HEALTH_DATA_CHANGED } from '../training/QuickLog'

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
      window.dispatchEvent(new Event(HEALTH_DATA_CHANGED))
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

/** The typed number, or an error naming what's missing. */
function useRequired() {
  const { t } = useT()
  return (value, name) => {
    const n = parseDecimal(value)
    if (n === null) throw new Error(t('log.required', { what: t(`log.what.${name}`) }))
    return n
  }
}

/** What is already saved for the day (/api/day), or null while loading. */
function useSavedDay(date) {
  const [saved, setSaved] = useState(null)
  useEffect(() => {
    let live = true
    setSaved(null)
    apiFetch(`/api/day/${date}`).then(d => { if (live) setSaved(d || {}) }).catch(() => { if (live) setSaved({}) })
    return () => { live = false }
  }, [date])
  return saved
}

/** A text field that shows the saved value until something is typed. */
function usePrefilled(saved, date) {
  const [typed, setTyped] = useState({ date, value: null })
  const value = typed.date === date ? typed.value : null
  return [value ?? (saved == null ? '' : String(saved)), v => setTyped({ date, value: v })]
}

const hours = minutes => (minutes == null ? null : Math.round(minutes / 60 * 100) / 100)

/**
 * One day's calories and macros, typed in by hand (Calendar and Diet · Today).
 * `pickDay` adds a date field, for when there's no Calendar to correct a past day on.
 */
/** A day with logged foods or ticked meals is changed there: its total follows from the foods. */
function DayFood({ date }) {
  const { t } = useT()
  const [logged, setLogged] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => Promise.all([apiFetch(`/api/diet/diary/${date}`), apiFetch(`/api/diet/log/${date}`)])
      .then(([d, log]) => { if (live) setLogged(d.entries.length > 0 || (log.tracking && log.items.length > 0)) }).catch(() => { if (live) setLogged(false) })
    load()
    window.addEventListener(HEALTH_DATA_CHANGED, load)
    return () => { live = false; window.removeEventListener(HEALTH_DATA_CHANGED, load) }
  }, [date])
  if (logged === null) return null
  if (!logged) return <NutritionLog date={date} />
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{t('log.nutrition')}</h3>
      <p className="muted">{t('diary.inDiary')}</p>
      <Link to={`/diet/overview?date=${date}`}>{t('diary.openDiary')}</Link>
    </div>
  )
}

function NutritionLog({ date }) {
  const { t } = useT()
  const required = useRequired()
  const saved = useSavedDay(date)?.nutrition
  const [calories, setCalories] = usePrefilled(saved?.calories, date)
  const [protein, setProtein] = usePrefilled(saved?.protein_g, date)
  const [carbs, setCarbs] = usePrefilled(saved?.carbs_g, date)
  const [fat, setFat] = usePrefilled(saved?.fat_g, date)
  return (
    <LogCard
      title={t('log.nutrition')}
      onSave={() => apiFetch('/api/nutrition', {
        method: 'POST',
        body: JSON.stringify({
          date,
          calories: required(calories, 'calories'),
          // Left empty = unknown, which is saved as unknown, not as 0
          protein_g: parseDecimal(protein),
          carbs_g: parseDecimal(carbs),
          fat_g: parseDecimal(fat),
        }),
      })}
    >
      <div className="form-row">
        <Field label={t('log.caloriesKcal')}>
          <input type="text" inputMode="decimal" placeholder="2400"
            value={calories} onChange={e => setCalories(e.target.value)} />
        </Field>
        <Field label={t('log.proteinG')}>
          <input type="text" inputMode="decimal" placeholder="180"
            value={protein} onChange={e => setProtein(e.target.value)} />
        </Field>
      </div>
      <div className="form-row">
        <Field label={t('log.carbsG')}>
          <input type="text" inputMode="decimal" placeholder="250"
            value={carbs} onChange={e => setCarbs(e.target.value)} />
        </Field>
        <Field label={t('log.fatG')}>
          <input type="text" inputMode="decimal" placeholder="80"
            value={fat} onChange={e => setFat(e.target.value)} />
        </Field>
      </div>
    </LogCard>
  )
}

export default function DayLog({ date }) {
  const { t } = useT()
  const { areas } = useAreas()
  const required = useRequired()
  const [weight, setWeight] = useState('')
  const [weightEstimated, setWeightEstimated] = useState(false)
  const saved = useSavedDay(date)
  const [steps, setSteps] = usePrefilled(saved?.steps, date)
  const [asleepH, setAsleepH] = usePrefilled(hours(saved?.sleep?.asleep_minutes), date)
  const [inBedH, setInBedH] = usePrefilled(hours(saved?.sleep?.in_bed_minutes), date)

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
    <>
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

      {areas.includes('diet') && <DayFood date={date} />}
    </>
  )
}
