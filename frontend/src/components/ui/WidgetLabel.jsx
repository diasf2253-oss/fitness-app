/**
 * WidgetLabel — the small, quiet sentence-case label used as a data
 * label on card edges ("Last 7 days", "90 days · 7-day avg").
 * One per card edge; never a section eyebrow.
 */
import React from 'react'

export default function WidgetLabel({ children }) {
  return (
    <span className="muted label-cap" style={{
      fontSize: '0.8125rem', fontWeight: 500, letterSpacing: 0,
      // Long German compounds ("Wochenänderung") must break rather than run into
      // the next label: hyphenate where the browser knows the language, else wrap.
      hyphens: 'auto', overflowWrap: 'anywhere',
    }}>
      {children}
    </span>
  )
}
