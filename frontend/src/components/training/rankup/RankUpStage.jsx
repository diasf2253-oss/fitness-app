/**
 * Plays one rank-up on a canvas that fills its parent.
 *
 *   <RankUpStage from={{ tier: 'Gold', division: 'I', color }} to={{ tier: 'Platinum', division: 'III', color }} />
 *
 * Same tier on both sides = the short division step; another tier = that
 * tier's own scene (scenes.js). `from` may be null (nothing ranked yet).
 * Under reduced motion it goes straight to the finished emblem.
 *
 * Through its ref: play(), pause(), seek(ms), duration.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { useT } from '../../../i18n/I18nProvider'
import { reducedMotion } from '../../../lib/motion'
import RankEmblem, { TIERS, shade } from '../RankEmblem'
import { CX, CY, out, seg } from './kit'
import { DIVISION_UP, RANK_UPS } from './scenes'

const PX = 512   // emblem pictures are drawn once at this size, then only scaled

/** Turn a rendered emblem into pictures the canvas can cut up and tint. */
async function picture(svg) {
  const copy = svg.cloneNode(true)
  copy.setAttribute('width', PX)
  copy.setAttribute('height', PX)
  copy.querySelector('[data-pips]')?.remove()   // drawn by the scene
  const xml = new XMLSerializer().serializeToString(copy)
    // CSS variables don't exist inside a picture (only the padlock uses one)
    .replace(/color-mix\([^"]*?transparent\)/g, 'rgba(241,241,240,0.5)')
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`
  await img.decode()
  const canvas = paint => {
    const c = document.createElement('canvas')
    c.width = c.height = PX
    paint(c.getContext('2d'))
    return c
  }
  const body = canvas(x => x.drawImage(img, 0, 0, PX, PX))
  const tints = new Map()
  return {
    body,
    tinted(color) {
      if (!tints.has(color)) {
        tints.set(color, canvas(x => {
          x.drawImage(body, 0, 0)
          x.globalCompositeOperation = 'source-in'
          x.fillStyle = color
          x.fillRect(0, 0, PX, PX)
        }))
      }
      return tints.get(color)
    },
  }
}

export const sceneFor = (from, to) => (from?.tier === to.tier ? DIVISION_UP : RANK_UPS[TIERS.indexOf(to.tier)])

const RankUpStage = forwardRef(function RankUpStage(
  { from, to, size = 168, autoPlay = true, speed = 1, onTime, onHit, onDone }, ref,
) {
  const { term } = useT()
  const canvas = useRef(null)
  const name = useRef(null)
  const hidden = useRef(null)
  const live = useRef({})
  live.current = { speed, onTime, onHit, onDone }
  const api = useRef(null)
  const scene = sceneFor(from, to)

  useEffect(() => {
    const el = canvas.current
    const ctx = el.getContext('2d')
    let alive = true, raf = 0, now = 0, last = 0, playing = false, g = null

    const paint = () => {
      if (!g) return
      const dpr = Math.min(window.devicePixelRatio || 1, 3)
      const w = el.clientWidth, h = el.clientHeight
      if (!w || !h) return
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr); el.height = Math.round(h * dpr)
      }
      const k = size / 64                       // screen pixels per emblem unit
      const midY = h * 0.45
      Object.assign(g, { left: CX - w / 2 / k, top: CY - midY / k, width: w / k, height: h / k })
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      ctx.setTransform(k * dpr, 0, 0, k * dpr, (w / 2 - CX * k) * dpr, (midY - CY * k) * dpr)
      ctx.save()
      scene.draw(g, now)
      ctx.restore()
      const p = out(seg(now, scene.name, scene.name + 420))
      name.current.style.top = `${midY + 40 * k}px`
      name.current.style.opacity = p
      name.current.style.transform = `translate(-50%, ${(1 - p) * 10}px)`
    }
    const tick = stamp => {
      if (!playing) return
      const before = now
      // A long gap (tab in the background) must not skip the animation
      now = Math.min(scene.ms, now + Math.min(50, stamp - last) * live.current.speed)
      last = stamp
      if (before < scene.hit && now >= scene.hit) live.current.onHit?.()
      paint()
      live.current.onTime?.(now)
      if (now >= scene.ms) { playing = false; live.current.onDone?.() } else raf = requestAnimationFrame(tick)
    }
    api.current = {
      duration: scene.ms,
      play() {
        cancelAnimationFrame(raf)
        if (now >= scene.ms) now = 0
        playing = true
        last = performance.now()
        raf = requestAnimationFrame(tick)
      },
      pause() { playing = false; cancelAnimationFrame(raf) },
      seek(ms) { now = Math.max(0, Math.min(scene.ms, ms)); paint(); live.current.onTime?.(now) },
    }

    const [a, b] = hidden.current.querySelectorAll('svg')
    Promise.all([picture(a), picture(b)]).then(([fromPic, toPic]) => {
      if (!alive) return
      g = {
        ctx, from: fromPic, to: toPic, color: to.color, tier: TIERS.indexOf(to.tier), fromDivision: from?.division, toDivision: to.division,
        rim: shade(to.color, to.tier === 'Titan' ? 0.35 : 0.55),   // the pips' colour in RankEmblem
      }
      if (reducedMotion()) { api.current.seek(scene.ms); live.current.onDone?.() } else {
        paint()
        if (autoPlay) api.current.play()
      }
    }).catch(() => { if (alive) live.current.onDone?.() })   // never trap anyone behind a broken picture

    const watch = new ResizeObserver(paint)
    watch.observe(el)
    return () => { alive = false; playing = false; cancelAnimationFrame(raf); watch.disconnect() }
  }, [from?.tier, from?.division, to.tier, to.division, size])

  useImperativeHandle(ref, () => ({
    play: () => api.current?.play(),
    pause: () => api.current?.pause(),
    seek: ms => api.current?.seek(ms),
    get duration() { return api.current?.duration ?? scene.ms },
  }), [scene])

  const label = `${term('ranks.tiers', to.tier)} ${to.division}`
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <canvas ref={canvas} role="img" aria-label={label} style={{ display: 'block', width: '100%', height: '100%' }} />
      <div ref={name} aria-hidden="true" style={{
        position: 'absolute', left: '50%', opacity: 0, whiteSpace: 'nowrap', fontWeight: 650,
        letterSpacing: '-0.02em', fontSize: Math.max(17, size * 0.165), color: shade(to.color, 0.25),
      }}>{label}</div>
      <div ref={hidden} hidden>
        <RankEmblem tier={from?.tier} division={from?.division} color={from?.color} size={96} detail="full" />
        <RankEmblem tier={to.tier} division={to.division} color={to.color} size={96} detail="full" />
      </div>
    </div>
  )
})
export default RankUpStage
