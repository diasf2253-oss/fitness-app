/**
 * One rank-up per tier, each built from what the emblem is made of:
 *
 *   Wood      planks knock together          Diamond   crushed to a point, then a prism
 *   Bronze    molten metal poured in a mould Champion  wings unfold and beat
 *   Silver    old shield cut in two, polish  Titan     hot slab lands, hammered into shape
 *   Gold      a tossed coin that lands gold  Olympian  constellation, lightning, laurel
 *   Platinum  mirrored panels lock together
 *
 * They get longer and bigger with the tier (1.9 s → 4.4 s), so a high rank
 * feels rarer. A division inside a tier (III → II → I) gets the short step().
 *
 * Each scene: `ms` total length, `hit` the moment it lands (the sound),
 * `name` when the rank's name appears, `draw(g, t)` the picture at t ms.
 * Every scene ends on the still emblem (Olympian keeps its laurel and faint rays).
 * At most one soft flash each: repeated flashes can trigger seizures.
 */
import { GEOMETRY, shade } from '../RankEmblem'
import {
  CX, CY, TAU, badge, clamp, glint, glow, inOut, inn, layer, lerp, many, out, over,
  pip, pulse, rgba, ring, seg, sweep, trace,
} from './kit'

const { SHAPES, SHIELD, STAR, WING_L, WING_R, HEX, RHOMB, CHAMP_GEM } = GEOMETRY
const paths = new Map()
/** Path2D for an outline, made once (and only in a browser). */
const P = d => { if (!paths.has(d)) paths.set(d, new Path2D(d)); return paths.get(d) }
const rect = (x, y, w, h) => { const p = new Path2D(); p.rect(x, y, w, h); return p }
const poly = points => { const p = new Path2D(); points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p }

const PIPS = { III: 1, II: 2, I: 3 }
const pipX = (i, n) => CX - (n - 1) * 4.5 + i * 9
/** The division's pips, one after the other (a big jump can land on II or I). */
const firstPips = (g, t, at) => {
  const n = PIPS[g.toDivision]
  for (let i = 0; i < n; i++) {
    const p = seg(t, at + i * 90, at + i * 90 + 320)
    if (p > 0) pip(g.ctx, pipX(i, n), g.rim, over(p))
  }
}
const halo = (g, t, at, size = 46, alpha = 0.3) => {
  const p = seg(t, at, at + 500)
  layer(g.ctx, { add: true }, () => glow(g.ctx, CX, CY, size * lerp(0.7, 1, out(p)), g.color, alpha * p))
}
const fill = (g, color, alpha) => {
  if (alpha <= 0) return
  g.ctx.fillStyle = rgba(color, alpha)
  g.ctx.fillRect(g.left, g.top, g.width, g.height)
}

// ── Wood ────────────────────────────────────────────────────────────────────
const PLANKS = [{ y: 0, h: 24, from: -1, at: 520 }, { y: 24, h: 12, from: 1, at: 730 }, { y: 36, h: 23, from: -1, at: 940 }]
const CHIPS = many(27, 3, (r, i) => ({
  k: i % 3, a: r() * 1.5 - 0.95, v: 26 + r() * 44, spin: r() * 14 - 7, len: 1.2 + r() * 2.6, life: 420 + r() * 380, y: r() * 10 - 5, light: r() > 0.5,
}))
const wood = {
  ms: 1900, hit: 940, name: 1150,
  draw(g, t) {
    const { ctx } = g
    // The locked plaque rattles and drops away
    const gone = seg(t, 220, 460)
    badge(ctx, g.from, { x: Math.sin(t / 17) * 0.9 * pulse(t, 0, 120, 200, 300), y: inn(gone) * 16, alpha: 1 - gone })
    halo(g, t, 940, 44, 0.32)

    // Growth rings run outwards from the last knock
    for (let i = 0; i < 6; i++) {
      const p = seg(t, 960 + i * 70, 1660 + i * 70)
      if (p <= 0 || p >= 1) continue
      ctx.strokeStyle = rgba(shade(g.color, 0.35), 0.5 * (1 - p) ** 1.4)
      ctx.lineWidth = lerp(1.5, 0.4, p)
      ctx.beginPath()
      for (let a = 0; a <= 48; a++) {
        const q = (a / 48) * TAU
        const r = lerp(16, 52 - i * 2, out(p)) * (1 + 0.035 * Math.sin(q * 3 + i) + 0.02 * Math.sin(q * 7 + i * 2))
        ctx.lineTo(CX + Math.cos(q) * r * 1.08, CY + Math.sin(q) * r)
      }
      ctx.stroke()
    }

    const knock = PLANKS.reduce((s, k) => s - k.from * ring(t, k.at, 220, 2) * 1.8, 0)
    for (const k of PLANKS) {
      const p = seg(t, k.at - 240, k.at)
      if (p <= 0) continue
      badge(ctx, g.to, { x: k.from * 88 * (1 - p ** 2.2) + (t >= k.at ? knock : 0), rot: k.from * 0.1 * (1 - p), clip: rect(-4, k.y, 72, k.h) })
    }
    for (const c of CHIPS) {
      const k = PLANKS[c.k]
      const s = (t - k.at) / 1000
      const p = seg(t, k.at, k.at + c.life)
      if (p <= 0 || p >= 1) continue
      const x = CX - k.from * (18 + Math.cos(c.a) * c.v * s)
      const y = k.y + k.h / 2 + c.y + Math.sin(c.a) * c.v * s + 95 * s * s
      ctx.save()
      ctx.translate(x, clamp(y, -200, 200))
      ctx.rotate(c.spin * s)
      ctx.fillStyle = rgba(shade(g.color, c.light ? 0.45 : 0.1), 1 - p ** 2)
      ctx.fillRect(-c.len / 2, -0.45, c.len, 0.9)
      ctx.restore()
    }
    firstPips(g, t, 1150)
  },
}

// ── Bronze ──────────────────────────────────────────────────────────────────
const EMBERS = many(30, 11, r => ({ x: 14 + r() * 36, at: 40 + r() * 460, life: 600 + r() * 700, up: 26 + r() * 46, sway: r() * 6, f: r() * 6, s: 0.4 + r() * 0.8 }))
const STEAM = many(9, 12, r => ({ x: 16 + r() * 32, at: 1330 + r() * 420, life: 700 + r() * 400, r: 5 + r() * 6, up: 22 + r() * 18 }))
const bronze = {
  ms: 2500, hit: 1320, name: 1750,
  draw(g, t) {
    const { ctx } = g
    // The old plaque burns away from the bottom up
    const burn = seg(t, 80, 560)
    if (burn < 1) {
      const edge = x => lerp(52, 8, burn) + Math.sin(x * 0.7 + t / 60) * 1.5 + Math.sin(x * 1.9) * 1
      const line = []
      for (let x = 6; x <= 58; x += 2) line.push([x, edge(x)])
      badge(ctx, g.from, { clip: poly([[6, -6], [58, -6], ...[...line].reverse()]), tint: '#1a0d05', tintAlpha: burn * 0.7 })
      ctx.save()
      ctx.clip(P(SHAPES[0].d))
      ctx.globalCompositeOperation = 'lighter'
      trace(ctx, line); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,96,20,0.5)'; ctx.stroke()
      ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(255,214,130,0.95)'; ctx.stroke()
      ctx.restore()
    }

    const mould = P(SHIELD)
    layer(ctx, { alpha: pulse(t, 420, 620, 1300, 1500) * 0.7 }, () => {
      ctx.strokeStyle = shade(g.color, 0.2); ctx.lineWidth = 0.7; ctx.stroke(mould)
    })
    // Pour: the stream's top end falls away when the mould is full
    const level = lerp(56, 4, inOut(seg(t, 640, 1320)))
    const head = lerp(g.top, level, inn(seg(t, 520, 690)))
    const tail = lerp(g.top - 10, level, inn(seg(t, 1130, 1330)))
    const cool = inOut(seg(t, 1360, 2050))
    layer(ctx, { add: true }, () => glow(ctx, CX, 34, 56, '#ff7a1f', 0.5 * seg(t, 640, 1250) * (1 - cool)))
    if (t > 520 && head > tail) {
      const g2 = ctx.createLinearGradient(CX - 3, 0, CX + 3, 0)
      g2.addColorStop(0, '#e2590f'); g2.addColorStop(0.5, '#ffe9a8'); g2.addColorStop(1, '#e2590f')
      ctx.fillStyle = g2
      ctx.beginPath()
      const wob = y => Math.sin(y * 0.16 + t / 45) * 0.45
      for (let y = tail; y <= head; y += 3) ctx.lineTo(CX - 1.9 + wob(y), y)
      for (let y = head; y >= tail; y -= 3) ctx.lineTo(CX + 1.9 + wob(y + 6), y)
      ctx.fill()
    }
    if (t > 640) {
      if (t > 1320) badge(ctx, g.to)
      ctx.save()
      ctx.globalAlpha = 1 - cool
      ctx.clip(mould)
      const m = ctx.createLinearGradient(0, level, 0, 58)
      m.addColorStop(0, '#fff0b4'); m.addColorStop(0.18, '#ffb545'); m.addColorStop(0.6, '#f0701a'); m.addColorStop(1, '#b93c0b')
      ctx.fillStyle = m
      ctx.beginPath()
      const wave = 1.6 * (1 - seg(t, 1300, 1500))
      for (let x = 8; x <= 56; x += 2) ctx.lineTo(x, level + Math.sin(x * 0.3 + t / 80) * wave + Math.sin(x * 0.55 - t / 60) * wave * 0.5)
      ctx.lineTo(56, 62); ctx.lineTo(8, 62)
      ctx.fill()
      ctx.restore()
    }
    layer(ctx, { add: true }, () => {
      for (const e of EMBERS) {
        const p = seg(t, e.at, e.at + e.life)
        if (p <= 0 || p >= 1) continue
        glow(ctx, e.x + Math.sin(p * 5 + e.f) * e.sway, 44 - e.up * out(p) - 20 * p, e.s * 2.6, '#ff9a3c', 1 - p)
      }
    })
    for (const s of STEAM) {
      const p = seg(t, s.at, s.at + s.life)
      if (p > 0 && p < 1) glow(ctx, s.x + p * 3, 14 - s.up * p, s.r * (1 + p), '#d8cfc8', 0.2 * Math.sin(p * Math.PI))
    }
    if (t > 1900) halo(g, t, 1900, 44, 0.18)
    sweep(ctx, mould, seg(t, 1900, 2400), 0.5)
    firstPips(g, t, 1750)
  },
}

// ── Silver ──────────────────────────────────────────────────────────────────
const CUT = { a: [62, -12], b: [2, 72] }   // the blade's line through the middle
const SHEAR = many(14, 21, r => ({ off: r() * 70 - 35, along: r(), len: 10 + r() * 26, at: 330 + r() * 160, w: 0.25 + r() * 0.5 }))
const silver = {
  ms: 2200, hit: 340, name: 1250,
  draw(g, t) {
    const { ctx } = g
    const dx = CUT.b[0] - CUT.a[0], dy = CUT.b[1] - CUT.a[1], L = Math.hypot(dx, dy)
    const u = [dx / L, dy / L], n = [-u[1], u[0]]
    const apart = seg(t, 380, 1000)
    const show = seg(t, 420, 900)
    halo(g, t, 700, 46, 0.24)
    badge(ctx, g.to, { sx: lerp(0.86, 1, out(show)), alpha: seg(t, 400, 520), tint: '#0b0e14', tintAlpha: 0.75 * (1 - seg(t, 560, 1150)) })
    // The two halves slide off along the cut, in opposite directions
    if (apart < 1) {
      for (const s of [1, -1]) {
        const far = [n[0] * 90 * s, n[1] * 90 * s]
        const half = poly([CUT.a, CUT.b, [CUT.b[0] + far[0], CUT.b[1] + far[1]], [CUT.a[0] + far[0], CUT.a[1] + far[1]]])
        const m = out(apart)
        badge(ctx, g.from, {
          x: (n[0] * 21 + u[0] * 15) * s * m, y: (n[1] * 21 + u[1] * 15) * s * m + 14 * apart ** 2, rot: 0.2 * s * m,
          alpha: 1 - seg(t, 620, 1000), clip: half,
        })
      }
    }
    // The blade itself: one thin line, there and gone
    const head = out(seg(t, 250, 360)), tail = inOut(seg(t, 300, 520))
    if (head > tail) {
      layer(ctx, { add: true }, () => {
        const ext = 0.55
        const at = q => [lerp(CUT.a[0] - dx * ext, CUT.b[0] + dx * ext, q), lerp(CUT.a[1] - dy * ext, CUT.b[1] + dy * ext, q)]
        const [A, B] = [at(tail), at(head)]
        for (const [w, a] of [[3.4, 0.25], [0.9, 1]]) {
          trace(ctx, [[A[0], A[1]], [(A[0] + B[0]) / 2 + n[0] * w / 2, (A[1] + B[1]) / 2 + n[1] * w / 2], B, [(A[0] + B[0]) / 2 - n[0] * w / 2, (A[1] + B[1]) / 2 - n[1] * w / 2]], true)
          ctx.fillStyle = `rgba(236,244,255,${a})`
          ctx.fill()
        }
      })
    }
    layer(ctx, { add: true }, () => {
      for (const s of SHEAR) {
        const p = seg(t, s.at, s.at + 420)
        if (p <= 0 || p >= 1) continue
        const c = lerp(-40, 60, s.along) + 40 * out(p)
        const x = CX + n[0] * s.off + u[0] * (c - 10), y = CY + n[1] * s.off + u[1] * (c - 10)
        trace(ctx, [[x, y], [x + u[0] * s.len * (1 - p), y + u[1] * s.len * (1 - p)]])
        ctx.lineWidth = s.w; ctx.strokeStyle = `rgba(214,228,244,${0.7 * (1 - p)})`; ctx.stroke()
      }
    })
    // Polish: a narrow pass, then a wide one, then the glint it leaves
    sweep(ctx, P(SHIELD), seg(t, 880, 1290), 0.55, 6)
    sweep(ctx, P(SHIELD), seg(t, 1080, 1620), 0.9, 14)
    const s = seg(t, 1480, 2060)
    layer(ctx, { add: true }, () => {
      glow(ctx, 47, 12.5, 11, '#e9f2ff', 0.6 * Math.sin(s * Math.PI))
      glint(ctx, 47, 12.5, 19 * Math.sin(s * Math.PI), 1, 0.3 * s)
    })
    firstPips(g, t, 1300)
  },
}

// ── Gold ────────────────────────────────────────────────────────────────────
const DUST = many(46, 31, r => {
  const a = -Math.PI * (0.08 + r() * 0.84)
  return { a, v: 34 + r() * 62, s: 0.5 + r() * 1.1, f: r() * 6, life: 800 + r() * 800 }
})
const LAND = 1300
const along = (points, p) => {
  const n = points.length, q = p * n, i = Math.floor(q) % n, k = q - Math.floor(q)
  const [A, B] = [points[i], points[(i + 1) % n]]
  return [lerp(A[0], B[0], k), lerp(A[1], B[1], k)]
}
const gold = {
  ms: 2700, hit: LAND, name: 1550,
  draw(g, t) {
    const { ctx } = g
    const p = seg(t, 160, LAND)
    const y = -46 * 4 * p * (1 - p) + 4 * seg(t, 0, 160) * (1 - seg(t, 160, 220)) + ring(t, LAND, 300, 1.5) * 1.6
    halo(g, t, LAND, 54, 0.4)
    // Its shadow on the "table" tightens as it comes down
    layer(ctx, { alpha: pulse(t, 160, 320, LAND, LAND + 250) * 0.4 }, () => {
      ctx.fillStyle = '#000'
      ctx.beginPath(); ctx.ellipse(CX, 62, lerp(9, 24, Math.abs(2 * p - 1)), 2.4, 0, 0, TAU); ctx.fill()
    })
    const turn = p * 5 * Math.PI     // two and a half turns: it lands on the other face
    const c = Math.cos(turn)
    const pic = c < 0 ? g.to : g.from      // silver on one side, gold on the other
    const face = Math.max(0.035, Math.abs(c))
    // Coin edge: the same outline stacked sideways
    if (p > 0 && p < 1) {
      const thick = Math.sin(turn) * 4.6
      for (let i = 6; i > 0; i--) badge(ctx, pic, { x: (thick * i) / 6 - thick / 2, y, sx: face, sy: 1, tint: shade(g.color, i === 6 ? -0.15 : -0.45), tintAlpha: 1 })
      badge(ctx, pic, { x: -thick / 2, y, sx: face, sy: 1, tint: '#fff6d2', tintAlpha: 0.75 * Math.max(0, 1 - Math.abs(Math.abs(c) - 0.82) * 6) })
    } else {
      const squash = ring(t, LAND, 260, 1) * 0.07
      badge(ctx, pic, { y, sx: 1 + squash, sy: 1 - squash })
    }
    // Landing ring, lying flat
    for (const [d, w] of [[0, 1.6], [90, 0.7]]) {
      const q = seg(t, LAND + d, LAND + d + 620)
      if (q <= 0 || q >= 1) continue
      ctx.strokeStyle = rgba(shade(g.color, 0.4), 0.85 * (1 - q)); ctx.lineWidth = w * (1 - q) + 0.2
      ctx.beginPath(); ctx.ellipse(CX, 58, 14 + 58 * out(q), (14 + 58 * out(q)) * 0.22, 0, 0, TAU); ctx.stroke()
    }
    layer(ctx, { add: true }, () => {
      for (const d of DUST) {
        const q = seg(t, LAND, LAND + d.life)
        if (q <= 0 || q >= 1) continue
        const s = (t - LAND) / 1000
        const drag = 1 - Math.exp(-3 * s)
        const x = CX + (Math.cos(d.a) * d.v * drag) / 1.5 + Math.sin(s * 4 + d.f) * 1.5
        const yy = 52 + (Math.sin(d.a) * d.v * drag) / 1.1 + 34 * s * s
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(s * 9 + d.f))
        glint(ctx, x, yy, d.s * 2.4 * tw, (1 - q) * tw, d.f, '#ffe08a')
      }
      // A light runs once round the rim
      const r = seg(t, 1560, 2350)
      if (r > 0 && r < 1) {
        for (let i = 0; i < 12; i++) {
          const q = inOut(r) - i * 0.012
          if (q > 0) { const [x, yy] = along(HEX, q); glow(ctx, x, yy, 5 - i * 0.28, '#fff3c4', (0.75 - i * 0.06) * Math.min(1, (1 - r) * 5)) }
        }
        const [x, yy] = along(HEX, inOut(r))
        glint(ctx, x, yy, 7, Math.min(1, (1 - r) * 5), r * 2)
      }
    })
    firstPips(g, t, 1600)
  },
}

// ── Platinum ────────────────────────────────────────────────────────────────
const LOCK = 1250
const platinum = {
  ms: 2700, hit: LOCK, name: 1600,
  draw(g, t) {
    const { ctx } = g
    // Gold folds shut like a card
    const f = inn(seg(t, 120, 480))
    badge(ctx, g.from, { sx: 1 - f, sy: 1 + f * 0.12, alpha: 1 - seg(t, 440, 490), tint: '#ffffff', tintAlpha: f * 0.8 })
    layer(ctx, { add: true, alpha: pulse(t, 380, 480, 520, 760) }, () => {
      trace(ctx, [[CX, -4], [CX, 64]]); ctx.lineWidth = 0.8; ctx.strokeStyle = '#eafffb'; ctx.stroke()
    })
    halo(g, t, LOCK, 52, 0.32)

    // Kaleidoscope: eight mirrored copies of the same pane turn inwards
    const k = seg(t, 430, LOCK)
    layer(ctx, { alpha: pulse(t, 430, 700, 1080, LOCK + 60), add: true }, () => {
      const r = lerp(64, 4, inOut(k))
      for (let i = 0; i < 8; i++) {
        for (const m of [1, -1]) {
          ctx.save()
          ctx.translate(CX, CY)
          ctx.rotate((i * TAU) / 8)
          ctx.scale(1, m)
          ctx.rotate(0.12 + 1.15 * (1 - inOut(k)))
          const pane = ctx.createLinearGradient(r, 0, r + 24, 8)
          pane.addColorStop(0, rgba(g.color, 0.42)); pane.addColorStop(0.5, 'rgba(235,255,251,0.34)'); pane.addColorStop(1, rgba(g.color, 0.04))
          ctx.fillStyle = pane
          trace(ctx, [[r, 0], [r + 13, -5], [r + 26, 0], [r + 13, 5]], true); ctx.fill()
          ctx.strokeStyle = 'rgba(225,255,249,0.6)'; ctx.lineWidth = 0.3; ctx.stroke()
          ctx.restore()
        }
      }
    })
    // Four quarters arrive from the corners and lock
    const q = inOut(seg(t, 760, LOCK))
    if (q > 0 && q < 1) {
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        badge(ctx, g.to, { x: x * 44 * (1 - q), y: y * 44 * (1 - q), alpha: seg(t, 760, 900), clip: rect(x < 0 ? 0 : 32, y < 0 ? 0 : 30, 32, y < 0 ? 30 : 34) })
      }
    } else if (q >= 1) badge(ctx, g.to, { sx: 1 + 0.05 * (1 - out(seg(t, LOCK, LOCK + 260))), tint: '#ffffff', tintAlpha: 0.7 * (1 - seg(t, LOCK, LOCK + 340)) })

    // The seams light up, then clean copies of the outline travel out
    layer(ctx, { add: true }, () => {
      const s = seg(t, LOCK, LOCK + 620)
      if (s > 0 && s < 1) {
        const len = 66 * out(s)
        for (const [x, y] of [[1, 0], [0, 1]]) {
          const gr = ctx.createLinearGradient(CX - x * len, CY - y * len, CX + x * len, CY + y * len)
          gr.addColorStop(0, 'rgba(230,255,250,0)'); gr.addColorStop(0.5, `rgba(240,255,252,${1 - s})`); gr.addColorStop(1, 'rgba(230,255,250,0)')
          trace(ctx, [[CX - x * len, CY - y * len], [CX + x * len, CY + y * len]]); ctx.strokeStyle = gr; ctx.lineWidth = 1.5 * (1 - s) + 0.2; ctx.stroke()
        }
      }
      for (let i = 0; i < 3; i++) {
        const p = seg(t, LOCK + 60 + i * 150, LOCK + 960 + i * 150)
        if (p <= 0 || p >= 1) continue
        const z = 1 + 1.35 * out(p)
        trace(ctx, RHOMB.map(([x, y]) => [CX + (x - CX) * z, CY + (y - CY) * z]), true)
        ctx.strokeStyle = rgba(shade(g.color, 0.5), 0.7 * (1 - p)); ctx.lineWidth = 0.55; ctx.stroke()
      }
    })
    // Two reflections cross, one the mirror of the other
    const body = P(SHAPES[4].d)
    sweep(ctx, body, seg(t, 1700, 2320), 0.6, 8)
    sweep(ctx, body, 1 - seg(t, 1700, 2320), 0.6, 8, -0.35)
    firstPips(g, t, 1650)
  },
}

// ── Diamond ─────────────────────────────────────────────────────────────────
const FACETS = [   // centre first
  [[32, 9], [38, 23], [26, 23]], [[26, 23], [38, 23], [32, 56]],
  [[20, 9], [32, 9], [26, 23]], [[32, 9], [44, 9], [38, 23]],
  [[20, 9], [26, 23], [7, 23]], [[44, 9], [57, 23], [38, 23]],
  [[7, 23], [26, 23], [32, 56]], [[38, 23], [57, 23], [32, 56]],
]
const PRESS = many(44, 51, r => ({ a: r() * TAU, d: 50 + r() * 40, at: r() * 420, len: 5 + r() * 12, w: 0.25 + r() * 0.5 }))
const SPECTRUM = ['#ff4b5c', '#ff9340', '#ffe14d', '#5fe08a', '#45c8ff', '#5a7bff', '#b06bff']
const diamond = {
  ms: 3100, hit: 1480, name: 1900,
  draw(g, t) {
    const { ctx } = g
    const mid = [CX, 27]
    // Pressure: everything is pulled in and the old emblem is crushed to a point
    const c = inn(seg(t, 160, 720))
    if (t < 760) {
      const j = pulse(t, 200, 500, 700, 740) * 0.9
      badge(ctx, g.from, { x: Math.sin(t / 11) * j, y: Math.cos(t / 13) * j - 3 * c, sx: lerp(1, 0.05, c), alpha: 1 - seg(t, 710, 760), tint: '#eaf6ff', tintAlpha: c })
    }
    layer(ctx, { add: true }, () => {
      for (const s of PRESS) {
        const p = seg(t, s.at, s.at + 340)
        if (p <= 0 || p >= 1) continue
        const r = s.d * (1 - inn(p)), r2 = r + s.len * p
        trace(ctx, [[mid[0] + Math.cos(s.a) * r, mid[1] + Math.sin(s.a) * r], [mid[0] + Math.cos(s.a) * r2, mid[1] + Math.sin(s.a) * r2]])
        ctx.lineWidth = s.w; ctx.strokeStyle = `rgba(170,218,255,${0.75 * p})`; ctx.stroke()
      }
      const dot = pulse(t, 600, 740, 880, 1080)
      glow(ctx, mid[0], mid[1], 26 * dot, '#9fd4ff', 0.9 * dot)
      glint(ctx, mid[0], mid[1], 24 * dot, dot, (t - 740) / 900)
    })
    halo(g, t, 1480, 54, 0.34)
    // Facet by facet
    if (t < 1500) {
      FACETS.forEach((f, i) => {
        const p = seg(t, 860 + i * 68, 1100 + i * 68)
        if (p <= 0) return
        const mx = (f[0][0] + f[1][0] + f[2][0]) / 3 - mid[0], my = (f[0][1] + f[1][1] + f[2][1]) / 3 - mid[1]
        const o = 0.9 * (1 - out(p))
        badge(ctx, g.to, { x: mx * o, y: my * o, alpha: Math.min(1, p * 2), tint: '#ffffff', tintAlpha: 0.9 * (1 - p), clip: poly(f) })
      })
    } else badge(ctx, g.to, { tint: '#ffffff', tintAlpha: 0.55 * (1 - seg(t, 1500, 1760)) })

    // Prism: white light in on the left, the spectrum out on the right
    const IN = [15.5, 30], OUT = [47, 31]
    const beam = out(seg(t, 1560, 1800)), fan = out(seg(t, 1740, 2160)), fade = 1 - seg(t, 2500, 3000)
    layer(ctx, { add: true, alpha: fade }, () => {
      if (beam > 0) {
        const far = [-64, 50]
        const tip = [lerp(far[0], IN[0], beam), lerp(far[1], IN[1], beam)]
        const gr = ctx.createLinearGradient(far[0], far[1], IN[0], IN[1])
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.95)')
        for (const [w, a] of [[3.2, 0.25], [1, 1]]) {
          ctx.globalAlpha = fade * a
          trace(ctx, [far, tip]); ctx.lineWidth = w; ctx.strokeStyle = gr; ctx.stroke()
        }
        ctx.globalAlpha = fade
      }
      if (fan > 0) {
        trace(ctx, [IN, OUT]); ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.stroke()
        const reach = 74 * fan
        SPECTRUM.forEach((col, i) => {
          const a0 = -0.1 + i * 0.085, a1 = a0 + 0.1
          const gr = ctx.createRadialGradient(...OUT, 0, ...OUT, 74)
          gr.addColorStop(0, rgba(col, 0.85)); gr.addColorStop(0.5, rgba(col, 0.42)); gr.addColorStop(1, rgba(col, 0))
          ctx.fillStyle = gr
          trace(ctx, [OUT, [OUT[0] + Math.cos(a0) * reach, OUT[1] + Math.sin(a0) * reach], [OUT[0] + Math.cos(a1) * reach, OUT[1] + Math.sin(a1) * reach]], true)
          ctx.fill()
        })
      }
      glow(ctx, IN[0], IN[1], 7, '#ffffff', 0.8 * beam)
    })
    layer(ctx, { add: true }, () => {
      for (const [x, y, r, at] of [[24, 13, 11, 2050], [49, 22, 8, 2280], [33, 41, 7, 2480]]) {
        const p = Math.sin(seg(t, at, at + 460) * Math.PI)
        glint(ctx, x, y, r * p, p, 0.2)
      }
    })
    firstPips(g, t, 1950)
  },
}

// ── Champion ────────────────────────────────────────────────────────────────
const FEATHERS = many(15, 61, (r, i) => ({ x: (i % 2 ? 1 : -1) * (12 + r() * 48), y: -34 + r() * 40, at: 1350 + r() * 750, life: 1300 + r() * 700, f: r() * 6, s: 0.7 + r() * 0.8, fall: 34 + r() * 26 }))
const BEATS = [1420, 1880]
const champion = {
  ms: 3500, hit: 1180, name: 2300,
  draw(g, t) {
    const { ctx } = g
    const light = shade(g.color, 0.5)
    // Each downbeat lifts the gem; it then comes to rest
    const rise = out(seg(t, 300, 900)) * -7
    const lift = BEATS.reduce((s, b) => s - 6 * Math.sin(seg(t, b, b + 560) * Math.PI), 0)
    const y = (rise + lift) * (1 - inOut(seg(t, 2050, 2650)))
    halo(g, t, 1180, 58, 0.34)

    // Wing angle: folded down, thrown open, two beats, still
    const open = seg(t, 760, 1200)
    let ang = lerp(1.25, 0, over(open, 2.4))
    for (const b of BEATS) ang += 0.55 * Math.sin(seg(t, b, b + 460) * Math.PI) - 0.16 * Math.sin(seg(t, b - 130, b + 40) * Math.PI)
    const spread = lerp(0.25, 1, out(open))

    // Great feathered wings of light behind it, following the real ones
    layer(ctx, { add: true, alpha: pulse(t, 820, 1250, 2050, 2800) }, () => {
      const fan = out(seg(t, 820, 1380))
      for (const m of [1, -1]) {
        ctx.save()
        ctx.translate(CX - m * 6, CY - 4 + y)
        ctx.scale(-m, 1)
        for (let i = 0; i < 9; i++) {
          // Top feather longest; they open like a fan and trail behind the beat
          const lag = ang * (0.42 + i * 0.035)
          const a = lerp(1.2, -0.72 + i * 0.2, fan) + lag
          const len = lerp(20, 66 - i * 4.6, fan)
          ctx.save()
          ctx.rotate(a)
          const gr = ctx.createLinearGradient(4, 0, len, 0)
          gr.addColorStop(0, rgba(g.color, 0.05)); gr.addColorStop(0.55, rgba(g.color, 0.34)); gr.addColorStop(1, rgba(light, 0.5))
          ctx.fillStyle = gr
          ctx.beginPath(); ctx.moveTo(4, 0)
          ctx.quadraticCurveTo(len * 0.6, -6.5, len, -1.5); ctx.quadraticCurveTo(len * 0.7, 5, 4, 0); ctx.fill()
          ctx.restore()
        }
        ctx.restore()
      }
    })
    if (open > 0) {
      for (const [d, m] of [[WING_L, 1], [WING_R, -1]]) {
        ctx.save()
        const px = CX - m * 11, py = 28
        ctx.translate(px, py + y); ctx.rotate(-ang * m); ctx.scale(spread, 1); ctx.translate(-px, -py)
        badge(ctx, g.to, { clip: P(d), alpha: seg(t, 760, 860) })
        ctx.restore()
      }
    }
    // Diamond turns into the champion's gem while it rises
    const turnIn = seg(t, 420, 640)
    badge(ctx, g.from, { y, alpha: 1 - seg(t, 560, 640), tint: '#f3e2ff', tintAlpha: turnIn })
    if (t > 560) badge(ctx, g.to, { y, clip: P(CHAMP_GEM), alpha: seg(t, 560, 640), tint: '#f3e2ff', tintAlpha: 1 - seg(t, 660, 980) })
    // Once everything rests, the whole emblem (its outline sits outside the clip)
    if (t > 2650) badge(ctx, g.to, { alpha: seg(t, 2650, 2800) })

    // Air pushed down by each beat
    for (const b of BEATS) {
      const p = seg(t, b + 60, b + 760)
      if (p <= 0 || p >= 1) continue
      for (const m of [1, -1]) {
        for (let i = 0; i < 3; i++) {
          const r = 20 + i * 9 + 30 * out(p)
          ctx.strokeStyle = rgba(light, 0.34 * (1 - p)); ctx.lineWidth = 0.6
          ctx.beginPath(); ctx.arc(CX + m * 16, 38, r, m > 0 ? 0.55 : Math.PI - 1.15, m > 0 ? 1.15 : Math.PI - 0.55); ctx.stroke()
        }
      }
    }
    for (const f of FEATHERS) {
      const p = seg(t, f.at, Math.min(3420, f.at + f.life))   // all down before the end
      if (p <= 0 || p >= 1) continue
      ctx.save()
      ctx.translate(CX + f.x + Math.sin(p * 7 + f.f) * 6, CY + f.y + f.fall * p)
      ctx.rotate(Math.cos(p * 7 + f.f) * 0.7 + 1.1)
      ctx.scale(f.s, f.s)
      ctx.globalAlpha = Math.min(1, p * 6, (1 - p) * 3) * 0.85
      ctx.fillStyle = light
      ctx.beginPath(); ctx.moveTo(-5, 0); ctx.quadraticCurveTo(-1, -2.4, 5, 0); ctx.quadraticCurveTo(-1, 1.7, -5, 0); ctx.fill()
      ctx.strokeStyle = shade(g.color, -0.2); ctx.lineWidth = 0.3; trace(ctx, [[-6.4, 0], [4, 0]]); ctx.stroke()
      ctx.restore()
    }
    firstPips(g, t, 2350)
  },
}

// ── Titan ───────────────────────────────────────────────────────────────────
const DROP = 640
const BLOWS = [DROP, 1220, 1740]
const GROUND = 56
const CRACKS = many(11, 71, (r, i) => {
  const a = -0.12 + (i / 10) * (Math.PI + 0.24)
  let x = CX + Math.cos(a) * 9, y = GROUND, h = a
  const line = [[x, y]]
  for (let k = 0; k < 7; k++) {
    h = a + (r() - 0.5) * 1.5
    const step = 6 + r() * 7
    x += Math.cos(h) * step * 1.25; y += Math.abs(Math.sin(h)) * step * 0.55
    line.push([x, y])
  }
  return { line, w: 0.7 + r() * 0.8, at: r() * 90 }
})
const SPARKS = many(84, 72, (r, i) => ({ blow: i % 3, a: -Math.PI * (0.04 + r() * 0.92), v: 60 + r() * 120, life: 260 + r() * 480, w: 0.35 + r() * 0.6 }))
const WEDGES = many(8, 73, (r, i) => ({ a: (i / 8) * TAU, v: 30 + r() * 34, spin: r() * 5 - 2.5 }))
const titan = {
  ms: 3400, hit: DROP, name: 2150,
  draw(g, t) {
    const { ctx } = g
    const jolt = BLOWS.reduce((s, b, i) => s + ring(t, b, 340, 4) * [4, 2.2, 2.8][i], 0)
    ctx.save()
    ctx.translate(jolt * 0.45, jolt)

    // Cracks open under it and glow until they cool
    const heatGround = 1 - seg(t, 1900, 3200)
    for (const c of CRACKS) {
      const p = out(seg(t, DROP + c.at, DROP + 420 + c.at))
      if (p <= 0) continue
      const n = p * (c.line.length - 1), k = Math.floor(n)
      const pts = c.line.slice(0, k + 1)
      if (k < c.line.length - 1) pts.push([lerp(c.line[k][0], c.line[k + 1][0], n - k), lerp(c.line[k][1], c.line[k + 1][1], n - k)])
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      const surge = BLOWS.reduce((s, b) => s + 0.6 * (1 - seg(t, b, b + 420)) * (t >= b ? 1 : 0), 0)
      trace(ctx, pts)
      ctx.lineWidth = c.w * 2.2; ctx.strokeStyle = `rgba(6,4,8,${0.75 * (1 - seg(t, 2700, 3300))})`; ctx.stroke()
      layer(ctx, { add: true, alpha: heatGround }, () => {
        ctx.lineWidth = c.w * 4; ctx.strokeStyle = rgba('#ff3b30', 0.16 + 0.16 * surge); ctx.stroke()
        ctx.lineWidth = c.w * 0.8; ctx.strokeStyle = rgba('#ffb070', 0.65 + 0.35 * surge); ctx.stroke()
      })
    }
    // The champion stands in a growing shadow, then breaks
    if (t < DROP) badge(ctx, g.from, { tint: '#050308', tintAlpha: 0.6 * seg(t, 200, DROP) })
    else {
      const s = (t - DROP) / 1000
      const p = seg(t, DROP, DROP + 620)
      if (p < 1) {
        for (const w of WEDGES) {
          const m = w.a + TAU / 16
          ctx.save()
          ctx.translate(Math.cos(m) * w.v * 1.6 * s * 1.5, Math.sin(m) * w.v * s + 70 * s * s)
          badge(ctx, g.from, {
            rot: w.spin * s, alpha: (1 - p) ** 1.2, tint: '#ffd0b0', tintAlpha: 0.6 * (1 - p),
            clip: poly([[CX, CY], [CX + Math.cos(w.a) * 60, CY + Math.sin(w.a) * 60], [CX + Math.cos(w.a + TAU / 8) * 60, CY + Math.sin(w.a + TAU / 8) * 60]]),
          })
          ctx.restore()
        }
      }
    }
    halo(g, t, 1740, 56, 0.34)
    // The slab: white-hot when it lands, each blow drives heat out of it
    const heat = t < BLOWS[1] ? 1 : t < BLOWS[2] ? lerp(1, 0.62, out(seg(t, BLOWS[1], 1420))) : lerp(0.62, 0, out(seg(t, BLOWS[2], 2600)))
    if (t > DROP - 260) {
      const f = inn(seg(t, DROP - 260, DROP))
      const y = lerp(g.top - 60, 0, f)
      const sq = BLOWS.reduce((s, b) => s + ring(t, b, 260, 1.5) * 0.1, 0)
      layer(ctx, { add: true }, () => {
        glow(ctx, CX, CY + y, 50, '#ff5a2a', 0.55 * heat)
        if (f < 1) {
          const tr = ctx.createLinearGradient(0, CY + y - 80, 0, CY + y)
          tr.addColorStop(0, 'rgba(255,90,40,0)'); tr.addColorStop(1, 'rgba(255,150,80,0.6)')
          ctx.fillStyle = tr; trace(ctx, [[CX, CY + y - 80], [CX + 20, CY + y], [CX - 20, CY + y]], true); ctx.fill()
        }
      })
      ctx.save()
      ctx.translate(0, sq * 26)
      badge(ctx, g.to, { y, sx: 1 + sq * 0.7, sy: 1 - sq, tint: '#ff5a24', tintAlpha: heat * 0.85 })
      badge(ctx, g.to, { y, sx: 1 + sq * 0.7, sy: 1 - sq, alpha: clamp((heat - 0.55) * 1.7), tint: '#ffe2ae', tintAlpha: 1 })
      ctx.restore()
    }
    layer(ctx, { add: true }, () => {
      BLOWS.forEach((b, i) => {
        const p = seg(t, b, b + 380)
        if (p > 0 && p < 1) {
          const y = i ? 8 : GROUND
          glow(ctx, CX, y, 46, '#ffb27a', 0.75 * (1 - p) ** 2)
          ctx.strokeStyle = `rgba(255,190,130,${0.7 * (1 - p)})`; ctx.lineWidth = 1.6 * (1 - p)
          ctx.beginPath(); ctx.ellipse(CX, y, 10 + 60 * out(p), (10 + 60 * out(p)) * 0.2, 0, 0, TAU); ctx.stroke()
        }
      })
      for (const k of SPARKS) {
        const b = BLOWS[k.blow]
        const p = seg(t, b, b + k.life)
        if (p <= 0 || p >= 1) continue
        const y0 = k.blow ? 10 : GROUND
        const at = s => [CX + Math.cos(k.a) * k.v * s, y0 + Math.sin(k.a) * k.v * 0.75 * s + 130 * s * s]
        const s = (t - b) / 1000
        trace(ctx, [at(Math.max(0, s - 0.035)), at(s)])
        ctx.lineWidth = k.w; ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(255,${Math.round(lerp(236, 110, p))},${Math.round(lerp(190, 50, p))},${1 - p ** 3})`; ctx.stroke()
      }
      // The heart catches
      const h = seg(t, 2050, 2700)
      glow(ctx, CX, 34, 22, '#ff5a5a', 0.8 * Math.sin(h * Math.PI))
    })
    ctx.restore()
    firstPips(g, t, 2200)
  },
}

// ── Olympian ────────────────────────────────────────────────────────────────
const STRIKE = 1980
const NIGHT = many(46, 81, r => ({ x: r() * 156 - 46, y: r() * 200 - 70, s: 0.25 + r() * 0.5, f: r() * 6 }))
const BOLT = (() => {
  const make = (seed, x0, y0, x1, y1, n, j) => many(n + 1, seed, (r, i) => {
    const p = i / n, e = i === 0 || i === n ? 0 : 1
    return [lerp(x0, x1, p) + (r() - 0.5) * j * e, lerp(y0, y1, p) + (r() - 0.5) * j * 0.3 * e]
  })
  const main = make(82, 50, -110, 32, 28, 11, 20)
  return [main, make(83, ...main[5], 4, 2, 5, 9), make(84, ...main[7], 62, 14, 4, 8)]
})()
const MOTES = many(34, 85, r => ({ a: r() * TAU, d: 16 + r() * 48, at: STRIKE + 100 + r() * 1200, life: 900 + r() * 800, up: 14 + r() * 24, s: 0.6 + r() * 1.1 }))
const LEAVES = 9
const olympian = {
  ms: 4400, hit: STRIKE, name: 2900,
  draw(g, t) {
    const { ctx } = g
    // Night falls and the old emblem goes out
    fill(g, '#04050c', 0.62 * seg(t, 0, 650) * (1 - seg(t, STRIKE + 100, 3300)))
    const up = seg(t, 100, 780)
    badge(ctx, g.from, { y: -9 * inOut(up), alpha: 1 - seg(t, 420, 780), tint: '#06060c', tintAlpha: seg(t, 60, 480) })
    const sky = pulse(t, 250, 800, 2300, 3300)
    for (const s of NIGHT) {
      ctx.fillStyle = `rgba(226,232,255,${sky * (0.35 + 0.35 * Math.sin(t / 260 + s.f))})`
      ctx.beginPath(); ctx.arc(s.x, s.y, s.s, 0, TAU); ctx.fill()
    }
    // A constellation in the shape of the star
    const gone = 1 - seg(t, STRIKE, STRIKE + 160)
    layer(ctx, { add: true, alpha: gone }, () => {
      const d = seg(t, 1120, 1820) * 16
      if (d > 0) {
        const k = Math.floor(d)
        const line = STAR.slice(0, k + 1)
        if (k < 16) { const [A, B] = [STAR[k], STAR[(k + 1) % 16]]; line.push([lerp(A[0], B[0], d - k), lerp(A[1], B[1], d - k)]) } else line.push(STAR[0])
        trace(ctx, line); ctx.lineWidth = 0.45; ctx.strokeStyle = 'rgba(255,240,190,0.7)'; ctx.stroke()
      }
      for (let i = 0; i < 8; i++) {
        const [x, y] = STAR[i * 2]
        const p = seg(t, 620 + i * 75, 860 + i * 75)
        glow(ctx, x, y, 5, '#ffe9a6', 0.8 * p)
        glint(ctx, x, y, 5.5 * over(p, 2.5), p)
      }
    })

    // Rays turn slowly behind it, then thin out
    const lit = out(seg(t, STRIKE + 40, STRIKE + 700))
    layer(ctx, { add: true, alpha: lit * lerp(1, 0.35, seg(t, 3000, 4300)) }, () => {
      const reach = 88 * lit
      const gr = ctx.createRadialGradient(CX, CY, 0, CX, CY, Math.max(1, reach))
      gr.addColorStop(0, 'rgba(255,226,130,0.5)'); gr.addColorStop(0.5, 'rgba(255,214,110,0.15)'); gr.addColorStop(1, 'rgba(255,214,110,0)')
      ctx.fillStyle = gr
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU + (t - STRIKE) / 9000, w = i % 2 ? 0.05 : 0.1
        trace(ctx, [[CX, CY], [CX + Math.cos(a - w) * reach, CY + Math.sin(a - w) * reach], [CX + Math.cos(a + w) * reach, CY + Math.sin(a + w) * reach]], true)
        ctx.fill()
      }
      glow(ctx, CX, CY, 62, g.color, 0.42)
    })
    // Laurel grows up both sides and stays
    for (const m of [1, -1]) {
      const stem = seg(t, 2450, 3250)
      if (stem <= 0) break
      const a0 = Math.PI / 2 - m * 0.3, a1 = a0 - m * 2.15 * inOut(stem)
      ctx.strokeStyle = shade(g.color, -0.25); ctx.lineWidth = 0.7
      ctx.beginPath(); ctx.arc(CX, CY, 38, a0, a1, m > 0); ctx.stroke()
      for (let i = 0; i < LEAVES; i++) {
        const p = seg(t, 2520 + i * 80, 2840 + i * 80)
        if (p <= 0) continue
        const a = a0 - m * (0.1 + i * 0.245)
        for (const side of [1, -1]) {
          ctx.save()
          ctx.translate(CX + Math.cos(a) * 38, CY + Math.sin(a) * 38)
          ctx.rotate(a - m * (Math.PI / 2 - side * 0.55))
          ctx.scale(over(p), over(p))
          ctx.fillStyle = shade(g.color, side > 0 ? 0.25 : -0.12)
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(3.6, -3, 8.6, 0); ctx.quadraticCurveTo(3.6, 3, 0, 0); ctx.fill()
          ctx.restore()
        }
      }
    }
    if (t >= STRIKE) {
      const p = seg(t, STRIKE, STRIKE + 620)
      badge(ctx, g.to, { sx: lerp(1.28, 1, out(p)), tint: '#fffbe8', tintAlpha: 1 - seg(t, STRIKE + 60, STRIKE + 620) })
    }
    // The bolt, and the one flash
    const b = pulse(t, STRIKE - 70, STRIKE - 10, STRIKE + 70, STRIKE + 330)
    layer(ctx, { add: true, alpha: b }, () => {
      const p = seg(t, STRIKE - 70, STRIKE)
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      BOLT.forEach((line, i) => {
        const part = line.slice(0, Math.max(2, Math.ceil(line.length * (i ? seg(t, STRIKE - 30, STRIKE + 20) : p))))
        for (const [w, c] of [[7, 'rgba(120,150,255,0.18)'], [3, 'rgba(190,205,255,0.45)'], [1.1, '#ffffff']]) {
          trace(ctx, part); ctx.lineWidth = i ? w * 0.5 : w; ctx.strokeStyle = c; ctx.stroke()
        }
      })
    })
    fill(g, '#fff3cf', 0.42 * pulse(t, STRIKE - 20, STRIKE + 30, STRIKE + 50, STRIKE + 420))
    layer(ctx, { add: true }, () => {
      for (const m of MOTES) {
        const p = seg(t, m.at, m.at + m.life)
        if (p > 0 && p < 1) glow(ctx, CX + Math.cos(m.a) * m.d, CY + Math.sin(m.a) * m.d - m.up * p, m.s * 2.2, '#ffe28a', Math.sin(p * Math.PI) * 0.9)
      }
    })
    firstPips(g, t, 2950)
  },
}

/** In the order of TIERS. */
export const RANK_UPS = [wood, bronze, silver, gold, platinum, diamond, champion, titan, olympian]

// ── Division step (III → II → I) ────────────────────────────────────────────
/**
 * The small one, under a second. It shows what really changes on the emblem:
 * III → II engraves the trim line, II → I sets the jewel on top. Both add a pip.
 */
const lengths = new Map()
function outlineLength(d) {
  if (!lengths.has(d)) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    el.setAttribute('d', d)
    lengths.set(d, el.getTotalLength())
  }
  return lengths.get(d)
}
export const DIVISION_UP = {
  ms: 950, hit: 330, name: 380,
  draw(g, t) {
    const { ctx } = g
    const S = SHAPES[g.tier]
    const jewel = g.toDivision === 'I'
    const press = 1 - 0.05 * Math.sin(seg(t, 0, 240) * Math.PI) + 0.035 * Math.sin(seg(t, 330, 640) * Math.PI)
    const swap = jewel ? seg(t, 320, 460) : seg(t, 300, 620)
    layer(ctx, { add: true }, () => glow(ctx, CX, CY, 44, g.color, 0.34 * pulse(t, 220, 420, 520, 950)))

    ctx.save()
    ctx.translate(CX, CY); ctx.scale(press, press); ctx.translate(-CX, -CY)
    badge(ctx, g.from)
    badge(ctx, g.to, { alpha: swap })
    if (jewel) {
      const [x, y] = S.top
      const p = inn(seg(t, 90, 330))
      if (p > 0 && p < 1) {
        const top = lerp(-22, y, p)
        trace(ctx, [[x, top - 4.2], [x + 3.4, top], [x, top + 4.2], [x - 3.4, top]], true)
        ctx.fillStyle = rgba(shade(g.color, 0.55), Math.min(1, p * 5)); ctx.fill()
      }
      const s = seg(t, 330, 800)
      layer(ctx, { add: true }, () => { glint(ctx, x, y, 17 * Math.sin(s * Math.PI), 1, 0.4 * s); glow(ctx, x, y, 12, '#ffffff', 0.7 * Math.sin(s * Math.PI)) })
    } else {
      // A light engraves the trim line, all the way round
      const d = g.tier === 6 ? CHAMP_GEM : S.d
      const len = outlineLength(d)
      const p = inOut(seg(t, 90, 620))
      ctx.save()
      ctx.translate(...S.c); ctx.scale(S.trim, S.trim); ctx.translate(-S.c[0], -S.c[1])
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = 1 - seg(t, 600, 860)
      ctx.setLineDash([len * p, len])
      ctx.lineJoin = 'round'
      ctx.lineWidth = 3; ctx.strokeStyle = rgba(shade(g.color, 0.5), 0.35); ctx.stroke(P(d))
      ctx.lineWidth = 0.9; ctx.strokeStyle = '#ffffff'; ctx.stroke(P(d))
      ctx.restore()
    }
    sweep(ctx, P(S.d), seg(t, 420, 900), 0.45, 9)
    ctx.restore()

    // The pips make room, the new one lands on the right (III → I: two)
    const n = PIPS[g.toDivision]
    const had = PIPS[g.fromDivision]
    const slide = inOut(seg(t, 200, 440))
    for (let i = 0; i < had; i++) pip(ctx, lerp(pipX(i, had), pipX(i, n), slide), g.rim)
    const x = pipX(n - 1, n)
    const p = seg(t, 380, 640)
    if (p > 0) for (let i = had; i < n; i++) pip(ctx, pipX(i, n), g.rim, over(p, 2.6))
    const r = seg(t, 420, 780)
    if (r > 0 && r < 1) { ctx.strokeStyle = rgba(g.rim, 1 - r); ctx.lineWidth = 0.7 * (1 - r) + 0.1; ctx.beginPath(); ctx.arc(x, 60, 2 + 8 * out(r), 0, TAU); ctx.stroke() }
  },
}
