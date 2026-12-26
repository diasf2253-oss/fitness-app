/** Diet: a warm greenhouse. Orange trees, lettuces and baskets sway in a light
 *  breeze, dust drifts up through the sun and two butterflies wander about. */
import { H, PORTRAIT_W, f, glow, move, pic, pts, rng, stars, stops, vertical } from './sceneKit'

const Y = 430                                    // eye level: where every line meets
const RIBS = [0.25, 0.33, 0.44, 0.59, 0.79, 1.05]   // the metal arches, far → near
const ROWS = [0.31, 0.38, 0.47, 0.58, 0.72, 0.89, 1.1]   // planted rows, far → near

export function greenhouse(phase, W = PORTRAIT_W) {
  const wide = W > PORTRAIT_W
  const night = phase === 'night'
  const X = W / 2
  const k = wide ? 2.5 : 1                       // how much wider the building is
  const g = {
    day: ['#fffbd8', '#d4ecc8', '#7fbd9d', '#3c7462', '#1c423b'],
    dusk: ['#ffe9b0', '#d5b878', '#5a8f76', '#203b37', '#0b2221'],
    night: ['#5a8f76', '#2f5f54', '#203b37', '#10292a', '#081b1b'],
  }[phase]
  const r = rng(33)
  const frame = night ? '#33594f' : '#c18d52', frameDark = night ? '#1b3a36' : '#7d5a34'
  const T = night
    ? { a: '#2f6a5b', b: '#245548', c: '#193f38', hi: '#4a8873', soil: '#12302a', wood: '#5a4329', woodd: '#3a2c1d', rim: '#7a5c38' }
    : { a: '#6fae8a', b: '#4f8f72', c: '#35705b', hi: '#a5d6b8', soil: '#2f5a48', wood: '#b07c47', woodd: '#7f5832', rim: '#d6a469' }

  // ---- The building ----
  const RX = 250 * k
  const arch = s => `M${f(X - RX * s)} ${f(Y + 330 * s)}V${f(Y - 130 * s)}A${f(RX * s)} ${f(270 * s)} 0 0 1 ${f(X + RX * s)} ${f(Y - 130 * s)}V${f(Y + 330 * s)}`
  const at = (a, s) => [X - Math.cos(a) * RX * s, Y - 130 * s - Math.sin(a) * 270 * s]
  let bars = ''
  for (let i = 0; i < RIBS.length - 1; i++) for (let j = 1; j < 4; j++) bars += `<path d="${arch(RIBS[i] + (RIBS[i + 1] - RIBS[i]) * j / 4)}"/>`
  let rails = ''
  const spokes = wide ? 14 : 8
  for (let i = 0; i <= spokes; i++) { const a = Math.PI * i / spokes; rails += `<path d="M${pts([at(a, 0.25), at(a, 1.4)])}"/>` }
  for (const v of [30, 170]) for (const q of [-1, 1]) rails += `<path d="M${pts([[X + q * RX * 0.25, Y + v * 0.25], [X + q * RX * 1.4, Y + v * 1.4]])}"/>`
  const ribs = RIBS.map(s => `<path d="${arch(s)}" stroke="${frameDark}" stroke-width="${f(9 * s + 1)}"/><path d="${arch(s)}" stroke="${frame}" stroke-width="${f(4.5 * s + 0.6)}"/>`).join('')

  // ---- Plants ----
  const sway = (x, y, a, seconds, kids) => move('sc-sway', kids, { at: [x, y], '--a': `${a}deg`, animationDuration: `${f(seconds)}s`, animationDelay: `-${f(r() * seconds * 2)}s` })
  const oval = (a, x, y, l, c) => `<path transform="translate(${f(x)} ${f(y)}) rotate(${f(a)})" d="M0 0C${f(l * 0.42)} ${f(-l * 0.2)} ${f(l * 0.4)} ${f(-l * 0.8)} 0 ${f(-l)}C${f(-l * 0.4)} ${f(-l * 0.8)} ${f(-l * 0.42)} ${f(-l * 0.2)} 0 0Z" fill="${c}"/>`

  /** Orange tree: a round crown of soft clumps, each moving a little on its own. */
  const tree = (u, s, h) => {
    const x = X + u * s, y = Y + 290 * s, size = h * s, R0 = size * 0.27
    const clump = (cx, cy, R1, oranges) => {
      let b = `<circle r="${f(R1 * 0.9)}" fill="${T.c}"/>`
      for (const [n, q, c, l] of [[13, 0.68, T.c, 0.5], [12, 0.56, T.b, 0.5], [10, 0.36, T.a, 0.46], [6, 0.1, T.a, 0.42]]) {
        for (let i = 0; i < n; i++) {
          const a = i * 360 / n + r() * 18, ox = Math.sin(a / 57.3) * R1 * q - R1 * 0.05, oy = -Math.cos(a / 57.3) * R1 * q - R1 * 0.05
          b += oval(a + (r() - 0.5) * 50, ox, oy, R1 * l, r() > 0.8 && oy < 0 ? T.hi : c)
        }
      }
      for (let i = 0; i < oranges; i++) {
        const a = i * 6.28 / oranges + 0.7, ox = Math.cos(a) * R1 * 0.58, oy = Math.sin(a) * R1 * 0.52, z = size * 0.033
        b += `<circle cx="${f(ox)}" cy="${f(oy)}" r="${f(z)}" fill="#dc9a50"/><path d="M${f(ox - z)} ${f(oy)}A${f(z)} ${f(z)} 0 0 0 ${f(ox + z)} ${f(oy)}A${f(z)} ${f(z * 0.62)} 0 0 1 ${f(ox - z)} ${f(oy)}Z" fill="#b87436"/><circle cx="${f(ox - z * 0.3)}" cy="${f(oy - z * 0.4)}" r="${f(z * 0.3)}" fill="#f9e3b8"/>${oval(38, ox, oy - z * 0.8, z * 1.5, T.hi)}`
      }
      const e = R1 * 1.4
      return sway(cx, cy, 2.6, 8 + r() * 3, [pic([-e, -e, e * 2, e * 2], b)])
    }
    const trunk = pic([-size * 0.16, -size * 0.66, size * 0.32, size * 0.67],
      `<path d="M${f(-size * 0.024)} 0C${f(-size * 0.01)} ${f(-size * 0.2)} ${f(-size * 0.02)} ${f(-size * 0.4)} ${f(-size * 0.012)} ${f(-size * 0.6)}H${f(size * 0.016)}C${f(size * 0.02)} ${f(-size * 0.4)} ${f(size * 0.012)} ${f(-size * 0.2)} ${f(size * 0.028)} 0Z" fill="${T.woodd}"/><path d="M0 ${f(-size * 0.42)}L${f(-size * 0.13)} ${f(-size * 0.6)}M0 ${f(-size * 0.46)}L${f(size * 0.13)} ${f(-size * 0.62)}" stroke="${T.woodd}" stroke-width="${f(size * 0.017)}"/>`)
    return sway(x, y, 1.3, 11 + r() * 3, [trunk, clump(-R0 * 0.62, -size * 0.62, R0 * 0.62, 3), clump(R0 * 0.64, -size * 0.64, R0 * 0.6, 3), clump(0, -size * 0.8, R0 * 0.74, 4)])
  }

  /** Lettuce: low, round and ruffled. */
  const lettuce = (u, s) => {
    const l = 25 * s
    const ruff = (a, m, c, vein) => {
      const w = l * m
      return `<g transform="scale(1 .74) rotate(${f(a)})"><path d="M0 0C${f(w * 0.3)} ${f(-w * 0.1)} ${f(w * 0.62)} ${f(-w * 0.36)} ${f(w * 0.5)} ${f(-w * 0.6)}Q${f(w * 0.62)} ${f(-w * 0.86)} ${f(w * 0.32)} ${f(-w * 0.86)}Q${f(w * 0.2)} ${f(-w * 1.1)} 0 ${f(-w * 0.97)}Q${f(-w * 0.2)} ${f(-w * 1.1)} ${f(-w * 0.32)} ${f(-w * 0.86)}Q${f(-w * 0.62)} ${f(-w * 0.86)} ${f(-w * 0.5)} ${f(-w * 0.6)}C${f(-w * 0.62)} ${f(-w * 0.36)} ${f(-w * 0.3)} ${f(-w * 0.1)} 0 0Z" fill="${c}"/><path d="M0 0V${f(-w * 0.8)}" stroke="${vein}" stroke-width="${f(Math.max(0.5, w * 0.045))}" opacity=".7"/></g>`
    }
    let b = `<ellipse cy="${f(l * 0.42)}" rx="${f(l * 1.1)}" ry="${f(l * 0.34)}" fill="#0b2221" opacity=".35"/>`
    for (const [n, m, c, vein, turn] of [[8, 1.25, T.c, T.a, 0], [7, 0.98, T.b, T.hi, 20], [5, 0.7, T.a, T.hi, 8], [4, 0.42, T.hi, '#eee8b2', 40]]) {
      for (let i = 0; i < n; i++) b += ruff(turn + i * 360 / n, m, c, vein)
    }
    return sway(X + u * s, Y + 282 * s, 2.4, 7 + r() * 3, [pic([-l * 1.45, -l * 1.1, l * 2.9, l * 2.2], b)])
  }

  const inner = wide ? 150 : 98, outer = 330 * k
  const beds = [-1, 1].map(q => {
    const P = (u, v, s) => [X + q * u * s, Y + v * s]
    return `<path d="M${pts([P(inner, 288, 0.27), P(outer, 288, 0.27), P(outer, 288, 1.5), P(inner, 288, 1.5)])}Z" fill="${T.soil}"/><path d="M${pts([P(inner, 288, 0.27), P(inner, 330, 0.27), P(inner, 330, 1.5), P(inner, 288, 1.5)])}Z" fill="${q < 0 ? T.wood : T.woodd}"/><path d="M${pts([P(inner, 309, 0.27), P(inner, 309, 1.5)])}" stroke="${T.woodd}" stroke-width="1.5" opacity=".6"/><path d="M${pts([P(inner - 4, 284, 0.27), P(inner + 10, 284, 0.27), P(inner + 10, 284, 1.5), P(inner - 4, 284, 1.5)])}Z" fill="${T.rim}"/>`
  }).join('')
  const columns = wide ? [185, 345, 505] : [126]
  const trees = wide
    ? { 1: [[260, 0.4, 330], [-430, 0.4, 330]], 3: [[-270, 0.6, 330], [440, 0.6, 330]], 4: [[590, 0.78, 318], [-600, 0.78, 318]], 5: [[-430, 0.95, 300]] }
    : { 1: [[172, 0.4, 330]], 3: [[-172, 0.6, 330]], 4: [[172, 0.78, 318]] }
  const rows = ROWS.flatMap((s, i) => [
    ...columns.flatMap(u => [lettuce(-u, s), lettuce(u, s)]),
    ...(trees[i] || []).map(a => tree(...a)),
  ])
  let tuft = ''
  for (let i = 0; i < 90 * k; i++) {
    const z = 0.3 + r() * r() * 1.1, q = r() > 0.5 ? 1 : -1, x = X + q * (inner + 52 + r() * (wide ? 480 : 95)) * z, y = Y + 290 * z, l = 7 * z
    tuft += `<path d="M${f(x)} ${f(y)}q${f(-l * 0.6)} ${f(-l * 0.5)} ${f(-l)} ${f(-l)}M${f(x)} ${f(y)}V${f(y - l * 1.3)}M${f(x)} ${f(y)}q${f(l * 0.6)} ${f(-l * 0.5)} ${f(l)} ${f(-l)}"/>`
  }

  /** Ivy: heart-shaped leaves on strands hung from the roof, in linked pieces of three. */
  const ivy = (x, y, n, z) => {
    const piece = start => {
      let b = ''
      const count = Math.min(3, n - start)
      for (let j = 0; j < count; j++) {
        const i = start + j
        b += `<g transform="translate(0 ${f(j * 17 * z)})"><path d="M0 0q${f((i % 2 ? 3 : -3) * z)} ${f(8 * z)} 0 ${f(17 * z)}" fill="none" stroke="${T.c}" stroke-width="${f(1.6 * z)}"/><path transform="translate(0 ${f(9 * z)}) rotate(${i % 2 ? -52 : 52}) scale(${f(z * (1 - i / n * 0.45) * 10) / 10})" d="M0 0C-9 -1 -13 8 -8 14C-5 18 -1 21 0 25C1 21 5 18 8 14C13 8 9 -1 0 0Z" fill="${i % 3 ? T.b : T.a}"/></g>`
      }
      const kids = [pic([-28 * z, -4 * z, 56 * z, (count * 17 + 24) * z], b)]
      if (start + 3 < n) kids.push(move('sc-sway', piece(start + 3), { at: [0, 51 * z], '--a': '2.4deg', animationDuration: '9s', animationDelay: `-${f(17 - start * 0.5 - x % 5)}s` }))
      return kids
    }
    return move('sc-sway', piece(0), { at: [x, y], '--a': '1.6deg', animationDuration: '9s', animationDelay: `-${f(18 - x % 5)}s` })
  }

  const basket = (x, y0, y, s) => {
    const dy = y - y0
    const vines = []
    for (let i = 0; i < 4; i++) {
      const a = [-23, -15, 16, 23][i] * s, n = [4, 2, 3, 3][i]
      let b = ''
      for (let j = 0; j < n; j++) b += `<path d="M0 ${f(j * 13 * s)}q${j % 2 ? 2 : -2} ${f(6 * s)} 0 ${f(13 * s)}" fill="none" stroke="${T.c}" stroke-width="${f(1.5 * s)}"/>${oval(j % 2 ? 142 : -142, 0, (j * 13 + 3) * s, 17 * s, j % 2 ? T.a : T.b)}`
      vines.push(sway(a, dy + 4 * s, 4, 6 + r() * 3, [pic([-16 * s, -4 * s, 32 * s, (n * 13 + 14) * s], b)]))
    }
    let top = ''
    for (let i = 0; i < 11; i++) top += oval(-68 + i * 13.6, (i - 5) * 3.8 * s, 2 * s, (20 + r() * 8) * s, [T.b, T.a, T.hi][i % 3])
    return move('sc-sway', [
      pic([-24 * s, 0, 48 * s, dy + 2], `<path d="M0 0V${f(dy - 34 * s)}M${f(-22 * s)} ${dy}L0 ${f(dy - 36 * s)}L${f(22 * s)} ${dy}" stroke="${frameDark}" stroke-width="${f(1.6 * s)}" fill="none"/>`),
      sway(0, dy, 2.5, 8, [pic([-48 * s, -34 * s, 96 * s, 42 * s], top)]),
      pic([-28 * s, dy - 4, 56 * s, 30 * s], `<path d="M${f(-24 * s)} ${f(dy - 2)}H${f(24 * s)}C${f(22 * s)} ${f(dy + 26 * s)} ${f(-22 * s)} ${f(dy + 26 * s)} ${f(-24 * s)} ${f(dy - 2)}Z" fill="#b07c47"/><path d="M${f(-26 * s)} ${f(dy - 3)}h${f(52 * s)}v${f(5 * s)}h${f(-52 * s)}Z" fill="#d6a469"/>`),
      ...vines,
    ], { at: [x, y0], '--a': '1.5deg', animationDuration: '10s', animationDelay: `-${f(x / 20 % 18)}s` })
  }

  // ---- Air ----
  let motes = ''
  for (let i = 0; i < 34 * k; i++) motes += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.7 + r() * 1.5)}" opacity="${f(0.25 + r() * 0.5)}"/>`
  const dust = y => pic([0, y, W, H], `<g fill="${night ? '#ffe2a0' : '#fffbd8'}" transform="translate(0 ${y})">${motes}</g>`)
  const butterfly = (cls, delay, color) => move(cls, [
    move('sc-wing', [pic([-15, -13, 30, 25], `<path d="M0 0C-3 -9 -13 -11 -13 -4C-13 1 -6 2 0 1C-7 2 -10 9 -5 10C-2 10 0 5 0 1C0 5 2 10 5 10C10 9 7 2 0 1C6 2 13 1 13 -4C13 -11 3 -9 0 0Z" fill="${color}"/>`)]),
    pic([-2, -6, 4, 16], `<path d="M0 -4V8" stroke="${frameDark}" stroke-width="1.5" stroke-linecap="round"/>`),
  ], { at: [X - 195, 0], animationDelay: `-${delay}s` })

  let tiles = ''
  const path = wide ? 128 : 84
  for (const s of [0.3, 0.36, 0.44, 0.54, 0.67, 0.84, 1.06, 1.3]) tiles += `<path d="M${pts([[X - path * s, Y + 330 * s], [X + path * s, Y + 330 * s]])}"/>`
  for (const v of [-path / 3, path / 3]) tiles += `<path d="M${pts([[X + v * 0.25, Y + 82], [X + v * 1.4, Y + 462]])}"/>`

  const building = `<rect width="${W}" height="${H}" fill="url(#r)"/>${night ? stars(46, W, 330, 17) : ''}
    <g fill="none" stroke="${g[1]}" stroke-width="1" opacity=".3">${bars}</g><g fill="none" stroke="${frame}" stroke-width="2" opacity=".75">${rails}</g>
    <path d="${arch(0.25)}Z" fill="${g[0]}" opacity=".5"/><path d="M${X - 24} ${Y + 82}V${Y + 14}A24 26 0 0 1 ${X + 24} ${Y + 14}V${Y + 82}Z" fill="${night ? '#96cdb0' : '#fffbe0'}" stroke="${frameDark}" stroke-width="3"/><path d="M${X} ${Y - 12}V${Y + 82}M${X - 24} ${Y + 16}H${X + 24}M${X - 24} ${Y + 48}H${X + 24}" stroke="${frameDark}" stroke-width="2"/>
    <path d="M${pts([[X - 62 * k, Y + 82], [X + 62 * k, Y + 82], [X + 360 * k, Y + 470], [X - 360 * k, Y + 470]])}Z" fill="${night ? '#0c2422' : '#234238'}"/>
    <path d="M${pts([[X - path / 4, Y + 82], [X + path / 4, Y + 82], [X + path * 1.4, Y + 462], [X - path * 1.4, Y + 462]])}Z" fill="url(#p)"/><g stroke="${frameDark}" stroke-width="1.5" opacity=".5">${tiles}</g><g fill="none">${ribs}</g>`
  const buildingDefs = `<radialGradient id="r" gradientUnits="userSpaceOnUse" cx="${X}" cy="${Y - 10}" r="${wide ? 800 : 480}">${stops(g, [0, 0.14, 0.34, 0.66, 1])}</radialGradient>${vertical('p', { night: ['#5a8f76', '#203b37', '#12302c'], day: ['#fdf9d6', '#cfc796', '#7f8f6d'], dusk: ['#ffe9b0', '#b98f58', '#4a4a35'] }[phase])}`

  const baskets = wide
    ? [[430, 120, 200, 0.95], [X - 85, 190, 262, 0.8], [X + 91, 214, 292, 0.72], [935, 130, 216, 0.9]]
    : [[112, 190, 262, 0.8], [286, 214, 292, 0.72]]
  const strands = wide
    ? [[W - 8, -14, 14, 1.35], [W - 44, -14, 9, 1.1], [250, -14, 11, 1.25], [286, -14, 6, 1]]
    : [[382, -14, 13, 1.35], [352, -14, 8, 1.1], [4, -14, 9, 1.25]]
  const lamps = [[90, 330], [300, 350], [150, 300], [240, 308]]

  return [
    pic([0, 0, W, H], building, buildingDefs),
    glow(X, Y, 170, g[0], 0.9, g[1], 0.5),
    pic([0, 490, W, H - 490], `${beds}<g fill="none" stroke="${T.b}" stroke-width="1.6" stroke-linecap="round" opacity=".7">${tuft}</g>`),
    ...rows,
    ...baskets.map(b => basket(...b)),
    ...(night ? [] : [move('sc-ray', [pic([X - 265, 0, 420, H], `<g fill="#fffbd8" transform="translate(${X - 195} 0)"><path d="M250 0L330 0L170 844H20Z"/><path d="M130 0H168L36 844H-70Z"/></g>`)])]),
    ...strands.map(s => ivy(...s)),
    move('sc-rise', [dust(0), dust(H)]),
    butterfly('sc-butterfly1', 6, '#eee8b2'), butterfly('sc-butterfly2', 19, '#dfa766'),
    ...(night ? [move('sc-glow', lamps.map(([x, y]) => pic([X - 195 + x - 14, y - 14, 28, 28],
      `<g fill="#ffe2a0"><circle cx="${X - 195 + x}" cy="${y}" r="3.5"/><circle cx="${X - 195 + x}" cy="${y}" r="13" opacity=".22"/></g>`)))] : []),
  ]
}
