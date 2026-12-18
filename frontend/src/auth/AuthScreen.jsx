/**
 * Shared pieces for the screens shown before the app proper: the full-screen
 * frame, the "Continue with Google" button, and the little "or" divider.
 */
import React, { useState } from 'react'
import { appRedirectUrl, supabase } from '../lib/supabase'
import { LANGUAGES } from '../i18n'
import { useT } from '../i18n/I18nProvider'

/**
 * Language picker for the screens before sign-in. There's no account yet, so
 * the choice is kept on this device only; once signed in, App.jsx copies it
 * onto an account that has never chosen a language.
 */
export function AuthLanguagePicker() {
  const { t, lang, adoptLanguage } = useT()
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <select aria-label={t('common.language')} value={lang}
        onChange={e => adoptLanguage(e.target.value)}
        style={{ width: 'auto', minHeight: 36, fontSize: '0.85rem', padding: '0.3rem 0.6rem' }}>
        {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </div>
  )
}

/** Full-screen frame for signed-out / not-yet-let-in screens. */
export default function AuthScreen({ title, subtitle, children }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 300, overflowY: 'auto',
      background: 'var(--color-bg)', padding: '2rem 1rem calc(2rem + env(safe-area-inset-bottom))',
    }}>
      <div style={{ maxWidth: 380, margin: '0 auto' }}>
        <AuthLanguagePicker />
      </div>
      <div style={{ maxWidth: 380, margin: '1.5rem auto 0' }}>
        {title && <h1 style={{ marginBottom: '0.25rem' }}>{title}</h1>}
        {subtitle && <p className="muted" style={{ marginBottom: '1.25rem' }}>{subtitle}</p>}
        {children}
      </div>
    </div>
  )
}

/**
 * Sends the browser to Google; Supabase brings it back to the app signed in
 * (src/lib/supabase.js picks the session up from the URL). `beforeRedirect` runs
 * first — Join uses it to remember the invite code across the round trip.
 */
export function GoogleButton({ label, beforeRedirect, onError }) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)

  async function go() {
    setBusy(true)
    beforeRedirect?.()
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: appRedirectUrl() },
    })
    if (error) {
      setBusy(false)
      onError?.(error.message)
    }
    // On success the page is already navigating to Google.
  }

  return (
    <button type="button" className="secondary" onClick={go} disabled={busy} style={{ width: '100%' }}>
      {busy ? t('auth.google.opening') : (label || t('auth.google.continue'))}
    </button>
  )
}

export function OrDivider() {
  const { t } = useT()
  return (
    <div className="muted" style={{ textAlign: 'center', fontSize: '0.8rem', margin: '0.9rem 0' }}>
      {t('common.or')}
    </div>
  )
}
