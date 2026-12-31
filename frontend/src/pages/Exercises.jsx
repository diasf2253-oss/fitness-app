/**
 * Exercise Library page (Phase 1a).
 * - List all exercises with search + muscle, equipment and type filters
 * - Create custom exercises
 * - Delete custom exercises (built-ins are protected by the API)
 */
import React, { useEffect, useState } from 'react'
import SaveButton from '../components/loading/SaveButton'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import Modal from '../components/ui/Modal'
import { ErrorBox } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import { RankBadge, rankAccent, useExerciseRanks } from '../components/training/RankBadge'
import { confirmAction } from '../components/ui/ConfirmSheet'
import { ExerciseThumb, ExerciseCredits } from '../components/training/ExerciseMedia'
import ExerciseFilters, { ShowMore, useExerciseFilter } from '../components/training/ExerciseFilters'
import { useT } from '../i18n/I18nProvider'

const MUSCLE_OPTIONS = [
  'chest', 'back', 'shoulders', 'biceps', 'triceps',
  'quads', 'hamstrings', 'glutes', 'calves', 'core', 'adductors',
]

const EQUIPMENT_OPTIONS = ['barbell', 'dumbbell', 'cable', 'machine', 'smith', 'bodyweight']

// Equipment where the specific unit matters: the same nominal load feels
// different on a Hammer Strength press vs a Technogym one, so these get an
// optional brand. Stored per-user in settings.exercise_brands (keyed by the
// exercise uuid), never on the shared Exercise row.
const BRANDED_EQUIPMENT = ['machine', 'cable', 'smith']

export default function Exercises() {
  const { t, term } = useT()
  const [exercises, setExercises] = useState([])
  const exerciseRanks = useExerciseRanks()   // exercise_id -> rank (colour + tier)
  const [brands, setBrands] = useState({})   // exercise_uuid -> brand

  // Brands live in this user's settings, so they never touch the shared library.
  useEffect(() => {
    apiFetch('/api/settings')
      .then(st => setBrands(st.exercise_brands || {}))
      .catch(() => {})
  }, [])

  async function saveBrand(uuid, value) {
    const next = { ...brands }
    if (value.trim()) next[uuid] = value.trim()
    else delete next[uuid]
    setBrands(next)
    try {
      await apiFetch('/api/settings', {
        method: 'PUT', body: JSON.stringify({ exercise_brands: next }),
      })
    } catch (err) {
      setError(err.message)
    }
  }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const filter = useExerciseFilter(exercises)
  const [showCreate, setShowCreate] = useState(false)

  function load() {
    setLoading(true)
    apiFetch('/api/exercises')
      .then(setExercises)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(load, [])

  async function handleDelete(id) {
    if (!(await confirmAction({ title: t('exercises.deleteTitle'), confirmLabel: t('common.delete'), danger: true }))) return
    try {
      await apiFetch(`/api/exercises/${id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="page">
      <div className="row">
        <h1>{t('exercises.title')}</h1>
        <span className="spacer" />
        <Link to="/routines"><button className="secondary">{t('exercises.routines')}</button></Link>
      </div>

      <div className="col" style={{ marginBottom: '1rem' }}>
        <ExerciseFilters filter={filter} />
        <button onClick={() => setShowCreate(true)}>{t('exercises.new')}</button>
      </div>

      <ErrorBox error={error} />
      {loading && <Skeleton kind="list" />}

      {!loading && (
        <div className="col" style={{ gap: '0.5rem' }}>
          {filter.visible.map(ex => (
            <div key={ex.id} className="card" style={{ margin: 0, padding: '0.75rem 1rem', ...rankAccent(exerciseRanks[ex.id]) }}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <ExerciseThumb exercise={ex} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{ex.name}</strong>
                  {ex.is_custom && <span className="badge primary" style={{ marginLeft: 6 }}>{t('exercises.custom')}</span>}
                  <RankBadge rank={exerciseRanks[ex.id]} style={{ marginLeft: 6 }} />
                  <div className="muted" style={{ fontSize: '0.8rem' }}>
                    {term('muscles', ex.primary_muscle)}
                    {ex.equipment ? ` · ${term('equipment', ex.equipment)}` : ''}
                    {brands[ex.uuid] ? ` · ${brands[ex.uuid]}` : ''}
                    {ex.secondary_muscles?.length ? t('exercises.also', { list: ex.secondary_muscles.map(m => term('muscles', m)).join(', ') }) : ''}
                  </div>
                  {BRANDED_EQUIPMENT.includes((ex.equipment || '').toLowerCase()) && (
                    <input
                      aria-label={t('exercises.brandAria', { name: ex.name })}
                      placeholder={t('exercises.brandPlaceholder')}
                      defaultValue={brands[ex.uuid] || ''}
                      onBlur={e => saveBrand(ex.uuid, e.target.value)}
                      style={{ marginTop: '0.4rem', fontSize: '0.8rem', padding: '0.3rem 0.5rem' }}
                    />
                  )}
                </div>
                {ex.is_custom && (
                  <button className="danger" style={{ minWidth: 44, padding: '0.4rem 0.6rem' }} onClick={() => handleDelete(ex.id)} title={t('exercises.deleteHint')} aria-label={t('exercises.deleteHint')}>
                    ✕
                  </button>
                )}
              </div>
            </div>
          ))}
          {filter.matches.length === 0 && (
            <p className="muted" style={{ textAlign: 'center', padding: '1rem' }}>{t('exercises.noMatch')}</p>
          )}
          <ShowMore filter={filter} />
          <ExerciseCredits />
        </div>
      )}

      {showCreate && (
        <CreateExerciseModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); load() }}
        />
      )}
    </div>
  )
}

function CreateExerciseModal({ onClose, onCreated }) {
  const { t, term } = useT()
  const [name, setName] = useState('')
  const [primaryMuscle, setPrimaryMuscle] = useState('chest')
  const [equipment, setEquipment] = useState('barbell')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!name.trim()) { setError(t('picker.nameRequired')); return }
    setSaving(true)
    setError(null)
    try {
      await apiFetch('/api/exercises', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          primary_muscle: primaryMuscle,
          equipment,
          secondary_muscles: [],
          notes: notes.trim() || null,
          is_custom: true,
        }),
      })
      onCreated()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <Modal title={t('exercises.newTitle')} onClose={onClose}>
      <form onSubmit={handleSubmit} className="col">
        <ErrorBox error={error} />
        <div className="form-group">
          <label>{t('exercises.name')}</label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder={t('picker.namePlaceholder')} autoFocus />
        </div>
        <div className="form-row">
          <div className="form-group">
            <label>{t('picker.primaryMuscle')}</label>
            <select value={primaryMuscle} onChange={e => setPrimaryMuscle(e.target.value)}>
              {MUSCLE_OPTIONS.map(m => <option key={m} value={m}>{term('muscles', m)}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>{t('picker.equipment')}</label>
            <select value={equipment} onChange={e => setEquipment(e.target.value)}>
              {EQUIPMENT_OPTIONS.map(eq => <option key={eq} value={eq}>{term('equipment', eq)}</option>)}
            </select>
          </div>
        </div>
        <div className="form-group">
          <label>{t('exercises.notes')}</label>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} />
        </div>
        <SaveButton type="submit" busy={saving}>{t('exercises.create')}</SaveButton>
      </form>
    </Modal>
  )
}
