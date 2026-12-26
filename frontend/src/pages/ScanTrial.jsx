/**
 * Camera trial — STAGING ONLY, and temporary. Tries barcode and label scanning
 * on real packets with a real phone before the food diary is built on it.
 * English only on purpose: it goes away once we know what works. The scanning
 * itself (lib/scan, CameraView) is meant to stay.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import CameraView, { toCanvas } from '../components/scan/CameraView'
import { useStaging } from '../components/StagingBadge'
import { Loading } from '../components/ui/States'
import { prepareBarcodes, readBarcode } from '../lib/scan/barcode'
import { closeLabelReader, readLabelText } from '../lib/scan/labelReader'
import { parseLabel } from '../lib/scan/labelText'
import { lookupBarcode } from '../lib/scan/openFoodFacts'

const STORE = 'scan_trial'
const FIELDS = [
  ['kcal', 'Calories', 'kcal'], ['protein_g', 'Protein', 'g'], ['carbs_g', 'Carbs', 'g'], ['sugar_g', 'Sugar', 'g'],
  ['fat_g', 'Fat', 'g'], ['sat_fat_g', 'Saturated fat', 'g'], ['fiber_g', 'Fibre', 'g'], ['sodium_mg', 'Sodium', 'mg'],
]
const WARNINGS = {
  sum: 'Calories don’t match protein, carbs and fat', sugar: 'More sugar than carbs',
  sat_fat: 'More saturated fat than fat', over100: 'More than 100 g of nutrients in 100 g',
}
const warningText = w => WARNINGS[w] ?? `Not found: ${FIELDS.find(([k]) => k === w.split(':')[1])?.[1]}`
const VERDICTS = [['good', 'All correct'], ['some', 'Some wrong'], ['bad', 'Useless']]

function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE)) || [] } catch { return [] }
}

function Numbers({ v }) {
  return (
    <div>
      {FIELDS.map(([key, label, unit]) => (
        <div key={key} className="row" style={{ justifyContent: 'space-between', padding: '0.35rem 0', borderBottom: '1px solid var(--color-border)' }}>
          <span>{label}</span>
          <span className="tnum">{v[key] === null ? <span className="muted">not listed</span> : `${v[key]} ${unit}`}</span>
        </div>
      ))}
    </div>
  )
}

// Defined once, so it only runs when the camera opens, not on every render
const scrollHere = el => el?.scrollIntoView({ block: 'start' })

/** A photo from the phone's own camera button, when the live camera won't open. */
async function photoCanvas(file, maxWidth) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return toCanvas(img, { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }, maxWidth)
  } finally { URL.revokeObjectURL(url) }
}

export default function ScanTrial() {
  const staging = useStaging()
  const [checked, setChecked] = useState(false)
  // Staging is sometimes only known after asking the server: give it a moment
  useEffect(() => { const t = setTimeout(() => setChecked(true), 5000); return () => clearTimeout(t) }, [])
  if (!staging) return checked ? <Navigate to="/" replace /> : <div className="page"><Loading /></div>
  return <Trial />
}

function Trial() {
  const [mode, setMode] = useState('barcode')
  const [live, setLive] = useState(false)
  const [camera, setCamera] = useState(null)       // { ms, width, height } | { error }
  const [status, setStatus] = useState(null)
  const [result, setResult] = useState(null)
  const [results, setResults] = useState(readStore)
  const [copied, setCopied] = useState(null)
  const view = useRef(null)
  const alive = useRef(true)

  useEffect(() => { alive.current = true; return () => { alive.current = false; closeLabelReader() } }, [])
  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify(results)) } catch { /* full or blocked: the list just won't survive a reload */ } }, [results])

  const lookup = useCallback(async (code, readMs) => {
    setLive(false)
    setStatus('Looking it up…')
    const started = Date.now()
    try {
      const product = await lookupBarcode(code)
      if (alive.current) setResult({ kind: 'barcode', code, read_ms: readMs, lookup_ms: Date.now() - started, found: Boolean(product), values: product })
    } catch (err) {
      if (alive.current) setResult({ kind: 'barcode', code, read_ms: readMs, found: false, error: err.message, values: null })
    } finally { if (alive.current) setStatus(null) }
  }, [])

  // Barcodes: look at the picture a few times a second until the same code is read twice
  useEffect(() => {
    if (!live || mode !== 'barcode' || !camera?.width) return
    let on = true
    let last = null
    const started = Date.now()
    async function look() {
      const canvas = view.current?.grab(1000)
      try {
        const code = canvas && await readBarcode(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height))
        if (!on) return
        if (code && code === last) { on = false; lookup(code, Date.now() - started); return }
        if (code) last = code
      } catch (err) { if (on) { on = false; setStatus(`Barcode reader failed: ${err.message}`) } return }
      if (on) setTimeout(look, 150)
    }
    look()
    return () => { on = false }
  }, [live, mode, camera, lookup])

  async function readLabel(canvas) {
    if (!canvas) { setStatus('The camera isn’t ready yet, try again'); return }
    setLive(false)
    setStatus('Reading… (the first time takes longer)')
    const started = Date.now()
    try {
      const text = await readLabelText(canvas, m => {
        if (alive.current) setStatus(m.status === 'recognizing text' ? `Reading… ${Math.round(m.progress * 100)}%` : 'Loading the reader…')
      })
      if (alive.current) { setResult({ kind: 'label', read_ms: Date.now() - started, values: parseLabel(text), text }); setStatus(null) }
    } catch (err) { if (alive.current) setStatus(`Couldn’t read it: ${err?.message ?? err}`) }
  }

  async function onPhoto(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      setResult(null)
      if (mode === 'label') { await readLabel(await photoCanvas(file, 1800)); return }
      setLive(false)
      setStatus('Reading…')
      const started = Date.now()
      const canvas = await photoCanvas(file, 1600)
      const code = await readBarcode(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height))
      if (code) await lookup(code, Date.now() - started)
      else setStatus('No barcode found in that photo')
    } catch (err) { setStatus(`Couldn’t use that photo: ${err.message}`) }
  }

  function start() {
    setResult(null); setStatus(null); setCamera(null); setLive(true)
    if (mode === 'barcode') prepareBarcodes().catch(() => {})
  }
  function change(next) { setMode(next); setLive(false); setResult(null); setStatus(null) }
  function judge(verdict) {
    setResults(list => [...list, { ...result, verdict, camera }])
    setResult(null)
  }
  async function copy() {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
    const report = JSON.stringify({ home_screen_app: standalone, browser: navigator.userAgent, results })
    try { await navigator.clipboard.writeText(report); setCopied('ok') } catch { setCopied(report) }
  }

  const count = kind => results.filter(r => r.kind === kind)
  const good = kind => count(kind).filter(r => r.verdict === 'good').length

  return (
    <div className="page">
      <h1>Camera trial</h1>
      <p className="muted" style={{ marginBottom: '1rem' }}>
        Scan about 10 barcodes and 10 nutrition labels, and say how each one went. Photos stay on your phone.
      </p>
      <div className="segmented" role="group" aria-label="What to scan" style={{ marginBottom: '1rem' }}>
        {[['barcode', 'Barcode'], ['label', 'Nutrition label']].map(([k, label]) => (
          <button key={k} type="button" className={mode === k ? undefined : 'secondary'} aria-pressed={mode === k} onClick={() => change(k)}>{label}</button>
        ))}
      </div>

      {live && (
        <div className="card" ref={scrollHere}>
          <CameraView key={mode} ref={view} shape={mode === 'barcode' ? 1.6 : 0.85}
            onReady={setCamera} onError={err => { setCamera({ error: err.name }); setLive(false); setStatus(err.name === 'NotAllowedError' ? 'The camera isn’t allowed. Allow it, or take a photo instead.' : `The camera didn’t open (${err.name}). Take a photo instead.`) }} />
          {mode === 'label' && <button type="button" style={{ width: '100%', marginTop: '0.8rem' }} onClick={() => readLabel(view.current?.grab(1800))}>Read label</button>}
          <p className="muted" style={{ textAlign: 'center', margin: '0.8rem 0' }}>
            {mode === 'barcode' ? 'Hold the barcode inside the frame' : 'Fill the frame with the nutrition table, flat and well lit'}
          </p>
          <button type="button" className="secondary" style={{ width: '100%', marginTop: '0.6rem' }} onClick={() => setLive(false)}>Stop</button>
        </div>
      )}

      {status && <div className="card" role="status">{status}</div>}

      {result && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>{result.kind === 'label' ? 'What it read' : result.values?.name ?? `Barcode ${result.code}`}</h3>
          {result.kind === 'barcode' && (
            <p className="muted">
              {result.error ? `Lookup failed: ${result.error}` : result.found ? `${result.values.brand ?? 'No brand'} · per 100 g` : 'Read correctly, but this product isn’t in the database.'}
            </p>
          )}
          {result.kind === 'label' && (
            <p className="muted">{result.values.per === '100g' ? 'Per 100 g' : `Per serving${result.values.serving_g ? ` (${result.values.serving_g} g)` : ''}`}</p>
          )}
          {result.values && <Numbers v={result.values} />}
          {result.values?.warnings?.map(w => <p key={w} style={{ color: 'var(--color-warning)', margin: '0.5rem 0 0' }}>{warningText(w)}</p>)}
          {result.kind === 'label' && (
            <details style={{ marginTop: '0.8rem' }}>
              <summary className="muted">Text it saw</summary>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}>{result.text}</pre>
            </details>
          )}
          {result.found && (
            <p className="muted" style={{ fontSize: '0.8rem' }}>
              Data from <a href={`https://world.openfoodfacts.org/product/${result.code}`} target="_blank" rel="noreferrer">Open Food Facts</a>,
              under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">Open Database License</a>
            </p>
          )}
          <p style={{ margin: '1rem 0 0.5rem' }}>Compared with the packet, is it right?</p>
          <div className="segmented">
            {VERDICTS.map(([v, label]) => <button key={v} type="button" className="secondary" onClick={() => judge(v)}>{label}</button>)}
          </div>
        </div>
      )}

      {!live && !result && (
        <div className="col">
          <button type="button" onClick={start}>Open camera</button>
          <label className="scan-photo">
            Take a photo instead
            <input type="file" accept="image/*" capture="environment" onChange={onPhoto} />
          </label>
        </div>
      )}

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3 style={{ marginTop: 0 }}>Results</h3>
        <p>Barcodes: {good('barcode')} of {count('barcode').length} all correct<br />
          Labels: {good('label')} of {count('label').length} all correct</p>
        <div className="row">
          <button type="button" onClick={copy} disabled={!results.length}>{copied === 'ok' ? 'Copied' : 'Copy results'}</button>
          <button type="button" className="secondary" disabled={!results.length}
            onClick={() => { setResults(r => r.slice(0, -1)); setCopied(null) }}>Remove last</button>
        </div>
        {copied && copied !== 'ok' && <textarea readOnly rows={5} value={copied} onFocus={e => e.target.select()} style={{ width: '100%', marginTop: '0.8rem' }} />}
      </div>
    </div>
  )
}
