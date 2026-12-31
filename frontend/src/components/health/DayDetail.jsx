import React, { useEffect, useState } from 'react'
import { useAreas } from '../../areas/AreasContext'
import { useT } from '../../i18n/I18nProvider'
import { apiFetch } from '../../lib/api'
import { HEALTH_DATA_CHANGED } from '../training/QuickLog'

/** Whole grams, or a dash when the food logged that day didn't say. */
const grams = v => (v == null ? '–' : Math.round(v))

/** Everything recorded on one day, minus the areas that are switched off. */
export default function DayDetail({ date, children }) {
  const { t, fmtNumber, fmtDate } = useT()
  const { areas } = useAreas()
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    let live = true
    const load = () => apiFetch(`/api/day/${date}`)
      .then(d => { if (live) setDetail(d) })
      .catch(() => { if (live) setDetail(null) })
    setDetail(null)
    load()
    window.addEventListener(HEALTH_DATA_CHANGED, load)
    return () => { live = false; window.removeEventListener(HEALTH_DATA_CHANGED, load) }
  }, [date])

  const sessions = areas.includes('training') ? detail?.sessions ?? [] : []
  const nutrition = areas.includes('diet') ? detail?.nutrition : null

  const title = fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })

  const hasAnything = detail && (
    sessions.length > 0 || detail.weight_kg != null ||
    detail.steps != null || detail.sleep || nutrition ||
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
      <h3 style={{ margin: '0 0 0.4rem' }}>{title}</h3>

      {!detail && <p className="muted" style={{ fontSize: '0.8rem' }}>{t('common.loading')}</p>}

      {sessions.map(s => (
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
          {nutrition && (
            <Row label={t('day.intake')}>
              {t('day.macros', {
                kcal: fmtNumber(Math.round(nutrition.calories)), p: grams(nutrition.protein_g),
                c: grams(nutrition.carbs_g), f: grams(nutrition.fat_g),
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
      {children}
    </div>
  )
}
