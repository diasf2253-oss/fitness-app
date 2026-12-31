/**
 * The sets of one exercise: weight, reps, RIR, warm-up, done. Shared by the
 * running workout and by editing a finished one in History. Every change is
 * saved at once.
 */
import React, { useEffect, useRef, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { tick } from '../../lib/haptics'
import { exitTime } from '../../lib/motion'
import { parseDecimal } from '../../lib/num'
import { useT } from '../../i18n/I18nProvider'

// How long the exit animations in index.css (.fold-out) take
export const EXIT_MS = 220
const UNDO_MS = 8000

/** One past the highest number in use. Counting rows instead would repeat a
 *  number after a deletion. */
export const nextNumber = (rows, field, first) => Math.max(first - 1, ...rows.map(r => r[field])) + 1

/** Unfolds a list item that was just added and folds away one being deleted
 *  (.fold in index.css). `enter` only matters when it first appears. */
export function Fold({ enter, leave, gap, nodeRef, children }) {
  const [entered] = useState(enter)
  return (
    <div ref={nodeRef} className={`fold${entered ? ' fold-in' : ''}${leave ? ' fold-out' : ''}`} style={{ '--fold-gap': gap }}>
      <div className="fold-body">{children}</div>
    </div>
  )
}

/** Worth asking about, or offering back, when it goes: something was typed. */
export const hasNumbers = set => set.weight_kg > 0 || set.reps > 0

/** `prevSets` (last session) and `planned` (the routine) only fill placeholders. */
export default function SetList({ sessionId, se, prevSets = [], planned, onChanged, onCompleted, setError }) {
  const { t, fmtNumber } = useT()
  const [leaving, setLeaving] = useState([])   // ids of sets folding away
  const [deleted, setDeleted] = useState(null) // the last one deleted, while it can come back
  const known = useRef(new Set(se.sets.map(s => s.id)))
  const url = `/api/sessions/${sessionId}/exercises/${se.id}/sets`

  useEffect(() => {
    if (!deleted) return
    const id = setTimeout(() => setDeleted(null), UNDO_MS)
    return () => clearTimeout(id)
  }, [deleted])

  async function add(set) {
    tick()
    try {
      await apiFetch(url, { method: 'POST', body: JSON.stringify(set) })
      await onChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  async function deleteSet(set) {
    if (leaving.includes(set.id)) return   // a second tap while it folds away
    tick()
    setLeaving(ids => [...ids, set.id])
    try {
      // What was typed last may not be in `set` yet: ask for the saved one
      const saved = (await apiFetch(`/api/sessions/${sessionId}`))
        ?.exercises?.find(x => x.id === se.id)?.sets.find(x => x.id === set.id) ?? set
      await Promise.all([apiFetch(`${url}/${set.id}`, { method: 'DELETE' }), exitTime(EXIT_MS)])
      setDeleted(hasNumbers(saved) || saved.is_completed ? saved : null)
      await onChanged()
    } catch (err) {
      setError(err.message)
    }
    setLeaving(ids => ids.filter(id => id !== set.id))
  }

  function undo() {
    const { set_number, weight_kg, reps, rpe, rir, is_warmup, is_completed } = deleted
    setDeleted(null)
    add({ set_number, weight_kg, reps, rpe, rir, is_warmup, is_completed })
  }

  return (
    <>
      {/* Column headers */}
      <div className="row" style={{ fontSize: '0.7rem', color: 'var(--color-muted)', padding: '0 0.25rem', gap: '0.4rem' }}>
        <span style={{ width: 28, textAlign: 'center' }}>{t('workout.cols.set')}</span>
        <span style={{ flex: 1 }}>{t('workout.cols.kg')}</span>
        <span style={{ flex: 1 }}>{t('workout.cols.reps')}</span>
        <span style={{ width: 48, textAlign: 'center' }}>RIR</span>
        <span style={{ width: 44, textAlign: 'center' }}>✓</span>
        <span style={{ width: 30 }} />
      </div>

      <div>
        {se.sets.map((set, i) => (
          <Fold key={set.id} enter={!known.current.has(set.id)} leave={leaving.includes(set.id)} gap="0.3rem">
          <SetRow
            sessionId={sessionId}
            seId={se.id}
            set={set}
            number={i + 1}   // set_number can skip after a deletion
            prev={prevSets.find(p => p.set_number === set.set_number)}
            planned={planned?.[set.set_number - 1]}
            onChanged={onChanged}
            onCompleted={onCompleted}
            onDelete={() => deleteSet(set)}
            setError={setError}
          />
          </Fold>
        ))}
      </div>

      {deleted && (
        <div className="row" role="status" style={{ marginTop: '0.4rem', fontSize: '0.85rem' }}>
          <span className="muted" style={{ flex: 1 }}>
            {t('workout.set.deleted', { set: `${fmtNumber(deleted.weight_kg)} kg × ${deleted.reps}` })}
          </span>
          <button className="secondary" onClick={undo}>{t('workout.set.undo')}</button>
        </div>
      )}

      <button className="secondary" onClick={() => add({ set_number: nextNumber(se.sets, 'set_number', 1), weight_kg: 0, reps: 0 })}
        style={{ width: '100%', marginTop: '0.5rem' }}>
        {t('workout.addSet')}
      </button>
    </>
  )
}

export function SetRow({ sessionId, seId, set, number = set.set_number, prev, planned, onChanged, onCompleted, onDelete, setError }) {
  const { t, fmtNumber } = useT()
  const kgHint = v => fmtNumber(v, { useGrouping: false })
  // Local input state. Initialise from the set; if untouched (0) leave blank
  // so the previous-session value shows as a placeholder.
  const [weight, setWeight] = useState(set.weight_kg || '')
  const [reps, setReps] = useState(set.reps || '')
  const [rir, setRir] = useState(set.rir ?? '')
  const [completed, setCompleted] = useState(set.is_completed)
  const [isWarmup, setIsWarmup] = useState(set.is_warmup)
  const [justTicked, setJustTicked] = useState(false)   // ticked here, not already ticked on load

  const [needReps, setNeedReps] = useState(false)       // ticked without any reps
  const repsInput = useRef(null)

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
  async function saveField() {
    const values = {
      weight_kg: parseDecimal(weight) ?? 0,
      reps: reps === '' ? 0 : Number(reps),
      rir: rir === '' ? null : Number(rir),
    }
    // A done set with its reps wiped isn't done any more
    if (completed && !(values.reps > 0)) {
      values.is_completed = false
      setCompleted(false)
      setNeedReps(true)
    }
    await patch(values)
    if (completed) onChanged()   // correcting a ticked set changes its LP
  }

  async function toggleComplete() {
    const next = !completed
    // A blank field commits whatever the placeholder showed: the routine's
    // plan if there is one, else last session's value. Nothing is logged until
    // the lifter types or ticks — see the placeholders above.
    const fallbackW = planned?.weight_kg ?? prev?.weight_kg ?? 0
    const fallbackR = planned?.reps ?? prev?.reps ?? 0
    const w = parseDecimal(weight) ?? fallbackW
    const r = reps === '' ? fallbackR : Number(reps)
    // No reps means nothing was lifted; 0 kg is fine (bodyweight).
    if (next && !(r > 0)) {
      setNeedReps(true)
      repsInput.current?.focus()
      return
    }
    if (next) tick()   // must run inside the tap, before any await (iOS)
    setNeedReps(false)
    setCompleted(next)
    setJustTicked(next)
    if (weight === '' && fallbackW) setWeight(fallbackW)
    if (reps === '' && fallbackR) setReps(fallbackR)
    await patch({
      weight_kg: w,
      reps: r,
      rir: rir === '' ? (planned?.rir ?? null) : Number(rir),
      is_completed: next,
      is_warmup: isWarmup,
    })
    if (next) onCompleted?.()   // start rest timer
    onChanged()
  }

  async function toggleWarmup() {
    const next = !isWarmup
    setIsWarmup(next)
    await patch({ is_warmup: next })
    if (completed) onChanged()   // warm-ups don't count for LP
  }

  const rowBg = completed
    ? 'var(--tint-success)'
    : 'transparent'

  return (
    <>
    <div
      className="row"
      style={{ gap: '0.4rem', background: rowBg, borderRadius: 10, padding: '0.2rem 0.25rem', transition: 'background 0.2s var(--ease)' }}
    >
      {/* Set number — tap to toggle warmup. 44px controls: gym thumbs. */}
      <button
        onClick={toggleWarmup}
        aria-label={t(isWarmup ? 'workout.set.isWarmup' : 'workout.set.isWorking', { n: number })}
        title={t('workout.set.warmupHint')}
        className="secondary"
        style={{
          // 44 px to hit, 28 px of the row, like × at the other end
          width: 44, minWidth: 44, height: 44, minHeight: 44, padding: 0, marginLeft: -12, marginRight: -4,
          fontSize: '0.8rem',
          color: isWarmup ? 'var(--color-warning)' : 'var(--color-text)',
          background: 'transparent', border: 'none',
        }}
      >
        {isWarmup ? t('workout.set.warmupShort') : number}
      </button>

      <input
        style={{ flex: 1, minHeight: 44, textAlign: 'center', padding: '0.3rem' }}
        type="text" inputMode="decimal" aria-label={t('workout.set.weightAria')}
        placeholder={planned?.weight_kg != null ? kgHint(planned.weight_kg)
                     : prev ? kgHint(prev.weight_kg) : '0'}
        value={weight}
        onChange={e => setWeight(e.target.value)}
        onBlur={saveField}
      />
      <input
        style={{ flex: 1, minHeight: 44, textAlign: 'center', padding: '0.3rem' }}
        type="number" inputMode="numeric" aria-label={t('workout.set.repsAria')}
        ref={repsInput} aria-invalid={needReps || undefined}
        placeholder={planned?.reps != null ? String(planned.reps)
                     : prev ? String(prev.reps) : '0'}
        value={reps}
        onChange={e => { setReps(e.target.value); setNeedReps(false) }}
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
        className={justTicked ? 'check-pop' : undefined}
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
      {/* Delete this set — muted, next to ✓; a mis-tap can be undone */}
      <button
        onClick={onDelete}
        title={t('workout.set.delete')}
        aria-label={t('workout.set.delete')}
        style={{
          // 44 px to hit, 30 px of the row: the rest reaches into the card's edge
          width: 44, minWidth: 44, height: 44, minHeight: 44, padding: 0, marginRight: -14,
          background: 'transparent', border: 'none', boxShadow: 'none',
          color: 'var(--color-muted)', fontSize: '0.95rem',
        }}
      >
        ✕
      </button>
    </div>
    {needReps && <p className="set-error" role="alert" style={{ margin: 0 }}>{t('workout.set.needReps')}</p>}
    </>
  )
}
