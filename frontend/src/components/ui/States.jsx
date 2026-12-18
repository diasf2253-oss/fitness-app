/**
 * Small reusable loading / error / empty-state components.
 * Every page that fetches data uses these for consistent UX.
 */
import React from 'react'
import { Link } from 'react-router-dom'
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

/** The cairn mark — quiet brand moment wherever there's nothing yet. */
function CairnMark() {
  return (
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true"
      style={{ display: 'block', margin: '0 auto 0.55rem', opacity: 0.45 }}>
      <ellipse cx="24" cy="33" rx="14" ry="5" fill="#809076" />
      <ellipse cx="24" cy="24.5" rx="10.5" ry="4.4" fill="#9db08f" />
      <ellipse cx="24" cy="17" rx="7" ry="3.6" fill="#f1ead9" />
    </svg>
  )
}

export function EmptyState({ children }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '1.6rem 1rem' }}>
      <CairnMark />
      <p className="muted">{children}</p>
    </div>
  )
}

/**
 * Lighter, inline empty note for a single card or tile (vs the full-view
 * EmptyState card). With no children it falls back to a "log manually" nudge.
 */
export function EmptyNote({ children }) {
  const { t } = useT()
  return (
    <p className="muted" style={{ textAlign: 'center', padding: '1.1rem 0' }}>
      {children || t('states.noData', { link: <Link to="/log">{t('states.logManually')}</Link> })}
    </p>
  )
}

/**
 * Empty note for a weight / steps / sleep chart. Health sync is paused, so
 * the fix is logging it: `log` ('weight' | 'steps' | 'sleep') opens the
 * quick-log sheet on that tab; without it, link to the full manual log.
 * `text` is the already-translated sentence ("No sleep data yet.").
 */
export function NoHealthDataNote({ text, log }) {
  const { t } = useT()
  return (
    <p className="muted" style={{ textAlign: 'center', padding: '1.1rem 0' }}>
      {text || t('states.noHealthData')}{' '}
      {log
        ? <button type="button" className="link-button" onClick={() => openQuickLog(log)}>{t('states.logIt')}</button>
        : <Link to="/log">{t('states.logIt')}</Link>}
    </p>
  )
}
