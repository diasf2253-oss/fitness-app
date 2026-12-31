/**
 * Routines page (Phase 1c).
 * - List all routines
 * - Create a new routine
 * - Edit a routine (name + ordered exercise list with targets)
 * - Delete a routine
 * - "Start workout" from a routine (navigates to /workout with the routine id)
 */
import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { parseDecimal } from '../lib/num'
import ExercisePicker from '../components/training/ExercisePicker'
import Modal from '../components/ui/Modal'
import { ErrorBox, EmptyState, EmptyNote } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import { RankBadge, rankAccent, useExerciseRanks } from '../components/training/RankBadge'
import { confirmAction } from '../components/ui/ConfirmSheet'
import { useT } from '../i18n/I18nProvider'

export default function Routines() {
  const { t } = useT()
  const [routines, setRoutines] = useState([])
  const [splits, setSplits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)   // routine being edited, or 'new'
  // Which split is open. null = the first level: the splits, then the routines
  // that belong to none (e.g. generated ones).
  const [openSplit, setOpenSplit] = useState(null)
  const [creatingSplit, setCreatingSplit] = useState(false)
  const navigate = useNavigate()

  function load() {
    setLoading(true)
    Promise.all([
      apiFetch('/api/routines'),
      apiFetch('/api/splits').catch(() => []),
    ])
      .then(([rs, sp]) => { setRoutines(rs); setSplits(sp) })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(load, [])

  async function handleDelete(id) {
    if (!(await confirmAction({ title: t('routines.deleteTitle'), confirmLabel: t('routines.deleteConfirm'), danger: true }))) return
    try {
      await apiFetch(`/api/routines/${id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleDeleteSplit(split) {
    if (!(await confirmAction({
      title: t('routines.deleteSplitTitle', { name: split.name }),
      message: t('routines.deleteSplitMessage', { count: split.routine_count }),
      confirmLabel: t('routines.deleteSplitConfirm'), danger: true,
    }))) return
    try {
      await apiFetch(`/api/splits/${split.id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  // Start a workout from a routine: create a session, then go to /workout
  async function startWorkout(routine) {
    try {
      // One workout at a time: a second open one would hide the first
      const open = await apiFetch('/api/sessions/active')
      if (open) {
        const answer = await confirmAction({
          title: t('routines.openWorkoutTitle', { name: open.name }),
          message: t('routines.openWorkoutMessage'),
          confirmLabel: t('routines.openWorkoutContinue'),
          altLabel: t('routines.openWorkoutFinish', { name: routine.name }),
        })
        if (!answer) return
        if (answer !== 'alt') return navigate('/workout', { state: { sessionId: open.id } })
        await apiFetch(`/api/sessions/${open.id}`, {
          method: 'PATCH', body: JSON.stringify({ ended_at: endOf(open) }),
        })
      }
      const session = await apiFetch('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ name: routine.name, routine_id: routine.id }),
      })
      navigate('/workout', { state: { sessionId: session.id } })
    } catch (err) {
      setError(err.message)
    }
  }

  if (editing) {
    return (
      <RoutineEditor
        routine={editing === 'new' ? null : editing}
        splitId={openSplit?.id ?? null}
        onSaved={() => { setEditing(null); load() }}
        onCancel={() => setEditing(null)}
      />
    )
  }

  const ungrouped = routines.filter(r => r.split_id == null)
  const routineCard = r => (
    <RoutineCard key={r.id} routine={r} onStart={() => startWorkout(r)} onEdit={() => setEditing(r)} onDelete={() => handleDelete(r.id)} />
  )

  // ---- Level 1: choose a split -------------------------------------------
  if (!openSplit) {
    return (
      <div className="page">
        <div className="row">
          <h1>{t('routines.title')}</h1>
          <span className="spacer" />
          <Link to="/exercises"><button className="secondary">{t('routines.exercises')}</button></Link>
        </div>

        <div className="row" style={{ gap: '0.5rem', margin: '0.75rem 0 1rem', flexWrap: 'wrap' }}>
          <button className="secondary" onClick={() => setCreatingSplit(true)} style={{ flex: 1 }}>{t('routines.newSplit')}</button>
          <button className="secondary" onClick={() => setEditing('new')} style={{ flex: 1 }}>{t('routines.newRoutine')}</button>
          <button className="secondary" onClick={() => navigate('/generator')} style={{ flex: 1 }}>{t('nav.generator')}</button>
        </div>

        <ErrorBox error={error} />
        {loading && <Skeleton kind="list" />}

        {!loading && splits.length === 0 && ungrouped.length === 0 && (
          <EmptyState>{t('routines.noSplits')}</EmptyState>
        )}

        <div className="col" style={{ gap: '0.75rem' }}>
          {splits.map(sp => (
            <div key={sp.id} className="card" style={{ margin: 0 }}>
              <div className="row">
                <h3 style={{ flex: 1, margin: 0 }}>{sp.name}</h3>
                <span className="badge">{t('routines.days', { count: sp.routine_count })}</span>
              </div>
              <div className="row" style={{ marginTop: '0.75rem', gap: '0.5rem' }}>
                <button className="secondary" onClick={() => setOpenSplit(sp)} style={{ flex: 1 }}>{t('routines.open')}</button>
                <button
                  className="danger" title={t('routines.deleteSplitConfirm')} aria-label={t('routines.deleteSplitAria', { name: sp.name })}
                  style={{ minWidth: 44, padding: '0.4rem 0.8rem' }}
                  onClick={() => handleDeleteSplit(sp)}
                >✕</button>
              </div>
            </div>
          ))}

          {ungrouped.length > 0 && splits.length > 0 && (
            <h3 className="on-scene" style={{ margin: '0.5rem 0 0' }}>{t('routines.ungrouped')}</h3>
          )}
          {ungrouped.map(routineCard)}
        </div>

        {creatingSplit && (
          <NewSplitModal
            onClose={() => setCreatingSplit(false)}
            onCreated={() => { setCreatingSplit(false); load() }}
            setError={setError}
          />
        )}
      </div>
    )
  }

  // ---- Level 2: the days inside one split --------------------------------
  const shown = routines.filter(r => r.split_id === openSplit.id)

  return (
    <div className="page">
      <div className="row">
        <button className="secondary" onClick={() => setOpenSplit(null)}>{t('routines.backSplits')}</button>
        <span className="spacer" />
        <Link to="/exercises"><button className="secondary">{t('routines.exercises')}</button></Link>
      </div>
      <h1 style={{ marginTop: '0.75rem' }}>{openSplit.name}</h1>

      <button className="secondary" onClick={() => setEditing('new')} style={{ width: '100%', margin: '1rem 0' }}>
        {t('routines.newRoutine')}
      </button>

      <ErrorBox error={error} />
      {loading && <Skeleton kind="list" />}

      {!loading && shown.length === 0 && (
        <EmptyState>{t('routines.noRoutines')}</EmptyState>
      )}

      <div className="col" style={{ gap: '0.75rem' }}>
        {shown.map(routineCard)}
      </div>
    </div>
  )
}

/** When a forgotten workout ended: at its last ticked set, else now. (Its hours
 *  lying open since then weren't training.) Naive UTC, like the server stores. */
function endOf(session) {
  const ticks = session.exercises.flatMap(se => se.sets.map(s => s.completed_at)).filter(Boolean).sort()
  return (ticks.at(-1) ?? new Date().toISOString()).slice(0, 19)
}

function RoutineCard({ routine: r, onStart, onEdit, onDelete }) {
  const { t } = useT()
  return (
    <div className="card" style={{ margin: 0 }}>
      <div className="row">
        <h3 style={{ flex: 1, margin: 0 }}>{r.name}</h3>
        <span className="badge">{t('routines.exerciseCount', { count: r.exercises.length })}</span>
      </div>
      {r.exercises.length > 0 && (
        <p className="muted" style={{ fontSize: '0.8rem', marginTop: '0.4rem' }}>
          {r.exercises.map(e => e.exercise.name).join(' · ')}
        </p>
      )}
      <div className="row" style={{ marginTop: '0.75rem', gap: '0.5rem' }}>
        <button onClick={onStart} style={{ flex: 1 }}>{t('routines.start')}</button>
        <button className="secondary" onClick={onEdit}>{t('common.edit')}</button>
        <button className="danger" onClick={onDelete} title={t('routines.deleteConfirm')} aria-label={t('routines.deleteConfirm')} style={{ minWidth: 44, padding: '0.4rem 0.8rem' }}>✕</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// New split — blank, or built from a ready-made template
// ---------------------------------------------------------------------------

function NewSplitModal({ onClose, onCreated, setError }) {
  const { t } = useT()
  const [templates, setTemplates] = useState([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    apiFetch('/api/splits/templates').then(setTemplates).catch(() => setTemplates([]))
  }, [])

  async function create(body) {
    setBusy(true)
    try {
      await apiFetch('/api/splits', { method: 'POST', body: JSON.stringify(body) })
      onCreated()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal title={t('routines.newSplitTitle')} onClose={onClose}>
      <div className="form-group">
        <label htmlFor="split-name">{t('routines.nameOwn')}</label>
        <input
          id="split-name" value={name} onChange={e => setName(e.target.value)}
          placeholder={t('routines.splitPlaceholder')} autoFocus
        />
      </div>
      <button
        disabled={busy || !name.trim()} style={{ width: '100%' }}
        onClick={() => create({ name: name.trim() })}
      >{t('routines.createEmpty')}</button>

      {templates.length > 0 && (
        <>
          <p className="muted" style={{ fontSize: '0.8rem', margin: '1.25rem 0 0.5rem' }}>
            {t('routines.orTemplate')}
          </p>
          <div className="col" style={{ gap: '0.5rem' }}>
            {templates.map(tpl => (
              <button
                key={tpl.key} className="secondary" disabled={busy}
                style={{ width: '100%', textAlign: 'left', padding: '0.6rem 0.9rem' }}
                onClick={() => create({ template: tpl.key })}
              >
                <strong>{tpl.name}</strong>
                <span className="muted" style={{ display: 'block', fontSize: '0.75rem' }}>
                  {tpl.days.join(' · ')}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Routine editor — add/reorder/replace exercises and plan each set
// ---------------------------------------------------------------------------

/** Editable set rows for an exercise: its saved plan, or blank rows matching
 *  how many sets it used to target. Empty strings (not nulls) so the inputs
 *  stay controlled. */
function blankOrExisting(plannedSets, targetSets) {
  if (plannedSets?.length) {
    return plannedSets.map(ps => ({
      weight_kg: ps.weight_kg ?? '', reps: ps.reps ?? '', rir: ps.rir ?? '',
    }))
  }
  return Array.from({ length: targetSets || 3 }, () => ({ weight_kg: '', reps: '', rir: '' }))
}

function RoutineEditor({ routine, splitId, onSaved, onCancel }) {
  const { t } = useT()
  const [name, setName] = useState(routine?.name || '')
  const exerciseRanks = useExerciseRanks()   // exercise_id -> rank (colour + tier)
  // Local working copy of the exercise list.
  // Each item: { exercise (obj), target_sets, target_rep_low, target_rep_high, rest_seconds }
  // Each item keeps the aggregate fields (the generator/coach still read them)
  // but the editor only touches planned_sets — one {weight_kg, reps, rir} row
  // per set, mirroring the workout grid. Routines written before per-set
  // planning get blank rows derived from their target_sets.
  const [items, setItems] = useState(
    routine?.exercises.map(re => ({
      exercise: re.exercise,
      target_sets: re.target_sets,
      target_rep_low: re.target_rep_low,
      target_rep_high: re.target_rep_high,
      rest_seconds: re.rest_seconds,
      target_rir: re.target_rir,
      planned_sets: blankOrExisting(re.planned_sets, re.target_sets),
    })) || []
  )
  const [showPicker, setShowPicker] = useState(false)
  // Index the picker should REPLACE, or null when it's adding a new exercise.
  const [replacingIdx, setReplacingIdx] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [defaultRest, setDefaultRest] = useState(120)
  useEffect(() => {
    apiFetch('/api/settings').then(s => setDefaultRest(s.default_rest_seconds ?? 120)).catch(() => {})
  }, [])

  /** One handler for both picker modes: replace the movement in place
   *  (keeping its position and targets) or append a new one. */
  function pickExercise(ex) {
    if (replacingIdx != null) {
      setItems(prev => prev.map((it, i) => (i === replacingIdx ? { ...it, exercise: ex } : it)))
    } else {
      setItems(prev => [...prev, {
        exercise: ex,
        target_sets: 3,
        target_rep_low: 8,
        target_rep_high: 12,
        rest_seconds: null,   // = the default rest from Settings
        target_rir: null,
        planned_sets: blankOrExisting(null, 3),
      }])
    }
    closePicker()
  }

  function closePicker() {
    setShowPicker(false)
    setReplacingIdx(null)
  }

  function updateSet(idx, setIdx, field, value) {
    setItems(prev => prev.map((it, i) => (i === idx
      ? { ...it, planned_sets: it.planned_sets.map((ps, j) => (j === setIdx ? { ...ps, [field]: value } : ps)) }
      : it)))
  }

  function addSet(idx) {
    setItems(prev => prev.map((it, i) => (i === idx
      ? { ...it, planned_sets: [...it.planned_sets, { weight_kg: '', reps: '', rir: '' }] }
      : it)))
  }

  function removeSet(idx, setIdx) {
    setItems(prev => prev.map((it, i) => (i === idx
      ? { ...it, planned_sets: it.planned_sets.filter((_, j) => j !== setIdx) }
      : it)))
  }

  function updateItem(idx, field, value) {
    setItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it))
  }

  function removeItem(idx) {
    setItems(prev => prev.filter((_, i) => i !== idx))
  }

  function move(idx, dir) {
    const newIdx = idx + dir
    if (newIdx < 0 || newIdx >= items.length) return
    setItems(prev => {
      const copy = [...prev]
      ;[copy[idx], copy[newIdx]] = [copy[newIdx], copy[idx]]
      return copy
    })
  }

  async function handleSave() {
    if (!name.trim()) { setError(t('routines.nameRequired')); return }
    setSaving(true)
    setError(null)
    const body = {
      name: name.trim(),
      split_id: routine ? routine.split_id : splitId,
      exercises: items.map((it, idx) => ({
        exercise_id: it.exercise.id,
        position: idx,
        target_rep_low: Number(it.target_rep_low),
        target_rep_high: Number(it.target_rep_high),
        rest_seconds: it.rest_seconds === '' || it.rest_seconds == null ? null : Number(it.rest_seconds),
        target_rir: it.target_rir === '' || it.target_rir == null ? null : Number(it.target_rir),
        // Blank cells stay null — a plan is guidance, not a logged lift.
        planned_sets: it.planned_sets.map(ps => ({
          weight_kg: ps.weight_kg === '' || ps.weight_kg == null ? null : parseDecimal(ps.weight_kg),
          reps: ps.reps === '' || ps.reps == null ? null : Number(ps.reps),
          rir: ps.rir === '' || ps.rir == null ? null : Number(ps.rir),
        })),
        target_sets: it.planned_sets.length,
      })),
    }
    try {
      if (routine) {
        await apiFetch(`/api/routines/${routine.id}`, { method: 'PUT', body: JSON.stringify(body) })
      } else {
        await apiFetch('/api/routines', { method: 'POST', body: JSON.stringify(body) })
      }
      onSaved()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <div className="row">
        <h1>{routine ? t('routines.editTitle') : t('routines.newTitle')}</h1>
        <span className="spacer" />
        <button className="secondary" onClick={onCancel}>{t('common.cancel')}</button>
      </div>

      <ErrorBox error={error} />

      <div className="form-group">
        <label>{t('routines.nameLabel')}</label>
        <input value={name} onChange={e => setName(e.target.value)} placeholder={t('routines.namePlaceholder')} autoFocus />
      </div>

      <h3 style={{ marginTop: '1rem' }}>{t('routines.exercisesHeading')}</h3>
      {items.length === 0 && (
        <EmptyNote>{t('routines.noExercises')}</EmptyNote>
      )}

      <div className="col" style={{ gap: '0.75rem' }}>
        {items.map((it, idx) => (
          <div key={idx} className="card" style={{ margin: 0, ...rankAccent(exerciseRanks[it.exercise.id]) }}>
            <div className="row" style={{ flexWrap: 'wrap', gap: '0.3rem' }}>
              <strong style={{ flex: '1 1 140px' }}>{idx + 1}. {it.exercise.name}</strong>
              <RankBadge rank={exerciseRanks[it.exercise.id]} style={{ marginRight: 4 }} />
              <button
                className="secondary" style={{ minWidth: 44, padding: '0.3rem 0.5rem' }}
                title={t('routines.replaceHint')} aria-label={t('routines.replaceAria', { name: it.exercise.name })}
                onClick={() => { setReplacingIdx(idx); setShowPicker(true) }}
              >⇄</button>
              <button className="secondary" style={{ minWidth: 44, padding: '0.3rem 0.5rem' }} onClick={() => move(idx, -1)} disabled={idx === 0} aria-label={t('routines.moveUp')}>↑</button>
              <button className="secondary" style={{ minWidth: 44, padding: '0.3rem 0.5rem' }} onClick={() => move(idx, 1)} disabled={idx === items.length - 1} aria-label={t('routines.moveDown')}>↓</button>
              <button className="danger" style={{ minWidth: 44, padding: '0.3rem 0.5rem' }} onClick={() => removeItem(idx)} aria-label={t('routines.removeExercise', { name: it.exercise.name })}>✕</button>
            </div>
            {/* Per-set plan — same columns as the workout's set rows */}
            <div className="row" style={{ fontSize: '0.7rem', color: 'var(--color-muted)', padding: '0 0.25rem', gap: '0.4rem', marginTop: '0.6rem' }}>
              <span style={{ width: 28, textAlign: 'center' }}>{t('workout.cols.set')}</span>
              <span style={{ flex: 1 }}>{t('workout.cols.kg')}</span>
              <span style={{ flex: 1 }}>{t('workout.cols.reps')}</span>
              <span style={{ width: 48, textAlign: 'center' }}>RIR</span>
              <span style={{ width: 30 }} />
            </div>
            <div className="col" style={{ gap: '0.4rem', marginTop: '0.25rem' }}>
              {it.planned_sets.map((ps, sIdx) => (
                <div key={sIdx} className="row" style={{ gap: '0.4rem' }}>
                  <span style={{ width: 28, textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-muted)' }}>{sIdx + 1}</span>
                  <input
                    style={{ flex: 1, minHeight: 44, textAlign: 'center' }}
                    type="text" inputMode="decimal" placeholder="–"
                    aria-label={t('routines.setWeight', { n: sIdx + 1 })}
                    value={ps.weight_kg} onChange={e => updateSet(idx, sIdx, 'weight_kg', e.target.value)}
                  />
                  <input
                    style={{ flex: 1, minHeight: 44, textAlign: 'center' }}
                    type="number" inputMode="numeric" placeholder="–"
                    aria-label={t('routines.setReps', { n: sIdx + 1 })}
                    value={ps.reps} onChange={e => updateSet(idx, sIdx, 'reps', e.target.value)}
                  />
                  <input
                    style={{ width: 48, minHeight: 44, textAlign: 'center', padding: '0.3rem' }}
                    type="number" inputMode="numeric" placeholder="–"
                    aria-label={t('routines.setRir', { n: sIdx + 1 })}
                    value={ps.rir} onChange={e => updateSet(idx, sIdx, 'rir', e.target.value)}
                  />
                  <button
                    className="secondary" aria-label={t('routines.removeSet', { n: sIdx + 1 })}
                    style={{ width: 44, minWidth: 44, height: 44, minHeight: 44, padding: 0, marginRight: -14,
                             background: 'transparent', border: 'none', boxShadow: 'none',
                             color: 'var(--color-muted)' }}
                    onClick={() => removeSet(idx, sIdx)}
                  >✕</button>
                </div>
              ))}
            </div>
            <button
              className="secondary" onClick={() => addSet(idx)}
              style={{ width: '100%', marginTop: '0.5rem', padding: '0.35rem' }}
            >{t('workout.addSet')}</button>
            <label className="row" style={{ marginTop: '0.6rem', gap: '0.5rem', fontSize: '0.85rem' }}>
              <span className="muted" style={{ flex: 1 }}>{t('routines.rest', { n: defaultRest })}</span>
              <input
                type="number" inputMode="numeric" min="0" max="3600" step="5" placeholder={String(defaultRest)}
                aria-label={t('routines.restAria', { name: it.exercise.name })}
                style={{ width: 84, minHeight: 44, textAlign: 'center' }}
                value={it.rest_seconds ?? ''} onChange={e => updateItem(idx, 'rest_seconds', e.target.value)}
              />
            </label>
          </div>
        ))}
      </div>

      <button className="secondary" onClick={() => setShowPicker(true)} style={{ width: '100%', marginTop: '0.75rem' }}>
        {t('workout.addExercise')}
      </button>

      <button onClick={handleSave} disabled={saving} style={{ width: '100%', marginTop: '1rem' }}>
        {saving ? t('common.saving') : t('routines.save')}
      </button>

      {showPicker && <ExercisePicker onSelect={pickExercise} onClose={closePicker} />}
    </div>
  )
}
