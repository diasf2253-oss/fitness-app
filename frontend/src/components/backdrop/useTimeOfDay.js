import { useEffect, useState } from 'react'

export const PHASES = ['day', 'dusk', 'night']

/** day 09–17 · dusk (low, warm sun) 05–09 and 17–21 · night 21–05, by the device's clock. */
export function phaseForDate(date) {
  const h = date.getHours()
  if (h >= 9 && h < 17) return 'day'
  return h >= 5 && h < 21 ? 'dusk' : 'night'
}

const RECHECK_MS = 10 * 60 * 1000
const OVERRIDE_KEY = 'scene_phase'

/**
 * Preview override: open any page with `?scene=day|dusk|night` to pin
 * the backdrop to that phase for this tab (`?scene=auto` clears it). Purely
 * cosmetic — handy for checking each look without waiting for the clock.
 */
export function readPhaseOverride() {
  try {
    const q = new URLSearchParams(window.location.search).get('scene')
    if (q === 'auto') sessionStorage.removeItem(OVERRIDE_KEY)
    else if (PHASES.includes(q)) sessionStorage.setItem(OVERRIDE_KEY, q)
    const saved = sessionStorage.getItem(OVERRIDE_KEY)
    return PHASES.includes(saved) ? saved : null
  } catch {
    return null   // private mode / blocked storage
  }
}

/**
 * The current phase of the day from the device clock. Re-checks every 10
 * minutes and whenever the app comes back to the foreground (an installed
 * PWA is usually resumed, not reloaded). State only changes when the phase
 * does — a handful of times a day, never on scroll.
 */
export function useTimeOfDay() {
  const [phase, setPhase] = useState(() => readPhaseOverride() || phaseForDate(new Date()))

  useEffect(() => {
    const check = () => setPhase(readPhaseOverride() || phaseForDate(new Date()))
    const id = setInterval(check, RECHECK_MS)
    const onVisible = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return phase
}
