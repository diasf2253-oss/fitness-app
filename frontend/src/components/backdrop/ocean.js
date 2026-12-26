/** Health: a calm sea with a lighthouse. Every wave drifts and bobs, slowly. */
import { H, PORTRAIT_W, f, glow, mixHex, move, pic, rng, stars, tint, vertical } from './sceneKit'

const HORIZON = 396
/** Waves far → near: [y, height, wavelength, phase, seconds to drift one wavelength]. */
const WAVES = [
  [428, 4, 50, 3, 34], [450, 6, 72, 20, 38], [478, 9, 100, -18, 42], [514, 13, 138, 40, 46],
  [560, 18, 186, -60, 52], [618, 23, 240, 30, 58], [688, 28, 300, -90, 64], [768, 32, 370, 60, 70],
]

export function ocean(phase, W = PORTRAIT_W) {
  const wide = W > PORTRAIT_W
  const night = phase === 'night'
  const sky = { day: ['#26407c', '#5f7bb4', '#e6d6c6'], dusk: ['#112250', '#4a5c8c', '#e0c58f'], night: ['#060d24', '#112250', '#3c507d'] }[phase]
  const sea = { day: ['#7f97c4', '#3c5a96', '#1a3270'], dusk: ['#8a8296', '#3c507d', '#112250'], night: ['#3c507d', '#1a2c5e', '#0a1535'] }[phase]
  const r = rng(5)
  const sunX = wide ? 900 : 262
  const sunY = night ? 178 : HORIZON - 22
  const landX = wide ? 236 : 0          // on a computer the sidebar covers the left edge
  const last = WAVES.length - 1

  const crest = (y, a, l, ph) => {
    let d = `M${ph - 2 * l} ${y}`
    for (let x = ph - 2 * l; x < W + 30 + l; x += l) {
      d += `c${f(l * 0.3)} 0 ${f(l * 0.46)} ${-a} ${f(l * 0.6)} ${-a}c${f(l * 0.02)} ${f(a * 0.55)} ${f(l * 0.14)} ${a} ${f(l * 0.4)} ${a}`
    }
    return d
  }
  // The curling lip and the streaks down each wave's face
  const foam = (y, a, l, p, i) => {
    if (i < 2) return ''
    let d = '', e = ''
    for (let x = p - 2 * l; x < W + 30 + l; x += l) {
      d += `M${f(x + l * 0.6)} ${y - a}c${f(l * 0.02)} ${f(a * 0.55)} ${f(l * 0.14)} ${a} ${f(l * 0.26)} ${f(a * 0.98)}c${f(-l * 0.1)} ${f(a * 0.16)} ${f(-l * 0.24)} ${f(-a * 0.12)} ${f(-l * 0.26)} ${f(-a * 0.98)}Z`
      e += `M${f(x + l * 0.14)} ${f(y + a * 0.35)}q${f(l * 0.12)} ${f(a * 0.05)} ${f(l * 0.24)} ${f(-a * 0.42)}M${f(x + l * 0.3)} ${f(y + a * 0.62)}q${f(l * 0.1)} ${f(-a * 0.03)} ${f(l * 0.18)} ${f(-a * 0.34)}M${f(x + l * 0.72)} ${f(y + a * 0.7)}q${f(l * 0.09)} ${f(a * 0.2)} ${f(l * 0.2)} ${f(a * 0.12)}`
    }
    return `<path d="${d}" fill="#f5f0e9" opacity="${f(0.3 + i * 0.06)}"/><path d="${e}" fill="none" stroke="#dbe5f8" stroke-width="${f(0.8 + i * 0.2)}" stroke-linecap="round" opacity=".28"/>`
  }

  // Light on the water, in three groups that twinkle in turn
  const sparkle = ['', '', '']
  for (let y = HORIZON + 8; y < 640; y += 9) {
    const k = (y - HORIZON) / 190, w = (16 + k * 74) * (wide ? 1.6 : 1)
    for (let i = 0; i < 2 + k * 3; i++) {
      const x = sunX + (r() - 0.5) * w * 1.6, q = (5 + r() * 22) * (0.5 + k)
      sparkle[i % 3] += `<ellipse cx="${f(x)}" cy="${f(y + r() * 6)}" rx="${f(q)}" ry="${f(0.8 + k * 1.5)}" fill="${night ? '#f5f0e9' : '#f3dcab'}" opacity="${f(0.35 + r() * 0.45)}"/>`
    }
  }
  const spread = wide ? 200 : 170

  const bands = WAVES.map(([y, a, l, p, seconds], i) => {
    const z = i / last, d = crest(y, a, l, p)
    const base = z < 0.5 ? mixHex(sea[0], sea[1], z * 2) : mixHex(sea[1], sea[2], z * 2 - 1)
    const light = mixHex(base, night ? '#8fa8dc' : '#b9cbee', 0.3 - z * 0.06), deep = mixHex(base, sea[2], 0.45)
    const fill = `<linearGradient id="w" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y - a}" y2="${f(y + a + 26 + z * 70)}"><stop stop-color="${light}"/><stop offset=".3" stop-color="${base}"/><stop offset="1" stop-color="${deep}"/></linearGradient>`
    // Only as tall as what shows above the next wave (keeps the pictures small)
    const top = y - a - 4, bottom = i === last ? H + 14 : WAVES[i + 1][0] + WAVES[i + 1][1] + 16
    const picture = pic([-l, top, W + l, bottom - top],
      `<path d="${d}V900H-900Z" fill="url(#w)"/><path d="${d}" fill="none" stroke="#f5f0e9" stroke-width="${f(0.7 + z * 1.9)}" opacity="${f(0.26 + z * 0.3)}"/>${foam(y, a, l, p, i)}`, fill)
    return move('sc-bob', [move('sc-roll', [picture], { '--l': l, animationDuration: `${seconds}s` })],
      { '--b': f(1 + z * 5), animationDuration: `${f(9 + i * 1.3)}s`, animationDelay: `-${f(i * 2.3)}s` })
  })

  const birdColor = night ? '#8fa3cf' : phase === 'day' ? '#f5f0e9' : '#1c2c57'
  const crossing = wide ? 2.9 : 1      // same speed over a wider sky
  const gull = ([y, k, seconds, delay]) => move('sc-fly', [
    move('sc-lift', [
      move('sc-flap', [pic([-28, -14, 56, 22], `<path d="M0 0C-5 -9 -14 -12 -26 -7C-17 -8 -9 -4 -3 4C-1 5.5 1 5.5 3 4C9 -4 17 -8 26 -7C14 -12 5 -9 0 0Z" fill="${birdColor}"/>`)], { '--k': k }),
      move('sc-size', [pic([-4, -1, 14, 8], `<path d="M-3 2C0 0 5 1 8 3.5C4 5.5 -1 6 -3 2Z" fill="${birdColor}"/>`)], { '--k': k }),
    ], { animationDelay: `-${delay}s` }),
  ], { at: [0, y], '--to': W + 60, animationDuration: `${f(seconds * crossing)}s`, animationDelay: `-${f(delay * crossing)}s` })
  const birds = [[176, 0.62, 95, 38], [198, 0.46, 95, 34.5], [160, 0.4, 95, 31], [236, 0.34, 120, 88], [226, 0.28, 120, 85]].map(gull)

  const cloud = 'M-20 262C30 240 60 252 92 244C130 232 150 250 190 252C160 266 60 272 -20 270Z'
  const cloud2 = 'M220 220C262 204 300 212 326 204C356 198 384 206 410 202V222C350 232 280 230 220 220Z'
  const cloud3 = 'M60 326C110 314 160 322 214 316C240 314 268 322 290 326C230 336 120 338 60 326Z'
  const cloudAt = (d, x, y = 0, o = 1) => `<path d="${d}" transform="translate(${x} ${y})" opacity="${o}"/>`
  // The portrait's right-hand cloud is cut by the screen edge; wide ones are whole
  const clouds = wide
    ? cloudAt(cloud3, 380, -96) + cloudAt(cloud, 640, -34) + cloudAt(cloud3, 1010, 4, 0.7) + cloudAt(cloud, 1120, -72) + cloudAt(cloud3, 520, 22, 0.7)
    : cloudAt(cloud, 0) + cloudAt(cloud2, 0) + cloudAt(cloud3, 0, 0, 0.7)
  const land = `<g transform="translate(${landX} 0)"><path d="M${-10 - landX} ${HORIZON + 6}V350C${-landX / 2} 346 14 342 14 344C30 342 30 348 48 346C62 346 74 360 92 364C112 370 122 384 146 390L170 ${HORIZON + 6}Z" fill="${night ? '#0c1838' : '#2b3c69'}"/><path d="M${-10 - landX} ${HORIZON + 6}V372C24 368 60 376 90 ${HORIZON + 6}Z" fill="${night ? '#081029' : '#1c2c57'}"/>
    <path d="M37 347L40 300H52L55 347Z" fill="#f5f0e9"/><path d="M46 300H52L55 347H47Z" fill="#b8b3bd"/><path d="M38.8 318H53.2L53.9 329H38.1Z" fill="#3c507d"/><rect x="37" y="296" width="18" height="4" rx="1" fill="#112250"/><rect x="41" y="285" width="10" height="11" fill="#ffe6ac"/><path d="M39 285L46 276L53 285Z" fill="#112250"/></g>`

  return [
    pic([0, 0, W, HORIZON + 6], `<rect width="${W}" height="${HORIZON + 6}" fill="url(#s)"/>${night ? stars(60, W, 330, 9) : ''}`, vertical('s', sky)),
    glow(sunX, sunY, night ? 86 : 170, night ? '#cfdaf5' : '#ffe9bd', 0.85, night ? '#5f7ab4' : '#e0c58f', 0.8),
    pic([0, 140, W, HORIZON - 134], `<circle cx="${sunX}" cy="${sunY}" r="${night ? 21 : 32}" fill="${night ? '#f5f0e9' : '#fff0cf'}"/><g fill="${night ? '#3c507d' : phase === 'day' ? '#f5f0e9' : '#d9cbc2'}" opacity="${night ? 0.5 : 0.55}">${clouds}</g>${land}`),
    ...(phase === 'day' ? [] : [move('sc-glow', [pic([landX + 50, 230, 352, 92], `<path d="M${landX + 50} 288L${landX + 400} 236V318Z" fill="#ffe6ac" opacity=".2"/>`)])]),
    ...birds,
    pic([0, HORIZON, W, 60], `<rect y="${HORIZON}" width="${W}" height="460" fill="url(#e)"/>`, vertical('e', sea)),
    ...bands.slice(0, 3),
    ...sparkle.map((s, i) => move('sc-twinkle', [pic([sunX - spread, HORIZON, spread * 2, 130], s)], { animationDelay: `-${f(i * 2.7)}s` })),
    ...bands.slice(3),
    ...(night ? [tint(W, '#060d24', 0.25)] : []),
  ]
}
