/** Which areas are on for this account, and which one is on screen. */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AREA_KEYS, areaForPath, openingArea, readLastArea, saveLastArea } from './areas'

const AreasContext = createContext({ areas: AREA_KEYS, area: 'health', setAreas: () => {} })
export const useAreas = () => useContext(AreasContext)

export function AreasProvider({ children }) {
  const { pathname } = useLocation()
  // null = not known yet (signed out, or the settings are still loading)
  const [areas, setAreas] = useState(null)
  const here = areaForPath(pathname)
  // Shared pages (Settings, Admin) keep the look of the area you came from
  let area = here ?? 'health'
  if (areas && !areas.includes(here)) {
    const last = readLastArea()
    area = areas.includes(last) ? last : openingArea(areas, last)
  }
  useEffect(() => { if (areas) saveLastArea(area) }, [areas, area])
  const value = useMemo(() => ({ areas: areas ?? AREA_KEYS, known: areas !== null, area, setAreas }), [areas, area])
  return <AreasContext.Provider value={value}>{children}</AreasContext.Provider>
}
