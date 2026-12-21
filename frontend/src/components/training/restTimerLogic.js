/**
 * Rest-timer maths, kept pure so it can be tested without a browser.
 *
 * Why timestamps: iOS freezes a web page's timers while the app is in the
 * background or the phone is locked. A countdown that subtracts one per tick
 * therefore "stops" while you're away. Instead we remember the moment the rest
 * ENDS (`endsAt`, ms since epoch) and work out what's left from the clock
 * every time we look — so coming back always shows the right number.
 *
 * State shape (also what's saved in localStorage under STORAGE_KEY):
 *   { sessionId, endsAt, pausedRemaining, total }
 *   - running: endsAt is a timestamp, pausedRemaining is null
 *   - paused:  endsAt is null, pausedRemaining is whole seconds left
 */
export const STORAGE_KEY = 'rest_timer'

// A finished rest is still worth showing ("Done") for a little while after
// a reload; older than this and it's stale, so it isn't restored.
export const RESTORE_GRACE_MS = 2 * 60 * 1000

export function start(sessionId, seconds, now = Date.now()) {
  return { sessionId, endsAt: now + seconds * 1000, pausedRemaining: null, total: seconds }
}

/** Whole seconds left (never negative). Rounds up so "0:01" shows until it's really over. */
export function remainingFrom(state, now = Date.now()) {
  if (!state) return 0
  if (state.pausedRemaining != null) return Math.max(0, state.pausedRemaining)
  return Math.max(0, Math.ceil((state.endsAt - now) / 1000))
}

export function isPaused(state) {
  return !!state && state.pausedRemaining != null
}

export function pause(state, now = Date.now()) {
  if (!state || isPaused(state)) return state
  return { ...state, endsAt: null, pausedRemaining: remainingFrom(state, now) }
}

export function resume(state, now = Date.now()) {
  if (!state || !isPaused(state)) return state
  return { ...state, endsAt: now + state.pausedRemaining * 1000, pausedRemaining: null }
}

/**
 * Decide whether a saved timer should come back after a reload.
 * Returns the state, or null when it belongs to another workout, is malformed,
 * or finished more than RESTORE_GRACE_MS ago.
 */
export function restore(saved, sessionId, now = Date.now()) {
  if (!saved || typeof saved !== 'object' || saved.sessionId !== sessionId) return null
  if (isPaused(saved)) {
    return Number.isFinite(saved.pausedRemaining) ? saved : null
  }
  if (!Number.isFinite(saved.endsAt)) return null
  if (now - saved.endsAt > RESTORE_GRACE_MS) return null
  return saved
}

// localStorage helpers — best-effort (private mode / blocked storage → no-op).
export function load() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') } catch { return null }
}
export function save(state) {
  try {
    if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* ignore */ }
}
