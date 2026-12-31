/**
 * Drawing kit for the rank-up animations (scenes.js).
 *
 * Everything is drawn on one canvas and every picture depends only on the time
 * since the start: no state is carried between frames. That is what lets the
 * preview scrub and slow down, and it means a dropped frame on a slow phone
 * can never make an animation drift or end in the wrong place.
 *
 * Coordinates are the emblem's own 64×64 box, so the outlines in RankEmblem
 * can be used as they are. [32, 30] is the middle of the emblem.
 */
export const CX = 32
export const CY = 30
export const TAU = Math.PI * 2

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const lerp = (a, b, p) => a + (b - a) * p
/** How far t is through a → b, from 0 to 1. */
export const seg = (t, a, b) => clamp((t - a) / (b - a))
export const out = p => 1 - (1 - p) ** 4
export const inn = p => p ** 3
export const inOut = p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2)
/** Goes a little past the end, then settles. */
export const over = (p, k = 1.7) => 1 + (k + 1) * (p - 1) ** 3 + k * (p - 1) ** 2
/** Up at a, full between b and c, gone at d. */
export const pulse = (t, a, b, c, d) => Math.min(seg(t, a, b), 1 - seg(t, c, d))
/** A knock at time `at` that rings out over `ms`: 1 → 0, wobbling. */
export const ring = (t, at, ms, waves = 3) => {
  if (t < at || t > at + ms) return 0
  const p = (t - at) / ms
  return (1 - p) ** 2 * Math.cos(p * waves * TAU)
}

/** Same "random" numbers on every play. */
export function seeded(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
export const many = (n, seed, make) => {
  const r = seeded(seed)
  return Array.from({ length: n }, (_, i) => make(r, i))
}

export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a)})`
}

export function glow(ctx, x, y, r, color, alpha) {
  if (alpha <= 0 || r <= 0) return
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, rgba(color, alpha))
  g.addColorStop(0.45, rgba(color, alpha * 0.32))
  g.addColorStop(1, rgba(color, 0))
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}

/** Run fn with its own alpha / blending / transform, then put it all back. */
export function layer(ctx, { alpha = 1, add = false } = {}, fn) {
  if (alpha <= 0) return
  ctx.save()
  ctx.globalAlpha *= clamp(alpha)
  if (add) ctx.globalCompositeOperation = 'lighter'
  fn()
  ctx.restore()
}

export function trace(ctx, points, close = false) {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  if (close) ctx.closePath()
}

/** Thin four-pointed glint. */
export function glint(ctx, x, y, r, alpha = 1, rot = 0, color = '#ffffff') {
  if (alpha <= 0 || r <= 0) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.fillStyle = rgba(color, alpha)
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4
    const b = a + TAU / 8
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    ctx.lineTo(Math.cos(b) * r * 0.09, Math.sin(b) * r * 0.09)
  }
  ctx.fill()
  ctx.restore()
}

/**
 * Draw an emblem picture (its pips left out: they are drawn by pips()).
 * `tint`/`tintAlpha` lay a flat colour over its shape; `clip` limits it to a path.
 */
export function badge(ctx, pic, { x = 0, y = 0, sx = 1, sy = sx, rot = 0, alpha = 1, tint, tintAlpha = 0, clip } = {}) {
  if (!pic || alpha <= 0) return
  ctx.save()
  ctx.globalAlpha *= clamp(alpha)
  ctx.translate(CX + x, CY + y)
  ctx.rotate(rot)
  ctx.scale(sx, sy)
  ctx.translate(-CX, -CY)
  if (clip) ctx.clip(clip)
  ctx.drawImage(pic.body, 0, 0, 64, 64)
  if (tint && tintAlpha > 0) {
    ctx.globalAlpha *= clamp(tintAlpha)
    ctx.drawImage(pic.tinted(tint), 0, 0, 64, 64)
  }
  ctx.restore()
}

export function pip(ctx, x, color, scale = 1, alpha = 1) {
  if (alpha <= 0 || scale <= 0) return
  const r = 2.6 * scale
  ctx.fillStyle = rgba(color, alpha)
  trace(ctx, [[x, 60 - r], [x + r, 60], [x, 60 + r], [x - r, 60]], true)
  ctx.fill()
}

/** A band of light crossing a shape. p: 0 = off to the left, 1 = off to the right. */
export function sweep(ctx, shape, p, alpha = 0.7, width = 11, slope = 0.35) {
  if (p <= 0 || p >= 1) return
  ctx.save()
  ctx.clip(shape)
  ctx.globalCompositeOperation = 'lighter'
  ctx.translate(lerp(-14, 78, p), 30)
  ctx.transform(1, 0, -slope, 1, 0, 0)
  const g = ctx.createLinearGradient(-width, 0, width, 0)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.5, `rgba(255,255,255,${alpha})`)
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(-width, -45, width * 2, 90)
  ctx.restore()
}
