// Dev-only: renders the Ranks page with canned demo data (see ranks.html).
import React from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import Ranks from '../src/pages/Ranks'
import demo from './ranks-demo.json'

const empty = new URLSearchParams(location.search).has('empty')
const payload = empty
  ? { ...demo, bodyweight: null, note: 'Log your bodyweight to see ranks.',
      body_parts: demo.body_parts.map(b => ({ ...b, ranked: false, tier: null, division: null, lp: null, exercises: [], n_exercises: 0 })) }
  : demo

// Answer /api/ranks from the fixture; everything else 404s (the page only needs ranks).
const realFetch = window.fetch.bind(window)
window.fetch = async (url, opts) => {
  if (String(url).includes('/api/ranks')) {
    return new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } })
  }
  if (String(url).startsWith('/api/')) return new Response('{}', { status: 404 })
  return realFetch(url, opts)
}

createRoot(document.getElementById('root')).render(
  <div className="main" style={{ maxWidth: 760, margin: '0 auto', padding: '1rem' }}><Ranks /></div>,
)
