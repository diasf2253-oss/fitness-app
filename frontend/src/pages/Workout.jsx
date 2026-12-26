/**
 * Workout page (Phase 1b) — the most important screen, optimised for phone use.
 *
 * Three states:
 *   1. No active session  → Start screen (empty workout or pick a routine)
 *   2. Active session     → live logging UI (exercises, sets, rest timer)
 *   3. Finished           → summary (duration, volume, PRs)
 *
 * Persistence: every change is written to the DB immediately, so closing the
 * tab mid-workout is safe — on reload we fetch the in-progress session back.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import ExercisePicker from '../components/training/ExercisePicker'
import { ExerciseThumb } from '../components/training/ExerciseMedia'
import RestTimer from '../components/training/RestTimer'
import * as restTimer from '../components/training/restTimerLogic'
import { tick } from '../lib/haptics'
import { scheduleRest, cancelRest } from '../lib/push'
import RestAlertsPrompt from '../components/training/RestAlertsPrompt'
import { RankBadge, rankAccent, useExerciseRanks } from '../components/training/RankBadge'
import { Loading, ErrorBox } from '../components/ui/States'
import { playWorkoutComplete, playRestOver } from '../lib/audio'
import { parseDecimal } from '../lib/num'
import WidgetLabel from '../components/ui/WidgetLabel'
import RankEmblem, { overallRank } from '../components/training/RankEmblem'
import { confirmAction } from '../components/ui/ConfirmSheet'
import TrainingSummary from '../components/training/TrainingSummary'
import { useWorkoutBackdrop } from '../components/backdrop/AreaBackdrop'
import { useT } from '../i18n/I18nProvider'

// Next-session notes (surfaced from last time) + composer for the next session.
function SessionNotes({ session }) {
  const { t } = useT()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [added, setAdded] = useState(false)
  const notes = session.next_session_notes || []
  const canAdd = !!session.routine_id

  async function addNote() {
    if (!text.trim()) return
    setSaving(true)
    try {
      await apiFetch(`/api/routines/${session.routine_id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ text: text.trim(), created_in_session_id: session.id }),
      })
      setText(''); setAdded(true); setTimeout(() => setAdded(false), 2000)
    } catch (_) { /* non-critical */ } finally { setSaving(false) }
  }

  if (notes.length === 0 && !canAdd) return null
  return (
    <div className="card" style={{ margin: '1rem 0 0', borderLeft: '3px solid var(--color-accent)' }}>
      {notes.length > 0 && (
        <>
          <WidgetLabel>{t('workout.notes.fromLast')}</WidgetLabel>
          {notes.map(n => (
            <p key={n.id} style={{ fontSize: '0.9rem', margin: '0.35rem 0' }}>• {n.text}</p>
          ))}
        </>
      )}
      {canAdd && (
        <div className="row" style={{ gap: '0.5rem', marginTop: notes.length ? '0.7rem' : 0 }}>
          <input value={text} onChange={e => setText(e.target.value)}
            placeholder={t('workout.notes.placeholder')} style={{ flex: 1 }} />
          <button className="secondary" onClick={addNote} disabled={saving || !text.trim()} style={{ minWidth: 70 }}>
            {added ? '✓' : t('workout.notes.add')}
          </button>
        </div>
      )}
    </div>
  )
}

export default function Workout() {
  const location = useLocation()
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [summary, setSummary] = useState(null)  // set when workout finished

  // On mount: if Routines passed a sessionId, load it; else look for an active session
  useEffect(() => {
    const passedId = location.state?.sessionId
    const loader = passedId
      ? apiFetch(`/api/sessions/${passedId}`)
      : apiFetch('/api/sessions/active')
    loader
      .then(s => setSession(s))           // may be null (no active session)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [location.state])

  // Re-fetch the session from the DB (after any structural change)
  const refresh = useCallback(async () => {
    if (!session) return
    try {
      const fresh = await apiFetch(`/api/sessions/${session.id}`)
      setSession(fresh)
    } catch (err) {
      setError(err.message)
    }
  }, [session])

  useWorkoutBackdrop(Boolean(session) && !summary)

  if (loading) return <div className="page"><Loading /></div>

  if (summary) {
    return <WorkoutSummary summary={summary} onDone={() => { setSummary(null); setSession(null) }} />
  }

  if (!session) {
    return <StartScreen onStarted={setSession} setError={setError} error={error} />
  }

  return (
    <ActiveSession
      session={session}
      setSession={setSession}
      refresh={refresh}
      onFinish={setSummary}
      error={error}
      setError={setError}
    />
  )
}

// ---------------------------------------------------------------------------
// Start screen
// ---------------------------------------------------------------------------

/** Overall-rank button at the top of the Workout tab → opens the Ranks page. */
function RankButton() {
  const { t, term } = useT()
  const [overall, setOverall] = useState(undefined)   // undefined = loading
  useEffect(() => {
    let alive = true
    apiFetch('/api/ranks')
      .then(d => { if (alive) setOverall(overallRank(d)) })
      .catch(() => { if (alive) setOverall(null) })
    return () => { alive = false }
  }, [])
  if (overall === undefined) return <div className="rank-button rank-button-skeleton" aria-hidden="true" />
  return (
    <Link to="/ranks" className="rank-button" aria-label={t('workout.rank.aria', { rank: overall ? `${term('ranks.tiers', overall.tier)} ${overall.division}` : t('ranks.unranked') })}>
      <RankEmblem tier={overall?.tier} division={overall?.division} color={overall?.color} size={52} />
      <span className="rank-button-text">
        <WidgetLabel>{t('workout.rank.label')}</WidgetLabel>
        <span className="rank-button-tier" style={{ color: overall?.color }}>
          {overall ? `${term('ranks.tiers', overall.tier)} ${overall.division}` : t('ranks.unranked')}
        </span>
      </span>
      <span className="rank-button-cta">{t('workout.rank.cta')}</span>
    </Link>
  )
}

function StartScreen({ onStarted, setError, error }) {
  const { t, fmtDate } = useT()
  const [routines, setRoutines] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    apiFetch('/api/routines')
      .then(setRoutines)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [setError])

  async function start(routine) {
    tick()
    try {
      const body = routine
        ? { name: routine.name, routine_id: routine.id }
        : { name: t('workout.start.defaultName', { date: fmtDate(new Date(), { day: 'numeric', month: 'numeric', year: 'numeric' }) }) }
      const session = await apiFetch('/api/sessions', { method: 'POST', body: JSON.stringify(body) })
      onStarted(session)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="page">
      <h1>{t('workout.start.title', { em: <em>{t('workout.start.titleEm')}</em> })}</h1>
      <ErrorBox error={error} />

      <RankButton />
      <TrainingSummary />

      <button onClick={() => start(null)} style={{ width: '100%', marginBottom: '1rem' }}>
        {t('workout.start.empty')}
      </button>

      <h3 className="on-scene">{t('workout.start.fromRoutine')}</h3>
      {loading && <Loading />}
      {routines.length > 0 && (
        <div className="list-group" style={{ marginTop: '0.5rem' }}>
          {routines.map(r => (
            <button key={r.id} className="list-row" onClick={() => start(r)}>
              <span className="list-row-label">{r.name}</span>
              <span className="list-row-meta">{t('workout.start.exCount', { n: r.exercises.length })}</span>
              <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true" className="set-chevron">
                <path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Active session
// ---------------------------------------------------------------------------

function ActiveSession({ session, setSession, refresh, onFinish, error, setError }) {
  const { t } = useT()
  const [showPicker, setShowPicker] = useState(false)
  // Active rest timer (restTimerLogic state) or null. Restored from
  // localStorage so a reload / iOS killing the page doesn't lose it.
  const [rest, setRestState] = useState(() => restTimer.restore(restTimer.load(), session.id))
  const [alertFailed, setAlertFailed] = useState(false)  // rest alerts are on, but this one wasn't booked
  const [restKey, setRestKey] = useState(0)              // bumped only when a set completes, to (re)start the timer
  const [restByExercise, setRestByExercise] = useState({})  // exercise_id -> rest seconds (from routine)
  const [targetsByExercise, setTargetsByExercise] = useState({})  // exercise_id -> {sets, rep_low, rep_high, rir}
  const exerciseRanks = useExerciseRanks()   // exercise_id -> rank (colour + tier)
  const [brands, setBrands] = useState({})   // exercise_uuid -> machine brand
  const [defaultRest, setDefaultRest] = useState(120)       // settings.default_rest_seconds
  const [elapsed, setElapsed] = useState('')
  const [renaming, setRenaming] = useState(false)
  const navigate = useNavigate()

  // The configurable default rest duration (used when a routine has none).
  useEffect(() => {
    apiFetch('/api/settings')
      .then(s => { setDefaultRest(s.default_rest_seconds ?? 120); setBrands(s.exercise_brands || {}) })
      .catch(() => {})  // non-critical; 120s fallback applies
  }, [])

  // Give the workout a custom name (tap the title). Optimistic + PATCH.
  async function renameSession(newName) {
    const name = (newName || '').trim()
    setRenaming(false)
    if (!name || name === session.name) return
    setSession(s => ({ ...s, name }))
    try {
      await apiFetch(`/api/sessions/${session.id}`, {
        method: 'PATCH', body: JSON.stringify({ name }),
      })
    } catch (err) {
      setError(err.message)
    }
  }

  // If the session came from a routine, fetch per-exercise rest seconds
  useEffect(() => {
    if (!session.routine_id) return
    apiFetch(`/api/routines/${session.routine_id}`)
      .then(routine => {
        const rest = {}
        const targets = {}
        routine.exercises.forEach(re => {
          rest[re.exercise_id] = re.rest_seconds
          targets[re.exercise_id] = {
            sets: re.target_sets, rep_low: re.target_rep_low,
            rep_high: re.target_rep_high, rir: re.target_rir,
            planned: re.planned_sets || null,
          }
        })
        setRestByExercise(rest)
        setTargetsByExercise(targets)
      })
      .catch(() => {})  // non-critical; default rest applies
  }, [session.routine_id])

  // Live elapsed-time clock in the header
  useEffect(() => {
    const started = new Date(session.started_at + 'Z')  // backend stores UTC naive
    const tick = () => {
      const sec = Math.max(0, Math.floor((Date.now() - started.getTime()) / 1000))
      const m = Math.floor(sec / 60)
      const s = sec % 60
      setElapsed(`${m}:${String(s).padStart(2, '0')}`)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [session.started_at])

  function restForExercise(exerciseId) {
    // The routine's rest time beats the global default. (The timer no longer
    // learns a per-exercise habit — the ±15 controls that taught it are gone.)
    return restByExercise[exerciseId] ?? defaultRest
  }

  // Start (or restart) the rest timer for a given exercise. Bumping restKey
  // remounts the timer so it counts down from the full duration again.
  function startRest(exerciseId) {
    const seconds = restForExercise(exerciseId)
    setRest(restTimer.start(session.id, seconds))
    setRestKey(k => k + 1)
    bookAlert(seconds)   // the lock-screen alert (if turned on)
  }

  async function bookAlert(seconds) {
    setAlertFailed(false)
    setAlertFailed(!(await scheduleRest(seconds, restAlertText())))
  }

  // Words for the push notification, in the user's language (the server
  // doesn't know it).
  function restAlertText() {
    return { title: t('restTimer.complete'), body: t('restTimer.nextSet') }
  }

  // Pause cancels the pending alert; resume books a new one for what's left.
  function changeRest(next) {
    setRest(next)
    if (restTimer.isPaused(next)) cancelRest()
    else bookAlert(restTimer.remainingFrom(next))
  }

  // Rest ran out while the app was on screen: play the cue. Coming back to
  // the app long after it ended stays quiet — the push already told you.
  function restDone() {
    if (rest?.endsAt && Date.now() - rest.endsAt < 3000) playRestOver()
  }

  function closeRest() {
    // An already-finished rest has fired its alert; nothing to cancel.
    if (rest && restTimer.remainingFrom(rest) > 0) cancelRest()
    setRest(null)
  }

  // Every change to the rest timer is saved, so it survives a reload.
  function setRest(next) {
    restTimer.save(next)
    setRestState(next)
  }

  // Add an exercise mid-workout
  async function addExercise(ex) {
    setShowPicker(false)
    try {
      await apiFetch(`/api/sessions/${session.id}/exercises`, {
        method: 'POST',
        body: JSON.stringify({
          exercise_id: ex.id,
          position: session.exercises.length,
          sets: [{ set_number: 1, weight_kg: 0, reps: 0 }],
        }),
      })
      refresh()
    } catch (err) {
      setError(err.message)
    }
  }

  async function removeExercise(seId) {
    if (!(await confirmAction({
      title: t('workout.remove.title'), message: t('workout.remove.message'),
      confirmLabel: t('workout.remove.confirm'), danger: true,
    }))) return
    try {
      await apiFetch(`/api/sessions/${session.id}/exercises/${seId}`, { method: 'DELETE' })
      refresh()
    } catch (err) {
      setError(err.message)
    }
  }

  async function finishWorkout() {
    tick()
    if (!(await confirmAction({
      title: t('workout.finish.title'), message: t('workout.finish.message'),
      confirmLabel: t('workout.finish.confirm'),
    }))) return
    try {
      const nowUtc = new Date().toISOString().slice(0, 19)  // naive UTC for backend
      await apiFetch(`/api/sessions/${session.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ended_at: nowUtc }),
      })
      closeRest()
      const stats = await apiFetch(`/api/stats/session/${session.id}/summary`)
      onFinish(stats)
    } catch (err) {
      setError(err.message)
    }
  }

  async function cancelWorkout() {
    if (!(await confirmAction({
      title: t('workout.discard.title'), message: t('workout.discard.message'),
      confirmLabel: t('workout.discard.confirm'), danger: true,
    }))) return
    try {
      await apiFetch(`/api/sessions/${session.id}`, { method: 'DELETE' })
      closeRest()
      setSession(null)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="page">
      {/* Sticky: name, clock and Finish stay reachable mid-session */}
      <div className="workout-header">
        <div>
          {renaming ? (
            <input
              autoFocus defaultValue={session.name}
              onBlur={e => renameSession(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') e.target.blur()
                if (e.key === 'Escape') setRenaming(false)
              }}
              aria-label={t('workout.nameAria')}
              style={{ fontSize: '1.5rem', fontWeight: 600, padding: '0.15rem 0.35rem', margin: 0, maxWidth: '100%' }}
            />
          ) : (
            <h1
              onClick={() => setRenaming(true)}
              title={t('workout.renameHint')}
              style={{ cursor: 'pointer', margin: 0 }}
            >
              {session.name}
            </h1>
          )}
          <span className="muted tnum" style={{ fontSize: '0.78rem' }}>{t('workout.elapsed', { time: elapsed })}</span>
        </div>
        <span className="spacer" />
        <button onClick={finishWorkout}>{t('workout.finish.button')}</button>
      </div>

      <ErrorBox error={error} />

      <RestAlertsPrompt />
      {rest && alertFailed && (
        <p role="status" className="muted" style={{ fontSize: '0.85rem', margin: '0.6rem 0 0' }}>
          {t('push.scheduleFailed')}
        </p>
      )}

      <SessionNotes session={session} />

      <div className="col" style={{ gap: '1rem', marginTop: '1rem' }}>
        {session.exercises.map(se => (
          <ExerciseCard
            key={se.id}
            sessionId={session.id}
            se={se}
            onChanged={refresh}
            onRemove={() => removeExercise(se.id)}
            onSetCompleted={() => startRest(se.exercise_id)}
            target={targetsByExercise[se.exercise_id]}
            rank={exerciseRanks[se.exercise_id]}
            brand={brands[se.exercise.uuid]}
            setError={setError}
          />
        ))}
      </div>

      {session.exercises.length === 0 && (
        <p className="muted" style={{ textAlign: 'center', padding: '1rem' }}>
          {t('workout.noExercises')}
        </p>
      )}

      <button className="secondary" onClick={() => setShowPicker(true)} style={{ width: '100%', marginTop: '1rem' }}>
        {t('workout.addExercise')}
      </button>

      <button className="danger" onClick={cancelWorkout} style={{ width: '100%', marginTop: '0.75rem' }}>
        {t('workout.discardButton')}
      </button>

      {showPicker && <ExercisePicker onSelect={addExercise} onClose={() => setShowPicker(false)} />}

      {rest && (
        <RestTimer
          key={restKey}             // stable across re-renders; only changes when a set completes
          timer={rest}
          onChange={changeRest}
          onDone={restDone}
          onClose={closeRest}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Exercise card with set rows
// ---------------------------------------------------------------------------

/** Rep range for the target badge: taken from the planned sets when the
 *  routine has a per-set plan, otherwise the stored rep_low–rep_high. */
function plannedRepRange(target) {
  const reps = (target.planned || []).map(p => p?.reps).filter(r => r != null)
  if (reps.length) {
    const lo = Math.min(...reps)
    const hi = Math.max(...reps)
    return lo === hi ? String(lo) : `${lo}–${hi}`
  }
  return `${target.rep_low}–${target.rep_high}`
}

function ExerciseCard({ sessionId, se, onChanged, onRemove, onSetCompleted, target, rank, brand, setError }) {
  const { t, term } = useT()
  const [prevSets, setPrevSets] = useState([])

  // Fetch what was lifted last time, to pre-fill placeholders
  useEffect(() => {
    apiFetch(`/api/sessions/${sessionId}/previous-sets/${se.exercise_id}`)
      .then(setPrevSets)
      .catch(() => {})
  }, [sessionId, se.exercise_id])

  // Look up the previous set by set_number for a placeholder hint
  function prevFor(setNumber) {
    return prevSets.find(p => p.set_number === setNumber)
  }

  async function addSet() {
    try {
      const nextNum = se.sets.length + 1
      await apiFetch(`/api/sessions/${sessionId}/exercises/${se.id}/sets`, {
        method: 'POST',
        body: JSON.stringify({ set_number: nextNum, weight_kg: 0, reps: 0 }),
      })
      onChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  async function deleteSet(setId) {
    try {
      await apiFetch(`/api/sessions/${sessionId}/exercises/${se.id}/sets/${setId}`, { method: 'DELETE' })
      onChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="card" style={{ margin: 0, ...rankAccent(rank) }}>
      <div className="row" style={{ gap: '0.5rem' }}>
        <ExerciseThumb exercise={se.exercise} />
        <h3 style={{ flex: 1, minWidth: 0, margin: 0 }}>{se.exercise.name}</h3>
        <RankBadge rank={rank} />
        <button className="secondary" style={{ minWidth: 40, padding: '0.3rem 0.5rem' }} onClick={onRemove}>✕</button>
      </div>
      <div className="muted" style={{ fontSize: '0.75rem', marginBottom: '0.5rem' }}>
        {term('muscles', se.exercise.primary_muscle)}{se.exercise.equipment ? ` · ${term('equipment', se.exercise.equipment)}` : ''}
        {brand ? ` · ${brand}` : ''}
      </div>
      {target && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.5rem' }}>
          <span className="badge">{target.sets}×{plannedRepRange(target)}</span>
          {target.rir != null && <span className="badge">RIR {target.rir}</span>}
        </div>
      )}

      {/* Column headers */}
      <div className="row" style={{ fontSize: '0.7rem', color: 'var(--color-muted)', padding: '0 0.25rem', gap: '0.4rem' }}>
        <span style={{ width: 28, textAlign: 'center' }}>{t('workout.cols.set')}</span>
        <span style={{ flex: 1 }}>{t('workout.cols.kg')}</span>
        <span style={{ flex: 1 }}>{t('workout.cols.reps')}</span>
        <span style={{ width: 48, textAlign: 'center' }}>RIR</span>
        <span style={{ width: 44, textAlign: 'center' }}>✓</span>
        <span style={{ width: 30 }} />
      </div>

      <div className="col" style={{ gap: '0.4rem', marginTop: '0.25rem' }}>
        {se.sets.map(set => (
          <SetRow
            key={set.id}
            sessionId={sessionId}
            seId={se.id}
            set={set}
            prev={prevFor(set.set_number)}
            planned={target?.planned?.[set.set_number - 1]}
            onChanged={onChanged}
            onCompleted={onSetCompleted}
            onDelete={() => deleteSet(set.id)}
            setError={setError}
          />
        ))}
      </div>

      <button className="secondary" onClick={addSet} style={{ width: '100%', marginTop: '0.5rem', padding: '0.4rem' }}>
        {t('workout.addSet')}
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Single set row — weight, reps, RIR, warmup, complete checkbox
// ---------------------------------------------------------------------------

export function SetRow({ sessionId, seId, set, prev, planned, onChanged, onCompleted, onDelete, setError }) {
  const { t, fmtNumber } = useT()
  const kgHint = v => fmtNumber(v, { useGrouping: false })
  // Local input state. Initialise from the set; if untouched (0) leave blank
  // so the previous-session value shows as a placeholder.
  const [weight, setWeight] = useState(set.weight_kg || '')
  const [reps, setReps] = useState(set.reps || '')
  const [rir, setRir] = useState(set.rir ?? '')
  const [completed, setCompleted] = useState(set.is_completed)
  const [isWarmup, setIsWarmup] = useState(set.is_warmup)

  const base = `/api/sessions/${sessionId}/exercises/${seId}/sets/${set.id}`

  // Persist a partial update to the DB
  async function patch(payload) {
    try {
      await apiFetch(base, { method: 'PATCH', body: JSON.stringify(payload) })
    } catch (err) {
      setError(err.message)
    }
  }

  // Save weight/reps/rir on blur (avoids a request per keystroke)
  function saveField() {
    patch({
      weight_kg: parseDecimal(weight) ?? 0,
      reps: reps === '' ? 0 : Number(reps),
      rir: rir === '' ? null : Number(rir),
    })
  }

  async function toggleComplete() {
    const next = !completed
    if (next) tick()   // must run inside the tap, before any await (iOS)
    setCompleted(next)
    // A blank field commits whatever the placeholder showed: the routine's
    // plan if there is one, else last session's value. Nothing is logged until
    // the lifter types or ticks — see the placeholders above.
    const fallbackW = planned?.weight_kg ?? prev?.weight_kg ?? 0
    const fallbackR = planned?.reps ?? prev?.reps ?? 0
    const w = parseDecimal(weight) ?? fallbackW
    const r = reps === '' ? fallbackR : Number(reps)
    if (weight === '' && fallbackW) setWeight(fallbackW)
    if (reps === '' && fallbackR) setReps(fallbackR)
    await patch({
      weight_kg: w,
      reps: r,
      rir: rir === '' ? (planned?.rir ?? null) : Number(rir),
      is_completed: next,
      is_warmup: isWarmup,
    })
    if (next) onCompleted()   // start rest timer
    onChanged()
  }

  async function toggleWarmup() {
    const next = !isWarmup
    setIsWarmup(next)
    await patch({ is_warmup: next })
  }

  const rowBg = completed
    ? 'var(--tint-success)'
    : 'transparent'

  return (
    <div
      className="row"
      style={{ gap: '0.4rem', background: rowBg, borderRadius: 10, padding: '0.2rem 0.25rem', transition: 'background 0.2s var(--ease)' }}
    >
      {/* Set number — tap to toggle warmup. 44px controls: gym thumbs. */}
      <button
        onClick={toggleWarmup}
        title={t('workout.set.warmupHint')}
        className="secondary"
        style={{
          width: 28, minWidth: 28, height: 44, minHeight: 44, padding: 0,
          fontSize: '0.8rem',
          color: isWarmup ? 'var(--color-warning)' : 'var(--color-text)',
          background: 'transparent', border: 'none',
        }}
      >
        {isWarmup ? t('workout.set.warmupShort') : set.set_number}
      </button>

      <input
        style={{ flex: 1, minHeight: 44, textAlign: 'center' }}
        type="text" inputMode="decimal" aria-label={t('workout.set.weightAria')}
        placeholder={planned?.weight_kg != null ? kgHint(planned.weight_kg)
                     : prev ? kgHint(prev.weight_kg) : '0'}
        value={weight}
        onChange={e => setWeight(e.target.value)}
        onBlur={saveField}
      />
      <input
        style={{ flex: 1, minHeight: 44, textAlign: 'center' }}
        type="number" inputMode="numeric" aria-label={t('workout.set.repsAria')}
        placeholder={planned?.reps != null ? String(planned.reps)
                     : prev ? String(prev.reps) : '0'}
        value={reps}
        onChange={e => setReps(e.target.value)}
        onBlur={saveField}
      />
      <input
        style={{ width: 48, minHeight: 44, textAlign: 'center', padding: '0.3rem' }}
        type="number" inputMode="numeric" aria-label="RIR"
        placeholder={planned?.rir != null ? String(planned.rir) : '–'}
        value={rir}
        onChange={e => setRir(e.target.value)}
        onBlur={saveField}
      />
      <button
        onClick={toggleComplete}
        aria-label={completed ? t('workout.set.markIncomplete') : t('workout.set.markComplete')}
        style={{
          width: 44, minWidth: 44, height: 44, minHeight: 44, padding: 0,
          background: completed ? 'var(--color-success)' : 'var(--color-surface2)',
          color: completed ? 'var(--color-on-primary)' : 'var(--color-text)',
          fontSize: '1.05rem', boxShadow: 'none',
          transition: 'background 0.18s var(--ease), color 0.18s var(--ease)',
        }}
      >
        ✓
      </button>
      {/* Delete this set — muted and slim to avoid mis-taps next to ✓ */}
      <button
        onClick={onDelete}
        title={t('workout.set.delete')}
        aria-label={t('workout.set.delete')}
        style={{
          width: 30, minWidth: 30, height: 44, minHeight: 44, padding: 0,
          background: 'transparent', border: 'none', boxShadow: 'none',
          color: 'var(--color-muted)', fontSize: '0.95rem',
        }}
      >
        ✕
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Finished-workout summary
// ---------------------------------------------------------------------------

function WorkoutSummary({ summary, onDone }) {
  const navigate = useNavigate()
  const { t, term, fmtNumber } = useT()

  // Celebrate the finish once, when the summary first appears.
  useEffect(() => { playWorkoutComplete() }, [])

  return (
    <div className="page">
      <h1>{t('workout.summary.title', { em: <em>{t('workout.summary.titleEm')}</em> })}</h1>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-around', textAlign: 'center' }}>
          <div>
            <div className="stat-num" style={{ fontSize: '2.1rem' }}>{summary.duration_minutes ?? 0}</div>
            <div className="muted label-cap" style={{ fontSize: '0.8125rem', letterSpacing: 0 }}>{t('workout.summary.minutes')}</div>
          </div>
          <div>
            <div className="stat-num" style={{ fontSize: '2.1rem' }}>{fmtNumber(summary.total_volume_kg)}</div>
            <div className="muted label-cap" style={{ fontSize: '0.8125rem', letterSpacing: 0 }}>{t('workout.summary.volume')}</div>
          </div>
          <div>
            <div className="stat-num" style={{ fontSize: '2.1rem' }}>{summary.completed_sets}</div>
            <div className="muted label-cap" style={{ fontSize: '0.8125rem', letterSpacing: 0 }}>{t('workout.summary.sets')}</div>
          </div>
        </div>
      </div>

      {summary.prs_hit.length > 0 ? (
        <div className="card">
          <h2>{t('workout.summary.newPrs', { em: <em>({summary.prs_hit.length})</em> })}</h2>
          <div className="col" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
            {summary.prs_hit.map((pr, i) => (
              <div key={i} className="row">
                <div style={{ flex: 1 }}>
                  <strong>{pr.exercise_name}</strong>
                  <div className="muted" style={{ fontSize: '0.8rem' }}>{term('prsLong', pr.kind)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="text-success" style={{ fontWeight: 700 }}>{pr.value}</span>
                  {pr.previous_best != null && (
                    <div className="muted" style={{ fontSize: '0.75rem' }}>{t('workout.summary.prev', { value: pr.previous_best })}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card">
          <p className="muted" style={{ textAlign: 'center' }}>{t('workout.summary.noPrs')}</p>
        </div>
      )}

      <button onClick={() => { onDone(); navigate('/history') }} style={{ width: '100%' }}>
        {t('workout.summary.viewHistory')}
      </button>
      <button className="secondary" onClick={onDone} style={{ width: '100%', marginTop: '0.5rem' }}>
        {t('common.done')}
      </button>
    </div>
  )
}
