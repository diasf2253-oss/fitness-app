/**
 * Workout Generator — pick priority muscles (ranked), days/week, and split;
 * preview a program that respects the weekly volume targets and priority
 * ordering; then save it as routines (replacing only previously generated
 * ones) on confirmation.
 */
import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { ErrorBox } from '../components/ui/States'
import { PageSkeleton } from '../components/loading/Skeleton'
import SaveButton from '../components/loading/SaveButton'
import PageHero from '../components/ui/PageHero'
import WidgetLabel from '../components/ui/WidgetLabel'
import { confirmAction } from '../components/ui/ConfirmSheet'
import { useT } from '../i18n/I18nProvider'

function statusColor(count, target) {
  if (count < target.low) return 'var(--color-muted)'
  if (count > target.high) return 'var(--color-danger)'
  return 'var(--color-accent)'
}

/** A generator note in the user's language: from its {code, params} when the
 *  server/twin sent one, else the English text as is. */
function noteText(t, term, item, fallback) {
  if (!item) return fallback
  const p = { ...item.params }
  if (p.muscle) p.muscle = term('muscles', p.muscle)
  if (p.split) p.split = term('splits', p.split)
  const key = `generator.notes.${item.code}`
  const out = t(key, p)
  return out === key ? fallback : out
}

function Review({ program, onSave, saving, savedMsg }) {
  const { t, term } = useT()
  return (
    <>
      <div className="card">
        <div className="row" style={{ marginBottom: '0.5rem' }}>
          <h3 style={{ margin: 0, flex: 1 }}>{term('splits', program.split_type)} · {t('generator.daysCount', { count: program.days_per_week })}</h3>
          <WidgetLabel>{t('generator.weekPlan')}</WidgetLabel>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: '0.35rem' }}>
          {program.arrangement.map((d, i) => <span key={i} className="badge">{i + 1}. {term('splitDays', d)}</span>)}
        </div>
        {program.notes.length > 0 && (
          <div style={{ marginTop: '0.75rem' }}>
            {program.notes.map((n, i) => (
              <p key={i} className="muted" style={{ fontSize: '0.78rem', margin: '0.2rem 0' }}>• {noteText(t, term, program.note_items?.[i], n)}</p>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <WidgetLabel>{t('generator.weeklySets')}</WidgetLabel>
        <div style={{ marginTop: '0.5rem' }}>
          {Object.entries(program.weekly_sets).filter(([, s]) => s > 0).map(([m, s]) => {
            const target = program.targets[m]
            return (
              <div key={m} className="row" style={{ padding: '0.3rem 0', borderBottom: '1px solid var(--color-border)' }}>
                <span style={{ flex: 1, fontSize: '0.86rem' }}>{term('muscles', m)}</span>
                <span className="tnum" style={{ color: statusColor(s, target), fontSize: '0.9rem', width: 30, textAlign: 'right' }}>{s}</span>
                <span className="tnum muted" style={{ width: 58, textAlign: 'right', fontSize: '0.76rem' }}>{target.low}–{target.high}</span>
              </div>
            )
          })}
        </div>
      </div>

      {program.routines.map((r, i) => (
        <div key={i} className="card">
          <h3 style={{ margin: '0 0 0.5rem' }}>{r.name}</h3>
          {r.exercises.map((e, j) => (
            <div key={j} className="row" style={{ padding: '0.35rem 0', borderBottom: '1px solid var(--color-border)' }}>
              <span style={{ flex: 1, fontSize: '0.88rem' }}>
                {e.name} <span className="muted" style={{ fontSize: '0.74rem' }}>· {term('muscles', e.muscle_group)}</span>
              </span>
              <span className="tnum" style={{ fontSize: '0.85rem' }}>{e.sets} × {e.rep_low}–{e.rep_high}</span>
            </div>
          ))}
        </div>
      ))}

      <div className="card">
        {savedMsg && <p className="muted" style={{ marginBottom: '0.5rem' }}>{savedMsg}</p>}
        <SaveButton onClick={onSave} busy={saving} style={{ width: '100%' }}>{t('generator.saveAs')}</SaveButton>
        <p className="muted" style={{ fontSize: '0.74rem', marginTop: '0.5rem' }}>
          {t('generator.replacesNote')}
        </p>
      </div>
    </>
  )
}

export default function Generator() {
  const navigate = useNavigate()
  const { t, term } = useT()
  const [options, setOptions] = useState(null)
  const [priority, setPriority] = useState([])
  const [days, setDays] = useState(4)
  const [split, setSplit] = useState('ppl')
  const [program, setProgram] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [savedMsg, setSavedMsg] = useState(null)

  useEffect(() => {
    apiFetch('/api/generator/options').then(setOptions).catch(e => setError(e.message))
  }, [])

  function togglePriority(m) {
    setProgram(null)
    setPriority(p => p.includes(m) ? p.filter(x => x !== m) : [...p, m])
  }

  async function generate() {
    setLoading(true); setError(null); setProgram(null); setSavedMsg(null)
    try {
      const body = { priority_muscles: priority, days_per_week: Number(days), split_type: split }
      setProgram(await apiFetch('/api/generator/preview', { method: 'POST', body: JSON.stringify(body) }))
    } catch (e) { setError(e.message) } finally { setLoading(false) }
  }

  async function save() {
    if (!(await confirmAction({
      title: t('generator.confirmTitle'),
      message: t('generator.confirmMessage'),
      confirmLabel: t('generator.confirmLabel'),
    }))) return
    setSaving(true); setError(null)
    try {
      const body = { priority_muscles: priority, days_per_week: Number(days), split_type: split }
      const r = await apiFetch('/api/generator/apply', { method: 'POST', body: JSON.stringify(body) })
      setSavedMsg(t('generator.saved', { count: r.routines.length }) + (r.replaced ? t('generator.replaced', { n: r.replaced }) : '') + t('generator.opening'))
      setTimeout(() => navigate('/routines'), 1000)
    } catch (e) { setError(e.message); setSaving(false) }
  }

  if (!options) return <PageSkeleton />

  return (
    <div className="page">
      <PageHero
        meta={t('generator.meta')}
        title={<>{t('generator.title', { em: <em>{t('generator.titleEm')}</em> })}</>}
        lede={t('generator.lede')}
      />
      <ErrorBox error={error} />

      <div className="card">
        <WidgetLabel>{t('generator.priority')}</WidgetLabel>
        <div className="row" style={{ flexWrap: 'wrap', gap: '0.4rem', margin: '0.5rem 0 1rem' }}>
          {options.muscle_groups.map(m => {
            const rank = priority.indexOf(m)
            return (
              <button
                key={m}
                className={rank >= 0 ? '' : 'secondary'}
                onClick={() => togglePriority(m)}
                style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              >
                {rank >= 0 && <span style={{ opacity: 0.7, marginRight: 4 }}>{rank + 1}.</span>}{term('muscles', m)}
              </button>
            )
          })}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="gen-days">{t('generator.daysWeek')}</label>
            <select id="gen-days" value={days} onChange={e => { setProgram(null); setDays(e.target.value) }}>
              {[2, 3, 4, 5, 6, 7].map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="gen-split">{t('generator.split')}</label>
            <select id="gen-split" value={split} onChange={e => { setProgram(null); setSplit(e.target.value) }}>
              {options.split_types.map(s => <option key={s.value} value={s.value}>{term('splits', s.value)}</option>)}
            </select>
          </div>
        </div>
        <button onClick={generate} disabled={loading} style={{ width: '100%', marginTop: '0.5rem' }}>
          {loading ? t('generator.generating') : t('generator.generate')}
        </button>
      </div>

      {program && <Review program={program} onSave={save} saving={saving} savedMsg={savedMsg} />}
    </div>
  )
}
