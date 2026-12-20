/**
 * RankSpotlight — a big, tappable rank emblem with a floating detail card.
 *
 * Used only for the two big emblems on the Ranks page (the overall-rank hero
 * and the selected body part). Small badges never use it, so they never move.
 *
 *   • Desktop hover or a tap: the emblem lifts ~4px and bobs slowly, and a soft
 *     glow in the tier colour fades in behind it (CSS: .rank-spot* in index.css,
 *     transform/opacity only, so it's cheap to animate).
 *   • Tapping opens `children` in a small card just below the emblem; tapping
 *     the emblem again, anywhere else, or pressing Escape closes it.
 *   • The card is nudged sideways so it never runs off a 390px phone screen.
 *   • prefers-reduced-motion: the glow still shows, but nothing floats or shimmers.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import RankEmblem from './RankEmblem'

const EDGE = 12   // keep the card at least this far from the screen edge (px)

export default function RankSpotlight({ tier, division, color, size = 96, label, cardLabel, children }) {
  const [open, setOpen] = useState(false)
  const [shift, setShift] = useState(0)
  const wrapRef = useRef(null)
  const cardRef = useRef(null)

  // Close on a tap/click anywhere outside, or on Escape.
  useEffect(() => {
    if (!open) return undefined
    const onDown = e => { if (!wrapRef.current?.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Keep the card on-screen: measure it centred under the emblem, then shift
  // it back inside the viewport if it pokes out either side.
  useLayoutEffect(() => {
    if (!open || !cardRef.current || !wrapRef.current) { setShift(0); return }
    const w = cardRef.current.offsetWidth
    const r = wrapRef.current.getBoundingClientRect()
    const centre = r.left + r.width / 2
    const vw = document.documentElement.clientWidth || window.innerWidth
    const left = centre - w / 2
    const right = centre + w / 2
    let s = 0
    if (left < EDGE) s = EDGE - left
    else if (right > vw - EDGE) s = vw - EDGE - right
    setShift(Math.round(s))
  }, [open])

  return (
    <div className="rank-spot" ref={wrapRef} style={{ '--rank-color': color || 'var(--color-muted)' }}>
      <button type="button" className={`rank-spot-btn${open ? ' is-active' : ''}`}
        aria-expanded={open} aria-label={label} onClick={() => setOpen(o => !o)}>
        <span className="rank-spot-glow" aria-hidden="true"><span /></span>
        <span className="rank-spot-lift">
          <span className="rank-spot-bob">
            <RankEmblem tier={tier} division={division} color={color} size={size} shimmer />
          </span>
        </span>
      </button>
      {open && (
        <div ref={cardRef} className="rank-card" role="dialog" aria-label={cardLabel || label}
          style={{ '--shift': `${shift}px` }}>
          {children}
        </div>
      )}
    </div>
  )
}

/**
 * Hover-only version for the Tiers row: full materials and the same float +
 * glow on desktop hover, but it isn't a button — no tap state, no card, no
 * shimmer (it's a reference row, not your rank).
 */
export function RankHover({ tier, division, color, size = 52 }) {
  return (
    <span className="rank-spot" style={{ '--rank-color': color || 'var(--color-muted)' }}>
      <span className="rank-spot-btn rank-hover">
        <span className="rank-spot-glow" aria-hidden="true"><span /></span>
        <span className="rank-spot-lift">
          <span className="rank-spot-bob">
            <RankEmblem tier={tier} division={division} color={color} size={size} detail="full" />
          </span>
        </span>
      </span>
    </span>
  )
}

/** Thin LP progress bar in the tier colour. value: 0–100. */
export function LpBar({ value, color }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0))
  return (
    <div className="rank-lp-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}>
      <span style={{ width: `${v}%`, background: color }} />
    </div>
  )
}
