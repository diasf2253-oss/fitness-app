// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExerciseHowTo, ExerciseThumb, ExerciseCredits } from './ExerciseMedia'

const squat = { name: 'Barbell Squat', media_slug: 'squat' }
const dog = { name: 'Downward Dog', media_slug: 'downward-dog' }   // no clip
const answer = info => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => info })))
const INFO = { steps: { en: ['Go down'], de: ['Runter'] }, tips: { en: ['Chest up'], de: [] } }

beforeEach(() => {
  Element.prototype.animate = () => ({ cancel() {}, set onfinish(f) { f() } })   // jsdom has no Web Animations
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()               // …and no playback
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  answer(INFO)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('ExerciseThumb', () => {
  it('opens the how-to sheet', async () => {
    render(<ExerciseThumb exercise={squat} />)
    fireEvent.click(screen.getByRole('button', { name: 'How to do Barbell Squat' }))
    expect(await screen.findByText('Go down')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Barbell Squat' })).toBeTruthy()
  })
  it('shows the clip\'s first frame, or a plain icon that still opens the steps', () => {
    const show = ex => render(<ExerciseThumb exercise={ex} />).container
    expect(show(squat).querySelector('img').getAttribute('src')).toBe('/exercise-videos/barbell-squat-thumb.webp')
    const plain = show(dog)
    expect(plain.querySelector('img')).toBeNull()
    expect(plain.querySelector('button svg')).toBeTruthy()
  })
  it('is a plain placeholder for a custom exercise', () => {
    const { container } = render(<ExerciseThumb exercise={{ name: 'Mine', media_slug: null }} />)
    expect(container.querySelector('img, button')).toBeNull()
    expect(container.querySelector('svg')).toBeTruthy()
  })
  it('falls back to the placeholder when the picture is missing', () => {
    const { container } = render(<ExerciseThumb exercise={squat} />)
    fireEvent.error(container.querySelector('img'))
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).toBeTruthy()
  })
  it('never nests a button when decorative', () => {
    const { container } = render(<ExerciseThumb exercise={squat} decorative />)
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('img')).toBeTruthy()
  })
})

describe('ExerciseHowTo', () => {
  it('plays the clip, with RepDB\'s steps under it', async () => {
    const { container } = render(<ExerciseHowTo exercise={squat} />)
    await screen.findByText('Go down')
    expect(container.querySelector('video').getAttribute('src')).toBe('/exercise-videos/barbell-squat.mp4')
  })
  it('shows only the steps when there is no clip', async () => {
    const { container } = render(<ExerciseHowTo exercise={dog} />)
    await screen.findByText('Go down')
    expect(container.querySelector('img, video')).toBeNull()
  })
  it('says so when the steps cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    render(<ExerciseHowTo exercise={dog} />)
    await waitFor(() => expect(screen.getByText(/couldn't be loaded/)).toBeTruthy())
  })
})

it('credits RepDB and MoveKit with links, as their licences require', () => {
  const { container } = render(<ExerciseCredits />)
  const links = Object.fromEntries(screen.getAllByRole('link').map(a => [a.textContent, a.getAttribute('href')]))
  expect(links).toEqual({
    'RepDB (repdb.co)': 'https://repdb.co', MoveKit: 'https://movekit.com',
    'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  })
  expect(container.textContent).toContain('Exercise data by RepDB (repdb.co)')
})
