/**
 * Create an account — step 1 of 2. This creates the *login* (at Supabase:
 * email + password, or Google). Step 2, FinishJoin, redeems the invite code
 * with the app's backend, which is what actually creates the account
 * (pending until an admin approves it).
 *
 * The invite code and name typed here are remembered on the device, so they
 * survive the "confirm your email" or Google round trip and FinishJoin can
 * prefill them. Someone who had an account before the login update skips the
 * code: signing in with the same email reconnects their existing account.
 */
import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { friendlyAuthError, stashPendingJoin } from '../auth/auth'
import AuthScreen, { GoogleButton, OrDivider } from '../auth/AuthScreen'
import { ErrorBox } from '../components/ui/States'
import { appRedirectUrl, supabase } from '../lib/supabase'
import { useT } from '../i18n/I18nProvider'

export default function Join() {
  const { t } = useT()
  const [params] = useSearchParams()
  const [code, setCode] = useState(params.get('code') || '')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [checkEmail, setCheckEmail] = useState(false)

  const remember = () => stashPendingJoin({ code: code.trim(), name: name.trim() })

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (password !== confirm) return setError(t('common.passwordsDontMatch'))
    if (password.length < 8) return setError(t('common.passwordTooShort'))
    setBusy(true)
    remember()
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: { emailRedirectTo: appRedirectUrl(), data: { name: name.trim() } },
    })
    setBusy(false)
    if (err) return setError(friendlyAuthError(err))
    // No session means Supabase wants the email confirmed first. With one,
    // AuthProvider hears SIGNED_IN and moves on to FinishJoin.
    if (!data?.session) setCheckEmail(true)
  }

  if (checkEmail) {
    return (
      <AuthScreen title={t('auth.join.checkEmailTitle')}>
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>
            {t('auth.join.checkEmailBody', { email: <strong>{email.trim()}</strong> })}
          </p>
          <p className="muted" style={{ marginBottom: 0, fontSize: '0.85rem' }}>
            {t('auth.join.checkEmailHelp', { link: <Link to="/login">{t('auth.join.tryLoggingIn')}</Link> })}
          </p>
        </div>
      </AuthScreen>
    )
  }

  return (
    <AuthScreen title={t('auth.join.title')} subtitle={t('auth.join.subtitle')}>
      <ErrorBox error={error} />
      <form onSubmit={submit} className="col" style={{ gap: '0.9rem' }}>
        <div className="form-group">
          <label htmlFor="join-code">{t('common.inviteCode')}</label>
          <input id="join-code" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={code} onChange={e => setCode(e.target.value)}
            placeholder={t('auth.join.codePlaceholder')} />
        </div>
        <div className="form-group">
          <label htmlFor="join-name">{t('common.name')}</label>
          <input id="join-name" autoComplete="name" autoCapitalize="words"
            value={name} onChange={e => setName(e.target.value)} required />
        </div>

        <GoogleButton label={t('auth.google.signUp')} beforeRedirect={remember} onError={setError} />
        <OrDivider />

        <div className="form-group">
          <label htmlFor="join-email">{t('common.email')}</label>
          <input id="join-email" type="email" autoComplete="email"
            value={email} onChange={e => setEmail(e.target.value)} required />
        </div>
        <div className="form-group">
          <label htmlFor="join-password">{t('common.password')}</label>
          <input id="join-password" type="password" autoComplete="new-password"
            value={password} onChange={e => setPassword(e.target.value)} required minLength={8} />
        </div>
        <div className="form-group">
          <label htmlFor="join-confirm">{t('common.confirmPassword')}</label>
          <input id="join-confirm" type="password" autoComplete="new-password"
            value={confirm} onChange={e => setConfirm(e.target.value)} required minLength={8} />
        </div>
        <button type="submit" disabled={busy || !name || !email || !password}>
          {busy ? t('auth.join.creating') : t('auth.join.create')}
        </button>
      </form>

      <p className="muted" style={{ marginTop: '1.25rem', fontSize: '0.85rem' }}>
        {t('auth.join.haveAccount', { link: <Link to="/login">{t('common.logIn')}</Link> })}
      </p>
    </AuthScreen>
  )
}
