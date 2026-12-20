import React, { memo, useEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { BASE, LANDSCAPE, PORTRAIT, isQuietRoute, sceneVars, strengthForPath } from './forestScene'
import { useTimeOfDay } from './useTimeOfDay'

/**
 * The "forest edge" backdrop: a fixed, decorative layer behind every screen.
 * Content scrolls over it; it never scrolls and never listens to scroll.
 *
 * How it stays cheap:
 *  - The trees/hills are precomputed SVG paths (forestScene.js, at import).
 *  - The drawn layers are memoised and never re-render; only CSS custom
 *    properties on the wrapper change (phase, busy screen), and CSS
 *    cross-fades them (index.css registers them with @property).
 *  - Glow and mist are radial-gradient divs, not SVG blur filters, and only
 *    their transform/opacity animate. Animation pauses while the tab is hidden.
 *
 * Sizing: each scene uses `preserveAspectRatio="xMidYMax slice"`. The scale
 * factor --s (screen px per scene unit) is the same "slice" maths in CSS, so
 * the divs and the partial-height SVG strips line up exactly with each other.
 */
export default function ForestBackdrop() {
  const phase = useTimeOfDay()
  const { pathname } = useLocation()
  const quiet = isQuietRoute(pathname)
  const strength = strengthForPath(pathname)
  const style = useMemo(() => sceneVars(phase, strength), [phase, strength])
  const ref = useRef(null)

  // Pause every animation while the app is in the background.
  useEffect(() => {
    const sync = () => {
      if (!ref.current) return
      if (document.hidden) ref.current.dataset.paused = ''
      else delete ref.current.dataset.paused
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  return (
    <div
      ref={ref}
      className={'forest-backdrop' + (quiet ? ' is-quiet' : '')}
      data-phase={phase}
      aria-hidden="true"
      style={style}
    >
      <Scene scene={PORTRAIT} className="forest-scene forest-portrait" />
      <Scene scene={LANDSCAPE} className="forest-scene forest-landscape" />
    </div>
  )
}

/** Box (in screen px, via --s) for something centred at cx,cy in scene units. */
function box({ cx, cy, rx, ry }, W, H) {
  return {
    left: `calc(50% + var(--s) * ${cx - W / 2 - rx})`,
    bottom: `calc(var(--s) * ${H - cy - ry})`,
    width: `calc(var(--s) * ${rx * 2})`,
    height: `calc(var(--s) * ${ry * 2})`,
  }
}

/** One SVG strip from scene-y `top` down to the bottom edge. */
function Strip({ scene, top, children }) {
  const h = scene.H - top
  return (
    <svg
      className="forest-strip"
      style={{ height: `calc(var(--s) * ${h})` }}
      viewBox={`0 ${top} ${scene.W} ${h}`}
      preserveAspectRatio="xMidYMax slice"
      focusable="false"
    >
      {children}
    </svg>
  )
}

const Scene = memo(function Scene({ scene, className }) {
  const { W, H, paths, glow, mist1, mist2, sun, moon, tops, key } = scene
  // Mist boxes are a little larger than the ellipse so the gradient's soft
  // fall-off reads like the mockup's blur.
  const soft = m => ({ ...m, rx: m.rx * 1.25, ry: m.ry * 2.2 })
  return (
    <div className={className} style={{ '--s': `max(100cqw / ${W}, 100cqh / ${H})` }}>
      {/* 1–2, 4: sky, stars, moon */}
      <Strip scene={scene} top={0}>
        <defs>
          <linearGradient id={`${key}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="fb-sky-top" />
            <stop offset="1" stopColor={BASE} />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill={`url(#${key}-sky)`} />
        <g className="fb-stars">
          {scene.stars.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#e8edf5" opacity={s.o} />
          ))}
        </g>
        <g className="fb-moon">
          <circle cx={moon.cx} cy={moon.cy} r="34" fill="#dfe6f2" opacity="0.06" />
          <circle cx={moon.cx} cy={moon.cy} r="13" fill="#dfe6f2" opacity="0.45" />
        </g>
      </Strip>

      {/* 3: glow (breathes) */}
      <div className="fb-glow" style={box({ ...glow, rx: glow.r, ry: glow.r }, W, H)}>
        <div className="fb-glow-inner fb-anim" />
      </div>

      {/* 5–6: sun (dawn/dusk), far hill */}
      <Strip scene={scene} top={tops.hill}>
        <defs>
          <radialGradient id={`${key}-sun`}>
            <stop offset="0" className="fb-glow-stop" stopOpacity="1" />
            <stop offset="0.45" className="fb-glow-stop" stopOpacity="0.75" />
            <stop offset="1" className="fb-glow-stop" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle className="fb-sun" cx={sun.cx} cy={sun.cy} r={sun.r * 1.5} fill={`url(#${key}-sun)`} />
        <path className="fb-far-hill" d={paths.far} />
      </Strip>

      {/* 7: mist band 1 */}
      <div className="fb-mist fb-mist1 fb-anim" style={box(soft(mist1), W, H)} />

      {/* 8–9: far + mid treelines */}
      <Strip scene={scene} top={tops.trees}>
        <path className="fb-far-trees" d={paths.farTrees} />
        <path className="fb-mid-trees" d={paths.mid} />
      </Strip>

      {/* 10: mist band 2 (drifts the other way) */}
      <div className="fb-mist fb-mist2 fb-anim" style={box(soft(mist2), W, H)} />

      {/* 11: near treeline framing the edges */}
      <Strip scene={scene} top={tops.near}>
        <path className="fb-near-trees" d={paths.near} />
      </Strip>
    </div>
  )
})
