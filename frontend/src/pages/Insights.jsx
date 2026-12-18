/**
 * Insights (Phase 7) — what the data says.
 * - Weekly review: this week vs last, neutral deltas (no good/bad colors;
 *   the reader knows which direction they wanted).
 * - Correlations: Pearson r over the last 90 days; tap a pair for the
 *   scatter. Honest by construction: pairs need ≥10 overlapping days and
 *   the caveat is printed right on the card.
 * - Training-day splits: scale trackers (e.g. Mood) on training vs rest days.
 */
import React, { useEffect, useState } from 'react'
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { apiFetch } from '../lib/api'
import { Loading, ErrorBox } from '../components/ui/States'
import WidgetLabel from '../components/ui/WidgetLabel'
import { useT } from '../i18n/I18nProvider'
import { fmtDate, fmtNumber, t as tNow } from '../i18n'

const GRID = 'rgba(241, 234, 217,0.07)'
const AXIS = '#93a08c'
const SAGE = '#9db08f'
const TOOLTIP_STYLE = {
  background: '#172320',
  border: '1px solid rgba(241, 234, 217,0.12)',
  borderRadius: 12,
  color: '#f1ead9',
}

// Neutral delta: direction without judgment
function Delta({ cur, prev, digits = 0, suffix = '' }) {
  if (cur == null || prev == null) return <span className="muted">—</span>
  const diff = cur - prev
  if (Math.abs(diff) < 0.5 / 10 ** digits) return <span className="muted">·</span>
  const arrow = diff > 0 ? '▲' : '▼'
  return (
    <span className="muted tnum" style={{ fontSize: '0.75rem' }}>
      {arrow} {fmtNumber(Math.abs(diff), { minimumFractionDigits: digits, maximumFractionDigits: digits })}{suffix}
    </span>
  )
}

function strength(r) {
  const a = Math.abs(r)
  if (a < 0.2) return tNow('insights.strength.none')
  if (a < 0.4) return tNow('insights.strength.weak')
  if (a < 0.7) return tNow('insights.strength.moderate')
  return tNow('insights.strength.strong')
}

// Signed bar centered at zero: sage right for positive, terracotta left for negative
function RBar({ r }) {
  const pct = Math.min(Math.abs(r), 1) * 50
  return (
    <div style={{ position: 'relative', width: 110, height: 5, background: 'var(--color-surface2)', borderRadius: 999 }}>
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: r >= 0 ? '50%' : `${50 - pct}%`,
          width: `${pct}%`,
          background: r >= 0 ? 'var(--color-accent)' : 'var(--color-danger)',
          borderRadius: 999,
        }}
      />
      <div style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, width: 1, background: 'var(--color-border-str)' }} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Weekly sets per primary muscle group vs target range
// ---------------------------------------------------------------------------

const SET_STATUS_COLOR = {
  under: 'var(--color-muted)',     // below minimum effective volume
  within: 'var(--color-accent)',   // inside the target window
  over: 'var(--color-danger)',     // beyond maximum recoverable volume
}

function setStatus(count, low, high) {
  if (count < low) return 'under'
  if (count > high) return 'over'
  return 'within'
}

function fmtWeekCommencing(iso) {
  return fmtDate(iso, { month: 'short', day: 'numeric' })
}

function RangeBar({ count, low, high, max, status }) {
  const left = v => `${Math.min(v / max, 1) * 100}%`
  const tick = at => (
    <div style={{ position: 'absolute', left: at, top: -2, bottom: -2, width: 2, background: 'var(--color-border-str)', borderRadius: 1 }} />
  )
  return (
    <div style={{ position: 'relative', height: 8, background: 'var(--color-surface2)', borderRadius: 999 }}>
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: left(count), background: SET_STATUS_COLOR[status], borderRadius: 999 }} />
      {tick(left(low))}
      {tick(left(high))}
    </div>
  )
}

function SetsPerMuscle() {
  const { t, term } = useT()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [wkIdx, setWkIdx] = useState(null)

  useEffect(() => {
    apiFetch('/api/stats/sets-per-week?weeks=8')
      .then(d => { setData(d); setWkIdx(d.weeks.length - 1) })
      .catch(e => setError(e.message))
  }, [])

  if (error) return <ErrorBox error={error} />
  if (!data || wkIdx == null) return null

  const week = data.weeks[wkIdx]
  const groups = data.muscle_groups
  const maxHigh = Math.max(...groups.map(m => data.targets[m].high))

  return (
    <div className="card">
      <div className="row" style={{ marginBottom: '0.6rem' }}>
        <h3 style={{ margin: 0, flex: 1 }}>{t('insights.sets.title')}</h3>
        <WidgetLabel>{t('insights.sets.label')}</WidgetLabel>
      </div>

      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
        <button className="secondary" disabled={wkIdx === 0} onClick={() => setWkIdx(i => i - 1)} aria-label={t('insights.sets.prev')} style={{ minWidth: 36, padding: '0.3rem 0.6rem' }}>‹</button>
        <span className="muted tnum" style={{ fontSize: '0.82rem' }}>
          {t('insights.sets.week', { date: fmtWeekCommencing(week.week_start) })}{week.is_current ? t('insights.sets.thisWeek') : ''}
        </span>
        <button className="secondary" disabled={wkIdx === data.weeks.length - 1} onClick={() => setWkIdx(i => i + 1)} aria-label={t('insights.sets.next')} style={{ minWidth: 36, padding: '0.3rem 0.6rem' }}>›</button>
      </div>

      {groups.map(m => {
        const { low, high } = data.targets[m]
        const count = week.counts[m]
        const status = setStatus(count, low, high)
        return (
          <div key={m} className="row" style={{ padding: '0.4rem 0', borderBottom: '1px solid var(--color-border)', alignItems: 'center' }}>
            <span style={{ width: 88, fontSize: '0.86rem' }}>{term('muscles', m)}</span>
            <div style={{ flex: 1, margin: '0 0.6rem' }}>
              <RangeBar count={count} low={low} high={high} max={maxHigh} status={status} />
            </div>
            <span className="tnum" style={{ width: 24, textAlign: 'right', fontSize: '0.9rem', color: SET_STATUS_COLOR[status] }}>{count}</span>
            <span className="tnum muted" style={{ width: 54, textAlign: 'right', fontSize: '0.76rem' }}>{low}–{high}</span>
          </div>
        )
      })}

      <p className="muted" style={{ fontSize: '0.74rem', marginTop: '0.6rem' }}>
        {t('insights.sets.note')}
      </p>
    </div>
  )
}

export default function Insights() {
  const { t, term, fmtNumber } = useT()
  const seriesName = s => term('series', s)
  const [weekly, setWeekly] = useState(null)
  const [corr, setCorr] = useState(null)
  const [selected, setSelected] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    Promise.all([
      apiFetch('/api/insights/weekly'),
      apiFetch('/api/insights/correlations'),
    ])
      .then(([w, c]) => { setWeekly(w); setCorr(c) })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  const cur = weekly?.current
  const prev = weekly?.previous

  // Row config for the review table; null-safe formatting
  const rows = cur ? [
    { label: t('insights.rows.volume'), cur: cur.volume_kg, prev: prev.volume_kg, fmt: v => `${fmtNumber(Math.round(v))} kg`, digits: 0 },
    { label: t('insights.rows.sessions'), cur: cur.sessions, prev: prev.sessions, fmt: v => v, digits: 0 },
    { label: t('insights.rows.steps'), cur: cur.steps_avg, prev: prev.steps_avg, fmt: v => fmtNumber(v), digits: 0 },
    { label: t('insights.rows.sleep'), cur: cur.sleep_avg_h, prev: prev.sleep_avg_h, fmt: v => `${fmtNumber(v)} h`, digits: 1 },
    { label: t('insights.rows.calories'), cur: cur.calories_avg, prev: prev.calories_avg, fmt: v => fmtNumber(v), digits: 0 },
    { label: t('insights.rows.protein'), cur: cur.protein_avg_g, prev: prev.protein_avg_g, fmt: v => `${fmtNumber(v)} g`, digits: 0 },
    { label: t('insights.rows.weight'), cur: cur.weight_change_kg, prev: prev.weight_change_kg, fmt: v => `${v > 0 ? '+' : ''}${fmtNumber(v)} kg`, digits: 1 },
    ...cur.scales.map((s, i) => ({
      label: t('insights.rows.scaleAvg', { name: s.name }), cur: s.avg, prev: prev.scales[i]?.avg, fmt: v => `${fmtNumber(v)} / 5`, digits: 1,
    })),
  ] : []

  const pair = corr?.pairs[selected]

  return (
    <div className="page">
      <h1>{t('insights.title', { em: <em>{t('insights.titleEm')}</em> })}</h1>
      <p className="muted" style={{ marginBottom: '1.25rem' }}>
        {t('insights.lede')}
      </p>

      <ErrorBox error={error} />
      {loading && <Loading />}

      {/* ---- Weekly review ---- */}
      {weekly && (
        <div className="card">
          <div className="row" style={{ marginBottom: '0.6rem' }}>
            <h3 style={{ margin: 0, flex: 1 }}>{t('insights.weekly.title')}</h3>
            <WidgetLabel>{t('insights.weekly.windows')}</WidgetLabel>
          </div>

          <div className="row" style={{ padding: '0.2rem 0', borderBottom: '1px solid var(--color-border)' }}>
            <span style={{ flex: 1 }} />
            <WidgetLabel>{t('insights.weekly.thisWeek')}</WidgetLabel>
            <span style={{ width: 86, textAlign: 'right' }}><WidgetLabel>{t('insights.weekly.lastWeek')}</WidgetLabel></span>
            <span style={{ width: 70 }} />
          </div>

          {rows.map(rw => (
            <div key={rw.label} className="row" style={{ padding: '0.4rem 0', borderBottom: '1px solid var(--color-border)' }}>
              <span style={{ flex: 1, fontSize: '0.88rem' }}>{rw.label}</span>
              <span className="tnum" style={{ fontSize: '0.92rem' }}>
                {rw.cur == null ? <span className="muted">—</span> : rw.fmt(rw.cur)}
              </span>
              <span className="tnum muted" style={{ width: 86, textAlign: 'right', fontSize: '0.82rem' }}>
                {rw.prev == null ? '—' : rw.fmt(rw.prev)}
              </span>
              <span style={{ width: 70, textAlign: 'right' }}>
                <Delta cur={rw.cur} prev={rw.prev} digits={rw.digits} />
              </span>
            </div>
          ))}

          {cur.habits.length > 0 && (
            <div style={{ marginTop: '0.6rem' }}>
              <WidgetLabel>{t('insights.habits')}</WidgetLabel>
              {cur.habits.map((h, i) => (
                <div key={h.name} className="row" style={{ padding: '0.35rem 0' }}>
                  <span style={{ flex: 1, fontSize: '0.88rem' }}>{h.name}</span>
                  <span className="tnum" style={{ fontSize: '0.92rem' }}>{h.done}/{h.days}</span>
                  <span className="tnum muted" style={{ width: 86, textAlign: 'right', fontSize: '0.82rem' }}>
                    {prev.habits[i] ? `${prev.habits[i].done}/${prev.habits[i].days}` : '—'}
                  </span>
                  <span style={{ width: 70 }} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---- Weekly sets per muscle group ---- */}
      <SetsPerMuscle />

      {/* ---- Training-day splits ---- */}
      {corr && corr.training_splits.length > 0 && (
        <div className="card">
          <h3 style={{ marginBottom: '0.5rem' }}>{t('insights.splits.title')}</h3>
          {corr.training_splits.map(s => (
            <p key={s.name} style={{ fontSize: '0.92rem', margin: '0.25rem 0' }}>
              {t('insights.splits.line', {
                name: s.name,
                with: <span className="tnum" style={{ fontWeight: 600 }}>{fmtNumber(s.with_avg)}</span>,
                without: <span className="tnum" style={{ fontWeight: 600 }}>{fmtNumber(s.without_avg)}</span>,
              })}
              <span className="muted" style={{ fontSize: '0.78rem' }}>{t('insights.splits.days', { a: s.n_with, b: s.n_without })}</span>
            </p>
          ))}
        </div>
      )}

      {/* ---- Correlations ---- */}
      {corr && (
        <div className="card">
          <div className="row" style={{ marginBottom: '0.6rem' }}>
            <h3 style={{ margin: 0, flex: 1 }}>{t('insights.corr.title')}</h3>
            <WidgetLabel>{t('insights.corr.window', { n: corr.window_days })}</WidgetLabel>
          </div>

          {corr.pairs.length === 0 ? (
            <p className="muted" style={{ textAlign: 'center', padding: '1rem 0' }}>
              {t('insights.corr.empty')}
            </p>
          ) : (
            <>
              {corr.pairs.map((p, i) => (
                <button
                  key={`${p.label_a}-${p.label_b}`}
                  onClick={() => setSelected(i)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%',
                    background: i === selected ? 'rgba(241, 234, 217,0.06)' : 'transparent',
                    border: 'none', boxShadow: 'none', borderRadius: 10,
                    padding: '0.45rem 0.6rem', minHeight: 0,
                    color: 'var(--color-text)', fontWeight: 400, textAlign: 'left',
                  }}
                >
                  <span style={{ flex: 1, fontSize: '0.88rem' }}>
                    {seriesName(p.label_a)} <span className="muted">×</span> {seriesName(p.label_b)}
                  </span>
                  <RBar r={p.r} />
                  <span className="tnum muted" style={{ width: 76, textAlign: 'right', fontSize: '0.78rem' }}>
                    r {p.r > 0 ? '+' : ''}{fmtNumber(p.r, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </button>
              ))}

              {pair && (
                <div style={{ marginTop: '0.75rem' }}>
                  <p className="muted" style={{ fontSize: '0.8rem', marginBottom: '0.4rem' }}>
                    {t('insights.pairLine', {
                      a: seriesName(pair.label_a), b: seriesName(pair.label_b), strength: strength(pair.r),
                      dir: Math.abs(pair.r) >= 0.2 ? t(pair.r > 0 ? 'insights.positive' : 'insights.negative') : '',
                      n: pair.n,
                    })}
                  </p>
                  <ResponsiveContainer width="100%" height={220}>
                    <ScatterChart margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
                      <XAxis
                        type="number" dataKey="a" name={seriesName(pair.label_a)}
                        stroke={AXIS} fontSize={10} tickLine={false} axisLine={false}
                        domain={['auto', 'auto']}
                      />
                      <YAxis
                        type="number" dataKey="b" name={seriesName(pair.label_b)}
                        stroke={AXIS} fontSize={10} tickLine={false} axisLine={false}
                        domain={['auto', 'auto']}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        cursor={{ stroke: 'rgba(241, 234, 217,0.2)' }}
                        formatter={(value, name) => [value, name]}
                        labelFormatter={() => ''}
                      />
                      <Scatter data={pair.points} fill={SAGE} fillOpacity={0.75} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              )}

              <p className="muted" style={{ fontSize: '0.72rem', marginTop: '0.5rem' }}>
                {t('insights.corr.note')}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
