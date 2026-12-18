/**
 * The "you're signed in, but not in the app (yet)" screens: waiting for
 * approval, account disabled, server unreachable, and a build with no
 * Supabase settings. Which one is picked by src/auth/auth.jsx's `status`.
 */
import React, { useState } from 'react'
import { useAuth } from '../auth/auth'
import AuthScreen from '../auth/AuthScreen'
import { useT } from '../i18n/I18nProvider'

// Copy lives in the message files under auth.status.<kind> (title, body);
// `retry` names the retry button's key, when the screen has one.
const COPY = {
  pending: { key: 'pending', retry: 'auth.status.pending.retry' },
  disabled: { key: 'disabled' },
  unreachable: { key: 'unreachable', retry: 'common.tryAgain' },
  server_error: { key: 'serverError', retry: 'common.tryAgain' },
  unconfigured: { key: 'unconfigured' },
}

export default function AccountStatus({ kind }) {
  const { refresh, logout } = useAuth()
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const copy = COPY[kind] || COPY.unreachable

  async function retry() {
    setBusy(true)
    await refresh()
    setBusy(false)
  }

  return (
    <AuthScreen title={t(`auth.status.${copy.key}.title`)}>
      <div className="card">
        <p className="muted" style={{ marginTop: 0 }}>{t(`auth.status.${copy.key}.body`)}</p>
        {copy.retry && (
          <button style={{ width: '100%' }} onClick={retry} disabled={busy}>
            {busy ? t('common.checking') : t(copy.retry)}
          </button>
        )}
        {kind !== 'unconfigured' && (
          <button className="secondary" style={{ width: '100%', marginTop: '0.6rem' }} onClick={logout}>
            {t('common.logOut')}
          </button>
        )}
      </div>
    </AuthScreen>
  )
}
