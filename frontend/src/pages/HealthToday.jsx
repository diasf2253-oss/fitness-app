/**
 * Health · Today — the first page of the app: sleep, weight, steps and the
 * daily check-in. One GET /api/dashboard feeds it (served from the on-device
 * copy in local-first mode, so it works offline). Everything is logged by hand
 * from here through the quick-log sheet, or for any day on the Calendar page.
 */
import React from 'react'
import { ErrorBox, NoHealthDataNote } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import WeightCard from '../components/health/WeightCard'
import GoalBarCard from '../components/health/GoalBarCard'
import CheckIn from '../components/health/CheckIn'
import { openQuickLog } from '../components/training/QuickLog'
import { useDashboard } from '../lib/useDashboard'
import { useT } from '../i18n/I18nProvider'
import { t as tNow } from '../i18n'

// Daily goals the Steps / Sleep bars fill toward.
const STEP_GOAL = 9000
const SLEEP_GOAL_H = 8
/** 7.4 → "7h 24m" */
const fmtHours = h => { const m = Math.round(h * 60); return tNow('dashboard.hours', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') }) }

export default function HealthToday() {
  const { t, fmtNumber, fmtDate } = useT()
  const { data, error, loading } = useDashboard()

  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'

  return (
    <div className="page">
      <h1>{t(`dashboard.greeting.${greeting}`, { word: <em>{t(`dashboard.greeting.${greeting}Word`)}</em> })}</h1>
      <p className="muted" style={{ marginBottom: '1.25rem' }}>
        {fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}
      </p>

      <ErrorBox error={error} />
      {loading && <Skeleton kind="health" />}

      {data && (
        <div className="load-in">
          {/* ---- Sleep: fill an 8h bar each night ---- */}
          <GoalBarCard
            label={t('dashboard.sleep')}
            points={data.sleep.map(p => ({ date: p.date, value: p.asleep_hours }))}
            goal={SLEEP_GOAL_H}
            goalLabel="8h"
            unit={t('dashboard.asleep')}
            logLabel={t('goalBar.logSleep')}
            formatValue={fmtHours}
            storageKey="sleep_range_days"
            empty={<NoHealthDataNote text={t('states.noSleep')} log="sleep" />}
            onLog={() => openQuickLog('sleep')}
          />

          {/* ---- Weight trend ---- */}
          <WeightCard weight={data.weight} onLog={() => openQuickLog('weight')} />

          {/* ---- Steps: fill a 9k bar each day ---- */}
          <GoalBarCard
            label={t('dashboard.steps')}
            points={data.steps.map(p => ({ date: p.date, value: p.steps }))}
            goal={STEP_GOAL}
            goalLabel="9k"
            unit={t('dashboard.stepsUnit')}
            logLabel={t('goalBar.logSteps')}
            formatValue={v => fmtNumber(Math.round(v))}
            storageKey="steps_range_days"
            empty={<NoHealthDataNote text={t('states.noSteps')} log="steps" />}
            onLog={() => openQuickLog('steps')}
          />

          <CheckIn />
        </div>
      )}
    </div>
  )
}
