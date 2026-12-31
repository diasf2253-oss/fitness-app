/**
 * Settings page — iOS-style grouped lists.
 *
 * Every group is a small title ABOVE a rounded card; the card holds the rows
 * (label left, control right, hairline dividers). Groups, top to bottom:
 *   Account      name, email, password, log out
 *   Areas        Health · Training · Diet, each on or off (at least one stays on)
 *   Language     English · Português (Brasil) · Deutsch (saved on the account)
 *   Profile      sex, age, height (scale the Ranks references + RDA targets)
 *   Protein      g per kg of trend weight (1.8–2.2), shown with today's grams
 *   Preferences  sound, default rest timer, streak rest days
 *   Training     weekly volume targets
 *   Trackers     the generic daily trackers
 *
 * Simple fields save themselves when you leave them (blur / change) — there is
 * no per-card Save button. Password change is the one explicit form.
 *
 * The Apple Health setup (Shortcut link, ingest token, export.zip backfill)
 * used to live here; it was removed from this page on purpose. The backend
 * ingest endpoints are untouched.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { friendlyAuthError, useAuth } from '../auth/auth'
import { supabase } from '../lib/supabase'
import { isMuted, setMuted, subscribeMuted } from '../lib/audio'
import { isHapticsOn, setHapticsOn, subscribeHaptics, tick } from '../lib/haptics'
import { restAlertStatus, subscribeRestAlerts, enableRestAlerts, disableRestAlerts } from '../lib/push'
import { confirmAction } from '../components/ui/ConfirmSheet'
import { Link } from 'react-router-dom'
import { useStaging } from '../components/StagingBadge'
import { useTour } from '../components/onboarding/Tour'
import { LANGUAGES } from '../i18n'
import FoodCredits from '../components/diet/FoodCredits'
import { ExerciseCredits } from '../components/training/ExerciseMedia'
import { AREA_KEYS, enabledAreas, toggleArea } from '../areas/areas'
import { useAreas } from '../areas/AreasContext'
import { useT } from '../i18n/I18nProvider'
import { CURRENCIES, currencyFor, foodIndex, foodName } from '../local/mealPlan'
import { DIETARY_PREFS } from '../components/onboarding/introLogic'
import { MAX_PROTEIN, MIN_PROTEIN, PROTEIN_STEP, proteinGrams } from '../local/goalTargets'
import { proteinReadout } from '../lib/goalFormat'
import { isLocalFirst } from '../local/mode'
import { SYNC_COMPLETE_EVENT, syncShared, syncState } from '../local/sync'

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

/** Title above, rounded card below, optional footnote under the card. */
function Section({ title, footer, aside, children }) {
  return (
    <section className="set-section">
      <div className="set-head">
        <h2 className="set-title">{title}</h2>
        {aside}
      </div>
      <div className="set-card">{children}</div>
      {footer && <p className="set-footer">{footer}</p>}
    </section>
  )
}

/** One row: label (+ optional hint) on the left, control on the right. */
function Row({ label, hint, children, htmlFor }) {
  return (
    <div className="set-row">
      <div className="set-row-text">
        <label htmlFor={htmlFor} className="set-row-label">{label}</label>
        {hint && <span className="set-row-hint">{hint}</span>}
      </div>
      <div className="set-row-control">{children}</div>
    </div>
  )
}

const Chevron = () => (
  <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true" className="set-chevron">
    <path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/** Small "Saved" confirmation that fades next to a section title. */
function SavedTick({ show }) {
  const { t } = useT()
  return <span className={`set-saved${show ? ' on' : ''}`} aria-live="polite">{show ? t('common.saved') : ''}</span>
}

/** Load /api/settings once and save one field at a time. */
function useSettings() {
  const [s, setS] = useState(null)
  const [error, setError] = useState(null)
  const [savedAt, setSavedAt] = useState(0)

  useEffect(() => {
    apiFetch('/api/settings').then(setS).catch(e => setError(e.message))
  }, [])

  const save = useCallback(async (patch) => {
    setError(null)
    try {
      const next = await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(patch) })
      setS(next)
      setSavedAt(Date.now())
      return true
    } catch (e) {
      setError(e.message)
      return false
    }
  }, [])

  return { s, save, error, savedAt }
}

/** True for ~1.8s after `stamp` changes — drives the "✓ Saved" tick. */
function useFlash(stamp) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!stamp) return
    setOn(true)
    const t = setTimeout(() => setOn(false), 1800)
    return () => clearTimeout(t)
  }, [stamp])
  return on
}

/* ------------------------------------------------------------------ */
/* Account                                                             */
/* ------------------------------------------------------------------ */

/* Password changes go straight to Supabase (the login service) — there's
   no app endpoint. Works for Google sign-ins too: it adds a password they
   can use alongside the Google button. */
function PasswordRows() {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)

  function reset() { setNext(''); setConfirmPw(''); setError(null) }

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (next.length < 8) return setError(t('settings.account.newTooShort'))
    if (next !== confirmPw) return setError(t('settings.account.noMatch'))
    setBusy(true)
    try {
      const { error: err } = await supabase.auth.updateUser({ password: next })
      if (err) return setError(friendlyAuthError(err))
      // Like before: changing the password signs out your other devices.
      await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
      reset(); setOpen(false); setDone(true)
      setTimeout(() => setDone(false), 3000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="set-row set-row-button" aria-expanded={open}
        onClick={() => { setOpen(o => !o); setDone(false) }}>
        <span className="set-row-label">{t('settings.account.password')}</span>
        <span className="set-row-control muted">
          {done ? t('settings.account.updated') : t('settings.account.change')}
          <Chevron />
        </span>
      </button>
      {open && (
        <form onSubmit={submit} className="set-expand">
          <Row label={t('settings.account.new')} htmlFor="pw-new">
            <input id="pw-new" className="set-input" type="password" autoComplete="new-password"
              value={next} onChange={e => setNext(e.target.value)} required minLength={8} placeholder={t('settings.account.newPlaceholder')} />
          </Row>
          <Row label={t('settings.account.confirm')} htmlFor="pw-confirm">
            <input id="pw-confirm" className="set-input" type="password" autoComplete="new-password"
              value={confirmPw} onChange={e => setConfirmPw(e.target.value)} required placeholder={t('settings.account.confirmPlaceholder')} />
          </Row>
          {error && <p className="set-error" role="alert">{error}</p>}
          <div className="set-pad">
            <button type="submit" disabled={busy || !next || !confirmPw} style={{ width: '100%' }}>
              {busy ? t('settings.account.updating') : t('settings.account.update')}
            </button>
            <p className="muted" style={{ fontSize: '0.78rem', marginTop: '0.6rem' }}>
              {t('settings.account.othersLoggedOut')}
            </p>
          </div>
        </form>
      )}
    </>
  )
}

function AccountSection() {
  const { user, refresh, logout } = useAuth()
  const { t } = useT()
  const [name, setName] = useState(user.name)
  const [error, setError] = useState(null)
  const [stamp, setStamp] = useState(0)
  const [busy, setBusy] = useState(false)
  const flash = useFlash(stamp)

  async function saveName() {
    const trimmed = name.trim()
    if (!trimmed) { setName(user.name); return }
    if (trimmed === user.name) { setName(trimmed); return }
    setError(null)
    try {
      await apiFetch('/api/auth/me', { method: 'PATCH', body: JSON.stringify({ name: trimmed }) })
      await refresh()
      setName(trimmed)
      setStamp(Date.now())
    } catch (e) {
      setError(e.message)
      setName(user.name)
    }
  }

  return (
    <Section title={t('settings.account.title')} aside={<SavedTick show={flash} />}>
      <Row label={t('common.name')} htmlFor="acc-name">
        <input id="acc-name" className="set-input" value={name} maxLength={200}
          autoComplete="name" onChange={e => setName(e.target.value)} onBlur={saveName}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      </Row>
      <Row label={t('common.email')}>
        <span className="set-value">{user.email}</span>
      </Row>
      <PasswordRows />
      {error && <p className="set-error" role="alert">{error}</p>}
      <button type="button" className="set-row set-row-button set-row-danger" disabled={busy}
        onClick={async () => { setBusy(true); await logout() }}>
        <span className="set-row-label">{busy ? t('common.loggingOut') : t('common.logOut')}</span>
      </button>
    </Section>
  )
}

/**
 * The interface language. Switching updates every screen at once, remembers
 * it on this device, and saves it on the account so other devices follow
 * (I18nProvider.setLanguage). Each option shows the language's own name.
 */
/** What this device still has to send. Everything works offline, so a sync
 *  that keeps failing would otherwise never be noticed. */
function SyncSection() {
  const { t, fmtDate } = useT()
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    const read = () => syncState().then(s => { if (live) setState(s) }).catch(() => {})
    read()
    window.addEventListener(SYNC_COMPLETE_EVENT, read)
    return () => { live = false; window.removeEventListener(SYNC_COMPLETE_EVENT, read) }
  }, [])

  async function syncAgain() {
    setBusy(true)
    await syncShared().catch(() => {})
    setState(await syncState())
    setBusy(false)
  }

  if (!state) return null
  const { unsent, last } = state
  return (
    <Section title={t('settings.sync.title')} footer={last?.rejected ? t('settings.sync.refused', { count: last.rejected }) : null}>
      <Row label={unsent ? t('settings.sync.unsent', { count: unsent }) : t('settings.sync.allSent')}
        hint={last?.at ? t('settings.sync.last', {
          when: fmtDate(last.at.replace(/Z?$/, 'Z'), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        }) : t('settings.sync.never')}>
        <button className="secondary" onClick={syncAgain} disabled={busy}>{t(busy ? 'settings.sync.busy' : 'settings.sync.now')}</button>
      </Row>
    </Section>
  )
}

function LanguageSection() {
  const { t, lang, setLanguage } = useT()
  const [stamp, setStamp] = useState(0)
  const flash = useFlash(stamp)

  async function choose(code) {
    if (await setLanguage(code)) setStamp(Date.now())
  }

  return (
    <Section title={t('settings.language.title')} aside={<SavedTick show={flash} />}
      footer={t('settings.language.footer')}>
      <Row label={t('common.language')} htmlFor="pref-language">
        <select id="pref-language" className="set-input set-select" value={lang}
          onChange={e => choose(e.target.value)}>
          {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
      </Row>
    </Section>
  )
}

/** Switch areas off to hide them. Nothing is deleted: switching one back on brings it all back. */
function AreasSection({ s, save, savedAt }) {
  const { t } = useT()
  const { setAreas } = useAreas()
  const flash = useFlash(savedAt)
  const on = enabledAreas(s)
  // One at a time: each save sends the whole list, so two at once could undo each other
  const [busy, setBusy] = useState(false)
  async function toggle(key) {
    setBusy(true)
    const next = toggleArea(on, key)
    if (await save({ enabled_areas: next })) setAreas(next)
    setBusy(false)
  }
  return (
    <Section title={t('areas.title')} aside={<SavedTick show={flash} />} footer={t('settings.areas.footer')}>
      {AREA_KEYS.map(k => {
        const only = on.length === 1 && on[0] === k
        return (
          <Row key={k} label={t(`areas.${k}`)} hint={only ? t('settings.areas.last') : t(`areas.about.${k}`)}>
            <button type="button" role="switch" className="switch" aria-checked={on.includes(k)}
              aria-label={t(`areas.${k}`)} disabled={only || busy} onClick={() => toggle(k)} />
          </Row>
        )
      })}
    </Section>
  )
}

/** Staging only, temporary: the scanner trial (pages/ScanTrial.jsx). */
function CameraTrialRow() {
  if (!useStaging()) return null
  return (
    <Link to="/scan-trial" className="set-row set-row-button">
      <span className="set-row-label">Camera trial (staging)</span>
      <Chevron />
    </Link>
  )
}

/** Replays the "how the app works" tour from the intro. */
function TourRow() {
  const { startTour } = useTour()
  const { t } = useT()
  return (
    <button type="button" className="set-row set-row-button" onClick={startTour}>
      <span className="set-row-label">{t('settings.preferences.tourAgain')}</span>
      <Chevron />
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

function ProfileSection({ s, save, savedAt }) {
  const { t } = useT()
  const [age, setAge] = useState(String(s.age ?? ''))
  const [height, setHeight] = useState(s.height_cm == null ? '' : String(s.height_cm))
  const flash = useFlash(savedAt)

  const commitAge = () => {
    const n = Number(age)
    if (!Number.isFinite(n) || n < 10 || n > 100) { setAge(String(s.age ?? '')); return }
    if (n !== s.age) save({ age: Math.round(n) })
  }
  const commitHeight = () => {
    if (height.trim() === '') return
    const n = Number(height.replace(',', '.'))
    if (!Number.isFinite(n) || n < 100 || n > 250) { setHeight(s.height_cm == null ? '' : String(s.height_cm)); return }
    if (n !== s.height_cm) save({ height_cm: n })
  }

  return (
    <Section title={t('settings.profile.title')} aside={<SavedTick show={flash} />}
      footer={t('settings.profile.footer')}>
      <Row label={t('settings.profile.sex')} htmlFor="pf-sex">
        <select id="pf-sex" className="set-input set-select" value={s.sex || 'male'}
          onChange={e => save({ sex: e.target.value })}>
          <option value="male">{t('settings.profile.male')}</option>
          <option value="female">{t('settings.profile.female')}</option>
        </select>
      </Row>
      <Row label={t('settings.profile.age')} htmlFor="pf-age">
        <input id="pf-age" className="set-input set-narrow" type="number" inputMode="numeric"
          min="10" max="100" value={age} onChange={e => setAge(e.target.value)} onBlur={commitAge} />
      </Row>
      <Row label={t('settings.profile.height')} htmlFor="pf-height">
        <input id="pf-height" className="set-input set-narrow" type="text" inputMode="decimal"
          placeholder="—" value={height} onChange={e => setHeight(e.target.value)} onBlur={commitHeight}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        <span className="set-unit">cm</span>
      </Row>
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Protein                                                             */
/* ------------------------------------------------------------------ */

/** g per kg of trend weight; the grams follow the weigh-ins. Saves when the
 *  slider is let go (not on every step of a drag). */
function ProteinSection({ s, save, savedAt }) {
  const { t } = useT()
  const [ratio, setRatio] = useState(s.protein_g_per_kg ?? 2.0)
  const flash = useFlash(savedAt)
  useEffect(() => { setRatio(s.protein_g_per_kg ?? 2.0) }, [s.protein_g_per_kg])
  const commit = () => { if (ratio !== s.protein_g_per_kg) save({ protein_g_per_kg: ratio }) }
  const grams = s.weight_trend_kg ? proteinGrams(ratio, s.weight_trend_kg, null) : null

  return (
    <Section title={t('settings.protein.title')} aside={<SavedTick show={flash} />} footer={t('settings.protein.hint')}>
      <div className="set-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.4rem' }}>
        <input id="set-protein" type="range" min={MIN_PROTEIN} max={MAX_PROTEIN} step={PROTEIN_STEP}
          value={ratio} aria-label={t('diet.proteinAria')} style={{ width: '100%', margin: 0 }}
          onChange={e => setRatio(Number(e.target.value))}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        <span className="tnum" style={{ textAlign: 'center' }}>{proteinReadout(ratio, grams)}</span>
      </div>
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Preferences                                                         */
/* ------------------------------------------------------------------ */

/** Sound on/off. State lives in the audio service (localStorage-backed). */
function SoundRow() {
  const { t } = useT()
  const [soundOn, setSoundOn] = useState(!isMuted())
  useEffect(() => subscribeMuted(m => setSoundOn(!m)), [])

  function toggle() {
    const next = !soundOn
    setSoundOn(next)
    setMuted(!next)
  }

  return (
    <Row label={t('settings.preferences.sound')} hint={t('settings.preferences.soundHint')} htmlFor="pref-sound">
      <button id="pref-sound" type="button" role="switch" aria-checked={soundOn}
        className="switch" onClick={toggle} />
    </Row>
  )
}

/** Haptics on/off (the light tick on key gym actions). localStorage-backed. */
function HapticsRow() {
  const { t } = useT()
  const [on, setOn] = useState(isHapticsOn())
  useEffect(() => subscribeHaptics(setOn), [])

  function toggle() {
    const next = !on
    setOn(next)
    setHapticsOn(next)
    if (next) tick() // feel it straight away
  }

  return (
    <Row label={t('settings.preferences.haptics')} hint={t('settings.preferences.hapticsHint')} htmlFor="pref-haptics">
      <button id="pref-haptics" type="button" role="switch" aria-checked={on}
        className="switch" onClick={toggle} />
    </Row>
  )
}

/** Rest-over notifications (push). Explains why when this device can't. */
function RestAlertsRow() {
  const { t } = useT()
  const [status, setStatus] = useState(restAlertStatus)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => subscribeRestAlerts(() => setStatus(restAlertStatus())), [])

  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      if (status === 'on') { await disableRestAlerts(); setStatus(restAlertStatus()) }
      else setStatus(await enableRestAlerts())   // straight from the tap (iOS)
    } catch (err) {
      setError(t(err.message === 'push.notConfigured' ? 'push.notConfigured' : 'push.failed'))
    } finally {
      setBusy(false)
    }
  }

  const canToggle = status === 'on' || status === 'off'
  const hint = error
    || (status === 'needs-install' && t('push.needsInstall'))
    || (status === 'denied' && t('push.denied'))
    || (status === 'unsupported' && t('push.unsupported'))
    || t('push.hint')

  return (
    <Row label={t('push.title')} hint={hint} htmlFor="pref-rest-alerts">
      {canToggle && (
        <button id="pref-rest-alerts" type="button" role="switch" aria-checked={status === 'on'}
          className="switch" onClick={toggle} disabled={busy} />
      )}
    </Row>
  )
}

function PreferencesSection({ s, save, savedAt }) {
  const { t } = useT()
  const rest = s.default_rest_seconds ?? 120
  const [mins, setMins] = useState(String(Math.floor(rest / 60)))
  const [secs, setSecs] = useState(String(rest % 60))
  const [gap, setGap] = useState(String(s.streak_rest_gap ?? 1))
  const flash = useFlash(savedAt)

  const commitRest = () => {
    const total = Math.max(5, (Number(mins) || 0) * 60 + (Number(secs) || 0))
    setMins(String(Math.floor(total / 60))); setSecs(String(total % 60))
    if (total !== rest) save({ default_rest_seconds: total })
  }
  const commitGap = () => {
    const n = Math.min(7, Math.max(0, Math.round(Number(gap) || 0)))
    setGap(String(n))
    if (n !== s.streak_rest_gap) save({ streak_rest_gap: n })
  }

  return (
    <Section title={t('settings.preferences.title')} aside={<SavedTick show={flash} />}
      footer={t('settings.preferences.footer')}>
      <SoundRow />
      <HapticsRow />
      <RestAlertsRow />
      <Row label={t('settings.preferences.restTimer')}>
        <input className="set-input set-narrow" type="number" inputMode="numeric" min="0" max="20"
          aria-label={t('settings.preferences.minutes')} value={mins} onChange={e => setMins(e.target.value)} onBlur={commitRest} />
        <span className="set-unit">{t('settings.preferences.min')}</span>
        <input className="set-input set-narrow" type="number" inputMode="numeric" min="0" max="59"
          aria-label={t('settings.preferences.seconds')} value={secs} onChange={e => setSecs(e.target.value)} onBlur={commitRest} />
        <span className="set-unit">{t('settings.preferences.sec')}</span>
      </Row>
      <Row label={t('settings.preferences.restDays')} htmlFor="pref-gap">
        <input id="pref-gap" className="set-input set-narrow" type="number" inputMode="numeric" min="0" max="7"
          value={gap} onChange={e => setGap(e.target.value)} onBlur={commitGap} />
      </Row>
      <TourRow />
      <CameraTrialRow />
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Diet — preferences, disliked foods, currency, meal tracking          */
/* ------------------------------------------------------------------ */

/** Diet planner settings: dietary preferences and disliked foods steer the
 * generated plan, currency prices the plan, and plan tracking decides whether
 * ticked meals write the day's nutrition (notes/specs/DIET_PLANNER.md). */
function DietSection({ s, save, savedAt }) {
  const { t, lang } = useT()
  const flash = useFlash(savedAt)
  const prefs = s.dietary_prefs || []
  const dislikes = s.disliked_foods || []
  const foods = foodIndex(s.custom_foods || [])
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const matches = needle
    ? Object.values(foods).filter(f => !dislikes.includes(f.key) && foodName(f.key, lang, foods).toLowerCase().includes(needle)).slice(0, 6)
    : []
  const togglePref = k => save({ dietary_prefs: prefs.includes(k) ? prefs.filter(x => x !== k) : [...prefs, k] })
  const tracking = s.plan_tracking !== false
  return (
    <Section title={t('settings.diet.title')} aside={<SavedTick show={flash} />} footer={t('settings.diet.footer')}>
      <div className="set-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.5rem' }}>
        <span className="set-row-label">{t('settings.diet.prefs')}</span>
        <div className="row" style={{ gap: '0.8rem 0.5rem', flexWrap: 'wrap' }}>
          {DIETARY_PREFS.map(k => (
            <button key={k} type="button" className="range-chip" aria-pressed={prefs.includes(k)} onClick={() => togglePref(k)}
              style={prefs.includes(k) ? { borderColor: 'var(--color-primary)', background: 'color-mix(in srgb, var(--color-text) 14%, transparent)' } : null}>
              {t(`intro.dietPrefs.${k}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.5rem' }}>
        <span className="set-row-label">{t('settings.diet.dislikes')}</span>
        <div className="row" style={{ gap: '0.35rem', flexWrap: 'wrap' }}>
          {dislikes.map(k => (
            <button key={k} type="button" className="range-chip" onClick={() => save({ disliked_foods: dislikes.filter(x => x !== k) })}
              aria-label={t('settings.diet.removeDislike', { food: foodName(k, lang, foods) })}>
              {foodName(k, lang, foods)} ×
            </button>
          ))}
        </div>
        <input className="set-input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('settings.diet.addDislike')}
          aria-label={t('settings.diet.addDislike')} />
        {matches.map(f => (
          <button key={f.key} type="button" className="secondary" style={{ textAlign: 'left' }}
            onClick={() => { setQ(''); save({ disliked_foods: [...dislikes, f.key] }) }}>
            {foodName(f.key, lang, foods)}
          </button>
        ))}
      </div>
      <Row label={t('diet.prices.currency')} htmlFor="diet-currency">
        <select id="diet-currency" className="set-input" value={currencyFor(s.currency, lang)} onChange={e => save({ currency: e.target.value })}>
          {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </Row>
      <Row label={t('settings.diet.tracking')} hint={t('settings.diet.trackingHint')} htmlFor="diet-tracking">
        <button id="diet-tracking" type="button" role="switch" aria-checked={tracking}
          className="switch" onClick={() => save({ plan_tracking: !tracking })} />
      </Row>
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Training — weekly volume targets                                    */
/* ------------------------------------------------------------------ */

/** Weekly working-set target ranges per muscle group. The sets-per-week view
 * and the workout generator both read this single table. */
function VolumeTargetsSection() {
  const { t, term } = useT()
  const [targets, setTargets] = useState(null)   // {muscle: {low, high}}
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    apiFetch('/api/stats/volume-targets').then(setTargets).catch(e => setError(e.message))
  }, [])
  useEffect(load, [load])

  function setField(m, key, value) {
    setTargets(t => ({ ...t, [m]: { ...t[m], [key]: value } }))
  }

  async function save() {
    setBusy(true); setError(null)
    try {
      const payload = {}
      for (const [m, { low, high }] of Object.entries(targets)) payload[m] = [Number(low), Number(high)]
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify({ volume_targets: payload }) })
      setSaved(true); setTimeout(() => setSaved(false), 1800)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  async function resetDefaults() {
    setBusy(true); setError(null)
    try {
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify({ volume_targets: null }) })
      load()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  if (!targets) return null
  return (
    <Section title={t('settings.volume.title')}
      footer={t('settings.volume.footer')}>
      {Object.entries(targets).map(([m, { low, high }]) => (
        <div key={m} className="set-row">
          <span className="set-row-label" style={{ textTransform: 'capitalize' }}>{term('muscles', m)}</span>
          <div className="set-row-control">
            <input className="set-input set-narrow" type="number" inputMode="numeric" min="0" value={low}
              onChange={e => setField(m, 'low', e.target.value)} aria-label={t('settings.volume.minSets', { muscle: term('muscles', m) })} />
            <span className="set-unit">–</span>
            <input className="set-input set-narrow" type="number" inputMode="numeric" min="0" value={high}
              onChange={e => setField(m, 'high', e.target.value)} aria-label={t('settings.volume.maxSets', { muscle: term('muscles', m) })} />
          </div>
        </div>
      ))}
      {error && <p className="set-error" role="alert">{error}</p>}
      <div className="set-pad row" style={{ gap: '0.5rem' }}>
        <button onClick={save} disabled={busy} style={{ flex: 1 }}>{saved ? t('common.saved') : t('settings.volume.save')}</button>
        <button className="secondary" onClick={resetDefaults} disabled={busy}>{t('common.reset')}</button>
      </div>
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Trackers                                                            */
/* ------------------------------------------------------------------ */

// Labels: settings.trackers.kinds.<kind> in the message files.
const TRACKER_KINDS = ['habit', 'number', 'scale', 'text']

/**
 * Manage the generic trackers that power the daily check-in.
 * Archive keeps history but removes the tracker from the check-in;
 * delete removes everything.
 */
function TrackersSection() {
  const { t } = useT()
  const [trackers, setTrackers] = useState([])
  const [name, setName] = useState('')
  const [kind, setKind] = useState('habit')
  const [unit, setUnit] = useState('')
  const [error, setError] = useState(null)

  const load = useCallback(() => {
    apiFetch('/api/trackers?include_archived=true')
      .then(setTrackers)
      .catch(err => setError(err.message))
  }, [])

  useEffect(load, [load])

  async function add(e) {
    e.preventDefault()
    setError(null)
    try {
      await apiFetch('/api/trackers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          kind,
          unit: kind === 'number' && unit.trim() ? unit.trim() : null,
        }),
      })
      setName('')
      setUnit('')
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function toggleArchive(tracker) {
    try {
      await apiFetch(`/api/trackers/${tracker.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_archived: !tracker.is_archived }),
      })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function remove(tracker) {
    if (!(await confirmAction({
      title: t('settings.trackers.deleteTitle', { name: tracker.name }),
      message: t('settings.trackers.deleteMessage'),
      confirmLabel: t('settings.trackers.deleteConfirm'), danger: true,
    }))) return
    try {
      await apiFetch(`/api/trackers/${tracker.id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Section title={t('settings.trackers.title')} footer={t('settings.trackers.footer')}>
      {trackers.map(tracker => (
        <div key={tracker.id} className="set-row" style={{ opacity: tracker.is_archived ? 0.5 : 1 }}>
          <span className="set-row-label">
            {tracker.name}
            {tracker.unit && <span className="muted" style={{ fontSize: '0.75rem' }}> · {tracker.unit}</span>}
          </span>
          <div className="set-row-control" style={{ gap: '0.4rem' }}>
            <span className="badge">{t(`settings.trackers.kindBadge.${tracker.kind}`)}</span>
            <button className="secondary" style={{ minWidth: 76, padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
              onClick={() => toggleArchive(tracker)}>
              {tracker.is_archived ? t('settings.trackers.restore') : t('settings.trackers.archive')}
            </button>
            <button className="danger" style={{ minWidth: 44, padding: '0.3rem 0.5rem' }}
              onClick={() => remove(tracker)} title={t('settings.trackers.deleteHint')}
              aria-label={t('settings.trackers.deleteLabel', { name: tracker.name })}>
              ✕
            </button>
          </div>
        </div>
      ))}
      {trackers.length === 0 && <p className="set-pad muted">{t('settings.trackers.empty')}</p>}
      {error && <p className="set-error" role="alert">{error}</p>}

      <form onSubmit={add} className="set-pad col">
        <div className="form-row">
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="tr-name">{t('common.name')}</label>
            <input id="tr-name" value={name} onChange={e => setName(e.target.value)} placeholder={t('settings.trackers.namePlaceholder')} />
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="tr-kind">{t('settings.trackers.type')}</label>
            <select id="tr-kind" value={kind} onChange={e => setKind(e.target.value)}>
              {TRACKER_KINDS.map(k => <option key={k} value={k}>{t(`settings.trackers.kinds.${k}`)}</option>)}
            </select>
          </div>
        </div>
        {kind === 'number' && (
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="tr-unit">{t('settings.trackers.unit')}</label>
            <input id="tr-unit" value={unit} onChange={e => setUnit(e.target.value)} placeholder={t('settings.trackers.unitPlaceholder')} />
          </div>
        )}
        <button type="submit" disabled={!name.trim()}>{t('settings.trackers.add')}</button>
      </form>
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Settings() {
  const { s, save, error, savedAt } = useSettings()
  const { t } = useT()
  const { areas } = useAreas()

  return (
    <div className="page">
      <h1>{t('settings.title')}</h1>

      <AccountSection />
      {s && <AreasSection s={s} save={save} savedAt={savedAt} />}
      <LanguageSection />
      {isLocalFirst() && <SyncSection />}

      {error && <p className="set-error" role="alert">{error}</p>}
      {s && <ProfileSection s={s} save={save} savedAt={savedAt} />}
      {s && areas.includes('diet') && <ProteinSection s={s} save={save} savedAt={savedAt} />}
      {s && <PreferencesSection s={s} save={save} savedAt={savedAt} />}
      {s && areas.includes('diet') && <DietSection s={s} save={save} savedAt={savedAt} />}

      {areas.includes('training') && <VolumeTargetsSection />}
      {areas.includes('health') && <TrackersSection />}

      <ExerciseCredits />
      {areas.includes('diet') && <FoodCredits />}
    </div>
  )
}
