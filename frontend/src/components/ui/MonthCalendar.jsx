/**
 * MonthCalendar — the dashboard rail calendar (Phase 4).
 * Monday-first month grid with data markers from /api/calendar:
 *   - sage dot      = a workout happened that day
 *   - lifted cell   = any health data exists (weight/steps/sleep/nutrition)
 * Clicking a day calls onSelect(isoDate) so the parent can show details.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { useT } from '../../i18n/I18nProvider'
import { HEALTH_DATA_CHANGED } from '../training/QuickLog'

function isoOf(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// Monday-first weekday initials in the current language (2026-01-05 was a Monday).
const weekdays = lang => Array.from({ length: 7 }, (_, i) =>
  new Date(2026, 0, 5 + i).toLocaleDateString(lang, { weekday: 'short' }).replace('.', '').slice(0, 2))

export default function MonthCalendar({ selected, onSelect }) {
  const { t, lang, fmtDate } = useT()
  const today = new Date()
  // Open on the selected day's month, else today's
  const [startYear, startMonth] = selected ? selected.split('-').map(Number) : [today.getFullYear(), today.getMonth() + 1]
  const [year, setYear] = useState(startYear)
  const [month, setMonth] = useState(startMonth) // 1-12
  const [markers, setMarkers] = useState({})               // iso date -> CalendarDay

  useEffect(() => {
    let current = true   // a slow answer for a month already left must not win
    const load = () => apiFetch(`/api/calendar/${year}/${month}`)
      .then(data => {
        const map = {}
        data.days.forEach(d => { map[d.date] = d })
        if (current) setMarkers(map)
      })
      .catch(() => { if (current) setMarkers({}) })  // markers are decorative; fail quiet
    load()
    window.addEventListener(HEALTH_DATA_CHANGED, load)   // a day was just logged
    return () => { current = false; window.removeEventListener(HEALTH_DATA_CHANGED, load) }
  }, [year, month])

  function shift(delta) {
    let m = month + delta
    let y = year
    if (m < 1) { m = 12; y -= 1 }
    if (m > 12) { m = 1; y += 1 }
    setMonth(m)
    setYear(y)
  }

  const cells = useMemo(() => {
    const first = new Date(year, month - 1, 1)
    const daysInMonth = new Date(year, month, 0).getDate()
    const lead = (first.getDay() + 6) % 7  // Monday-first offset
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
    ]
  }, [year, month])

  const todayIso = isoOf(today.getFullYear(), today.getMonth() + 1, today.getDate())
  const monthLabel = fmtDate(new Date(year, month - 1), { month: 'long', year: 'numeric' })

  return (
    <div className="card">
      <div className="cal-head">
        <span className="cal-month">{monthLabel}</span>
        <button className="cal-nav-btn" onClick={() => shift(-1)} aria-label={t('calendar.prev')}>‹</button>
        <button className="cal-nav-btn" onClick={() => shift(1)} aria-label={t('calendar.next')}>›</button>
      </div>
      <div className="cal-grid">
        {weekdays(lang).map((d, i) => <span key={i} className="cal-dow">{d}</span>)}
        {cells.map((day, i) => {
          if (day === null) return <span key={`x${i}`} className="cal-cell empty" />
          const iso = isoOf(year, month, day)
          const m = markers[iso]
          const hasHealth = m && (m.has_weight || m.has_sleep || m.has_nutrition || m.steps != null)
          const classes = [
            'cal-cell',
            hasHealth ? 'has-data' : '',
            iso === todayIso ? 'today' : '',
            iso === selected ? 'selected' : '',
          ].filter(Boolean).join(' ')
          return (
            <button key={iso} className={classes} onClick={() => onSelect(iso)}>
              {day}
              {m && m.sessions > 0 && <span className="cal-dot" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
