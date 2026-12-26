import { useCallback, useEffect, useState } from 'react'
import { HEALTH_DATA_CHANGED } from '../../components/training/QuickLog'
import { apiFetch } from '../../lib/api'

/** What every Diet page needs: GET /api/diet plus the settings row (it holds the meal plan). */
export function useDiet() {
  const [data, setData] = useState(null)
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const load = useCallback(() => {
    setError(null)
    return Promise.all([
      apiFetch('/api/diet').then(setData),
      apiFetch('/api/settings').then(setSettings),
    ]).catch(err => setError(err.message)).finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(HEALTH_DATA_CHANGED, load)   // a weigh-in moves the targets
    return () => window.removeEventListener(HEALTH_DATA_CHANGED, load)
  }, [load])
  return { data, settings, setSettings, loading, error, setError, load }
}

/** True when the account follows a meal plan (its meals can be ticked). */
export const hasPlan = settings => Boolean(settings?.diet_plan && settings.diet_plan.mode !== 'none')
