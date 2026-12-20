import React from 'react'
import ReactDOM from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '../src/index.css'
import ForestBackdrop from '../src/components/backdrop/ForestBackdrop'

// Placeholder screens built from the app's real classes, so the backdrop can
// be judged against real cards, the sticky workout header and the nav pill.
// view=home | workout | scene (backdrop + nav only, to judge the scene itself)
const view = new URLSearchParams(location.search).get('view') || 'home'

function Card({ label, value, unit, note }) {
  return (
    <div className="card">
      <div className="muted" style={{ fontSize: '0.8rem' }}>{label}</div>
      <div className="tnum" style={{ fontSize: '2rem', fontWeight: 600 }}>
        {value} <span className="muted" style={{ fontSize: '1rem' }}>{unit}</span>
      </div>
      {note && <div className="muted" style={{ fontSize: '0.8rem' }}>{note}</div>}
    </div>
  )
}

function Home() {
  return (
    <div className="page">
      <h1 style={{ margin: '0 0 1rem' }}>Good evening</h1>
      <Card label="Weight · 7-day trend" value="82.4" unit="kg" note="−0.3 kg this week" />
      <Card label="Calories today" value="1,840" unit="/ 2,300 kcal" />
      <Card label="Protein" value="142" unit="/ 165 g" />
      <Card label="Steps" value="8,912" unit="steps" />
      <Card label="Sleep" value="7h 12m" unit="" />
      <Card label="Streak" value="12" unit="days" />
    </div>
  )
}

function Workout() {
  return (
    <div className="page">
      <div className="workout-header">
        <div>
          <h1>Upper A</h1>
          <span className="muted tnum" style={{ fontSize: '0.78rem' }}>32:14 elapsed</span>
        </div>
        <span className="spacer" style={{ flex: 1 }} />
        <button>Finish</button>
      </div>
      {['Bench press', 'Barbell row', 'Overhead press', 'Pull-up', 'Lateral raise', 'Curl'].map(n => (
        <div className="card" key={n}>
          <strong>{n}</strong>
          {[1, 2, 3].map(s => (
            <div key={s} className="tnum muted" style={{ padding: '0.35rem 0' }}>Set {s} · 80 kg × 8</div>
          ))}
        </div>
      ))}
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <MemoryRouter initialEntries={[view === 'workout' ? '/workout' : '/']}>
    <ForestBackdrop />
    <div className="main-content">{view === 'workout' ? <Workout /> : view === 'scene' ? null : <Home />}</div>
    <nav className="nav">
      {['Home', 'Workout', 'Log', 'History', 'More'].map(l => <a key={l} className={l === 'Home' ? 'active' : undefined}>{l}</a>)}
    </nav>
  </MemoryRouter>,
)
