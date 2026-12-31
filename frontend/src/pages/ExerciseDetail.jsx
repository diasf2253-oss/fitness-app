/**
 * ExerciseDetail page (Phase 1d).
 * - Current PRs for the exercise
 * - Charts (Recharts): estimated 1RM over time, total volume per session
 * - Full history of working sets per session
 */
import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { apiFetch } from '../lib/api'
import { ErrorBox, EmptyState } from '../components/ui/States'
import { PageSkeleton } from '../components/loading/Skeleton'
import { ExerciseHowTo } from '../components/training/ExerciseMedia'
import { RankBadge, useExerciseRanks } from '../components/training/RankBadge'
import { useT } from '../i18n/I18nProvider'

export default function ExerciseDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { t, term, fmtNumber, fmtDate } = useT()
  const rank = useExerciseRanks()[id]
  const [exercise, setExercise] = useState(null)
  const [pr, setPr] = useState(null)
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    Promise.all([
      apiFetch(`/api/exercises/${id}`),
      apiFetch(`/api/stats/prs/${id}`),
      apiFetch(`/api/stats/exercise/${id}/history`),
    ])
      .then(([ex, prData, hist]) => {
        setExercise(ex)
        setPr(prData)
        setHistory(hist)
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [id])

  const day = iso => fmtDate(iso, { day: 'numeric', month: 'short' })

  if (loading) return <PageSkeleton />

  return (
    <div className="page">
      <div className="row">
        <button className="secondary" onClick={() => navigate(-1)}>{t('log.back')}</button>
        <span className="spacer" />
      </div>

      <ErrorBox error={error} />

      {exercise && (
        <>
          <h1 style={{ marginTop: '0.5rem' }}>{exercise.name}</h1>
          <p className="muted">
            {term('muscles', exercise.primary_muscle)}{exercise.equipment ? ` · ${term('equipment', exercise.equipment)}` : ''}
          </p>
          {rank && <p className="muted">{rank.ranked ? <RankBadge rank={rank} /> : t(`ranks.reason.${rank.reason}`)}</p>}
          {exercise.media_slug && <div className="card"><ExerciseHowTo exercise={exercise} /></div>}
        </>
      )}

      {/* PRs */}
      {pr ? (
        <div className="card">
          <h2>{t('exDetail.prsTitle')}</h2>
          <div className="row" style={{ justifyContent: 'space-around', textAlign: 'center', marginTop: '0.5rem' }}>
            <div>
              <div className="stat-num" style={{ fontSize: '1.8rem' }}>{fmtNumber(pr.heaviest_weight_kg)}</div>
              <div className="muted label-cap" style={{ fontSize: '0.8125rem', letterSpacing: 0 }}>{t('exDetail.heaviest')}</div>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: '1.8rem' }}>{fmtNumber(pr.best_estimated_1rm)}</div>
              <div className="muted label-cap" style={{ fontSize: '0.8125rem', letterSpacing: 0 }}>{t('exDetail.e1rm')}</div>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: '1.8rem' }}>{fmtNumber(pr.best_set_volume)}</div>
              <div className="muted label-cap" style={{ fontSize: '0.8125rem', letterSpacing: 0 }}>{t('exDetail.bestVol')}</div>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState>{t('exDetail.noSets')}</EmptyState>
      )}

      {/* Charts */}
      {history.length > 0 ? (
        <>
          <div className="card">
            <h3>{t('exDetail.e1rmChart')}</h3>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={history} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="color-mix(in srgb, var(--color-text) 7%, transparent)" />
                <XAxis dataKey="date" tickFormatter={day} stroke="var(--color-muted)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={v => fmtNumber(v)} stroke="var(--color-muted)" fontSize={11} domain={['auto', 'auto']} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={day} formatter={(v, name) => [fmtNumber(v), name]} contentStyle={{ background: 'var(--color-surface)', border: '1px solid color-mix(in srgb, var(--color-text) 12%, transparent)', borderRadius: 12, color: 'var(--color-text)' }} />
                <Line type="monotone" dataKey="estimated_1rm" stroke="var(--color-accent)" strokeWidth={2} dot={{ r: 3, fill: 'var(--color-accent)', strokeWidth: 0 }} name={t('exDetail.e1rmSeries')} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="card">
            <h3>{t('exDetail.volumeChart')}</h3>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={history} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="color-mix(in srgb, var(--color-text) 7%, transparent)" />
                <XAxis dataKey="date" tickFormatter={day} stroke="var(--color-muted)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={v => fmtNumber(v)} stroke="var(--color-muted)" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={day} formatter={(v, name) => [fmtNumber(v), name]} contentStyle={{ background: 'var(--color-surface)', border: '1px solid color-mix(in srgb, var(--color-text) 12%, transparent)', borderRadius: 12, color: 'var(--color-text)' }} cursor={{ fill: 'color-mix(in srgb, var(--color-text) 5%, transparent)' }} />
                <Bar dataKey="volume_kg" fill="var(--color-accent-2)" name={t('exDetail.volumeSeries')} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <EmptyState>{t('exDetail.noHistory')}</EmptyState>
      )}
    </div>
  )
}
