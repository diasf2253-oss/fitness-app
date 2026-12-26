import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAreas } from '../../areas/AreasContext'
import { AREA_KEYS, isSceneDimmed } from '../../areas/areas'
import SceneLayers, { layersFor } from './SceneLayers'
import { useTimeOfDay } from './useTimeOfDay'

const FADE_MS = 600
const WIDE = '(min-aspect-ratio: 1/1)'

/** True on a computer / sideways screen, which gets the wide drawings. */
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? false)
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE)
    if (!mq) return undefined
    const on = e => setWide(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

/**
 * The drawn scene behind every screen, and the switch for the area's colours
 * (`data-area` on <html>; index.css holds the three palettes).
 *
 * Content scrolls over it; it never scrolls and never listens to scroll. When
 * the area changes the new scene fades in over the old one, which is then
 * removed. All motion stops while the app is in the background, on dimmed
 * pages, and for people who ask their device for less motion (index.css).
 */
export default function AreaBackdrop() {
  const { area } = useAreas()
  const { pathname } = useLocation()
  const phase = useTimeOfDay()
  const wide = useWide()
  const [inWorkout, setInWorkout] = useState(false)
  const dimmed = isSceneDimmed(pathname, inWorkout)
  const ref = useRef(null)

  const id = `${area}|${phase}|${wide}`
  const [shown, setShown] = useState([id])
  if (shown[shown.length - 1] !== id) setShown([shown[shown.length - 1], id])
  useEffect(() => {
    const timer = setTimeout(() => setShown([id]), FADE_MS)
    return () => clearTimeout(timer)
  }, [id])

  useEffect(() => {
    document.documentElement.dataset.area = area
    // The phone's status bar and the area past the page edge follow the palette
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()
    if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  }, [area])

  // Draw the other two scenes while nothing else is happening, so switching is instant.
  useEffect(() => {
    const timer = setTimeout(() => AREA_KEYS.forEach(k => layersFor(k, phase, wide)), 1500)
    return () => clearTimeout(timer)
  }, [phase, wide])

  useEffect(() => {
    const on = e => setInWorkout(e.detail)
    window.addEventListener(WORKOUT_ACTIVE, on)
    return () => window.removeEventListener(WORKOUT_ACTIVE, on)
  }, [])

  useEffect(() => {
    const sync = () => {
      if (!ref.current) return
      if (document.hidden) ref.current.dataset.paused = ''
      else delete ref.current.dataset.paused
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  return (
    <div ref={ref} className={`area-backdrop${dimmed ? ' is-dimmed' : ''}`} data-phase={phase} aria-hidden="true">
      {shown.map(s => {
        const [a, p, w] = s.split('|')
        return (
          <div key={s} className="scene" data-scene={a}>
            <SceneLayers area={a} phase={p} wide={w === 'true'} />
          </div>
        )
      })}
      <div className="scene-scrim" />
      <div className="scene-dim" />
    </div>
  )
}

const WORKOUT_ACTIVE = 'workout-active'
/** The Workout page says when a session is running, so the scene steps back. */
export function useWorkoutBackdrop(active) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(WORKOUT_ACTIVE, { detail: active }))
    return () => { window.dispatchEvent(new CustomEvent(WORKOUT_ACTIVE, { detail: false })) }
  }, [active])
}
