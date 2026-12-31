// @vitest-environment jsdom
/**
 * The workout screens against the on-device API: what a tap really saves.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../local/db', () => import('../local/testDb'))
vi.mock('../lib/supabase', () => ({ getAccessToken: () => null }))
vi.mock('../lib/push', () => ({
  scheduleRest: vi.fn(async () => true), cancelRest: vi.fn(), pushSupported: () => false,
}))
vi.mock('../components/training/RestAlertsPrompt', () => ({ default: () => null }))
vi.mock('../components/training/ExerciseMedia', () => ({ ExerciseThumb: () => null }))
vi.mock('../components/backdrop/AreaBackdrop', () => ({ useWorkoutBackdrop: () => {} }))
vi.mock('../lib/audio', () => ({ playWorkoutComplete: () => {}, playRestOver: () => {} }))
vi.mock('../lib/api', async () => {
  const { dispatchLocal } = await import('../local/api')
  return { apiFetch: async (path, options = {}) => (await dispatchLocal(path, options)).result }
})

const { db, reset } = await import('../local/testDb')
const { ConfirmHost } = await import('../components/ui/ConfirmSheet')
const { default: Workout } = await import('./Workout')
const { default: Routines } = await import('./Routines')
const { SessionDetail } = await import('./History')
const { scheduleRest } = await import('../lib/push')

const set = (uuid, n, extra) => db.set.put({
  uuid, session_exercise_uuid: 'se', set_number: n, weight_kg: 0, reps: 0, is_completed: false, is_warmup: false, ...extra,
})

beforeEach(async () => {
  localStorage.clear()
  vi.clearAllMocks()
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  // jsdom has no animations: end them at once
  Element.prototype.animate = function () {
    const a = { cancel() {}, onfinish: null, finished: Promise.resolve() }
    queueMicrotask(() => a.onfinish?.())
    return a
  }
  reset()
  await db.settings.put({ id: 1, default_rest_seconds: 75 })
  await db.exercise.put({ uuid: 'e', name: 'Bench Press', primary_muscle_group: 'Chest', equipment: 'barbell' })
  await db.routine.put({ uuid: 'r', name: 'Push', position: 0 })
  await db.routine_exercise.put({
    uuid: 're', routine_uuid: 'r', exercise_uuid: 'e', position: 0,
    target_sets: 1, target_rep_low: 8, target_rep_high: 12, rest_seconds: null,
  })
  await db.session.put({ uuid: 's', name: 'Push', routine_uuid: 'r', started_at: '2026-12-29T10:00:00', ended_at: null })
  await db.session_exercise.put({ uuid: 'se', session_uuid: 's', exercise_uuid: 'e', position: 0 })
})
afterEach(cleanup)

const show = (at = '/workout', state) => render(
  <MemoryRouter initialEntries={[{ pathname: at, state }]}>
    <Routes>
      <Route path="/workout" element={<Workout />} />
      <Route path="/routines" element={<Routines />} />
    </Routes>
    <ConfirmHost />
  </MemoryRouter>)
const tap = async name => fireEvent.click(await screen.findByRole('button', { name }))

describe('a running workout', () => {
  it('does not tick a set without reps', async () => {
    await set('a', 1, { weight_kg: 60 })
    show()
    await tap('Mark set complete')
    expect((await screen.findByRole('alert')).textContent).toMatch(/reps/)
    expect((await db.set.get('a')).is_completed).toBe(false)
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '8' } })
    await tap('Mark set complete')
    await waitFor(async () => expect(await db.set.get('a')).toMatchObject({ is_completed: true, weight_kg: 60, reps: 8 }))
  })

  it('allows 0 kg, and rests for the default time when the routine sets none', async () => {
    await set('a', 1, { reps: 10 })
    show()
    await screen.findByText('Bench Press')
    await new Promise(r => setTimeout(r, 20))   // settings and routine loaded
    await tap('Mark set complete')
    await waitFor(() => expect(scheduleRest).toHaveBeenCalled())
    expect(scheduleRest.mock.calls[0][0]).toBe(75)
    expect((await db.set.get('a')).is_completed).toBe(true)
  })

  it('brings a deleted set back on Undo', async () => {
    await set('a', 1, { weight_kg: 80, reps: 5, rir: 2, is_completed: true })
    show()
    await tap('Delete set')
    await screen.findByText('Deleted 80 kg × 5')
    expect(await db.set.toArray()).toHaveLength(0)
    await tap('Undo')
    await waitFor(async () => expect(await db.set.toArray()).toHaveLength(1))
    expect((await db.set.toArray())[0]).toMatchObject({ set_number: 1, weight_kg: 80, reps: 5, rir: 2, is_completed: true })
  })

  it.each([['Tick them and finish', true], ['Finish without them', false]])(
    'asks about unticked sets on Finish: %s', async (choice, ticked) => {
      await set('a', 1, { weight_kg: 80, reps: 5 })
      await set('b', 2)   // left empty: not worth a question
      show()
      await tap('Finish')
      await screen.findByText("1 set isn't ticked")
      await tap(choice)
      await waitFor(async () => expect((await db.session.get('s')).ended_at).toBeTruthy())
      expect((await db.set.get('a')).is_completed).toBe(ticked)
      expect((await db.set.get('b')).is_completed).toBe(false)
    })

  it('does not reopen a finished workout after a reload', async () => {
    await db.session.put({ ...(await db.session.get('s')), ended_at: '2026-12-29T11:00:00' })
    show('/workout', { sessionId: 's' })
    await screen.findByText('+ Start empty workout')
  })
})

describe('starting from Routines while a workout is open', () => {
  it('continues the open one', async () => {
    show('/routines')
    await tap('Start')
    await tap('Continue the open workout')
    await screen.findByText('+ Add exercise')
    expect(await db.session.toArray()).toHaveLength(1)
  })

  it('or finishes it, at its last ticked set', async () => {
    await set('a', 1, { weight_kg: 80, reps: 5, is_completed: true, completed_at: '2026-12-29T10:42:10.123456' })
    show('/routines')
    await tap('Start')
    await tap('Finish it and start Push')
    await screen.findByText('+ Add exercise')
    const all = await db.session.toArray()
    expect(all).toHaveLength(2)
    expect((await db.session.get('s')).ended_at).toMatch(/^2026-12-29T10:42:10/)
  })
})

it('a finished workout can be corrected in History', async () => {
  await set('a', 1, { weight_kg: 800, reps: 5, is_completed: true })
  await db.session.put({ ...(await db.session.get('s')), ended_at: '2026-12-29T11:00:00' })
  render(<MemoryRouter><SessionDetail sessionId="s" /></MemoryRouter>)
  await tap('Edit sets')
  const kg = screen.getByLabelText('Weight (kg)')
  fireEvent.change(kg, { target: { value: '80' } })
  fireEvent.blur(kg)
  await waitFor(async () => expect((await db.set.get('a')).weight_kg).toBe(80))
  await tap('Done')
  await screen.findByText(/80 kg × 5/)
})

it('a routine’s own rest time is saved, and emptying it means the default', async () => {
  show('/routines')
  await tap('Edit')
  const rest = await screen.findByLabelText('Rest after a set of Bench Press, in seconds')
  expect(rest.value).toBe('')
  await waitFor(() => expect(rest.placeholder).toBe('75'))
  fireEvent.change(rest, { target: { value: '150' } })
  await tap('Save routine')
  await waitFor(async () => expect((await db.routine_exercise.toArray())[0].rest_seconds).toBe(150))
})
