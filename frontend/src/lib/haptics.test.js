// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { tick, isHapticsOn, setHapticsOn, subscribeHaptics, __resetForTests } from './haptics'

describe('haptics', () => {
  beforeEach(() => {
    localStorage.clear()
    __resetForTests()
  })
  afterEach(() => {
    delete navigator.vibrate
  })

  it('uses the Vibration API where it exists', () => {
    navigator.vibrate = vi.fn()
    tick()
    expect(navigator.vibrate).toHaveBeenCalledWith(10)
    expect(document.querySelector('input[switch]')).toBeNull()
  })

  it('falls back to clicking a hidden iOS switch (once created, reused)', () => {
    tick()
    const input = document.querySelector('input[switch]')
    expect(input).not.toBeNull()
    const before = input.checked
    tick()
    expect(document.querySelectorAll('input[switch]').length).toBe(1)
    // clicking the label toggles the switch — that toggle is what iOS buzzes for
    expect(input.checked).toBe(!before)
  })

  it('does nothing when turned off, and remembers it', () => {
    navigator.vibrate = vi.fn()
    const seen = []
    subscribeHaptics(v => seen.push(v))
    setHapticsOn(false)
    tick()
    expect(navigator.vibrate).not.toHaveBeenCalled()
    expect(isHapticsOn()).toBe(false)
    expect(seen).toEqual([false])
    __resetForTests()
    expect(isHapticsOn()).toBe(false)  // read back from localStorage
  })

  it('never throws', () => {
    navigator.vibrate = () => { throw new Error('nope') }
    expect(() => tick()).not.toThrow()
  })
})
