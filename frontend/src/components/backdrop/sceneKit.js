/**
 * Building blocks shared by the three drawn scenes (ocean, alps, greenhouse).
 *
 * A scene is a list of layers, in paint order:
 *   { box: [x, y, w, h], svg }                one picture, drawn once
 *   { at: [x, y], cls, style, kids: [...] }   a point its kids hang from; `cls`
 *                                             names the CSS animation moving it
 *
 * Why layers and not one big SVG: anything that moves inside an SVG makes the
 * browser redraw the whole drawing on every frame. Here each moving part is
 * its own picture, so the graphics chip only slides or tilts finished images.
 *
 * Units are "scene units": every scene is H = 844 tall and either 390
 * (portrait) or 1350 (landscape) wide. SceneLayers.jsx turns them into pixels.
 */
export const H = 844
export const PORTRAIT_W = 390
export const LANDSCAPE_W = 1350

/** Seeded random numbers: the same seed always draws the same scene. */
export const rng = seed => () => {
  seed = seed + 0x6D2B79F5 | 0
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
  return ((t ^ t >>> 14) >>> 0) / 4294967296
}

/** One decimal is plenty and keeps the pictures small. */
export const f = n => +n.toFixed(1)
export const pts = a => a.map(p => `${f(p[0])} ${f(p[1])}`).join('L')

export const stops = (colors, at) => colors.map((c, i) =>
  `<stop offset="${at ? at[i] : f(i / (colors.length - 1) * 100) / 100}" stop-color="${c}"/>`).join('')
export const vertical = (id, colors) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops(colors)}</linearGradient>`
/** A soft round glow: full colour in the middle, nothing at the edge. */
export const soft = (id, inner, o, outer = inner) =>
  `<radialGradient id="${id}"><stop stop-color="${inner}" stop-opacity="${o}"/><stop offset="1" stop-color="${outer}" stop-opacity="0"/></radialGradient>`

export const mixHex = (a, b, k) => '#' + [1, 3, 5].map(i =>
  Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k)
    .toString(16).padStart(2, '0')).join('')

export function stars(n, w, h, seed) {
  const r = rng(seed)
  return Array.from({ length: Math.round(n * w / PORTRAIT_W) }, () =>
    `<circle cx="${f(r() * w)}" cy="${f(r() * h)}" r="${f(0.5 + r())}" fill="#fff" opacity="${f(0.3 + r() * 0.6)}"/>`).join('')
}

/** One picture. `body` is drawn in scene units; `box` says which part to keep. */
export const pic = (box, body, defs = '') => ({
  box: box.map(f),
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(f).join(' ')}">${defs && `<defs>${defs}</defs>`}${body}</svg>`,
})
/** Something that moves: an animation class around a point. */
export const move = (cls, kids, { at = [0, 0], ...style } = {}) => ({ at: at.map(f), cls, style, kids })
/** A soft glow that slowly brightens and dims. */
export const glow = (cx, cy, r, inner, o, outer, strength) => move('sc-glow', [
  pic([cx - r, cy - r, r * 2, r * 2], `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#g)" opacity="${strength}"/>`, soft('g', inner, o, outer)),
])
/** The whole scene tinted (nights are a touch darker). */
export const tint = (w, color, o) => pic([0, 0, w, H], `<rect width="${w}" height="${H}" fill="${color}" opacity="${o}"/>`)

export const dataUri = svg => `data:image/svg+xml,${svg.replace(/"/g, "'").replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}`
