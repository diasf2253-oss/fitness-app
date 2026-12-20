// Dev-only: renders the rank-emblem preview grid (see emblems.html).
import React from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import RankEmblem, { TIERS } from '../src/components/training/RankEmblem'

// Mirrors backend/app/services/training/ranks.py TIER_COLORS.
const COLORS = {
  Wood: '#7c6a52', Bronze: '#b06b2c', Silver: '#b8c0c8', Gold: '#e3b341',
  Platinum: '#45c2b1', Diamond: '#54a8e8', Champion: '#a85cd6',
  Titan: '#e2556a', Olympian: '#f4d35e',
}
const DIVS = ['III', 'II', 'I']

const cell = { display: 'grid', justifyItems: 'center', gap: 6 }
const small = { display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center' }

function Preview() {
  return (
    <div style={{ padding: '24px 16px 48px', maxWidth: 760, margin: '0 auto' }}>
      <h1 style={{ fontSize: 20, margin: '0 0 4px' }}>Rank emblems</h1>
      <p style={{ color: 'var(--color-muted)', margin: '0 0 20px', fontSize: 13 }}>
        Each row: division III · II · I at 96 px (full materials), then the same three at 22 px (lite badge).
      </p>
      {TIERS.map(t => (
        <section key={t} style={{ display: 'grid', gridTemplateColumns: '84px repeat(3, 1fr)', alignItems: 'center',
          gap: 8, padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
          <div>
            <div style={{ fontWeight: 600 }}>{t}</div>
            <div style={{ ...small, justifyContent: 'flex-start', marginTop: 8 }}>
              {DIVS.map(d => <RankEmblem key={d} tier={t} division={d} color={COLORS[t]} size={22} />)}
            </div>
          </div>
          {DIVS.map(d => (
            <div key={d} style={cell}>
              <RankEmblem tier={t} division={d} color={COLORS[t]} size={96} />
              <span style={{ fontSize: 12, color: 'var(--color-muted)' }}>{t} {d}</span>
            </div>
          ))}
        </section>
      ))}
      <section style={{ display: 'flex', gap: 24, alignItems: 'center', padding: '14px 0', borderTop: '1px solid var(--color-border)' }}>
        <div style={{ width: 84, fontWeight: 600 }}>Locked</div>
        <RankEmblem size={96} />
        <RankEmblem size={22} />
      </section>
      <section style={{ padding: '14px 0', borderTop: '1px solid var(--color-border)' }}>
        <div style={{ fontWeight: 600, marginBottom: 10 }}>In a list (22 px, as on the workout screen)</div>
        {TIERS.map((t, i) => (
          <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
            <RankEmblem tier={t} division={DIVS[i % 3]} color={COLORS[t]} size={22} />
            <span>{['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves'][i]}</span>
            <span style={{ color: COLORS[t], marginLeft: 'auto' }}>{t} {DIVS[i % 3]}</span>
          </div>
        ))}
      </section>
    </div>
  )
}

createRoot(document.getElementById('root')).render(<Preview />)
