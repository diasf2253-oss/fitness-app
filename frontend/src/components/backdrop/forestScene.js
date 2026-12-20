/**
 * Forest-edge backdrop — geometry + colour maths (pure, no React).
 *
 * Everything here is deterministic: the seeded random generator always yields
 * the same trees, so the paths are computed ONCE when this module loads and
 * never again (not per render, not per scroll).
 *
 * Two scenes from the same generator:
 *   - portrait  390×844  (phones) — the approved mockup, ported as-is
 *   - landscape 1440×900 (desktop) — same tree sizes in px, more trees, a
 *     ~260px framing zone each side and an open clearing in the middle
 */

// ---------------------------------------------------------------------------
// Generator (ported from the approved mockup; W/H default to the phone scene,
// so the portrait output is byte-for-byte the mockup's)
// ---------------------------------------------------------------------------

export function rng(seed) {
  return function () {
    seed |= 0
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pine(x, b, h, w) {
  const p = [
    [x - w / 2, b], [x - w * 0.16, b - h * 0.30], [x - w * 0.36, b - h * 0.30],
    [x - w * 0.11, b - h * 0.58], [x - w * 0.25, b - h * 0.58], [x, b - h],
    [x + w * 0.25, b - h * 0.58], [x + w * 0.11, b - h * 0.58],
    [x + w * 0.36, b - h * 0.30], [x + w * 0.16, b - h * 0.30], [x + w / 2, b],
  ]
  return p.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L')
}

export function treeline(o, W = 390, H = 844) {
  const r = rng(o.seed)
  let d = 'M0 ' + H + ' L0 ' + o.base
  let x = -10
  while (x < W + 10) {
    const edge = Math.min(x, W - x)
    const k = o.edge ? Math.max(0, 1 - edge / o.edge) : 1
    let h = o.minH + (o.maxH - o.minH) * (0.55 * r() + 0.45 * k)
    if (o.edge && k <= 0) h = o.minH * (0.4 + 0.4 * r())
    const w = h * (0.42 + 0.12 * r())
    const b = o.base + r() * o.jitter
    d += ' L' + pine(x, b, h, w)
    x += o.step * (0.6 + 0.8 * r())
  }
  return d + ' L' + W + ' ' + o.base + ' L' + W + ' ' + H + ' Z'
}

export function hill(base, amp, seed, W = 390, H = 844, n = 6) {
  const r = rng(seed)
  let d = 'M0 ' + H + ' L0 ' + base
  for (let i = 1; i <= n; i++) {
    const x = W * i / n
    const y = base - amp * r()
    const cx = x - W / (2 * n)
    d += ' Q' + cx.toFixed(0) + ' ' + (y - amp * 0.6 * r()).toFixed(0) + ' ' + x.toFixed(0) + ' ' + y.toFixed(0)
  }
  return d + ' L' + W + ' ' + H + ' Z'
}

/** Highest point (smallest y) of a path made of "x y" pairs. */
export function pathTop(d) {
  const nums = d.match(/-?\d+(\.\d+)?/g).map(Number)
  let top = Infinity
  for (let i = 1; i < nums.length; i += 2) top = Math.min(top, nums[i])
  return top
}

function stars(count, W, maxY, seed) {
  const r = rng(seed)
  return Array.from({ length: count }, () => ({
    x: +(r() * W).toFixed(1),
    y: +(r() * maxY).toFixed(1),
    r: +(0.5 + r() * 0.9).toFixed(2),        // 0.5–1.4
    o: +(0.25 + r() * 0.5).toFixed(2),       // 0.25–0.75
  }))
}

/**
 * The static drawing is split into a few stacked layers so the three animated
 * pieces (glow, two mist bands) can sit between them as plain CSS-animated
 * divs. Each tree/hill layer only covers the strip it draws in (`top` → the
 * bottom edge), which keeps the composited layers small on a phone.
 */
function buildScene({ key, W, H, hillN, far, farTrees, mid, near, glow, mist1, mist2, sun, moon, starCount }) {
  const paths = {
    far: hill(far.base, far.amp, far.seed, W, H, hillN),
    farTrees: treeline(farTrees, W, H),
    mid: treeline(mid, W, H),
    near: treeline(near, W, H),
  }
  const pad = 4
  const sunTop = sun.cy - sun.r * 1.5
  return {
    key, W, H, paths, glow, mist1, mist2, sun, moon,
    stars: stars(starCount, W, 300, 101),
    tops: {
      hill: Math.floor(Math.min(pathTop(paths.far), sunTop) - pad),
      trees: Math.floor(Math.min(pathTop(paths.farTrees), pathTop(paths.mid)) - pad),
      near: Math.floor(pathTop(paths.near) - pad),
    },
  }
}

export const PORTRAIT = buildScene({
  key: 'p', W: 390, H: 844, hillN: 6,
  far: { base: 640, amp: 40, seed: 7 },
  farTrees: { seed: 3, base: 672, minH: 26, maxH: 46, step: 13, jitter: 6 },
  mid: { seed: 11, base: 728, minH: 50, maxH: 92, step: 20, jitter: 10 },
  near: { seed: 29, base: 820, minH: 70, maxH: 330, step: 30, jitter: 12, edge: 130 },
  glow: { cx: 195, cy: 650, r: 330 },
  mist1: { cx: 195, cy: 668, rx: 260, ry: 26 },
  mist2: { cx: 170, cy: 748, rx: 280, ry: 30 },
  sun: { cx: 230, cy: 640, r: 60 },
  moon: { cx: 300, cy: 150 },
  starCount: 26,
})

// Desktop: everything sits 56px lower (900 − 844) so the ground hugs the
// bottom edge the same way; widths and the framing zone grow, tree sizes don't.
export const LANDSCAPE = buildScene({
  key: 'l', W: 1440, H: 900, hillN: 16,
  far: { base: 696, amp: 40, seed: 7 },
  farTrees: { seed: 3, base: 728, minH: 26, maxH: 46, step: 13, jitter: 6 },
  mid: { seed: 11, base: 784, minH: 50, maxH: 92, step: 20, jitter: 10 },
  near: { seed: 29, base: 876, minH: 70, maxH: 330, step: 30, jitter: 12, edge: 260 },
  glow: { cx: 720, cy: 706, r: 620 },
  mist1: { cx: 720, cy: 724, rx: 960, ry: 26 },
  mist2: { cx: 680, cy: 804, rx: 1030, ry: 30 },
  sun: { cx: 850, cy: 696, r: 60 },
  moon: { cx: 1100, cy: 150 },
  starCount: 70,
})

// ---------------------------------------------------------------------------
// Time of day
// ---------------------------------------------------------------------------

export const PHASES = ['dawn', 'day', 'dusk', 'night']

/** dawn 05–09 · day 09–17 · dusk 17–21 · night 21–05 (phone's local clock). */
export function phaseForHour(hour) {
  if (hour >= 5 && hour < 9) return 'dawn'
  if (hour >= 9 && hour < 17) return 'day'
  if (hour >= 17 && hour < 21) return 'dusk'
  return 'night'
}

export function phaseForDate(date) {
  return phaseForHour(date.getHours())
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

export const BASE = '#111a19'
const NEAR_DARK = '#060a09'

export const PALETTES = {
  dawn:  { glow: '#d99a7a', sky: '#1a2120', sun: true },
  day:   { glow: '#9dbfa9', sky: '#15211e' },
  dusk:  { glow: '#e3a35a', sky: '#1c1f19', sun: true },
  night: { glow: '#6f8ec4', sky: '#0e1518', moon: true, stars: true },
}

const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const toHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')

/** Straight per-channel linear mix of two #rrggbb colours (t=0 → a, t=1 → b). */
export function mix(a, b, t) {
  const A = hexToRgb(a)
  const B = hexToRgb(b)
  return toHex(A.map((v, i) => v + (B[i] - v) * t))
}

/** "Barely there" on most screens; half that on busy screens. */
export const STRENGTH = 0.55
export const QUIET_ROUTES = ['/workout', '/diet']

export function isQuietRoute(pathname) {
  return QUIET_ROUTES.some(r => pathname === r || pathname.startsWith(r + '/'))
}

export function strengthForPath(pathname) {
  return isQuietRoute(pathname) ? STRENGTH * 0.5 : STRENGTH
}

const round3 = n => Math.round(n * 1000) / 1000

/** Every colour/opacity of the scene for one phase at strength I. */
export function sceneColors(phase, I) {
  const p = PALETTES[phase]
  return {
    skyTop: mix(BASE, p.sky, Math.min(1, I * 1.4)),
    glow: p.glow,
    glowOp: round3(0.30 * I),
    farHill: mix(BASE, p.glow, 0.20 * I),
    farTrees: mix(BASE, p.glow, 0.14 * I),
    midTrees: mix(BASE, p.glow, 0.07 * I),
    nearTrees: mix(BASE, NEAR_DARK, 0.75 * I),
    stars: p.stars ? round3(I) : 0,
    moon: p.moon ? round3(I) : 0,
    sun: p.sun ? round3(0.45 * I) : 0,
    mist1: round3(0.16 * I),
    mist2: round3(0.10 * I),
  }
}

/** The same values as CSS custom properties for the backdrop element. */
export function sceneVars(phase, I) {
  const c = sceneColors(phase, I)
  return {
    '--scene-sky-top': c.skyTop,
    '--scene-glow': c.glow,
    '--scene-glow-op': c.glowOp,
    '--scene-far-hill': c.farHill,
    '--scene-far-trees': c.farTrees,
    '--scene-mid-trees': c.midTrees,
    '--scene-near-trees': c.nearTrees,
    '--scene-stars': c.stars,
    '--scene-moon': c.moon,
    '--scene-sun': c.sun,
    '--scene-mist1': c.mist1,
    '--scene-mist2': c.mist2,
  }
}
