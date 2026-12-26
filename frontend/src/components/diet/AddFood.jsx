/**
 * The "add food" sheet: search (own foods, our list, the language's food
 * database), what was logged lately, a barcode, or just the numbers. Picking a
 * food asks how much; onAdd(entry) saves it.
 */
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n/I18nProvider'
import { apiFetch } from '../../lib/api'
import { loadDatabase, ownFoods, searchFoods } from '../../lib/foodSearch'
import { parseDecimal } from '../../lib/num'
import { lookupBarcode } from '../../lib/scan/openFoodFacts'
import Modal from '../ui/Modal'
import { CustomFoodSheet } from './FoodsPricesSheet'
import FoodAmount, { MealPicker } from './FoodAmount'

// Its own chunk: the barcode reader is only downloaded when someone scans
const BarcodeScanner = lazy(() => import('../scan/BarcodeScanner'))

const LOOKUP_MS = 15000

function FoodRow({ food, onPick }) {
  const { fmtNumber } = useT()
  return (
    <button type="button" className="secondary food-row" onClick={() => onPick(food)}>
      <span>{food.name}</span>
      <span className="tnum muted">{fmtNumber(Math.round(food.kcal ?? food.nutrients.kcal))} kcal</span>
    </button>
  )
}

function QuickNumbers({ meal: startMeal, onSave }) {
  const { t } = useT()
  const [f, setF] = useState({ name: '', kcal: '', protein_g: '', carbs_g: '', fat_g: '' })
  const [meal, setMeal] = useState(startMeal)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const typed = ['kcal', 'protein_g', 'carbs_g', 'fat_g'].filter(k => f[k].trim() !== '')
  const values = Object.fromEntries(typed.map(k => [k, parseDecimal(f[k])]))
  const ok = values.kcal > 0 && values.kcal <= 20000 && typed.every(k => values[k] >= 0 && values[k] <= 20000)
  const field = (k, label) => (
    <div className="form-group">
      <label htmlFor={`quick-${k}`}>{label}</label>
      <input id={`quick-${k}`} type="text" inputMode={k === 'name' ? 'text' : 'decimal'} maxLength={k === 'name' ? 100 : 7}
        value={f[k]} onChange={ev => setF({ ...f, [k]: ev.target.value })} />
    </div>
  )
  async function submit(ev) {
    ev.preventDefault()
    if (!ok || busy) return
    setBusy(true); setError(null)
    // The numbers are the whole amount, so "100 g" of it is all of it. Left empty = unknown.
    try { await onSave({ name: f.name.trim() || t('diary.quickName'), meal, grams: 100, source: 'quick', source_id: null, nutrients: values }) }
    catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <form onSubmit={submit}>
      {field('name', t('diary.whatOptional'))}
      <div className="form-row">{field('kcal', t('log.caloriesKcal'))}{field('protein_g', t('log.proteinG'))}</div>
      <div className="form-row">{field('carbs_g', t('log.carbsG'))}{field('fat_g', t('log.fatG'))}</div>
      <MealPicker meal={meal} onChange={setMeal} />
      {error && <p className="error-text" role="alert">{error}</p>}
      <button type="submit" disabled={!ok || busy} style={{ width: '100%' }}>{t('diary.add')}</button>
    </form>
  )
}

export default function AddFood({ meal, customFoods, onAdd, onNewFood, onClose }) {
  const { t, lang } = useT()
  const [view, setView] = useState('search')       // search | scan | quick | newFood
  const [picked, setPicked] = useState(null)
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState([])
  const [big, setBig] = useState(null)             // null = loading, [] = couldn't load
  const [offline, setOffline] = useState(false)
  const [scan, setScan] = useState(null)           // { status } while and after a lookup

  useEffect(() => { apiFetch('/api/diet/recent').then(setRecent).catch(() => {}) }, [])
  useEffect(() => {
    let live = true
    loadDatabase(lang).then(f => { if (live) setBig(f) }).catch(() => { if (live) { setBig([]); setOffline(true) } })
    return () => { live = false }
  }, [lang])

  const own = useMemo(() => ownFoods(customFoods, lang, unit => t(`diet.plan.unit.${unit}`, { count: 1 })), [customFoods, lang, t])
  const all = useMemo(() => [...own, ...(big || [])], [own, big])
  const results = useMemo(() => searchFoods(all, query), [all, query])
  const searching = query.trim() !== ''

  // A recent food keeps last time's amount; the rest comes from the list it is
  // in, so a food of your own that you corrected is logged with the new values
  const current = e => ({ ...e, ...all.find(f => f.source === e.source && f.source_id === e.source_id), grams: e.grams })

  // The barcode being looked up. Doing anything else drops it, so a late answer
  // can't replace what the user has moved on to
  const lookup = useRef(null)
  const drop = () => { lookup.current?.abort(); lookup.current = null }
  useEffect(() => drop, [])
  const show = v => { drop(); setScan(null); setView(v) }
  const pick = food => { drop(); setScan(null); setPicked(food) }

  async function onCode(code) {
    show('search'); setScan({ status: t('diary.scan.looking') })
    const mine = lookup.current = new AbortController()
    const timer = setTimeout(() => mine.abort(), LOOKUP_MS)
    try {
      const p = await lookupBarcode(code, mine.signal)
      if (lookup.current !== mine) return
      if (!p) { setScan({ status: t('diary.scan.unknown', { code }), offer: true }); return }
      if (p.kcal === null) { setScan({ status: t('diary.scan.noNumbers', { food: p.name || code }), offer: true }); return }
      const { name, brand, serving, ...values } = p
      const g = /([\d.,]+)\s*(?:g|ml)\b/i.exec(serving || '')
      const grams = g ? parseDecimal(g[1]) : null
      setScan(null)
      setPicked({
        source: 'off', source_id: code, name: (name || brand || code).slice(0, 200), brand: name ? brand : null,
        portions: grams > 0 && grams <= 5000 ? [[t('diary.serving'), grams]] : [],
        nutrients: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)),
      })
    } catch { if (lookup.current === mine) setScan({ status: t('diary.scan.offline') }) } finally { clearTimeout(timer) }
  }

  if (view === 'newFood') {
    return (
      <CustomFoodSheet onClose={() => setView('search')} onSave={async food => {
        if (!(await onNewFood(food))) return
        setView('search'); setScan(null)
        setPicked(ownFoods([food], lang, unit => t(`diet.plan.unit.${unit}`, { count: 1 }))[0])
      }} />
    )
  }

  const titles = { search: t('diary.addFood'), scan: t('diary.scanTitle'), quick: t('diary.quick') }
  return (
    <Modal title={picked ? t('diary.howMuch') : titles[view]} onClose={onClose}>
      {(picked || view !== 'search') && (
        <button type="button" className="secondary sheet-back" onClick={() => { setPicked(null); show('search') }}>‹ {t('common.back')}</button>
      )}
      {picked ? (
        <>
          <FoodAmount food={picked} grams={picked.grams ?? picked.portions?.[0]?.[1] ?? 100} meal={meal} saveLabel={t('diary.add')}
            onSave={({ grams, meal: m }) => onAdd({ name: picked.name, grams, meal: m, source: picked.source, source_id: picked.source_id, nutrients: picked.nutrients })} />
          {picked.source === 'off' && (
            <p className="muted" style={{ fontSize: '0.8rem', textAlign: 'center' }}>
              <a href={`https://world.openfoodfacts.org/product/${picked.source_id}`} target="_blank" rel="noopener noreferrer">Open Food Facts</a>
              {' · '}<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">ODbL</a>
            </p>
          )}
        </>
      ) : view === 'scan' ? (
        <Suspense fallback={<p className="muted">{t('common.loading')}</p>}><BarcodeScanner onCode={onCode} /></Suspense>
      ) : view === 'quick' ? (
        <QuickNumbers meal={meal} onSave={onAdd} />
      ) : (
        <>
          <input type="search" value={query} onChange={ev => { drop(); setQuery(ev.target.value); setScan(null) }} placeholder={t('diary.search')} aria-label={t('diary.search')} enterKeyHint="search" />
          <div className="add-ways">
            <button type="button" className="secondary" onClick={() => show('scan')}>{t('diary.scanTitle')}</button>
            <button type="button" className="secondary" onClick={() => show('quick')}>{t('diary.quick')}</button>
            <button type="button" className="secondary" onClick={() => show('newFood')}>{t('diary.ownFood')}</button>
          </div>
          {scan && <p role="status">{scan.status}{scan.offer && <> {t('diary.scan.addYourself')}</>}</p>}
          {searching ? (
            <>
              {results.length > 0 && <p className="muted per-100">{t('diary.per100')}</p>}
              {results.map(f => <FoodRow key={`${f.source}-${f.source_id}`} food={f} onPick={pick} />)}
              {big === null && <p className="muted">{t('diary.loadingFoods')}</p>}
              {offline && <p className="muted">{t('diary.offlineFoods')}</p>}
              {big !== null && results.length === 0 && <p className="muted">{t('diary.noResults')}</p>}
            </>
          ) : recent.length > 0 && (
            <>
              <h4 className="sheet-heading">{t('diary.recent')} · {t('diary.per100')}</h4>
              {recent.map(e => { const food = current(e); return <FoodRow key={e.id} food={food} onPick={pick} /> })}
            </>
          )}
        </>
      )}
    </Modal>
  )
}
