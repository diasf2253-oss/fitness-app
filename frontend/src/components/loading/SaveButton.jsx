/**
 * A button that shows its own progress at the same size throughout:
 * label → spinner (only if saving takes over 200 ms) → tick → label.
 *
 *   <SaveButton busy={saving} done={saved} onClick={save}>Save</SaveButton>
 *
 * The page keeps the state, as before; `done` only when it really was saved.
 */
import React from 'react'
import { useT } from '../../i18n/I18nProvider'
import './loading.css'

export default function SaveButton({ busy = false, done = false, disabled = false, children, className = '', ...rest }) {
  const { t } = useT()
  const state = busy ? 'saving' : done ? 'done' : 'idle'
  return (
    <button type="button" {...rest} className={`save-button ${className}`} data-state={state} disabled={disabled || state !== 'idle'}
      aria-label={state === 'idle' ? undefined : t(busy ? 'common.saving' : 'common.saved')}>
      <span>{children}</span>
      <i className="save-spin" aria-hidden="true" />
      <i className="save-tick" aria-hidden="true">
        <svg viewBox="0 0 16 16"><path d="M4 8.4l2.7 2.6L12 5.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </i>
    </button>
  )
}
