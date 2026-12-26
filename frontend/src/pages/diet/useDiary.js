import { useCallback, useEffect, useState } from 'react'
import { HEALTH_DATA_CHANGED } from '../../components/training/QuickLog'
import { apiFetch } from '../../lib/api'
import { SYNC_COMPLETE_EVENT } from '../../local/sync'

/** One day of the food diary: its entries, the plan's ticked foods (`log`) and
 *  the day's totals, loaded again whenever a day's data changes. */
export function useDiary(day) {
  const [state, setState] = useState({ day: null, diary: null, log: null })
  const [error, setError] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => Promise.all([apiFetch(`/api/diet/diary/${day}`), apiFetch(`/api/diet/log/${day}`)])
      .then(([diary, log]) => { if (live) { setState({ day, diary, log }); setError(null) } })
      .catch(err => { if (live) setError(err.message) })
    load()
    window.addEventListener(HEALTH_DATA_CHANGED, load)
    window.addEventListener(SYNC_COMPLETE_EVENT, load)
    return () => {
      live = false
      window.removeEventListener(HEALTH_DATA_CHANGED, load)
      window.removeEventListener(SYNC_COMPLETE_EVENT, load)
    }
  }, [day])

  /** Save a change, then let every page showing this day load again. Throws when refused. */
  const send = useCallback(async (method, path, body) => {
    await apiFetch(`/api/diet/diary${path}`, { method, ...(body && { body: JSON.stringify(body) }) })
    window.dispatchEvent(new Event(HEALTH_DATA_CHANGED))
  }, [])

  const fresh = state.day === day
  return { diary: fresh ? state.diary : null, log: fresh ? state.log : null, error, send }
}
