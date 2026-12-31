/**
 * Where a sync is, for the first login's steps (FirstSyncGate in App.jsx):
 * 0 connecting · 1 getting the data · 2 saving it on this device · 3 done.
 */
let step = 0
const listeners = new Set()

export function reportSyncStep(next) {
  step = next
  listeners.forEach(fn => fn(step))
}

/** Calls fn now and on every change. Returns the function that stops it. */
export function onSyncStep(fn) {
  listeners.add(fn)
  fn(step)
  return () => listeners.delete(fn)
}
