import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import { HEALTH_DATA_CHANGED } from '../components/training/QuickLog'

/** GET /api/dashboard, fetched again whenever a day's data is saved. */
export function useDashboard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => apiFetch('/api/dashboard')
      .then(d => { if (live) { setData(d); setError(null) } })
      .catch(err => { if (live) setError(err.message) })
    load()
    window.addEventListener(HEALTH_DATA_CHANGED, load)
    return () => { live = false; window.removeEventListener(HEALTH_DATA_CHANGED, load) }
  }, [])
  return { data, error, loading: !data && !error }
}
