import React from 'react'

/**
 * The app's mark: three linked rings, one per area (Training on top, Health
 * and Diet below). As the logo all three are lit and interlock; on the area
 * button only the current area's ring is lit. scripts/make_icons.py draws the
 * same mark for the home-screen icon.
 */
const RINGS = {
  training: { x: 50, y: 33, color: '#c9cacb' },
  health: { x: 33, y: 63, color: '#5f80c9' },
  diet: { x: 67, y: 63, color: '#6fb18f' },
}
const R = 23
// Where the first ring crosses back over the second, so they truly link
const LINKS = [['training', 'health'], ['training', 'diet'], ['health', 'diet']].map(([a, b]) => {
  const [A, B] = [RINGS[a], RINGS[b]]
  const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy), h = Math.sqrt(R * R - d * d / 4)
  const [cx, cy] = [1, -1].map(q => [(A.x + B.x) / 2 - q * dy / d * h, (A.y + B.y) / 2 + q * dx / d * h])
    .sort((m, n) => Math.hypot(n[0] - 50, n[1] - 53) - Math.hypot(m[0] - 50, m[1] - 53))[0]   // the outer crossing
  const t = Math.atan2(cy - A.y, cx - A.x)
  const p = v => `${(A.x + Math.cos(v) * R).toFixed(1)} ${(A.y + Math.sin(v) * R).toFixed(1)}`
  return { color: A.color, d: `M${p(t - 0.42)}A${R} ${R} 0 0 1 ${p(t + 0.42)}` }
})

export default function AreaMark({ current = null }) {
  const w = current ? 8 : 9
  const order = Object.keys(RINGS).sort((a, b) => (a === current) - (b === current))
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {order.map(k => (
        <circle key={k} cx={RINGS[k].x} cy={RINGS[k].y} r={R} stroke={RINGS[k].color}
          fill={k === current ? RINGS[k].color : 'none'} fillOpacity="0.4"
          strokeWidth={k === current ? w + 2 : w} opacity={!current || k === current ? 1 : 0.42} />
      ))}
      {!current && LINKS.map(l => <path key={l.d} d={l.d} fill="none" stroke={l.color} strokeWidth={w} />)}
    </svg>
  )
}
