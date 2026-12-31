/**
 * Training · History: Workouts, Sports and Muscles (sets per week), picked at
 * the top and kept in the address (?view=).
 * Workouts:
 * - Reverse-chronological list of sessions
 * - Phone: tap a session to expand its detail inline (accordion)
 * - Laptop (≥1024px): two-pane — list left, sticky detail right,
 *   latest session selected automatically
 * - Link from each exercise to its ExerciseDetail page (charts)
 */
import React, { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { Loading, ErrorBox, EmptyState } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import { confirmAction } from '../components/ui/ConfirmSheet'
import SetList from '../components/training/SetList'
import SetsPerMuscle from '../components/training/SetsPerMuscle'
import SportsLog from '../components/training/SportsLog'
import { useT } from '../i18n/I18nProvider'
import { fmtDate as formatDay } from '../i18n'

// Format an ISO datetime (stored UTC, naive) into a friendly local string
function fmtDate(iso) {
  return formatDay(new Date(iso + 'Z'), { weekday: 'short', month: 'short', day: 'numeric' })
}

function durationMin(started, ended) {
  if (!ended) return null
  const mins = Math.round((new Date(ended) - new Date(started)) / 60000)
  return mins
}

// Matches the CSS .hist-grid breakpoint so exactly one detail mounts
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(
    () => window.matchMedia('(min-width: 1024px)').matches
  )
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = e => setIsDesktop(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return isDesktop
}

function Chevron({ open }) {
  return (
    <svg
      className={`chevron${open ? ' open' : ''}`}
      viewBox="0 0 24 24" width="16" height="16"
      fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  )
}

const PAGE = 100   // workouts loaded at a time
const VIEWS = ['workouts', 'sports', 'muscles']

export default function History() {
  const { t } = useT()
  const [params, setParams] = useSearchParams()
  const view = VIEWS.includes(params.get('view')) ? params.get('view') : VIEWS[0]
  return (
    <div className="page wide">
      <h1>{t('history.title')}</h1>
      <div className="segmented">
        {VIEWS.map(v => (
          <button key={v} type="button" aria-pressed={v === view}
            onClick={() => setParams(v === VIEWS[0] ? {} : { view: v }, { replace: true })}>
            {t(`history.views.${v}`)}
          </button>
        ))}
      </div>
      {view === 'workouts' ? <Workouts /> : view === 'sports' ? <SportsLog /> : <SetsPerMuscle />}
    </div>
  )
}

function Workouts() {
  const { t, fmtNumber } = useT()
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [more, setMore] = useState(false)   // there may be older ones
  const [loadingMore, setLoadingMore] = useState(false)
  const isDesktop = useIsDesktop()

  useEffect(() => {
    apiFetch(`/api/sessions?limit=${PAGE}`)
      .then(list => { setSessions(list); setMore(list.length === PAGE) })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  async function loadMore() {
    setLoadingMore(true)
    try {
      const older = await apiFetch(`/api/sessions?limit=${PAGE}&offset=${sessions.length}`)
      // A workout added meanwhile shifts the pages: never list one twice
      setSessions(list => [...list, ...older.filter(o => !list.some(s => s.id === o.id))])
      setMore(older.length === PAGE)
    } catch (err) {
      setError(err.message)
    }
    setLoadingMore(false)
  }

  // Desktop two-pane: the latest session is selected by default
  useEffect(() => {
    if (isDesktop && selectedId === null && sessions.length > 0) {
      setSelectedId(sessions[0].id)
    }
  }, [isDesktop, selectedId, sessions])

  const selected = sessions.find(s => s.id === selectedId)

  async function deleteSession(s) {
    if (!(await confirmAction({
      title: t('history.deleteTitle', { name: s.name }),
      message: t('history.deleteMessage', { date: fmtDate(s.started_at) }),
      confirmLabel: t('history.deleteConfirm'), danger: true,
    }))) return
    try {
      await apiFetch(`/api/sessions/${s.id}`, { method: 'DELETE' })
      setSessions(list => list.filter(x => x.id !== s.id))
      if (selectedId === s.id) setSelectedId(null)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <>
      <ErrorBox error={error} />
      {loading && <Skeleton kind="list" />}

      {!loading && sessions.length === 0 && (
        <EmptyState>{t('history.empty')}</EmptyState>
      )}

      {sessions.length > 0 && (
        <div className="hist-grid">
          <div className="col" style={{ gap: '0.5rem' }}>
            {sessions.map(s => {
              const isSelected = selectedId === s.id
              return (
                <div
                  key={s.id}
                  className={`card card-interactive${isSelected ? ' selected' : ''}`}
                  style={{ margin: 0 }}
                  onClick={() => setSelectedId(isDesktop ? s.id : (isSelected ? null : s.id))}
                >
                  <div className="row">
                    <div style={{ flex: 1 }}>
                      <strong>{s.name}</strong>
                      <div className="muted" style={{ fontSize: '0.8rem' }}>
                        {fmtDate(s.started_at)}
                        {s.ended_at
                          ? t('history.minutes', { n: fmtNumber(durationMin(s.started_at, s.ended_at)) })
                          : <span className="text-warning">{t('history.inProgress')}</span>}
                      </div>
                    </div>
                    <button
                      className="secondary" aria-label={t('history.deleteAria', { name: s.name })} title={t('history.deleteHint')}
                      style={{ minWidth: 44, padding: '0.25rem 0.5rem', color: 'var(--color-danger)' }}
                      onClick={e => { e.stopPropagation(); deleteSession(s) }}
                    >
                      🗑
                    </button>
                    <Chevron open={isSelected} />
                  </div>

                  {/* Phone: detail expands inline under the selected card */}
                  {isSelected && !isDesktop && <SessionDetail sessionId={s.id} />}
                </div>
              )
            })}
            {more && (
              <button className="secondary" onClick={loadMore} disabled={loadingMore} style={{ width: '100%' }}>
                {loadingMore ? t('common.loading') : t('history.older')}
              </button>
            )}
          </div>

          {/* Laptop: detail rides in a sticky right pane */}
          {isDesktop && (
            <aside className="hist-detail-pane">
              <div className="card" style={{ margin: 0 }}>
                {selected ? (
                  <>
                    <div className="row">
                      <h3 style={{ margin: 0, flex: 1 }}>{selected.name}</h3>
                      <span className="muted" style={{ fontSize: '0.8rem' }}>
                        {fmtDate(selected.started_at)}
                        {selected.ended_at && t('history.minutes', { n: fmtNumber(durationMin(selected.started_at, selected.ended_at)) })}
                      </span>
                    </div>
                    <SessionDetail sessionId={selected.id} />
                  </>
                ) : (
                  <p className="muted" style={{ textAlign: 'center', padding: '1rem 0' }}>
                    {t('history.select')}
                  </p>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </>
  )
}

/** Expanded detail — lazy-loads the full session. A finished workout can be
 *  corrected here: a mistyped weight, a forgotten tick, a missing set. */
export function SessionDetail({ sessionId }) {
  const { t, fmtNumber } = useT()
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(false)

  const load = useCallback(() => apiFetch(`/api/sessions/${sessionId}`)
    .then(setDetail)
    .catch(err => setError(err.message)), [sessionId])

  useEffect(() => {
    setDetail(null)
    setEditing(false)
    load()
  }, [load])

  if (error && !detail) return <ErrorBox error={error} />
  if (!detail) return <Loading label={t('history.loadingDetail')} />

  return (
    // Taps in here are for the sets, not for folding the card (phone)
    <div onClick={e => e.stopPropagation()}
      style={{ marginTop: '0.75rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', cursor: 'default' }}>
      <ErrorBox error={error} />
      {detail.exercises.length === 0 && <p className="muted">{t('history.noExercises')}</p>}
      {detail.exercises.map(se => {
        return (
          <div key={se.id} style={{ marginBottom: '0.75rem' }}>
            <Link
              to={`/exercise/${se.exercise_id}`}
              style={{ fontWeight: 600 }}
            >
              {se.exercise.name} ›
            </Link>
            {editing ? (
              <SetList sessionId={sessionId} se={se} onChanged={load} setError={setError} />
            ) : (
            <div className="col" style={{ gap: '0.15rem', marginTop: '0.25rem' }}>
              {se.sets.map(st => (
                <div key={st.id} className="muted" style={{ fontSize: '0.85rem' }}>
                  {st.is_warmup ? t('sets.warmup') : t('sets.set', { n: st.set_number })}: {fmtNumber(st.weight_kg)} kg × {st.reps}
                  {st.rpe != null && ` @ RPE ${fmtNumber(st.rpe)}`}
                  {st.is_completed ? ' ✓' : ''}
                </div>
              ))}
            </div>
            )}
          </div>
        )
      })}
      {detail.ended_at && detail.exercises.length > 0 && (
        <button className={editing ? undefined : 'secondary'} style={{ width: '100%' }}
          onClick={() => { if (editing) load(); setEditing(!editing) }}>
          {t(editing ? 'common.done' : 'history.editSets')}
        </button>
      )}
    </div>
  )
}
