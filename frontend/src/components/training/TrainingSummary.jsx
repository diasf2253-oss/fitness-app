/** The last 7 days of training and the streak, on top of the Workout page. */
import React from 'react'
import { useDashboard } from '../../lib/useDashboard'
import { useT } from '../../i18n/I18nProvider'
import { EmptyNote } from '../ui/States'
import WidgetLabel from '../ui/WidgetLabel'

export default function TrainingSummary() {
  const { t, term, fmtNumber } = useT()
  const { data } = useDashboard()
  if (!data) return null
  return (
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
              <span className="text-success tnum" style={{ fontWeight: 600, fontSize: '0.9rem' }}>{fmtNumber(pr.value)}</span>
            </div>
          ))}
        </>
      ) : (
        data.training.sessions_this_week === 0 && (
          <EmptyNote>{t('dashboard.training.empty')}</EmptyNote>
        )
      )}
    </div>
  )
}
