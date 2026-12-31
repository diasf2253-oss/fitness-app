/**
 * Catches a crash while drawing a screen. Without it React removes everything
 * and leaves a blank page; with it the person sees what happened and a way on.
 * (React only offers this to class components.)
 */
import React from 'react'
import { t } from '../../i18n'
import { settleSplash } from '../loading/splash'

export default class ErrorBoundary extends React.Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    console.error('[screen crashed]', error, info?.componentStack)
    settleSplash()   // never leave the opening screen over the message
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page">
        <div className="card" role="alert" style={{ textAlign: 'center', padding: '1.6rem 1rem' }}>
          <h2 style={{ marginTop: 0 }}>{t('crash.title')}</h2>
          <p className="muted">{t('crash.message')}</p>
          <button onClick={() => window.location.reload()}>{t('crash.reload')}</button>
        </div>
      </div>
    )
  }
}
