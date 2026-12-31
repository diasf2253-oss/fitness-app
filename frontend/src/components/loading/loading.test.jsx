// @vitest-environment jsdom
/** SaveButton, the placeholders, and when the opening screen (index.html) comes and goes. */
import { readFileSync } from 'node:fs'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LANGUAGES, loadLanguage } from '../../i18n'
import SaveButton from './SaveButton'
import Skeleton, { PageSkeleton } from './Skeleton'

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('SaveButton', () => {
  it('cannot be tapped again while saving, and says what it is doing', () => {
    const onClick = vi.fn()
    const { rerender } = render(<SaveButton onClick={onClick}>Save</SaveButton>)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    rerender(<SaveButton busy onClick={onClick}>Save</SaveButton>)
    fireEvent.click(screen.getByRole('button', { name: 'Saving…' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(<SaveButton done onClick={onClick}>Save</SaveButton>)
    expect(screen.getByRole('button', { name: 'Saved' }).dataset.state).toBe('done')
  })
  it('stays off when the page says so', () => {
    render(<SaveButton disabled>Save</SaveButton>)
    expect(screen.getByRole('button').disabled).toBe(true)
  })
})

it.each(['health', 'diet', 'training', 'list', 'cards'])('Skeleton draws %s', kind => {
  const { container } = render(<Skeleton kind={kind} />)
  expect(container.querySelectorAll('.bone').length).toBeGreaterThan(5)
})
it('PageSkeleton has a shape for any address', () => {
  const { container } = render(<PageSkeleton path="/something-new" />)
  expect(container.querySelectorAll('.bone').length).toBeGreaterThan(5)
})

describe('the opening screen', () => {
  const html = readFileSync('index.html', 'utf8')
  const element = html.match(/<div id="splash"[\s\S]*?\n    <\/div>/)[0]
  const shown = () => document.querySelector('.splash:not(.is-leaving)')
  let splash
  let drawnFor   // how long the drawing has run; null = reduced motion

  beforeEach(async () => {
    vi.useFakeTimers()
    drawnFor = 5000
    Element.prototype.getAnimations = () => (drawnFor === null ? [] : [{ currentTime: drawnFor }])
    document.body.innerHTML = element
    vi.resetModules()
    splash = await import('./splash')
  })
  afterEach(() => { document.body.innerHTML = ''; delete Element.prototype.getAnimations })

  it('stays while anything holds it, across a hand-over, then goes', () => {
    const first = splash.holdSplash()
    splash.settleSplash()
    vi.advanceTimersByTime(5000)
    expect(shown()).toBeTruthy()
    first()
    const second = splash.holdSplash()
    vi.advanceTimersByTime(5000)
    expect(shown()).toBeTruthy()
    second(); second()   // letting go twice counts once
    vi.advanceTimersByTime(1000)
    expect(document.querySelector('.splash')).toBeNull()
  })

  it('always finishes the drawing first', () => {
    drawnFor = 300
    splash.settleSplash()
    vi.advanceTimersByTime(500)
    expect(shown()).toBeTruthy()
    drawnFor = 900
    vi.advanceTimersByTime(200)
    expect(shown()).toBeNull()
  })

  it('does not make anyone wait under reduced motion', () => {
    drawnFor = null
    splash.settleSplash()
    vi.advanceTimersByTime(50)
    expect(shown()).toBeNull()
  })

  it('comes back for a sign-in, without old steps', () => {
    const first = splash.holdSplash()
    splash.splashSteps(['One', 'Two', 'Three'], 1)
    expect([...document.querySelectorAll('.splash-steps li')].map(li => li.className)).toEqual(['done', 'now', ''])
    first()
    vi.advanceTimersByTime(1000)
    expect(document.querySelector('.splash')).toBeNull()
    splash.holdSplash()
    expect(shown()).toBeTruthy()
    expect(document.querySelectorAll('.splash-steps li')).toHaveLength(0)
  })

  it('says "still loading" in the same words as the translations', async () => {
    for (const { code } of LANGUAGES) {
      const text = (await loadLanguage(code), JSON.parse(readFileSync(`src/i18n/${code}.json`, 'utf8'))).splash.slow
      expect(html).toContain(text)
    }
  })
})
