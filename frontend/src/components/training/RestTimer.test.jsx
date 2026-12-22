// @vitest-environment jsdom
import React, { useState } from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react'
import RestTimer from './RestTimer'
import { start } from './restTimerLogic'

const T0 = new Date('2026-12-21T10:00:00Z').getTime()

function Harness({ seconds = 90, onDone }) {
  const [timer, setTimer] = useState(() => start(1, seconds))
  return <RestTimer timer={timer} onChange={setTimer} onDone={onDone} onClose={() => {}} />
}

describe('RestTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows the right time after the app was frozen in the background', () => {
    render(<Harness seconds={90} />)
    expect(screen.getByText('1:30')).toBeTruthy()
    // Phone locked for 40 s: the clock moves but NO interval ticks run.
    vi.setSystemTime(T0 + 40_000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText('0:50')).toBeTruthy()
  })

  it('pause holds the time while the clock keeps going', () => {
    render(<Harness seconds={60} />)
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(screen.getByText('0:50')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /pause/i }))
    act(() => { vi.advanceTimersByTime(30_000) })
    vi.setSystemTime(T0 + 300_000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText('0:50')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /resume/i }))
    act(() => { vi.advanceTimersByTime(5_000) })
    expect(screen.getByText('0:45')).toBeTruthy()
  })

  it('fires onDone exactly once, even if the end passed while away', () => {
    const onDone = vi.fn()
    render(<Harness seconds={30} onDone={onDone} />)
    vi.setSystemTime(T0 + 120_000)
    act(() => { window.dispatchEvent(new Event('pageshow')) })
    expect(screen.getByText('Done')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(5_000) })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a timer restored already finished does not fire again', () => {
    const onDone = vi.fn()
    const finished = { ...start(1, 30, T0 - 60_000) }
    render(<RestTimer timer={finished} onDone={onDone} onClose={() => {}} />)
    act(() => { vi.advanceTimersByTime(2_000) })
    expect(screen.getByText('Done')).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
  })
})
