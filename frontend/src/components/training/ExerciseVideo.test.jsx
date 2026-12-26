// @vitest-environment jsdom
import React from 'react'
import { existsSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXACT, SIMILAR, videoFor } from '../../lib/exerciseVideos'
import ExerciseVideo from './ExerciseVideo'

const squat = { name: 'Barbell Squat', media_slug: 'squat' }
const show = (exercise = squat) => render(<ExerciseVideo exercise={exercise}><p>drawing</p></ExerciseVideo>)
let play

beforeEach(() => {
  // jsdom has no media playback and no IntersectionObserver
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('ExerciseVideo', () => {
  it('plays the clip that belongs to the exercise, silently', () => {
    const { container } = show()
    const video = container.querySelector('video')
    expect(video.getAttribute('src')).toBe('/exercise-videos/barbell-squat.mp4')
    expect(video.muted).toBe(true)
    expect(play).toHaveBeenCalled()
    expect(screen.queryByText('drawing')).toBeNull()
  })
  it('shows the drawing for an exercise without a clip', () => {
    const { container } = show({ name: 'Mine', media_slug: null })
    expect(container.querySelector('video')).toBeNull()
    expect(screen.getByText('drawing')).toBeTruthy()
  })
  it('says so when the clip is only the closest match', () => {
    show({ name: 'Squat Hold', media_slug: 'squat-hold' })
    expect(screen.getByText(/Closest match/)).toBeTruthy()
    cleanup()
    show()
    expect(screen.queryByText(/Closest match/)).toBeNull()
  })
  it('tries a broken clip once more, then shows the drawing', () => {
    const { container } = show()
    fireEvent.error(container.querySelector('video'))
    expect(container.querySelector('video').getAttribute('src')).toMatch(/\?retry$/)
    fireEvent.error(container.querySelector('video'))
    expect(container.querySelector('video')).toBeNull()
    expect(screen.getByText('drawing')).toBeTruthy()
  })
  it('waits for a tap when autoplay is blocked', async () => {
    play.mockImplementationOnce(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')))
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Barbell Squat demonstration' }))
    await vi.waitFor(() => expect(screen.queryByRole('button')).toBeNull())
    expect(play).toHaveBeenCalledTimes(2)
  })
  it('waits for a tap when the device asks for reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    show()
    expect(play).not.toHaveBeenCalled()
    expect(screen.getByRole('button')).toBeTruthy()
  })
})

describe('videoFor', () => {
  it('can leave out the closest matches', () => {
    expect(videoFor('squat-hold')).toBe('pause-squat')
    expect(videoFor('squat-hold', { similar: false })).toBeNull()
    expect(videoFor('squat', { similar: false })).toBe('barbell-squat')
  })
  it('only names clips that exist', () => {
    const clips = [...Object.values(EXACT), ...Object.values(SIMILAR)]
    const missing = clips.filter(c => !existsSync(`public/exercise-videos/${c}.mp4`) || !existsSync(`public/exercise-videos/${c}.webp`)
      || !existsSync(`public/exercise-videos/${c}-thumb.webp`))
    expect(missing).toEqual([])
  })
})
