/**
 * Sign-in screen — shown whenever nobody is signed in. Signing in happens
 * against Supabase (email + password, or Google); once it succeeds,
 * src/auth/auth.jsx hears about it and asks the backend who you are. "Forgot
 * password?" has Supabase email a reset link that brings you back to the
 * app's SetNewPassword screen.
 */
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { friendlyAuthError, useAuth } from '../auth/auth'
import AuthScreen, { GoogleButton, OrDivider } from '../auth/AuthScreen'
import { ErrorBox } from '../components/ui/States'
import { apiUrl } from '../lib/env'
import { appRedirectUrl, landing, supabase } from '../lib/supabase'
import { useT } from '../i18n/I18nProvider'

export default function Login() {
  const { t } = useT()
  const { setEntering } = useAuth()
  const [mode, setMode] = useState('signin')   // 'signin' | 'forgot'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(landing.error)
  const [resetSent, setResetSent] = useState(false)

  // The server sleeps when nobody uses it and takes seconds to wake up: do
  // that while the person is typing, not after they press Log in.
  useEffect(() => { fetch(apiUrl('/api/ping')).catch(() => {}) }, [])

  async function signIn(e) {
    e.preventDefault()
    document.activeElement?.blur()   // put the phone's keyboard away
    setBusy(true)
    setError(null)
    setEntering(true)                // the opening screen, at once
    let err
    try {
      ({ error: err } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      }))
    } catch (thrown) {
      err = thrown
    }
    setBusy(false)
    if (err) { setEntering(false); setError(friendlyAuthError(err)) }
    // On success AuthProvider hears SIGNED_IN and takes it from there.
  }

  async function sendReset(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: appRedirectUrl(),
    })
    setBusy(false)
    if (err) setError(friendlyAuthError(err))
    else setResetSent(true)
  }

  if (mode === 'forgot') {
    return (
      <AuthScreen title={t('auth.reset.title')} subtitle={t('auth.reset.subtitle')}>
        {resetSent ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              {t('auth.reset.sent', { email: <strong>{email.trim()}</strong> })}
            </p>
          </div>
        ) : (
          <form onSubmit={sendReset} className="col" style={{ gap: '0.9rem' }}>
            <ErrorBox error={error} />
            <div className="form-group">
              <label htmlFor="reset-email">{t('common.email')}</label>
              <input id="reset-email" type="email" autoComplete="email"
                value={email} onChange={e => setEmail(e.target.value)} required />
            </div>
            <button type="submit" disabled={busy || !email}>
              {busy ? t('auth.reset.sending') : t('auth.reset.send')}
            </button>
          </form>
        )}
        <p className="muted" style={{ marginTop: '1.25rem', fontSize: '0.85rem' }}>
          <button type="button" className="link-button"
            onClick={() => { setMode('signin'); setError(null); setResetSent(false) }}>
            {t('auth.reset.back')}
          </button>
        </p>
      </AuthScreen>
    )
  }

  return (
    <AuthScreen title={t('auth.login.title')} subtitle={t('auth.login.subtitle')}>
      <ErrorBox error={error} />
      <GoogleButton onError={setError} />
      <OrDivider />
      <form onSubmit={signIn} className="col" style={{ gap: '0.9rem' }}>
        <div className="form-group">
          <label htmlFor="login-email">{t('common.email')}</label>
          <input id="login-email" type="email" autoComplete="email"
            value={email} onChange={e => setEmail(e.target.value)} required />
        </div>
        <div className="form-group">
          <label htmlFor="login-password">{t('common.password')}</label>
          <input id="login-password" type="password" autoComplete="current-password"
            value={password} onChange={e => setPassword(e.target.value)} required />
        </div>
        <button type="submit" disabled={busy || !email || !password}>
          {busy ? t('auth.login.loggingIn') : t('common.logIn')}
        </button>
      </form>

      <p className="muted" style={{ marginTop: '1rem', fontSize: '0.85rem' }}>
        <button type="button" className="link-button" onClick={() => { setMode('forgot'); setError(null) }}>
          {t('auth.login.forgot')}
        </button>
      </p>
      <p className="muted" style={{ marginTop: '0.5rem', fontSize: '0.85rem' }}>
        {t('auth.login.newHere', { link: <Link to="/join">{t('auth.login.createAccount')}</Link> })}
      </p>
      <p className="muted" style={{ marginTop: '1.25rem', fontSize: '0.78rem' }}>
        {t('auth.login.legacyNote')}
      </p>
    </AuthScreen>
  )
}
