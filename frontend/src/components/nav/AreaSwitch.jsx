/**
 * The round button in the middle of the phone's bar: switches area.
 *
 * Hold it, slide up to an area, let go. Letting go without choosing leaves the
 * menu open to tap. A quick tap opens it too, and so does the keyboard.
 *
 * The slide picks by direction, not by hitting the circle exactly: once the
 * finger is above the button, the nearest option by angle is the hot one.
 */
import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { homeOf } from '../../areas/areas'
import { tick } from '../../lib/haptics'
import { useT } from '../../i18n/I18nProvider'
import AreaMark from './AreaMark'
import NavIcon from './NavIcon'

const HOLD_MS = 140      // shorter than this is a tap
const CLEAR_PX = 48      // how far up the finger goes before it's choosing
const SPREAD = 0.98      // angle between neighbours, in radians

/** Angle of option i out of n, fanned around straight up. */
export const angleOf = (i, n) => (i - (n - 1) / 2) * SPREAD

/** Which option a finger dx, dy from the button's centre points at, or null. */
export function optionAt(dx, dy, n) {
  if (dy > -CLEAR_PX) return null
  const a = Math.atan2(dx, -dy)
  return Math.min(n - 1, Math.max(0, Math.round(a / SPREAD + (n - 1) / 2)))
}

export default function AreaSwitch({ areas, current }) {
  const { t } = useT()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [hot, setHot] = useState(null)
  const hub = useRef(null)
  const options = useRef([])
  // The press in progress: { centre, wasOpen, timer, hot }
  const press = useRef(null)

  function choose(key) {
    setOpen(false)
    setHot(null)
    if (key !== current) navigate(homeOf(key))
  }
  useEffect(() => () => clearTimeout(press.current?.timer), [])

  function down(e) {
    if (e.button) return
    hub.current.setPointerCapture?.(e.pointerId)
    const b = hub.current.getBoundingClientRect()
    press.current = {
      x: b.left + b.width / 2, y: b.top + b.height / 2, wasOpen: open, hot: null,
      timer: setTimeout(() => setOpen(true), HOLD_MS),
    }
  }
  function slide(e) {
    const p = press.current
    if (!p) return
    const i = optionAt(e.clientX - p.x, e.clientY - p.y, areas.length)
    p.hot = i === null ? null : areas[i]
    if (p.hot) { clearTimeout(p.timer); setOpen(true) }
    setHot(p.hot)
  }
  function up() {
    const p = press.current
    if (!p) return
    clearTimeout(p.timer)
    press.current = null
    tick()
    if (p.hot) choose(p.hot)
    else setOpen(!p.wasOpen)
  }
  function cancel() {
    clearTimeout(press.current?.timer)
    press.current = null
    setOpen(false)
    setHot(null)
  }
  // Fires after every tap too; only a keyboard or screen-reader press (detail 0) is handled here
  function click(e) {
    if (e.detail !== 0) return
    setOpen(o => !o)
    if (!open) setTimeout(() => options.current[areas.indexOf(current)]?.focus(), 30)
  }
  function key(e) {
    if (!open) return
    if (e.key === 'Escape') { setOpen(false); hub.current.focus() }
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    const i = options.current.indexOf(document.activeElement)
    if (step && i >= 0) options.current[(i + step + areas.length) % areas.length].focus()
  }

  return (
    <>
      <div className={`area-veil${open ? ' is-open' : ''}`} onClick={() => setOpen(false)} />
      <div className={`area-switch${open ? ' is-open' : ''}`} data-tour="switch" onKeyDown={key}
        onContextMenu={e => e.preventDefault()}>
        <p className="area-hint" aria-hidden="true">{t('areas.hint')}</p>
        {areas.map((k, i) => {
          const a = angleOf(i, areas.length)
          return (
            <button key={k} type="button" ref={el => { options.current[i] = el }} data-for={k}
              className={`area-option${hot === k ? ' is-hot' : ''}`} tabIndex={open ? 0 : -1}
              aria-current={k === current ? 'true' : undefined}
              style={{ '--x': `${Math.round(Math.sin(a) * 128)}px`, '--y': `${Math.round(-Math.cos(a) * 138 - 14)}px` }}
              onClick={() => { tick(); choose(k); hub.current.focus({ preventScroll: true }) }}>
              <NavIcon name={k} />
              <span>{t(`areas.${k}`)}</span>
            </button>
          )
        })}
        <button ref={hub} type="button" className="area-hub" aria-haspopup="true" aria-expanded={open}
          aria-label={t('areas.switch', { area: t(`areas.${current}`) })}
          onPointerDown={down} onPointerMove={slide} onPointerUp={up} onPointerCancel={cancel} onClick={click}>
          <AreaMark current={current} />
        </button>
      </div>
    </>
  )
}
