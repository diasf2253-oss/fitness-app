import React from 'react'
import { useT } from '../../i18n/I18nProvider'
import { addDays, todayIso } from '../../local/api/util'

const Arrow = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

/** ‹ day › — step through days, or tap the date to pick one. */
export default function DayNav({ day, onChange }) {
  const { t, fmtDate } = useT()
  const today = todayIso()
  const label = day === today ? t('common.today') : day === addDays(today, -1) ? t('common.yesterday')
    : fmtDate(new Date(`${day}T12:00:00`), { weekday: 'short', month: 'short', day: 'numeric' })
  return (
    <div className="day-nav">
      <button type="button" className="icon-btn" aria-label={t('diary.dayBefore')} onClick={() => onChange(addDays(day, -1))}><Arrow d="m14 6-6 6 6 6" /></button>
      <label className="day-nav-date">
        {label}
        <input type="date" value={day} max={today} aria-label={t('diary.day')} onChange={ev => ev.target.value && onChange(ev.target.value)}
          onClick={ev => { try { ev.currentTarget.showPicker?.() } catch { /* the browser opens it itself */ } }} />
      </label>
      <button type="button" className="icon-btn" aria-label={t('diary.dayAfter')} disabled={day >= today} onClick={() => onChange(addDays(day, 1))}><Arrow d="m10 6 6 6-6 6" /></button>
    </div>
  )
}
