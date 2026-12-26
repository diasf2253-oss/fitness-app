// @vitest-environment jsdom
/** The area button: hold and slide, tap, keyboard. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AREA_KEYS } from '../../areas/areas'
import AreaSwitch, { angleOf, optionAt } from './AreaSwitch'

const Where = () => <output>{useLocation().pathname}</output>
const setup = (areas = AREA_KEYS, current = 'health') => render(
  <MemoryRouter initialEntries={['/health']}><AreaSwitch areas={areas} current={current} /><Where /></MemoryRouter>)
const hub = () => screen.getByRole('button', { name: /^Switch area/ })
const where = () => screen.getByRole('status').textContent
const isOpen = () => hub().getAttribute('aria-expanded') === 'true'

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom has no PointerEvent: a mouse event carries the coordinates
  window.PointerEvent = window.PointerEvent || window.MouseEvent
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('which option the finger points at', () => {
  it('each option by its own direction', () => {
    for (const n of [2, 3]) {
      for (let i = 0; i < n; i++) {
        const a = angleOf(i, n)
        expect(optionAt(Math.sin(a) * 140, -Math.cos(a) * 140, n)).toBe(i)
      }
    }
  })
  it('nothing until the finger has left the button upwards', () => {
    expect(optionAt(0, 0, 3)).toBeNull()
    expect(optionAt(30, -40, 3)).toBeNull()
  })
})

describe('AreaSwitch', () => {
  it('hold, slide up, let go: goes to that area', () => {
    setup()
    fireEvent.pointerDown(hub(), { clientX: 0, clientY: 0 })
    expect(isOpen()).toBe(false)
    act(() => { vi.advanceTimersByTime(200) })
    expect(isOpen()).toBe(true)
    fireEvent.pointerMove(hub(), { clientX: 0, clientY: -140 })
    fireEvent.pointerUp(hub())
    expect(where()).toBe('/workout')
    expect(isOpen()).toBe(false)
  })

  it('a tap opens it and marks where you are; another option switches', () => {
    setup()
    fireEvent.pointerDown(hub(), { clientX: 0, clientY: 0 })
    fireEvent.pointerUp(hub())
    fireEvent.click(hub(), { detail: 1 })      // the click that follows every tap changes nothing
    expect(isOpen()).toBe(true)
    expect(screen.getByRole('button', { name: 'Health' }).getAttribute('aria-current')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Diet' }))
    expect(where()).toBe('/diet')
  })

  it('letting go back on the button leaves it open; tapping again closes', () => {
    setup()
    fireEvent.pointerDown(hub(), { clientX: 0, clientY: 0 })
    act(() => { vi.advanceTimersByTime(200) })
    fireEvent.pointerUp(hub())
    expect(isOpen()).toBe(true)
    fireEvent.pointerDown(hub(), { clientX: 0, clientY: 0 })
    fireEvent.pointerUp(hub())
    expect(isOpen()).toBe(false)
    expect(where()).toBe('/health')
  })

  it('works from the keyboard', () => {
    setup()
    fireEvent.click(hub(), { detail: 0 })
    act(() => { vi.advanceTimersByTime(50) })
    expect(document.activeElement.textContent).toBe('Health')
    fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' })
    expect(document.activeElement.textContent).toBe('Training')
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(isOpen()).toBe(false)
  })
})
