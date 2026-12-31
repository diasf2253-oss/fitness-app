/** Sports outside the gym: add one, see the last 14 days (History · Sports). */
import React, { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { todayIso } from '../../local/api/util'
import { ErrorBox, EmptyNote } from '../ui/States'
import WidgetLabel from '../ui/WidgetLabel'
import { useT } from '../../i18n/I18nProvider'
import { fmtDate, term } from '../../i18n'

const ACTIVITY_TYPES = ['football', 'judo', 'padel']
const fmtShort = iso => fmtDate(iso, { month: 'short', day: 'numeric' })
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const activityName = type => { const n = term('activities', type); return n === type ? cap(type) : n }

export default function SportsLog() {
  const { t, fmtNumber } = useT()
  const [activities, setActivities] = useState(null)
  const [error, setError] = useState(null)
  const [actType, setActType] = useState('football')
  const [actDate, setActDate] = useState(todayIso())
  const [actDur, setActDur] = useState(60)
  const [addingAct, setAddingAct] = useState(false)

  const load = () => apiFetch('/api/activities?days=14').then(setActivities).catch(err => setError(err.message))
  useEffect(() => { load() }, [])

  async function addActivity(ev) {
    ev.preventDefault()
    setAddingAct(true)
    setError(null)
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

  return (
    <>
      <ErrorBox error={error} />
      <div className="card">
        <div className="row" style={{ marginBottom: '0.6rem' }}>
          <h3 style={{ margin: 0, flex: 1 }}>{t('diet.activity.title')}</h3>
          <WidgetLabel>{t('diet.activity.days')}</WidgetLabel>
        </div>
        <form onSubmit={addActivity} className="row" style={{ gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
          <select aria-label={t('diet.activity.type')} value={actType} onChange={ev => setActType(ev.target.value)} style={{ width: 'auto', flex: '1 1 110px' }}>
            {ACTIVITY_TYPES.map(a => <option key={a} value={a}>{activityName(a)}</option>)}
          </select>
          <input type="date" aria-label={t('diary.day')} value={actDate} onChange={ev => setActDate(ev.target.value)} style={{ width: 'auto', flex: '1 1 130px' }} />
          <input type="number" inputMode="numeric" min="1" value={actDur} onChange={ev => setActDur(ev.target.value)} aria-label={t('diet.activity.duration')} style={{ width: 'auto', flex: '1 1 70px' }} />
          <button type="submit" disabled={addingAct} style={{ flex: '0 0 auto' }}>{addingAct ? '…' : t('diet.activity.add')}</button>
        </form>
        {activities?.length === 0 ? (
          <EmptyNote>{t('diet.activity.empty')}</EmptyNote>
        ) : (
          (activities ?? []).map(a => (
            <div key={a.id} className="row" style={{ padding: '0.4rem 0', borderBottom: '1px solid var(--color-border)' }}>
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: '0.9rem' }}>{activityName(a.type)}</span>
                <span className="muted" style={{ fontSize: '0.76rem', marginLeft: 8 }}>{t('diet.activity.line', { date: fmtShort(a.date), n: a.duration_min })}</span>
              </div>
              <span className="tnum muted" style={{ fontSize: '0.82rem', marginRight: 10 }}>~{fmtNumber(a.calories_est)} kcal</span>
              <button className="secondary" onClick={() => delActivity(a.id)} aria-label={t('diet.activity.delete')}
                style={{ minWidth: 44, padding: 0, borderRadius: '50%', fontSize: '1rem' }}>×</button>
            </div>
          ))
        )}
        <p className="muted" style={{ fontSize: '0.74rem', marginTop: '0.75rem' }}>
          {t('diet.activity.note')}
        </p>
      </div>
    </>
  )
}
