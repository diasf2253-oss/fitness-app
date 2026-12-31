import React, { useState } from 'react'
import { term } from '../../i18n'
import { useT } from '../../i18n/I18nProvider'

// Micronutrient display: canonical keys are unit-suffixed (sodium_mg).
// Order roughly: fibre/sugars → fats → minerals → vitamins → misc.
const MICRO_ORDER = [
  'fiber', 'sugar', 'sat_fat', 'mono_fat', 'poly_fat', 'cholesterol',
  'sodium', 'potassium', 'calcium', 'magnesium', 'iron', 'zinc',
  'vitamin_a', 'vitamin_c', 'vitamin_d', 'vitamin_e', 'vitamin_k',
  'vitamin_b6', 'vitamin_b12', 'thiamin', 'riboflavin', 'niacin',
  'folate', 'caffeine', 'water',
]
// Names: micros.<name> in the message files (unknown names fall back to the raw key).
const MICRO_UNITS = { g: 'g', mg: 'mg', ug: 'µg', ml: 'ml' }

function microEntries(micros) {
  return Object.entries(micros)
    .map(([key, value]) => {
      const idx = key.lastIndexOf('_')
      const name = key.slice(0, idx)
      return {
        key,
        label: term('micros', name) === name ? name.replace(/_/g, ' ') : term('micros', name),
        unit: MICRO_UNITS[key.slice(idx + 1)] || '',
        value,
        order: MICRO_ORDER.indexOf(name),
      }
    })
    .sort((a, b) => (a.order === -1 ? 99 : a.order) - (b.order === -1 ? 99 : b.order))
}

/** Everything recorded today beyond the macros; opens on tap. */
export default function MicroList({ micros }) {
  const { t, fmtNumber } = useT()
  const [open, setOpen] = useState(false)
  const entries = microEntries(micros)
  if (entries.length === 0) return null
  return (
    <div>
      <button
        className="tap" aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        style={{
          background: 'transparent', boxShadow: 'none', color: 'var(--color-muted)',
          padding: '0.3rem 0', minHeight: 0, fontSize: '0.8125rem',
          letterSpacing: 0,
        }}
      >
        {t('diet.today.micros', { n: entries.length })} {open ? '▴' : '▾'}
      </button>
      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.3rem 1.25rem', marginTop: '0.4rem' }}>
          {entries.map(e => (
            <div key={e.key} className="row" style={{ justifyContent: 'space-between', gap: '0.4rem' }}>
              <span className="muted" style={{ fontSize: '0.78rem' }}>{e.label}</span>
              <span className="tnum" style={{ fontSize: '0.78rem' }}>
                {fmtNumber(e.value)} {e.unit}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
