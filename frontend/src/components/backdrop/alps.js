/** Training: snowy mountains, a cabin with its lights on, and slow snowfall. */
import { H, PORTRAIT_W, f, glow, move, pic, pts, rng, soft, stars, tint, vertical } from './sceneKit'

/** [tip x, tip y, left foot, right foot, base y, opacity] — behind, then in front. */
const FAR = [[20, 372, -120, 150, 560, 0.45], [352, 346, 226, 500, 560, 0.5]]
const NEAR = [[222, 206, 28, 424, 600], [78, 336, -70, 214, 606, 0.97], [344, 388, 240, 470, 612, 0.97]]
const FAR_WIDE = [[150, 392, 0, 330, 560, 0.45], [452, 330, 270, 660, 560, 0.5], [820, 352, 640, 1010, 560, 0.45], [1190, 338, 980, 1400, 560, 0.5]]
const NEAR_WIDE = [
  [700, 176, 440, 985, 600], [1040, 262, 820, 1290, 602], [330, 292, 100, 560, 604], [1290, 330, 1130, 1480, 606, 0.97],
  [110, 372, -90, 280, 608, 0.97], [530, 408, 420, 660, 612, 0.97], [905, 402, 790, 1040, 612, 0.97],
]

export function alps(phase, W = PORTRAIT_W) {
  const wide = W > PORTRAIT_W
  const night = phase === 'night', day = phase === 'day'
  const sky = { day: ['#4d5564', '#8b919c', '#dcdad7'], dusk: ['#272b36', '#595d66', '#b89c90'], night: ['#0f1219', '#272b36', '#595d66'] }[phase]
  const lit = { day: '#f4f4f2', dusk: '#ecdcd3', night: '#a9adb6' }[phase]
  const shade = { day: '#8f97a6', dusk: '#6f7280', night: '#444a58' }[phase]
  const rock = { day: '#4b505c', dusk: '#3d404b', night: '#232833' }[phase]
  const r = rng(21)
  const k = W / PORTRAIT_W

  // Drawn first: the snow comes off the same random sequence as the mountains
  let snow = ''
  for (let i = 0; i < Math.round(80 * k); i++) snow += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.8 + r() * 1.9)}" opacity="${f(0.35 + r() * 0.55)}"/>`

  const jag = (a, b, n, amount) => {
    const o = [a]
    for (let i = 1; i < n; i++) {
      const u = i / n
      o.push([a[0] + (b[0] - a[0]) * u + (r() - 0.5) * amount, a[1] + (b[1] - a[1]) * u + (r() - 0.5) * amount * 1.5])
    }
    o.push(b)
    return o
  }
  function peak(x, y, l, rt, b, o = 1) {
    const L = jag([l, b], [x, y], 13, 17), Q = jag([x, y], [rt, b], 13, 17), M = jag([x, y], [x + (rt - x) * 0.24, b], 10, 34)
    let s = ''
    for (let i = 1; i < 12; i++) {
      const p = L[i], w = x - p[0]
      for (let j = 0; j < 4; j++) {
        const u = r() * r() * 0.8, px = p[0] + w * u, h = 12 + r() * 34, yy = p[1] + r() * 16, q = 2 + r() * 3.5
        s += `<path d="M${pts([[px, yy], [px + q * 0.6, yy + h * 0.25], [px - h * 0.1 + q, yy + h * 0.5], [px - h * 0.3, yy + h], [px - h * 0.24 - q, yy + h * 0.62], [px - h * 0.05 - q, yy + h * 0.4]])}Z" fill="${rock}" opacity="${f(0.35 + r() * 0.45)}"/>`
      }
    }
    for (let i = 2; i < 11; i++) {
      const m = M[Math.min(i, 9)], p = Q[i]
      for (let j = 0; j < 4; j++) {
        const u = 0.08 + r() * 0.84, px = m[0] + (p[0] - m[0]) * u, yy = Math.max(p[1], m[1]) - r() * 26 + 8, h = 14 + r() * 40, q = 2 + r() * 3
        s += `<path d="M${pts([[px, yy], [px + h * 0.16 + q, yy + h * 0.4], [px + h * 0.36, yy + h], [px + h * 0.2 - q, yy + h * 0.66], [px - q, yy + h * 0.3]])}Z" fill="${r() > 0.45 ? rock : lit}" opacity="${f(0.25 + r() * 0.4)}"/>`
      }
    }
    return `<g opacity="${o}"><clipPath id="c${x}"><path d="M${pts([...L, ...Q])}Z"/></clipPath><path d="M${pts([...L, ...Q])}Z" fill="${shade}"/><path d="M${pts([...L, ...M.slice(1)])}Z" fill="${lit}"/><g clip-path="url(#c${x})">${s}</g></g>`
  }
  const pine = (x, b, h, c, sn) => {
    const w = h * 0.42
    let s = `<path d="M${f(x - h * 0.02)} ${b}h${f(h * 0.04)}v${f(-h * 0.2)}h${f(-h * 0.04)}Z" fill="#17191f"/>`
    for (let i = 0; i < 5; i++) {
      const y0 = b - h * (0.1 + i * 0.17), q = w * (0.5 - i * 0.085), y1 = y0 - h * 0.27
      s += `<path d="M${pts([[x - q, y0], [x - q * 0.45, y0 - h * 0.035], [x - q * 0.1, y0 + h * 0.012], [x + q * 0.4, y0 - h * 0.03], [x + q, y0], [x, y1]])}Z" fill="${c}"/>`
      if (sn) s += `<path d="M${pts([[x - q * 0.86, y0 - h * 0.02], [x - q * 0.42, y0 - h * 0.085], [x - q * 0.14, y0 - h * 0.055], [x + q * 0.1, y0 - h * 0.12], [x, y1]])}Z" fill="${lit}" opacity="${sn}"/>`
    }
    return s
  }
  const row = (b, n, h, c, sn, j = 10) => Array.from({ length: Math.round(n * k) }, (_, i, m = Math.round(n * k)) =>
    [(i + r() * 0.7) * (W + 10) / m, b + (r() - 0.5) * j, h * (0.65 + r() * 0.6)])
    .sort((a, b2) => a[1] - b2[1]).map(p => pine(...p.map(f), c, sn)).join('')
  const fog = (y, o) => `<ellipse cx="${W / 2}" cy="${y}" rx="${W * 0.77}" ry="34" fill="url(#f)" opacity="${o}"/>`
  const fogDef = soft('f', sky[2], 0.95)

  const cabinX = wide ? 612 : 0
  const fx = x => f(x * k)            // the snowfields stretch with the scene
  const mountains = `${(wide ? FAR_WIDE : FAR).map(p => peak(...p)).join('')}${fog(480, 0.5)}${(wide ? NEAR_WIDE : NEAR).map(p => peak(...p)).join('')}
    ${fog(574, 0.85)}<g opacity=".6">${row(612, 34, 34, shade, 0.35, 8)}</g>${fog(612, 0.6)}${row(642, 24, 58, rock, 0.6, 12)}
    <path d="M-10 860V650C${fx(60)} 622 ${fx(120)} 660 ${fx(200)} 652C${fx(280)} 644 ${fx(330)} 624 ${fx(400)} 640V860Z" fill="url(#n)"/>
    <g transform="translate(${cabinX} 0)"><path d="M279 632c-6-14 8-20 2-34s6-22 0-36" fill="none" stroke="#d7d7d6" stroke-width="5" stroke-linecap="round" opacity=".35"/><path d="M214 690V656L244 632L300 640V684Z" fill="#4a3f3d"/><path d="M214 690V656L244 632L262 656V692Z" fill="#6d5a53"/><path d="M204 660L244 624L308 632L312 642L268 652L246 634L212 666Z" fill="${lit}"/><path d="M246 634L268 652L312 642L308 632L244 624Z" fill="${lit}"/><path d="M246 634L268 654L313 644L312 640L268 649Z" fill="${shade}"/><rect x="273" y="620" width="11" height="20" fill="#4a3f3d"/><rect x="271" y="616" width="15" height="5" fill="${lit}"/><rect x="229" y="661" width="16" height="17" fill="#ffd9a0"/><path d="M237 661v17M229 669h16" stroke="#4a3f3d" stroke-width="2"/><rect x="276" y="656" width="13" height="13" fill="#ffd9a0"/></g>`
  const pines = wide
    ? [[262, 812, 250], [322, 836, 160], [1332, 800, 236], [1276, 830, 160], [1196, 842, 120]]
    : [[18, 806, 250], [62, 834, 168], [372, 800, 236], [330, 832, 150]]
  const front = `<path d="M-10 860V704C${fx(70)} 664 ${fx(150)} 716 ${fx(230)} 706C${fx(300)} 698 ${fx(340)} 676 ${fx(400)} 688V860Z" fill="url(#m)"/><path d="M-10 860V776C${fx(80)} 722 ${fx(190)} 790 ${fx(400)} 738V860Z" fill="${shade}" opacity=".45"/>
    <path transform="translate(${cabinX} 0)" d="M150 860C168 806 262 790 236 744C224 722 232 706 240 694" fill="none" stroke="${shade}" stroke-width="8" stroke-linecap="round" stroke-dasharray="2 14" opacity=".8"/>
    ${pines.map(p => pine(...p, night ? '#12151c' : '#272b36', night ? 0.5 : 0.92)).join('')}`

  const sunX = wide ? 330 : 82
  const flakes = y => pic([0, y, W, H], `<g fill="#fff" transform="translate(0 ${y})">${snow}</g>`)
  return [
    pic([0, 0, W, H], `<rect width="${W}" height="${H}" fill="url(#s)"/>${night
      ? `${stars(70, W, 300, 4)}<circle cx="${sunX + 10}" cy="170" r="17" fill="#e6e6e4"/><circle cx="${sunX + 17}" cy="165" r="15" fill="#1a1e28"/>` : ''}`, vertical('s', sky)),
    ...(night ? [] : [glow(sunX, 250, 110, sky[2], 0.95, sky[2], 0.7)]),
    pic([0, 0, W, 740], (night ? '' : `<circle cx="${sunX}" cy="250" r="19" fill="#fff" opacity=".8"/>`) + mountains,
      fogDef + vertical('n', night ? ['#7b818e', '#3b404d'] : day ? ['#fbfbfa', '#b9bfca'] : ['#ddd2cd', '#7d7f8b'])),
    glow(cabinX + 240, 672, 60, '#ffd9a0', 0.75, '#ffd9a0', day ? 0.3 : 0.75),
    pic([0, 540, W, H - 540], front, vertical('m', night ? ['#8d93a0', '#454b59'] : day ? ['#ffffff', '#a8b0be'] : ['#ece1dc', '#6d707d'])),
    move('sc-fall', [flakes(0), flakes(-H)]),
    ...(night ? [tint(W, '#0f1219', 0.2)] : []),
  ]
}
