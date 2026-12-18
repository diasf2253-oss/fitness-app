/**
 * Simple line icons for the intro's answer cards. Drawn on a 24×24 grid in
 * currentColor, so a card's selected state recolours them for free.
 */
import React from 'react'

const PATHS = {
  flame: 'M12 2.5c1.5 3.5 6 5.5 6 11a6 6 0 0 1-12 0c0-3 1.5-4.5 3-6 0 2.5 1.5 4 3 4 0-3.5-1.5-6.5 0-9z',
  dumbbell: 'M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8z',
  down: 'M12 5v14M6 13l6 6 6-6',
  up: 'M12 19V5M6 11l6-6 6 6',
  equal: 'M5 9h14M5 15h14',
  question: 'M9 9a3 3 0 1 1 4.2 2.75c-.75.35-1.2 1-1.2 1.75V14M12 18h.01',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  back: 'M15 5l-7 7 7 7',
  male: 'M10 9.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM13.5 10.5 20 4M15 4h5v5',
  female: 'M12 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 13v8M9 18h6',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  sparkle: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M6 18l3-3M15 9l3-3',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  health: 'M3 12h4l2-5 4 10 2-5h6',
}

export function Icon({ name, size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

/** 1–4 rising bars: training experience and speed levels. */
export function Bars({ level, of = 4, size = 24 }) {
  const w = 18 / of
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => {
        const h = 5 + (i + 1) * (14 / of)
        return (
          <rect key={i} x={3 + i * w + 0.75} y={21 - h} width={w - 1.5} height={h} rx="1.2"
            fill="currentColor" opacity={i < level ? 1 : 0.22} />
        )
      })}
    </svg>
  )
}
