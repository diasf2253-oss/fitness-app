/**
 * RestTimer — a sticky countdown bar shown after completing a set.
 *
 * Deliberately minimal: the countdown plus exactly two controls, Pause/Resume
 * and Skip. There is no −15/+15 or "add seconds" — the owner asked for a bar
 * that doesn't need reading mid-set. Rest duration comes from the routine's
 * rest_seconds when set, otherwise the Settings default (see restForExercise
 * in pages/Workout.jsx); it is not adjusted from here.
 *
 * The countdown is worked out from the clock (`timer.endsAt`), not by counting
 * ticks — iOS freezes timers while the app is in the background, so a tick
 * counter "stops" whenever you leave. See restTimerLogic.js.
 *
 * Controlled component: Workout owns the timer state (and saves it, so it
 * survives a reload).
 *
 * Props:
 *   timer    — state from restTimerLogic.start()
 *   onChange — called with the new state on Pause/Resume
 *   onDone   — called once when the timer hits zero while on screen
 *   onClose  — called when the user dismisses/skips the timer
 */
import React, { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n'
import { tick } from '../../lib/haptics'
import { exitTime } from '../../lib/motion'
import { remainingFrom, isPaused, pause, resume } from './restTimerLogic'

// Android only (iOS Safari has no Vibration API; there the rest-over push
// notification buzzes instead). Not a user tap, so the iOS haptic trick can't run.
function vibrate() {
  try { navigator.vibrate?.([200, 100, 200]) } catch (_) { /* ignore */ }
}

function fmt(total) {
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// Ghost button on the coloured bar. Generous height for gym thumbs; the two
// buttons sit at a fixed width so the row never overflows a ~360px phone.
const ctrlBtn = {
  flex: '0 0 auto',
  minWidth: 92,
  minHeight: 44,
  background: 'color-mix(in srgb, var(--color-on-primary) 14%, transparent)',
  color: 'var(--color-on-primary)',
  boxShadow: 'none',
  padding: '0.4rem 0.6rem',
}

export default function RestTimer({ timer, onChange, onDone, onClose }) {
  const [now, setNow] = useState(() => Date.now())
  const remaining = remainingFrom(timer, now)
  const paused = isPaused(timer)
  const [leaving, setLeaving] = useState(false)
  // A timer restored already-finished shouldn't buzz again.
  const firedRef = useRef(remaining <= 0)

  useEffect(() => {
    // Re-read the clock every 250 ms (smooth second changes) and the moment
    // the app comes back to the foreground.
    const refresh = () => setNow(Date.now())
    const id = paused ? null : setInterval(refresh, 250)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      if (id) clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [paused])

  useEffect(() => {
    if (remaining <= 0 && !firedRef.current) {
      firedRef.current = true
      if (document.visibilityState === 'visible') vibrate()
      onDone?.()
    }
  }, [remaining, onDone])

  function togglePause() {
    tick()
    const at = Date.now()
    onChange?.(paused ? resume(timer, at) : pause(timer, at))
    setNow(at)
  }

  async function close() {
    if (leaving) return
    tick()
    setLeaving(true)
    await exitTime(180)   // .rest-bar.leaving
    onClose?.()
  }

  const isDone = remaining <= 0

  return (
    <div className={`rest-bar${isDone ? ' done' : paused ? ' paused' : ''}${leaving ? ' leaving' : ''}`}>
      {!isDone && (
        <span className="rest-level" aria-hidden="true" style={{ transform: `scaleX(${timer.total ? Math.min(1, remaining / timer.total) : 0})` }} />
      )}
      <span className="rest-time">{isDone ? t('common.done') : fmt(remaining)}</span>
      <span style={{ fontSize: '0.8125rem', opacity: 0.75 }}>
        {t(paused && !isDone ? 'restTimer.paused' : 'restTimer.rest')}
      </span>
      <span className="spacer" />
      {!isDone && (
        <button
          aria-label={paused ? t('restTimer.resume') : t('restTimer.pause')}
          style={ctrlBtn}
          onClick={togglePause}
        >
          <span className={paused ? 'pp-icon play' : 'pp-icon'} aria-hidden="true"><i /><i /></span>
          {t(paused ? 'restTimer.resumeShort' : 'restTimer.pauseShort')}
        </button>
      )}
      <button
        style={{ ...ctrlBtn, minWidth: 76, background: 'color-mix(in srgb, var(--color-on-primary) 22%, transparent)' }}
        onClick={close}
      >
        {t(isDone ? 'restTimer.dismiss' : 'restTimer.skip')}
      </button>
    </div>
  )
}
