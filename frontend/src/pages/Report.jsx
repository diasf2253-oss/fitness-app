/**
 * Weekly / biweekly report — an in-app review screen for the chosen period,
 * with a markdown export and (when the AI coach is configured) an optional
 * narrative plan. Every section renders independently and shows
 * "No data for this period" rather than breaking when data is missing.
 */
import React, { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { ErrorBox, EmptyNote, NoHealthDataNote } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import PageHero from '../components/ui/PageHero'
import WidgetLabel from '../components/ui/WidgetLabel'
import { localizedReportMarkdown } from '../lib/reportMarkdown'
import { useAreas } from '../areas/AreasContext'
import { useT } from '../i18n/I18nProvider'
import { planGoalText } from '../lib/goalFormat'
import { localSet } from '../i18n'

function Section({ title, aside, children }) {
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: '0.6rem' }}>
        <h3 style={{ margin: 0, flex: 1 }}>{title}</h3>
        {aside && <WidgetLabel>{aside}</WidgetLabel>}
      </div>
      {children}
    </div>
  )
}

export default function Report() {
  const { t, term, fmtNumber, fmtDate } = useT()
  const day = iso => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })
  const [period, setPeriod] = useState('weekly')
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [narrative, setNarrative] = useState(null)
  const [planLoading, setPlanLoading] = useState(false)
  const [planError, setPlanError] = useState(null)

  useEffect(() => {
    setLoading(true); setNarrative(null); setPlanError(null)
    apiFetch(`/api/report?period=${period}`)
      .then(setReport)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [period])

  function downloadMarkdown() {
    // Rendered from the already-loaded report via the shared pure builder, so
    // the export works identically offline (local-first) and online.
    const text = localizedReportMarkdown(report)
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${period}-report-${report.end}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function generatePlan() {
    setPlanLoading(true); setPlanError(null)
    try {
      const r = await apiFetch(`/api/report/coach-plan?period=${period}`, { method: 'POST' })
      setNarrative(r.narrative)
    } catch (e) { setPlanError(e.message) } finally { setPlanLoading(false) }
  }

  const r = report
  const { areas } = useAreas()
  const on = area => areas.includes(area)

  return (
    <div className="page">
      <PageHero
        meta={t('report.meta')}
        title={<>{t('report.title', { em: <em>{t('report.titleEm')}</em> })}</>}
        lede={t('report.lede')}
      />

      <div className="row" style={{ gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {['weekly', 'biweekly'].map(p => (
          <button key={p} className={period === p ? '' : 'secondary'} onClick={() => setPeriod(p)}>{t(`report.periods.${p}`)}</button>
        ))}
        {r && <button className="secondary" style={{ marginLeft: 'auto' }} onClick={downloadMarkdown}>{t('report.export')}</button>}
      </div>

      <ErrorBox error={error} />
      {loading && <Skeleton kind="cards" />}

      {r && (
        <>
          <p className="muted" style={{ fontSize: '0.8rem', marginBottom: '0.75rem' }}>{day(r.start)} → {day(r.end)}</p>

          {/* New PRs */}
          {on('training') && <Section title={t('report.prs.title')} aside={t('report.prs.aside', { n: r.prs.count })}>
            {r.prs.items.length === 0 ? <p className="muted" style={{ fontSize: '0.85rem' }}>{t('report.prs.none')}</p> : (
              r.prs.items.map((p, i) => (
                <div key={i} className="row" style={{ padding: '0.35rem 0', borderBottom: '1px solid var(--color-border)' }}>
                  <span style={{ flex: 1, fontSize: '0.9rem' }}>{p.exercise}
                    <span className="muted" style={{ fontSize: '0.74rem', marginLeft: 6, whiteSpace: 'nowrap' }}>{localSet(p.best_set)}</span>
                  </span>
                  <span className="tnum text-success" style={{ fontSize: '0.9rem' }}>{t('report.prs.e1rm', { n: fmtNumber(p.estimated_1rm) })}</span>
                  {p.previous_best != null && <span className="tnum muted" style={{ fontSize: '0.74rem', marginLeft: 8 }}>{t('report.prs.was', { n: fmtNumber(p.previous_best) })}</span>}
                </div>
              ))
            )}
          </Section>}

          {/* Streak */}
          {on('training') && <Section title={t('report.streak.title')}>
            <div className="row" style={{ gap: '1.5rem' }}>
              <div><div className="stat-num" style={{ fontSize: '1.8rem' }}>{r.streak.current}</div><WidgetLabel>{t('report.streak.current')}</WidgetLabel></div>
              <div><div className="stat-num" style={{ fontSize: '1.8rem' }}>{r.streak.longest}</div><WidgetLabel>{t('report.streak.longest')}</WidgetLabel></div>
              {r.streak.at_risk && <span className="muted" style={{ alignSelf: 'center', color: 'var(--color-danger)', fontSize: '0.82rem' }}>{t('report.streak.atRisk')}</span>}
            </div>
          </Section>}

          {/* Bodyweight */}
          <Section title={t('report.weight.title')} aside={t('report.weight.aside')}>
            {!r.bodyweight ? <NoHealthDataNote text={t('states.noWeightPeriod')} log="weight" /> : (
              <div className="row" style={{ alignItems: 'baseline', gap: '0.5rem' }}>
                <span className="tnum">{fmtNumber(r.bodyweight.start_avg)} kg</span>
                <span className="muted">→</span>
                <span className="tnum">{fmtNumber(r.bodyweight.end_avg)} kg</span>
                <span className="tnum" style={{ marginLeft: 8, color: r.bodyweight.direction === 'down' ? 'var(--color-accent)' : 'var(--color-text)' }}>
                  {r.bodyweight.direction === 'down' ? '▼' : r.bodyweight.direction === 'up' ? '▲' : '→'} {fmtNumber(Math.abs(r.bodyweight.change_kg))} kg
                </span>
              </div>
            )}
          </Section>

          {/* Diet adherence */}
          {on('diet') && <Section title={t('report.diet.title')} aside={r.diet ? t('report.diet.aside', { n: r.diet.logged_days }) : null}>
            {!r.diet ? <EmptyNote>{t('report.diet.none')}</EmptyNote> : (
              <div className="row" style={{ gap: '1.5rem' }}>
                <div><div className="stat-num" style={{ fontSize: '1.8rem' }}>{r.diet.calorie_pct}%</div><WidgetLabel>{t('report.diet.calories')}</WidgetLabel></div>
                <div><div className="stat-num" style={{ fontSize: '1.8rem' }}>{r.diet.protein_pct == null ? '–' : `${r.diet.protein_pct}%`}</div><WidgetLabel>{t('report.diet.protein')}</WidgetLabel></div>
              </div>
            )}
          </Section>}

          {/* Sleep */}
          <Section title={t('report.sleep.title')} aside={r.sleep ? t('report.sleep.aside', { n: r.sleep.nights }) : null}>
            {!r.sleep ? <NoHealthDataNote text={t('states.noSleepPeriod')} log="sleep" /> : (
              <div className="row" style={{ alignItems: 'baseline', gap: '0.5rem' }}>
                <span className="stat-num" style={{ fontSize: '1.8rem' }}>{fmtNumber(r.sleep.avg_hours)} h</span>
                {r.sleep.change_h != null && (
                  <span className="muted tnum" style={{ fontSize: '0.8rem' }}>
                    {r.sleep.change_h >= 0 ? '▲' : '▼'} {t('report.sleep.vsPrior', { n: fmtNumber(Math.abs(r.sleep.change_h)) })}
                  </span>
                )}
              </div>
            )}
          </Section>

          {/* Plan for next week */}
          {(on('diet') || on('training')) && <Section title={t('report.plan.title')}>
            {on('diet') && <p style={{ fontSize: '0.9rem', margin: '0 0 0.5rem' }}>
              {t('report.plan.calorie', { value: <strong>{fmtNumber(r.plan.calorie_target)} kcal</strong> })}
              <span className="muted">{t('report.plan.goal', {
                goal: planGoalText(r.plan),
                date: r.plan.next_adapt ? fmtDate(r.plan.next_adapt, { day: 'numeric', month: 'short' }) : '—',
              })}</span>
            </p>}
            {!on('training') ? null : r.plan.volume_flags.length === 0 ? (
              <p className="muted" style={{ fontSize: '0.82rem' }}>{t('report.plan.onTrack')}</p>
            ) : (
              r.plan.volume_flags.map(f => (
                <div key={f.muscle} className="row" style={{ padding: '0.25rem 0', fontSize: '0.85rem' }}>
                  <span style={{ flex: 1 }}>{term('muscles', f.muscle)}</span>
                  <span style={{ color: f.status === 'over' ? 'var(--color-danger)' : 'var(--color-muted)' }}>
                    {t('report.plan.flag', { count: f.count, status: term('report.plan.status', f.status), low: f.low, high: f.high })}
                  </span>
                </div>
              ))
            )}

            {r.coach_available && (
              <div style={{ marginTop: '0.85rem', paddingTop: '0.85rem', borderTop: '1px solid var(--color-border)' }}>
                {narrative ? (
                  <p style={{ fontSize: '0.9rem', whiteSpace: 'pre-wrap', margin: 0 }}>{narrative}</p>
                ) : (
                  <button className="secondary" onClick={generatePlan} disabled={planLoading}>
                    {planLoading ? t('report.plan.thinking') : t('report.plan.ai')}
                  </button>
                )}
                <ErrorBox error={planError} />
              </div>
            )}
          </Section>}
        </>
      )}
    </div>
  )
}
