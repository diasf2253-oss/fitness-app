/**
 * Small reusable loading / error / empty-state components.
 * Every page that fetches data uses these for consistent UX.
 */
import React from 'react'
import AreaMark from '../nav/AreaMark'
import { openQuickLog } from '../training/QuickLog'
import { useT } from '../../i18n/I18nProvider'

export function Loading({ label }) {
  const { t } = useT()
  return <div className="loading">{label || t('states.loading')}</div>
}

export function ErrorBox({ error }) {
  if (!error) return null
  return <div className="error-msg">{String(error)}</div>
}

export function EmptyState({ children }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '1.6rem 1rem' }}>
      <div style={{ width: 40, height: 40, margin: '0 auto 0.55rem', opacity: 0.55 }}><AreaMark /></div>
      <p className="muted">{children}</p>
    </div>
  )
}

/**
 * Lighter, inline empty note for a single card or tile (vs the full-view
 * EmptyState card).
 */
export function EmptyNote({ children }) {
  return (
    <p className="muted" style={{ textAlign: 'center', padding: '1.1rem 0' }}>
      {children}
    </p>
  )
}

/**
 * Empty note for a weight / steps / sleep chart. Health sync is paused, so
 * the fix is logging it: `log` ('weight' | 'steps' | 'sleep') opens the
 * quick-log sheet on that tab.
 * `text` is the already-translated sentence ("No sleep data yet.").
 */
export function NoHealthDataNote({ text, log }) {
  const { t } = useT()
  return (
    <p className="muted" style={{ textAlign: 'center', padding: '1.1rem 0' }}>
      {text}{' '}
      <button type="button" className="link-button" onClick={() => openQuickLog(log)}>{t('states.logIt')}</button>
    </p>
  )
}
