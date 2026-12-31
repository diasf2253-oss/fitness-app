/**
 * Holds the current language for every screen and switches it instantly.
 *
 *   const { t, lang, setLanguage, fmtNumber, fmtDate } = useT()
 *
 * setLanguage(code) is the user's choice: it updates the screen at once,
 * remembers it on this device, and saves it on the account (PUT
 * /api/settings) so their other devices follow. adoptLanguage(code) is for
 * a value that came *from* the account — it updates the screen and device
 * copy without saving it back.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { apiFetch } from '../lib/api'
import {
  DEFAULT_LANGUAGE, MESSAGES, formatDate, formatFixed, formatNumber, loadLanguage, normalizeLanguage, readDeviceLanguage,
  setCurrentLanguage, translate, translateTerm, writeDeviceLanguage,
} from './index'

function makeValue(lang, setLanguage, adoptLanguage) {
  return {
    lang,
    t: (key, vars) => translate(lang, key, vars),
    term: (group, value) => translateTerm(lang, group, value),
    fmtNumber: (value, options) => formatNumber(lang, value, options),
    fmtFixed: (value, digits) => formatFixed(lang, value, digits),
    fmtDate: (value, options) => formatDate(lang, value, options),
    setLanguage,
    adoptLanguage,
  }
}

// Default = English and no-op setters, so a component rendered without the
// provider (e.g. in a unit test) still works.
const I18nContext = createContext(makeValue(DEFAULT_LANGUAGE, async () => true, () => {}))

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(readDeviceLanguage)
  const wanted = useRef(lang)   // a later choice wins over one still loading

  // Keep plain (non-React) helpers and the page's lang attribute in step.
  setCurrentLanguage(lang)
  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const adoptLanguage = useCallback((code) => {
    const next = normalizeLanguage(code)
    writeDeviceLanguage(next)
    wanted.current = next
    if (MESSAGES[next]) return setLang(next)
    // Its texts first. If they can't be fetched (offline), English shows until
    // the next start; dates and numbers already follow the choice.
    loadLanguage(next).catch(() => {}).then(() => { if (wanted.current === next) setLang(next) })
  }, [])

  const setLanguage = useCallback(async (code) => {
    const next = normalizeLanguage(code)
    adoptLanguage(next)
    try {
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify({ language: next }) })
      return true
    } catch {
      return false   // the screen still switched; it saves again next time it's chosen
    }
  }, [adoptLanguage])

  const value = useMemo(() => makeValue(lang, setLanguage, adoptLanguage), [lang, setLanguage, adoptLanguage])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useT() {
  return useContext(I18nContext)
}
