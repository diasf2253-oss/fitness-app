/**
 * RankEmblem — an original SVG emblem per tier, in the spirit of competitive
 * game rank icons: the silhouette grows more elaborate as you climb, and small
 * pips underneath show the division (III = 1 pip … I = 3 pips).
 *
 *   Wood      rounded plaque        Platinum  faceted rhombus
 *   Bronze    shield                Diamond   cut gem
 *   Silver    double-rim shield     Champion  gem with wings
 *   Gold      faceted hexagon       Titan     spiked crest
 *                                   Olympian  radiant star
 *
 * Art style ("premium flat-plus"): every emblem is built in layers —
 *   1. a soft drop shadow, 2. a multi-stop base gradient, 3. a per-tier
 *   MATERIAL layer (wood grain, worn bronze, brushed silver, polished gold…),
 *   4. an inner bevel (light top edge, dark bottom edge), 5. one sharp
 *   specular highlight. Divisions add detail: III = base, II = an engraved
 *   trim line, I = trim + a jewel stud on top + a brighter shine.
 *
 * Detail level: big emblems (≥ 48 px) get everything above; small ones (the
 * 22–40 px badges in lists) get a "lite" version — base gradient + bevel +
 * one highlight — so they stay clean instead of noisy. The pips are always
 * drawn, because they're what stays readable at tiny sizes.
 *
 * Colours are NOT chosen here — they come from the rank engine
 * (backend/app/services/training/ranks.py TIER_COLORS, mirrored in src/local/api/ranks.js) and
 * are passed in. Every lighter/darker shade below is derived from that one
 * colour with shade(), so the emblem, body map and badges always agree.
 * No filters are used (they're slow to paint); all depth is gradients + paths.
 */
import React, { useId } from 'react'
import { useT } from '../../i18n/I18nProvider'

// Mirrors backend/app/services/training/ranks.py TIERS (ascending).
export const TIERS = ['Wood', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'Titan', 'Olympian']
const DIVISION_PIPS = { III: 1, II: 2, I: 3 }
const DIVISIONS = ['III', 'II', 'I']
// Mirrors ranks.py UNRANKED_COLOR — the locked emblem is a greyed-out Wood plaque in it.
const UNRANKED_COLOR = '#3a423c'
/** Below this size the emblem draws its simplified "lite" version. */
export const FULL_DETAIL_MIN = 48
/** Diamond and up get the idle shimmer (when the caller asks for it). */
const SHIMMER_FROM = 5

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb colour. */
export function shade(hex, amt) {
  const n = parseInt(hex.replace('#', ''), 16)
  const ch = s => {
    const v = (n >> s) & 255
    return Math.max(0, Math.min(255, Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt))))
  }
  return `#${[16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('')}`
}

/** A whole ramp of shade() steps from one colour: ramp('#e3b341', [.5, 0, -.5]). */
export function ramp(hex, amts) {
  return amts.map(a => shade(hex, a))
}

/**
 * One headline rank for the whole body.
 *
 * Every ranked body part has an exact ladder position:
 *   tierIndex × 3 + divisionStep (III = 0, II = 1, I = 2) + lp / 100
 * e.g. Gold II with 64 LP = 3×3 + 1 + 0.64 = 10.64. The overall position is
 * the plain average of those; its whole part picks the tier + division and the
 * fractional part × 100 is the overall LP. (Older versions rounded the average
 * and showed no LP, so the division could read one step higher.)
 *
 * Returns null when nothing is ranked yet, else
 *   { tier, division, lp, position, color, n, parts: [{muscle, tier, division, lp, color}] }
 */
export function overallRank(data) {
  const tiers = data?.tiers?.length ? data.tiers : TIERS
  const ranked = (data?.body_parts || []).filter(b => b?.ranked && tiers.includes(b.tier))
  if (!ranked.length) return null
  const top = tiers.length * 3                         // one past Olympian I
  const positions = ranked.map(b => {
    const lp = Math.max(0, Math.min(100, Number(b.lp) || 0))
    return tiers.indexOf(b.tier) * 3 + Math.max(0, DIVISIONS.indexOf(b.division)) + lp / 100
  })
  const position = positions.reduce((a, b) => a + b, 0) / positions.length
  let step, lp
  if (position >= top - 1e-9) {                // maxed out → Olympian I, 100 LP
    step = top - 1
    lp = 100
  } else {
    step = Math.floor(position + 1e-9)                 // tolerate float fuzz (9.9999… → 10)
    lp = Math.min(99, Math.max(0, Math.round((position - step) * 100)))
  }
  const tier = tiers[Math.floor(step / 3)]
  return {
    tier,
    division: DIVISIONS[step % 3],
    lp,
    position,
    color: data?.tier_colors?.[tier] || '#93a08c',
    n: ranked.length,
    parts: ranked.map(b => ({ muscle: b.muscle, tier: b.tier, division: b.division, lp: b.lp, color: b.color })),
  }
}

/** The division after this one ("Gold II" → Gold I, "Gold I" → Platinum III), or null at the top. */
export function nextDivision(tier, division, tiers = TIERS) {
  const step = tiers.indexOf(tier) * 3 + Math.max(0, DIVISIONS.indexOf(division)) + 1
  if (tiers.indexOf(tier) < 0 || step >= tiers.length * 3) return null
  return { tier: tiers[Math.floor(step / 3)], division: DIVISIONS[step % 3] }
}

// ── Geometry (64×64 box; emblem in y≈3–56, pips at y=60). Silhouettes are the
//    approved ones — only the paint on them changes. ──────────────────────────
const path = pts => `M${pts.map(p => p.join(' ')).join(' L')} Z`
const pts = list => list.map(p => p.join(',')).join(' ')

const PLAQUE = 'M23 12 H41 A9 9 0 0 1 50 21 V39 A9 9 0 0 1 41 48 H23 A9 9 0 0 1 14 39 V21 A9 9 0 0 1 23 12 Z'
const SHIELD = 'M32 6 L52 13 V30 C52 43 43 50 32 55 C21 50 12 43 12 30 V13 Z'
const SHIELD_IN = 'M32 12 L46 17 V30 C46 39 40 44 32 48 C24 44 18 39 18 30 V17 Z'
const HEX = [[32, 5], [54, 17.5], [54, 42.5], [32, 55], [10, 42.5], [10, 17.5]]
const HEX_IN = [[32, 16], [44, 23], [44, 37], [32, 44], [20, 37], [20, 23]]
const RHOMB = [[32, 4], [56, 30], [32, 56], [8, 30]]
const RHOMB_IN = [[32, 16], [44, 30], [32, 44], [20, 30]]
const GEM = [[20, 9], [44, 9], [57, 23], [32, 56], [7, 23]]
const CHAMP_GEM = [[24, 8], [40, 8], [50, 20], [32, 54], [14, 20]]
const WING_L = 'M22 22 C14 18 7 20 3 26 C9 26 12 29 13 33 C16 30 19 30 22 32 Z'
const WING_R = 'M42 22 C50 18 57 20 61 26 C55 26 52 29 51 33 C48 30 45 30 42 32 Z'
const CREST = [[10, 22], [18, 7], [25, 17], [32, 3], [39, 17], [46, 7], [54, 22], [50, 41], [32, 55], [14, 41]]
const CREST_IN = 'M17 26 H47 L44 39 L32 48 L20 39 Z'
const STAR = Array.from({ length: 16 }, (_, i) => {
  const r = i % 2 === 0 ? 27 : 13
  const a = (Math.PI * 2 * i) / 16 - Math.PI / 2
  return [+(32 + r * Math.cos(a)).toFixed(1), +(30 + r * Math.sin(a)).toFixed(1)]
})

// Per tier: silhouette, centre (for trim scaling), specular spot [x, y, angle,
// half-length], the top anchor for the division-I jewel, and the trim scale.
const SHAPES = [
  { d: PLAQUE, c: [32, 30], spec: [24, 16.5, -6, 6], top: [32, 12], trim: 0.78 },
  { d: SHIELD, c: [32, 30], spec: [20, 16, -18, 5.5], top: [32, 6], trim: 0.8 },
  { d: SHIELD, c: [32, 30], spec: [20, 16, -18, 5.5], top: [32, 6], trim: 0.88 },
  { d: path(HEX), c: [32, 30], spec: [19, 16, -30, 6], top: [32, 5], trim: 0.84 },
  { d: path(RHOMB), c: [32, 30], spec: [19, 18, -47, 6.5], top: [32, 4], trim: 0.82 },
  { d: path(GEM), c: [32, 27], spec: [17, 14, -30, 5], top: [32, 9], trim: 0.8 },
  { d: path(CHAMP_GEM), c: [32, 25], spec: [23, 12, -30, 4.5], top: [32, 8], trim: 0.78 },
  { d: path(CREST), c: [32, 31], spec: [21, 21, -12, 5], top: [32, 3], trim: 0.84 },
  { d: path(STAR), c: [32, 30], spec: [26, 20, -40, 4], top: [32, 3], trim: 0.7 },
]

/** The outlines the rank-up animations draw with (rankup/scenes.js). */
export const GEOMETRY = { SHAPES, SHIELD, STAR, WING_L, WING_R, HEX, RHOMB, CHAMP_GEM: path(CHAMP_GEM) }

// Base-gradient stops (shade amounts, top-left → bottom-right) per tier.
const STOPS = [
  [0.2, 0.08, -0.06, -0.2, -0.36],    // Wood: matte, low contrast
  [0.42, 0.16, -0.08, -0.28, -0.5],   // Bronze: warm metal
  [0.58, 0.22, -0.16, 0.1, -0.36],    // Silver: banded, cool
  [0.62, 0.24, -0.3, 0.14, -0.58],    // Gold: polished, deep shadows
  [0.62, 0.36, 0.12, 0.3, -0.12],     // Platinum: bright, less contrast than gold
  [0.5, 0.15, -0.15, -0.4, -0.6],     // Diamond (mostly under facets)
  [0.5, 0.15, -0.15, -0.4, -0.6],     // Champion gem
  [-0.42, -0.6, -0.72, -0.64, -0.84], // Titan: dark forged steel
  [0.85, 0.5, 0.2, 0, -0.3],          // Olympian: radial, white-hot centre
]

// Light comes from the top-left; a face pointing that way gets lighter.
const LIGHT = [-0.55, -0.83]
function litAmount(poly, c, k, bias = 0) {
  const mx = poly.reduce((s, p) => s + p[0], 0) / poly.length - c[0]
  const my = poly.reduce((s, p) => s + p[1], 0) / poly.length - c[1]
  const len = Math.hypot(mx, my) || 1
  return bias + k * ((mx / len) * LIGHT[0] + (my / len) * LIGHT[1])
}
/** Bevelled side planes between an outer and inner ring of points. */
function ringPlanes(outer, inner, c, base, k, bias) {
  return outer.map((p, i) => {
    const j = (i + 1) % outer.length
    const poly = [p, outer[j], inner[j], inner[i]]
    return <polygon key={i} points={pts(poly)} fill={shade(base, litAmount(poly, c, k, bias))} />
  })
}
/** Gem facets: crown triangles fanned from the table + pavilion to the culet. */
function gemFacets(table, girdleL, girdleR, culet, base, crownXs) {
  // crownXs: x positions on the girdle line where crown facet lines land.
  const gy = girdleL[1]
  const [tL, tR] = table
  const mid = [(tL[0] + tR[0]) / 2, tL[1]]
  const g = crownXs.map(x => [x, gy])
  const crown = [
    [[tL, g[0], girdleL], 0.3],
    [[tL, mid, g[0]], 0.62],
    [[mid, g[1], g[0]], 0.8],
    [[mid, tR, g[1]], 0.42],
    [[tR, girdleR, g[1]], 0.06],
  ]
  const pav = [
    [[girdleL, g[0], culet], -0.12],
    [[g[0], g[1], culet], 0.22],
    [[g[1], girdleR, culet], -0.46],
  ]
  return [...crown, ...pav].map(([poly, a], i) => (
    <polygon key={i} points={pts(poly)} fill={shade(base, a)} />
  ))
}
/** Concave 4-point sparkle. */
const sparkle = (x, y, r) =>
  `M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z`
/** Sharp crescent highlight centred on 0,0. */
const crescent = L => `M${-L} 0 Q0 ${-L * 0.42} ${L} 0 Q0 ${-L * 0.1} ${-L} 0 Z`

// Facet / detail lines from the original emblems (part of each tier's look).
function FacetLines({ ti, hi }) {
  const f = { fill: 'none', stroke: hi, strokeWidth: 0.9, strokeOpacity: 0.5, strokeLinejoin: 'round' }
  switch (ti) {
    case 1: return <path d="M32 18 V44" {...f} />
    case 2: return (
      <g>
        <path d={SHIELD_IN} {...f} strokeOpacity={0.65} />
        <path d="M24 30 L32 24 L40 30" {...f} strokeOpacity={0.8} />
      </g>
    )
    case 5: return <path d="M7 23 H57 M20 9 L26 23 L32 56 L38 23 L44 9 M26 23 L32 9 L38 23" {...f} strokeOpacity={0.4} strokeWidth={0.6} />
    case 6: return <path d="M14 20 H50 M24 8 L28 20 L32 54 L36 20 L40 8" {...f} strokeOpacity={0.4} strokeWidth={0.6} />
    default: return null
  }
}

// ── Materials (full detail only), drawn clipped to the silhouette ───────────
function Material({ ti, base, id }) {
  switch (ti) {
    case 0: { // Wood: grain lines, warm light/dark streaks, a knot. Matte.
      const dark = shade(base, -0.48)
      const light = shade(base, 0.32)
      const lines = []
      for (let i = 0; i < 10; i++) {
        const y = 13.5 + i * 3.6
        const w = (i % 3) - 1
        lines.push(
          <path key={`d${i}`} d={`M10 ${y} Q20 ${y - 1.4 + w} 30 ${y + 0.4} T50 ${y + w * 0.8} T60 ${y}`}
            fill="none" stroke={dark} strokeWidth={i % 2 ? 0.55 : 0.85} strokeOpacity={0.55} />,
        )
        if (i % 2 === 0) lines.push(
          <path key={`l${i}`} d={`M10 ${y + 1.7} Q22 ${y + 0.6 - w} 32 ${y + 2} T56 ${y + 1.5}`}
            fill="none" stroke={light} strokeWidth={1.1} strokeOpacity={0.22} />,
        )
      }
      return (
        <g>
          {lines}
          <ellipse cx="39" cy="33.5" rx="3.6" ry="1.7" fill={shade(base, -0.3)} stroke={dark} strokeWidth="0.7" strokeOpacity="0.8" />
          <ellipse cx="39" cy="33.5" rx="6" ry="3" fill="none" stroke={dark} strokeWidth="0.5" strokeOpacity="0.45" />
        </g>
      )
    }
    case 1: { // Bronze: warm sheen, embossed ridge, darker worn rim with scuffs.
      return (
        <g>
          <ellipse cx="24" cy="20" rx="16" ry="11" fill={`url(#${id}-warm)`} />
          <rect x="32" y="0" width="32" height="64" fill="#000" fillOpacity="0.14" />
          <path d={SHIELD} fill="none" stroke={shade(base, -0.6)} strokeWidth="7" strokeOpacity="0.42" />
          <path d={SHIELD} fill="none" stroke={shade(base, 0.55)} strokeWidth="1"
            strokeDasharray="2 7 1 11 3 9 1.5 6" strokeOpacity="0.4" transform="translate(32 30) scale(0.93) translate(-32 -30)" />
        </g>
      )
    }
    case 2: { // Silver: brushed fine parallel streaks + a cool sheen band.
      const streaks = []
      for (let i = 0, y = 4; y < 58; i++, y += 1.25) {
        const light = i % 3 === 0
        streaks.push(
          <line key={i} x1="8" y1={y + 2} x2="56" y2={y - 2}
            stroke={light ? '#fff' : shade(base, -0.62)} strokeWidth="0.4"
            strokeOpacity={light ? 0.2 : i % 4 === 1 ? 0.14 : 0.05} />,
        )
      }
      return (
        <g>
          {streaks}
          <rect x="-12" y="22" width="88" height="11" fill={`url(#${id}-band)`} transform="rotate(-38 32 30)" />
        </g>
      )
    }
    case 3: { // Gold: polished bevelled planes, deep shadow, hot spots.
      const c = [32, 30]
      return (
        <g>
          {ringPlanes(HEX, HEX_IN, c, base, 0.6, -0.02)}
          <polygon points={pts(HEX_IN)} fill={`url(#${id}-face)`} />
          <ellipse cx="32" cy="50" rx="20" ry="8" fill="#000" fillOpacity="0.18" />
          <circle cx="26" cy="24" r="6" fill={`url(#${id}-hot)`} />
          <circle cx="43" cy="21" r="3" fill={`url(#${id}-hot)`} />
          <circle cx="15" cy="27" r="2.5" fill={`url(#${id}-hot)`} />
        </g>
      )
    }
    case 4: { // Platinum: clean mirror — gentle planes + crisp reflection bands.
      const c = [32, 30]
      return (
        <g>
          {ringPlanes(RHOMB, RHOMB_IN, c, base, 0.32, 0.16)}
          <polygon points={pts(RHOMB_IN)} fill={`url(#${id}-face)`} />
          <path d="M4 34 L30 4 L37 4 L11 34 Z" fill="#fff" fillOpacity="0.22" />
          <path d="M14 40 L40 10 L41.5 11.5 L15.5 41.5 Z" fill="#fff" fillOpacity="0.3" />
        </g>
      )
    }
    case 5: // Diamond: facets in several shades of blue.
      return <g>{gemFacets([[20, 9], [44, 9]], [7, 23], [57, 23], [32, 56], base, [26, 38])}</g>
    case 7: { // Titan: dark forged steel, hammer marks.
      const dk = shade(base, -0.86)
      const md = shade(base, -0.55)
      return (
        <g>
          <polygon points="12,24 22,20 26,30 16,34" fill={md} fillOpacity="0.55" />
          <polygon points="36,20 47,22 44,31 35,29" fill={md} fillOpacity="0.45" />
          <polygon points="20,40 30,36 33,46 24,47" fill={dk} fillOpacity="0.5" />
          <polygon points="38,38 48,34 46,43 39,46" fill={dk} fillOpacity="0.45" />
          <polygon points="26,8 32,3 38,14 30,16" fill={md} fillOpacity="0.3" />
        </g>
      )
    }
    case 8: { // Olympian: each star arm split into a lit and a shaded half.
      const c = [32, 30]
      const tris = []
      for (let i = 0; i < 16; i += 2) {
        const P = STAR[i]
        const L = STAR[(i + 15) % 16]
        const R = STAR[(i + 1) % 16]
        for (const [k, poly] of [['a', [c, L, P]], ['b', [c, P, R]]]) {
          tris.push(<polygon key={`${i}${k}`} points={pts(poly)} fill={shade(base, litAmount(poly, c, 0.42, 0.12))} fillOpacity="0.85" />)
        }
      }
      return <g>{tris}<circle cx="32" cy="30" r="17" fill={`url(#${id}-base)`} fillOpacity="0.65" /></g>
    }
    default: return null
  }
}

/** Champion wings: each feather shaded separately, metallic. */
function Wings({ base, id, full }) {
  const wl = shade(base, 0.25)
  if (!full) {
    return (
      <g>
        <path d={WING_L} fill={`url(#${id}-wing)`} stroke={shade(wl, 0.4)} strokeWidth="1.2" strokeLinejoin="round" />
        <path d={WING_R} fill={`url(#${id}-wing)`} stroke={shade(wl, 0.4)} strokeWidth="1.2" strokeLinejoin="round" />
      </g>
    )
  }
  const feathers = [
    [[[24, 27], [24, 20], [14, 16], [5, 20]], 0.55],
    [[[24, 27], [5, 20], [0, 26.5], [9.5, 27.6]], 0.12],
    [[[24, 27], [9.5, 27.6], [14, 35], [24, 34]], -0.3],
  ]
  const side = (d, mirror, key) => {
    const m = p => (mirror ? [64 - p[0], p[1]] : p)
    return (
      <g key={key}>
        <clipPath id={`${id}-${key}`}><path d={d} /></clipPath>
        <g clipPath={`url(#${id}-${key})`}>
          {feathers.map(([poly, a], i) => (
            <polygon key={i} points={pts(poly.map(m))} fill={shade(wl, a)} />
          ))}
          {feathers.slice(1).map(([poly], i) => (
            <line key={`s${i}`} x1={m(poly[0])[0]} y1={m(poly[0])[1]} x2={m(poly[1])[0]} y2={m(poly[1])[1]}
              stroke={shade(base, -0.6)} strokeWidth="0.8" strokeOpacity="0.9" />
          ))}
          {feathers.map(([poly], i) => (
            <line key={`h${i}`} x1={m(poly[1])[0]} y1={m(poly[1])[1]} x2={m(poly[2])[0]} y2={m(poly[2])[1]}
              stroke={shade(wl, 0.8)} strokeWidth="0.9" strokeOpacity="0.7" />
          ))}
          <path d={d} fill="none" stroke={`url(#${id}-bevel)`} strokeWidth="2.4" />
        </g>
        <path d={d} fill="none" stroke={shade(wl, 0.45)} strokeWidth="0.9" strokeLinejoin="round" />
      </g>
    )
  }
  return <g>{side(WING_L, false, 'wl')}{side(WING_R, true, 'wr')}</g>
}

/** Olympian: soft light rays shining out between the star's points. */
function Rays({ id }) {
  const rays = []
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * (i + 0.5)) / 8 - Math.PI / 2
    const w = 0.09
    const p = (r, da) => [+(32 + r * Math.cos(a + da)).toFixed(1), +(30 + r * Math.sin(a + da)).toFixed(1)]
    rays.push(<polygon key={i} points={pts([p(9, -w * 2.2), p(31, -w * 0.5), p(31, w * 0.5), p(9, w * 2.2)])} fill={`url(#${id}-ray)`} />)
  }
  return <g>{rays}</g>
}

/** The locked placeholder: a dim, greyed-out Wood plaque with a small padlock. */
function LockedEmblem({ size, label, className, id }) {
  const base = shade(UNRANKED_COLOR, 0.22)
  const ink = 'color-mix(in srgb, var(--color-text) 50%, transparent)'
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label} className={className}>
      <defs>
        <linearGradient id={`${id}-base`} x1="0.2" y1="0" x2="0.8" y2="1">
          {ramp(base, [0.12, -0.1, -0.32]).map((c, i) => <stop key={i} offset={`${i * 50}%`} stopColor={c} />)}
        </linearGradient>
      </defs>
      <g opacity="0.75">
        <path d={PLAQUE} fill={`url(#${id}-base)`} stroke={shade(base, 0.25)} strokeWidth="1.2" />
        <path d="M27.5 29 V25.5 A4.5 4.5 0 0 1 36.5 25.5 V29" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" />
        <rect x="25" y="28.5" width="14" height="11" rx="2.2" fill={ink} />
        <circle cx="32" cy="33.2" r="1.5" fill={shade(base, -0.3)} />
      </g>
    </svg>
  )
}

/**
 * <RankEmblem tier="Gold" division="II" color="#e3b341" size={48} />
 * Unranked (no tier) renders a locked, greyed-out plaque.
 * `detail` = 'full' | 'lite' overrides the size-based choice.
 */
export default function RankEmblem({ tier, division, color, size = 40, title, detail, className, shimmer = false }) {
  const id = `re${useId().replace(/:/g, '')}`
  const { t, term } = useT()
  const ti = TIERS.indexOf(tier)
  const label = title ?? (ti >= 0 ? `${term('ranks.tiers', tier)} ${division || ''}`.trim() : t('ranks.unranked'))

  if (ti < 0) return <LockedEmblem size={size} label={label} className={className} id={id} />

  const full = (detail ?? (size >= FULL_DETAIL_MIN ? 'full' : 'lite')) === 'full'
  // Idle shimmer: top four tiers only, big emblems only (never on small badges).
  const shine = shimmer && full && ti >= SHIMMER_FROM
  const base = color || '#93a08c'
  const S = SHAPES[ti]
  const pips = DIVISION_PIPS[division] || 0
  const divStep = Math.max(0, DIVISIONS.indexOf(division))   // 0 = III, 1 = II, 2 = I
  const hot = ti === 7
  const rim = hot ? shade(base, 0.35) : shade(base, 0.55)
  const boost = full && divStep === 2 ? 0.1 : 0          // division I: brighter shine
  const stops = full ? STOPS[ti] : [STOPS[ti][0], STOPS[ti][2], STOPS[ti][4]]
  const baseFill = `url(#${id}-base)`
  const [sx, sy, sa, sl] = S.spec
  const trimT = `translate(${S.c[0]} ${S.c[1]}) scale(${S.trim}) translate(${-S.c[0]} ${-S.c[1]})`

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label} className={className}>
      <defs>
        {ti === 8 ? (
          <radialGradient id={`${id}-base`} cx="32" cy="30" r="28" gradientUnits="userSpaceOnUse">
            {stops.map((a, i) => <stop key={i} offset={`${(i / (stops.length - 1)) * 100}%`} stopColor={shade(base, a + boost)} />)}
          </radialGradient>
        ) : (
          <linearGradient id={`${id}-base`} x1="0.2" y1="0" x2="0.8" y2="1">
            {stops.map((a, i) => <stop key={i} offset={`${(i / (stops.length - 1)) * 100}%`} stopColor={shade(base, a + boost)} />)}
          </linearGradient>
        )}
        <linearGradient id={`${id}-bevel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={hot ? base : shade(base, 0.8)} stopOpacity={ti === 0 ? 0.55 : hot ? 0.7 : 0.95} />
          <stop offset="45%" stopColor={shade(base, 0.3)} stopOpacity="0" />
          <stop offset="100%" stopColor={hot ? base : shade(base, -0.65)} stopOpacity="0.9" />
        </linearGradient>
        <clipPath id={`${id}-clip`}><path d={S.d} /></clipPath>
        {shine && (
          <linearGradient id={`${id}-shimmer`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="50%" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        )}
        {ti === 6 && (
          <linearGradient id={`${id}-wing`} x1="0" y1="0" x2="0" y2="1">
            {ramp(shade(base, 0.35), [0.55, 0.1, -0.35]).map((c, i) => <stop key={i} offset={`${i * 50}%`} stopColor={c} />)}
          </linearGradient>
        )}
        {full && ti === 1 && (
          <radialGradient id={`${id}-warm`}>
            <stop offset="0%" stopColor={shade(base, 0.6)} stopOpacity="0.45" />
            <stop offset="100%" stopColor={shade(base, 0.6)} stopOpacity="0" />
          </radialGradient>
        )}
        {full && ti === 2 && (
          <linearGradient id={`${id}-band`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="50%" stopColor="#eef6ff" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        )}
        {full && (ti === 3 || ti === 4) && (
          <linearGradient id={`${id}-face`} x1="0.15" y1="0" x2="0.85" y2="1">
            {ramp(base, ti === 3 ? [0.55, 0.05, -0.35] : [0.6, 0.3, 0.05]).map((c, i) => <stop key={i} offset={`${i * 50}%`} stopColor={c} />)}
          </linearGradient>
        )}
        {full && ti === 3 && (
          <radialGradient id={`${id}-hot`}>
            <stop offset="0%" stopColor="#fff" stopOpacity="0.95" />
            <stop offset="35%" stopColor={shade(base, 0.8)} stopOpacity="0.6" />
            <stop offset="100%" stopColor={shade(base, 0.8)} stopOpacity="0" />
          </radialGradient>
        )}
        {(ti === 7 || ti === 8) && (
          <radialGradient id={`${id}-core`}>
            <stop offset="0%" stopColor="#fff" />
            <stop offset="35%" stopColor={shade(base, 0.85)} />
            <stop offset="75%" stopColor={shade(base, 0.25)} />
            <stop offset="100%" stopColor={ti === 7 ? base : shade(base, 0.05)} stopOpacity={ti === 7 ? 0 : 1} />
          </radialGradient>
        )}
        {full && ti === 8 && (
          <radialGradient id={`${id}-ray`} cx="32" cy="30" r="31" gradientUnits="userSpaceOnUse">
            <stop offset="25%" stopColor={shade(base, 0.75)} stopOpacity="0.55" />
            <stop offset="100%" stopColor={shade(base, 0.75)} stopOpacity="0" />
          </radialGradient>
        )}
      </defs>

      {/* 0. Behind the body: Olympian rays, soft drop shadow */}
      {full && ti === 8 && <Rays id={id} />}
      {full && <path d={S.d} fill="#000" fillOpacity="0.35" transform="translate(0 1.8)" />}
      {ti === 6 && <Wings base={base} id={id} full={full} />}

      {/* 1. Base gradient */}
      <path d={S.d} fill={baseFill} />

      {/* 2. Material + inner bevel, clipped to the silhouette */}
      <g clipPath={`url(#${id}-clip)`}>
        {full && <Material ti={ti} base={base} id={id} />}
        {full && ti === 6 && gemFacets([[24, 8], [40, 8]], [14, 20], [50, 20], [32, 54], base, [28, 36])}
        <path d={S.d} fill="none" stroke={`url(#${id}-bevel)`} strokeWidth={full ? 3.4 : 4} />
      </g>
      {full && <FacetLines ti={ti} hi={shade(base, 0.85)} />}

      {/* 3. Edge: a crisp light rim — or, for Titan, glowing hot-steel edges */}
      {hot ? (
        <g fill="none" strokeLinejoin="round">
          {full && <path d={S.d} stroke={base} strokeWidth="4.5" strokeOpacity="0.16" />}
          {full && <path d={S.d} stroke={base} strokeWidth="2.6" strokeOpacity="0.3" />}
          <path d={S.d} stroke={full ? shade(base, -0.1) : base} strokeWidth={full ? 1.3 : 2} />
          {full && <path d={S.d} stroke={shade(base, 0.45)} strokeWidth="0.45" strokeOpacity="0.9" />}
          {full && <path d={CREST_IN} stroke={base} strokeWidth="1" strokeOpacity="0.85" />}
          {full && <path d={CREST_IN} stroke={shade(base, 0.6)} strokeWidth="0.4" />}
        </g>
      ) : (
        <path d={S.d} fill="none" stroke={rim} strokeWidth={full ? 0.9 : 1.6} strokeOpacity={full ? 0.75 : 0.9} strokeLinejoin="round" />
      )}

      {/* 4. Division II/I: engraved trim line */}
      {full && divStep >= 1 && (
        <g fill="none" strokeLinejoin="round">
          <path d={ti === 6 ? path(CHAMP_GEM) : S.d} transform={trimT} stroke={shade(base, -0.65)} strokeOpacity="0.55" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          <path d={ti === 6 ? path(CHAMP_GEM) : S.d} transform={trimT} stroke={hot ? shade(base, 0.4) : shade(base, 0.75)} strokeOpacity="0.85" strokeWidth="0.7" vectorEffect="non-scaling-stroke" />
        </g>
      )}

      {/* 5. Cores: Titan's glowing heart, Olympian's white-hot centre */}
      {ti === 7 && <circle cx="32" cy="34" r={full ? 5 : 5} fill={`url(#${id}-core)`} />}
      {ti === 8 && (
        <g>
          <circle cx="32" cy="30" r="9" fill={`url(#${id}-core)`} stroke={shade(base, 0.9)} strokeWidth="1" />
          {full && <polygon points="32,24.5 37,30 32,35.5 27,30" fill="#fff" fillOpacity="0.7" />}
        </g>
      )}

      {/* Idle shimmer: a faint light band sweeping across (animated in index.css) */}
      {shine && (
        <g clipPath={`url(#${id}-clip)`}>
          <g transform="rotate(20 32 30)">
            <rect className="rank-shimmer" x="-4" y="-10" width="12" height="84" fill={`url(#${id}-shimmer)`} />
          </g>
        </g>
      )}

      {/* 6. One sharp specular highlight (Wood is matte: none) */}
      {ti !== 0 && (
        <path d={crescent(sl)} transform={`translate(${sx} ${sy}) rotate(${sa})`} fill="#fff"
          fillOpacity={full ? (divStep === 2 ? 0.95 : 0.72) : 0.6} />
      )}

      {/* Diamond / Champion sparkle points */}
      {full && (ti === 5 || ti === 6) && (
        <g fill="#fff">
          <path d={ti === 5 ? sparkle(24, 15, 3.4) : sparkle(27, 13, 2.8)} />
          <path d={ti === 5 ? sparkle(42, 28, 2.2) : sparkle(39, 27, 1.9)} fillOpacity="0.85" />
          <path d={ti === 5 ? sparkle(30, 41, 1.6) : sparkle(31, 40, 1.4)} fillOpacity="0.7" />
        </g>
      )}

      {/* 7. Division I: a jewel stud on top, with a glint */}
      {full && divStep === 2 && (
        <g>
          <polygon points={pts([[S.top[0], S.top[1] - 4.2], [S.top[0] + 3.4, S.top[1]], [S.top[0], S.top[1] + 4.2], [S.top[0] - 3.4, S.top[1]]])}
            fill={shade(base, 0.2)} stroke={shade(base, -0.5)} strokeWidth="0.6" strokeLinejoin="round" />
          <polygon points={pts([[S.top[0], S.top[1] - 4.2], [S.top[0], S.top[1] + 4.2], [S.top[0] - 3.4, S.top[1]]])} fill={shade(base, 0.8)} />
          <path d={sparkle(S.top[0] + 1.2, S.top[1] - 1.6, 3.6)} fill="#fff" fillOpacity="0.95" />
        </g>
      )}

      {/* Division pips — always drawn; they're what stays readable when tiny */}
      {pips > 0 && (
        <g data-pips={pips}>
          {Array.from({ length: pips }, (_, i) => {
            const x = 32 - (pips - 1) * 4.5 + i * 9
            return <polygon key={i} points={`${x},57.4 ${x + 2.6},60 ${x},62.6 ${x - 2.6},60`} fill={rim} />
          })}
        </g>
      )}
    </svg>
  )
}
