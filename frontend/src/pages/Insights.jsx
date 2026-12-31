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
import { ErrorBox } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import WidgetLabel from '../components/ui/WidgetLabel'
import { useT } from '../i18n/I18nProvider'
import { fmtNumber, t as tNow } from '../i18n'
import { AXIS, GRID, SAGE, TOOLTIP_STYLE } from '../lib/chartTheme'
import { useAreas } from '../areas/AreasContext'

// Series that belong to an area; hidden when it's off (health is always relevant here)
const SERIES_AREA = { 'training volume (kg)': 'training', calories: 'diet' }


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

// The weekly table: numbers stay on one line, the name takes what is left
const COLUMN = {
  name: { flex: 1, minWidth: 0, fontSize: '0.88rem', hyphens: 'auto', WebkitHyphens: 'auto', overflowWrap: 'anywhere' },
  now: { flex: '0 0 auto', minWidth: 66, textAlign: 'right', whiteSpace: 'nowrap', fontSize: '0.92rem' },
  before: { flex: '0 0 auto', minWidth: 72, textAlign: 'right', whiteSpace: 'nowrap', fontSize: '0.82rem' },
  change: { flex: '0 0 auto', width: 56, textAlign: 'right', whiteSpace: 'nowrap' },
}

export default function Insights() {
  const { t, term, fmtNumber } = useT()
  const { areas } = useAreas()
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
    { area: 'training', label: t('insights.rows.volume'), cur: cur.volume_kg, prev: prev.volume_kg, fmt: v => `${fmtNumber(Math.round(v))} kg`, digits: 0 },
    { area: 'training', label: t('insights.rows.sessions'), cur: cur.sessions, prev: prev.sessions, fmt: v => v, digits: 0 },
    { label: t('insights.rows.steps'), cur: cur.steps_avg, prev: prev.steps_avg, fmt: v => fmtNumber(v), digits: 0 },
    { label: t('insights.rows.sleep'), cur: cur.sleep_avg_h, prev: prev.sleep_avg_h, fmt: v => `${fmtNumber(v)} h`, digits: 1 },
    { area: 'diet', label: t('insights.rows.calories'), cur: cur.calories_avg, prev: prev.calories_avg, fmt: v => fmtNumber(v), digits: 0 },
    { area: 'diet', label: t('insights.rows.protein'), cur: cur.protein_avg_g, prev: prev.protein_avg_g, fmt: v => `${fmtNumber(v)} g`, digits: 0 },
    { label: t('insights.rows.weight'), cur: cur.weight_change_kg, prev: prev.weight_change_kg, fmt: v => `${v > 0 ? '+' : ''}${fmtNumber(v)} kg`, digits: 1 },
    ...cur.scales.map((s, i) => ({
      label: t('insights.rows.scaleAvg', { name: s.name }), cur: s.avg, prev: prev.scales[i]?.avg, fmt: v => `${fmtNumber(v)} / 5`, digits: 1,
    })),
  ].filter(r => !r.area || areas.includes(r.area)) : []

  const shows = label => { const a = SERIES_AREA[label.toLowerCase()]; return !a || areas.includes(a) }
  const pairs = (corr?.pairs ?? []).filter(p => shows(p.label_a) && shows(p.label_b))
  const pair = pairs[selected]

  return (
    <div className="page">
      <h1>{t('insights.title', { em: <em>{t('insights.titleEm')}</em> })}</h1>
      <p className="muted" style={{ marginBottom: '1.25rem' }}>
        {t('insights.lede')}
      </p>

      <ErrorBox error={error} />
      {loading && <Skeleton kind="cards" />}

      {/* ---- Weekly review ---- */}
      {weekly && (
        <div className="card">
          <div className="row" style={{ marginBottom: '0.6rem' }}>
            <h3 style={{ margin: 0, flex: 1 }}>{t('insights.weekly.title')}</h3>
            <WidgetLabel>{t('insights.weekly.windows')}</WidgetLabel>
          </div>

          <div className="row" style={{ padding: '0.2rem 0', borderBottom: '1px solid var(--color-border)' }}>
            <span style={{ flex: 1 }} />
            <span style={COLUMN.now}><WidgetLabel>{t('insights.weekly.thisWeek')}</WidgetLabel></span>
            <span style={COLUMN.before}><WidgetLabel>{t('insights.weekly.lastWeek')}</WidgetLabel></span>
            <span style={COLUMN.change} />
          </div>

          {rows.map(rw => (
            <div key={rw.label} className="row" style={{ padding: '0.4rem 0', borderBottom: '1px solid var(--color-border)' }}>
              <span style={COLUMN.name}>{rw.label}</span>
              <span className="tnum" style={COLUMN.now}>
                {rw.cur == null ? <span className="muted">—</span> : rw.fmt(rw.cur)}
              </span>
              <span className="tnum muted" style={COLUMN.before}>
                {rw.prev == null ? '—' : rw.fmt(rw.prev)}
              </span>
              <span style={COLUMN.change}>
                <Delta cur={rw.cur} prev={rw.prev} digits={rw.digits} />
              </span>
            </div>
          ))}

          {cur.habits.length > 0 && (
            <div style={{ marginTop: '0.6rem' }}>
              <WidgetLabel>{t('insights.habits')}</WidgetLabel>
              {cur.habits.map((h, i) => (
                <div key={h.name} className="row" style={{ padding: '0.35rem 0' }}>
                  <span style={COLUMN.name}>{h.name}</span>
                  <span className="tnum" style={COLUMN.now}>{h.done}/{h.days}</span>
                  <span className="tnum muted" style={COLUMN.before}>
                    {prev.habits[i] ? `${prev.habits[i].done}/${prev.habits[i].days}` : '—'}
                  </span>
                  <span style={COLUMN.change} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---- Training-day splits ---- */}
      {areas.includes('training') && corr?.training_splits.length > 0 && (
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

          {pairs.length === 0 ? (
            <p className="muted" style={{ textAlign: 'center', padding: '1rem 0' }}>
              {t('insights.corr.empty')}
            </p>
          ) : (
            <>
              {pairs.map((p, i) => (
                <button
                  key={`${p.label_a}-${p.label_b}`}
                  onClick={() => setSelected(i)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%',
                    background: i === selected ? 'color-mix(in srgb, var(--color-text) 6%, transparent)' : 'transparent',
                    border: 'none', boxShadow: 'none', borderRadius: 10,
                    padding: '0.45rem 0.6rem', minHeight: 0,
                    color: 'var(--color-text)', fontWeight: 400, textAlign: 'left',
                  }}
                >
                  <span style={COLUMN.name}>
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
                        stroke={AXIS} fontSize={11} tickLine={false} axisLine={false}
                        domain={['auto', 'auto']}
                      />
                      <YAxis
                        type="number" dataKey="b" name={seriesName(pair.label_b)}
                        stroke={AXIS} fontSize={11} tickLine={false} axisLine={false}
                        domain={['auto', 'auto']}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        cursor={{ stroke: 'color-mix(in srgb, var(--color-text) 20%, transparent)' }}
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
