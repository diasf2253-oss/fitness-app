/**
 * One-time nudge on the Workout screen: "Get a notification when rest is
 * over?" Shown only when this device CAN do push but hasn't been switched on
 * yet, and the user hasn't said "Not now". The same switch lives in Settings.
 *
 * The button must call enableRestAlerts() straight from the tap — iOS only
 * shows the permission prompt for a user gesture.
 */
import React, { useEffect, useState } from 'react'
import { useT } from '../../i18n/I18nProvider'
import { enableRestAlerts, restAlertStatus, subscribeRestAlerts } from '../../lib/push'

const DISMISS_KEY = 'rest_alerts_prompt_dismissed'

function dismissed() {
  try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return true }
}

export default function RestAlertsPrompt() {
  const { t } = useT()
  const [status, setStatus] = useState(restAlertStatus)
  const [hidden, setHidden] = useState(dismissed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => subscribeRestAlerts(() => setStatus(restAlertStatus())), [])

  if (hidden || status !== 'off') return null

  async function turnOn() {
    setBusy(true)
    setError(null)
    try {
      setStatus(await enableRestAlerts())
    } catch (err) {
      setError(t(err.message === 'push.notConfigured' ? 'push.notConfigured' : 'push.failed'))
    } finally {
      setBusy(false)
    }
  }

  function notNow() {
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
    setHidden(true)
  }

  return (
    <div className="card" style={{ marginTop: '0.75rem', padding: '0.85rem 1rem' }}>
      <strong style={{ display: 'block' }}>{t('push.promptTitle')}</strong>
      <span className="muted" style={{ fontSize: '0.85rem' }}>{t('push.promptBody')}</span>
      {error && <div className="muted" role="alert" style={{ fontSize: '0.8rem', marginTop: '0.4rem' }}>{error}</div>}
      <div className="row" style={{ gap: '0.5rem', marginTop: '0.6rem' }}>
        <button onClick={turnOn} disabled={busy}>{t('push.promptCta')}</button>
        <button className="secondary" onClick={notNow}>{t('push.promptDismiss')}</button>
      </div>
    </div>
  )
}
