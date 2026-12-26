/**
 * Health · Calendar — a month at a glance. Tap a day to see everything
 * recorded on it, and to add or correct it. `?date=YYYY-MM-DD` opens straight
 * on that day's form (the quick-log sheet's "more" link).
 */
import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import DayDetail from '../components/health/DayDetail'
import DayLog from '../components/health/DayLog'
import MonthCalendar from '../components/ui/MonthCalendar'
import { useT } from '../i18n/I18nProvider'
import { todayIso } from '../local/api/util'

export default function Calendar() {
  const { t } = useT()
  const [params] = useSearchParams()
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date') : null
  const [day, setDay] = useState(asked ?? todayIso())
  const [editing, setEditing] = useState(Boolean(asked))
  // The quick-log sheet can send you here while you're already here
  useEffect(() => { if (asked) { setDay(asked); setEditing(true) } }, [asked])
  return (
    <div className="page">
      <h1>{t('areas.tabs.calendar')}</h1>
      <MonthCalendar key={asked} selected={day} onSelect={setDay} />
      <DayDetail date={day}>
        {day <= todayIso() && (
          <button className="secondary" aria-expanded={editing} style={{ width: '100%', marginTop: '0.8rem' }}
            onClick={() => setEditing(v => !v)}>
            {t(editing ? 'common.done' : 'day.edit')}
          </button>
        )}
      </DayDetail>
      {editing && day <= todayIso() && <DayLog key={day} date={day} />}
    </div>
  )
}
