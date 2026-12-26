// @vitest-environment jsdom
import React from 'react'
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExerciseHowTo, ExerciseThumb, ExerciseCredits } from './ExerciseMedia'

const squat = { name: 'Barbell Squat', media_slug: 'squat' }
const dog = { name: 'Downward Dog', media_slug: 'downward-dog' }   // no clip: shows the drawing
const answer = info => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => info })))
const INFO = { animated: true, steps: { en: ['Go down'], de: ['Runter'] }, tips: { en: ['Chest up'], de: [] } }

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
  it('shows the clip\'s first frame, or the drawing without a clip', () => {
    const src = ex => render(<ExerciseThumb exercise={ex} />).container.querySelector('img').getAttribute('src')
    expect(src(squat)).toBe('/exercise-videos/barbell-squat-thumb.webp')
    expect(src(dog)).toBe('/exercise-media/downward-dog.webp')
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
    expect(container.querySelector('.ex-demo-peak')).toBeNull()
  })
  it('starts the loop only once the second pose has loaded', async () => {
    const { container } = render(<ExerciseHowTo exercise={dog} />)
    await screen.findByText('Go down')
    const peak = container.querySelector('.ex-demo-peak')
    expect(peak.getAttribute('src')).toBe('/exercise-media/downward-dog-peak.webp')
    expect(peak.classList.contains('playing')).toBe(false)
    fireEvent.load(peak)
    expect(peak.classList.contains('playing')).toBe(true)
  })
  it('shows one still for a single-pose exercise', async () => {
    answer({ ...INFO, animated: false })
    const { container } = render(<ExerciseHowTo exercise={dog} />)
    await screen.findByText('Go down')
    expect(container.querySelectorAll('img')).toHaveLength(1)
  })
  it('says so when the steps cannot be loaded, and keeps the drawing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const { container } = render(<ExerciseHowTo exercise={dog} />)
    await waitFor(() => expect(screen.getByText(/couldn't be loaded/)).toBeTruthy())
    expect(container.querySelector('img')).toBeTruthy()
  })
  it('holds still when the device asks for reduced motion', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.ex-demo-peak\.playing \{ animation: none; \}/)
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
