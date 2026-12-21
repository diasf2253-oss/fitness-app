/**
 * Haptics — a short "tick" you feel on key gym actions.
 *
 * Two routes, because the platforms differ:
 *  - Android / Chrome: the standard Vibration API (`navigator.vibrate`).
 *  - iPhone: Safari has no Vibration API. But since iOS 18, toggling a native
 *    switch control (`<input type="checkbox" switch>`) gives the system's
 *    selection haptic — and clicking its <label> from script counts, as long
 *    as it happens *inside a tap handler*. So we keep one invisible switch in
 *    the page and click its label. On older iOS it's simply silent.
 *
 * Rules: call tick() synchronously from a tap (before any `await`), or iOS
 * won't buzz. It can't buzz on its own later (e.g. when a timer runs out) —
 * the rest-over push notification does that job.
 *
 * Off switch: localStorage `haptics_off` = '1', read synchronously, with a
 * subscribe() for the Settings toggle (same pattern as lib/audio.js mute).
 */
const OFF_KEY = 'haptics_off'
const listeners = new Set()

function readOff() {
  try { return localStorage.getItem(OFF_KEY) === '1' } catch { return false }
}

let off = readOff()

export function isHapticsOn() {
  return !off
}

export function setHapticsOn(on) {
  off = !on
  try { localStorage.setItem(OFF_KEY, off ? '1' : '0') } catch { /* in-memory only */ }
  listeners.forEach(fn => { try { fn(!off) } catch { /* ignore */ } })
}

export function subscribeHaptics(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

let label = null

// Lazily create the hidden switch the first time it's needed.
function iosSwitchLabel() {
  if (label?.isConnected) return label
  if (typeof document === 'undefined' || !document.body) return null
  label = document.createElement('label')
  label.setAttribute('aria-hidden', 'true')
  label.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-9999px'
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.setAttribute('switch', '')
  input.tabIndex = -1
  label.appendChild(input)
  document.body.appendChild(label)
  return label
}

/** One light tick. Silent no-op when turned off or unsupported. */
export function tick() {
  if (off) return
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10)
      return
    }
    iosSwitchLabel()?.click()
  } catch { /* haptics must never break a tap */ }
}

// Test-only reset hook.
export function __resetForTests() {
  label?.remove()
  label = null
  listeners.clear()
  off = readOff()
}
