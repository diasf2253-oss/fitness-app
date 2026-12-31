// Dev-only: judge the rank-up animations (see rank-ups.html).
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import RankEmblem, { TIERS } from '../src/components/training/RankEmblem'
import RankUpStage, { sceneFor } from '../src/components/training/rankup/RankUpStage'
import { TIER_COLORS } from '../src/local/api/ranks'
import { installUnlockListeners, playRankUp, preload } from '../src/lib/audio'

preload()
installUnlockListeners()

const rank = (i, division) => ({ tier: TIERS[i], division, color: TIER_COLORS[TIERS[i]] })
const tierUp = i => ({ key: `tier-${i}`, from: i ? rank(i - 1, 'I') : null, to: rank(i, 'III') })
const divisionUp = (i, to) => ({ key: `div-${i}-${to}`, from: rank(i, to === 'I' ? 'II' : 'III'), to: rank(i, to) })
const title = r => (r ? `${r.tier} ${r.division}` : 'Unranked')

function Preview() {
  const [show, setShow] = useState(() => tierUp(0))
  const [run, setRun] = useState(0)
  const [all, setAll] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [sound, setSound] = useState(true)
  const [time, setTime] = useState(0)
  const [divTier, setDivTier] = useState(5)
  const stage = useRef(null)
  const next = useRef(null)
  const small = show.from?.tier === show.to.tier
  const ms = sceneFor(show.from, show.to).ms

  const start = (what, keepGoing = false) => {
    clearTimeout(next.current)
    setAll(keepGoing); setShow(what); setTime(0); setRun(n => n + 1)
  }
  const replay = () => start(show)
  const done = () => {
    if (!all) return
    const i = TIERS.indexOf(show.to.tier)
    next.current = setTimeout(() => (i < 8 ? start(tierUp(i + 1), true) : setAll(false)), 900)
  }
  const scrub = v => { clearTimeout(next.current); setAll(false); stage.current.pause(); stage.current.seek(Number(v)) }
  useEffect(() => () => clearTimeout(next.current), [])

  return (
    <div className="ru">
      <div className="ru-stage" onClick={replay} title="Click to replay">
        <RankUpStage key={run} ref={stage} from={show.from} to={show.to} size={small ? 120 : 168} speed={speed}
          onTime={setTime} onHit={() => { if (sound) playRankUp() }} onDone={done} />
      </div>
      <div>
        <h1>{title(show.from)} → {title(show.to)}</h1>
        <p>{(ms / 1000).toFixed(1)} s. Click the picture to replay.</p>
        <input type="range" min="0" max={ms} value={Math.round(time)} onChange={e => scrub(e.target.value)} aria-label="Position" />
        <div className="ru-row">
          <button onClick={replay}>Replay</button>
          <button aria-pressed={all} onClick={() => start(tierUp(0), true)}>Play all nine</button>
          {[1, 0.5, 0.25].map(s => <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>)}
          <button aria-pressed={sound} onClick={() => setSound(!sound)}>Sound {sound ? 'on' : 'off'}</button>
        </div>

        <h2>New rank</h2>
        <div className="ru-list">
          {TIERS.map((t, i) => (
            <button key={t} aria-pressed={show.key === `tier-${i}`} onClick={() => start(tierUp(i))}>
              <RankEmblem tier={t} division="III" color={TIER_COLORS[t]} size={48} />{t}
            </button>
          ))}
        </div>

        <h2>Division step</h2>
        <div className="ru-row">
          <select value={divTier} aria-label="Tier" onChange={e => { const i = Number(e.target.value); setDivTier(i); start(divisionUp(i, small ? show.to.division : 'II')) }}>
            {TIERS.map((t, i) => <option key={t} value={i}>{t}</option>)}
          </select>
          {['II', 'I'].map(d => (
            <button key={d} aria-pressed={show.key === `div-${divTier}-${d}`} onClick={() => start(divisionUp(divTier, d))}>
              {d === 'II' ? 'III → II' : 'II → I'}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Still frames, evenly spread: ?sheet=1, or &only=5 for one tier in more detail, &only=div */
function Still({ what, at, w = 150, h = 190 }) {
  const ref = useRef(null)
  useEffect(() => {
    const id = setInterval(() => ref.current?.seek(at), 200)
    return () => clearInterval(id)
  }, [at])
  return (
    <div style={{ position: 'relative', width: w, height: h, background: '#171a22', flexShrink: 0 }}>
      <RankUpStage ref={ref} from={what.from} to={what.to} size={w * 0.42} autoPlay={false} />
      <span style={{ position: 'absolute', left: 4, top: 2, fontSize: 10, color: '#889' }}>{Math.round(at)}</span>
    </div>
  )
}
function Sheet({ only }) {
  const rows = only === 'div' ? [divisionUp(5, 'II'), divisionUp(5, 'I'), divisionUp(2, 'II'), divisionUp(8, 'I')]
    : only != null ? [tierUp(Number(only))] : TIERS.map((_, i) => tierUp(i))
  const n = only != null && only !== 'div' ? 18 : 9
  return rows.map(r => (
    <div key={r.key} style={{ display: 'flex', flexWrap: 'wrap', gap: 2, marginBottom: 2 }}>
      {Array.from({ length: n }, (_, i) => <Still key={i} what={r} at={(sceneFor(r.from, r.to).ms * (i + 1)) / n} w={only != null ? 210 : 150} h={only != null ? 260 : 190} />)}
    </div>
  ))
}

const q = new URLSearchParams(location.search)
createRoot(document.getElementById('root')).render(q.has('sheet') ? <Sheet only={q.get('only')} /> : <Preview />)
