// @vitest-environment jsdom
/**
 * The backdrop must stay out of the way: decorative (aria-hidden), quieter on
 * busy screens, and never re-rendered by scrolling.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import React, { Profiler } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import ForestBackdrop from './ForestBackdrop'

afterEach(cleanup)

function renderAt(path, onRender = () => {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Profiler id="bd" onRender={onRender}>
        <ForestBackdrop />
      </Profiler>
    </MemoryRouter>,
  )
}

describe('ForestBackdrop', () => {
  it('is hidden from assistive tech', () => {
    const { container } = renderAt('/')
    const el = container.querySelector('.forest-backdrop')
    expect(el.getAttribute('aria-hidden')).toBe('true')
  })

  it('is quiet (half strength, no motion) on Workout and Diet', () => {
    const home = renderAt('/').container.querySelector('.forest-backdrop')
    const homeMist = parseFloat(home.style.getPropertyValue('--scene-mist1'))
    expect(home.classList.contains('is-quiet')).toBe(false)
    cleanup()
    const workout = renderAt('/workout').container.querySelector('.forest-backdrop')
    expect(workout.classList.contains('is-quiet')).toBe(true)
    expect(parseFloat(workout.style.getPropertyValue('--scene-mist1'))).toBeCloseTo(homeMist / 2)
  })

  it('does not re-render on scroll', () => {
    let renders = 0
    renderAt('/', () => { renders += 1 })
    const before = renders
    act(() => {
      for (let i = 0; i < 20; i++) {
        window.scrollY = i * 50
        fireEvent.scroll(window)
        fireEvent.scroll(document)
      }
    })
    expect(renders).toBe(before)
  })

  it('pauses while the app is in the background', () => {
    const { container } = renderAt('/')
    const el = container.querySelector('.forest-backdrop')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(el.hasAttribute('data-paused')).toBe(true)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(el.hasAttribute('data-paused')).toBe(false)
  })
})
