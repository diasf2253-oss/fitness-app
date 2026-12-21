// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import {
  start, remainingFrom, pause, resume, restore, isPaused, load, save,
  RESTORE_GRACE_MS, STORAGE_KEY,
} from './restTimerLogic'

const T0 = 1_000_000

describe('restTimerLogic', () => {
  it('counts down from the clock, not from ticks', () => {
    const s = start(7, 90, T0)
    expect(remainingFrom(s, T0)).toBe(90)
    // 40 s away from the app (no ticks ran) → 50 s left on return
    expect(remainingFrom(s, T0 + 40_000)).toBe(50)
  })

  it('rounds up partial seconds and never goes negative', () => {
    const s = start(7, 10, T0)
    expect(remainingFrom(s, T0 + 9_001)).toBe(1)
    expect(remainingFrom(s, T0 + 10_000)).toBe(0)
    expect(remainingFrom(s, T0 + 999_999)).toBe(0)
  })

  it('pause freezes the time left; resume continues from it', () => {
    let s = start(7, 60, T0)
    s = pause(s, T0 + 20_000)
    expect(isPaused(s)).toBe(true)
    expect(remainingFrom(s, T0 + 500_000)).toBe(40)  // time passes, still 40
    s = resume(s, T0 + 500_000)
    expect(isPaused(s)).toBe(false)
    expect(remainingFrom(s, T0 + 510_000)).toBe(30)
  })

  it('pause/resume are no-ops in the wrong state', () => {
    const running = start(7, 60, T0)
    expect(resume(running, T0)).toBe(running)
    const paused = pause(running, T0)
    expect(pause(paused, T0 + 1000)).toBe(paused)
  })

  describe('restore', () => {
    it('brings back a running timer for the same workout', () => {
      const s = start(7, 60, T0)
      expect(restore(s, 7, T0 + 30_000)).toEqual(s)
    })
    it('ignores another workout', () => {
      expect(restore(start(7, 60, T0), 8, T0)).toBeNull()
    })
    it('keeps a just-finished rest (shows Done) but drops a stale one', () => {
      const s = start(7, 60, T0)
      expect(restore(s, 7, T0 + 60_000 + RESTORE_GRACE_MS)).toEqual(s)
      expect(restore(s, 7, T0 + 60_000 + RESTORE_GRACE_MS + 1)).toBeNull()
    })
    it('brings back a paused timer however long ago', () => {
      const p = pause(start(7, 60, T0), T0 + 10_000)
      expect(restore(p, 7, T0 + 10 * 3600_000)).toEqual(p)
    })
    it('rejects junk', () => {
      expect(restore(null, 7)).toBeNull()
      expect(restore('x', 7)).toBeNull()
      expect(restore({ sessionId: 7, endsAt: 'soon', pausedRemaining: null }, 7)).toBeNull()
    })
  })

  describe('storage', () => {
    beforeEach(() => localStorage.clear())
    it('round-trips and clears', () => {
      const s = start(7, 60, T0)
      save(s)
      expect(load()).toEqual(s)
      save(null)
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
      expect(load()).toBeNull()
    })
    it('survives corrupt JSON', () => {
      localStorage.setItem(STORAGE_KEY, '{nope')
      expect(load()).toBeNull()
    })
  })
})
