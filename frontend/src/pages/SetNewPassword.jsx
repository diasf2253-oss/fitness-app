/**
 * Choose a new password — shown after opening a password-reset link (from
 * "Forgot password?" on the login screen, or one the admin passed on). The
 * link has already signed you in; this sets the new password with Supabase
 * and then carries on into the app.
 */
import React, { useState } from 'react'
import { friendlyAuthError, useAuth } from '../auth/auth'
import AuthScreen from '../auth/AuthScreen'
import { ErrorBox } from '../components/ui/States'
import { supabase } from '../lib/supabase'
import { useT } from '../i18n/I18nProvider'

export default function SetNewPassword() {
  const { t } = useT()
  const { finishRecovery, logout } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (password !== confirm) return setError(t('common.passwordsDontMatch'))
    if (password.length < 8) return setError(t('common.passwordTooShort'))
    setBusy(true)
    const { error: err } = await supabase.auth.updateUser({ password })
    if (err) {
      setBusy(false)
      return setError(friendlyAuthError(err))
    }
    await finishRecovery()
  }

  return (
    <AuthScreen title={t('auth.newPassword.title')} subtitle={t('auth.newPassword.subtitle')}>
      <form onSubmit={submit} className="col" style={{ gap: '0.9rem' }}>
        <ErrorBox error={error} />
        <div className="form-group">
          <label htmlFor="new-password">{t('auth.newPassword.label')}</label>
          <input id="new-password" type="password" autoComplete="new-password"
            value={password} onChange={e => setPassword(e.target.value)} required minLength={8} />
        </div>
        <div className="form-group">
          <label htmlFor="confirm-password">{t('common.confirmPassword')}</label>
          <input id="confirm-password" type="password" autoComplete="new-password"
            value={confirm} onChange={e => setConfirm(e.target.value)} required minLength={8} />
        </div>
        <button type="submit" disabled={busy || !password}>
          {busy ? t('auth.newPassword.saving') : t('auth.newPassword.submit')}
        </button>
      </form>
      <p className="muted" style={{ marginTop: '1.25rem', fontSize: '0.85rem' }}>
        <button type="button" className="link-button" onClick={logout}>{t('auth.newPassword.cancel')}</button>
      </p>
    </AuthScreen>
  )
}
