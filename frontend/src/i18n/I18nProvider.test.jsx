// @vitest-environment jsdom
/** The language switches every screen at once, is remembered on the device, and saved on the account. */
import { act, cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const apiFetch = vi.fn(() => Promise.resolve({}))
vi.mock('../lib/api', () => ({ apiFetch: (...args) => apiFetch(...args) }))

import { I18nProvider, useT } from './I18nProvider'

let ctx
function Probe() {
  ctx = useT()
  return <p>{ctx.t('nav.settings')} · {ctx.fmtNumber(82.5)}</p>
}

beforeEach(() => { localStorage.clear(); apiFetch.mockClear() })
afterEach(cleanup)

describe('I18nProvider', () => {
  it('starts in English when nothing was chosen', () => {
    render(<I18nProvider><Probe /></I18nProvider>)
    expect(screen.getByText('Settings · 82.5')).toBeTruthy()
    expect(document.documentElement.lang).toBe('en')
  })

  it('starts in the language last used on this device', () => {
    localStorage.setItem('language', 'de')
    render(<I18nProvider><Probe /></I18nProvider>)
    expect(screen.getByText('Einstellungen · 82,5')).toBeTruthy()
  })

  it('setLanguage switches instantly, remembers it, and saves it on the account', async () => {
    render(<I18nProvider><Probe /></I18nProvider>)
    await act(() => ctx.setLanguage('pt-BR'))
    expect(screen.getByText('Ajustes · 82,5')).toBeTruthy()
    expect(localStorage.getItem('language')).toBe('pt-BR')
    expect(document.documentElement.lang).toBe('pt-BR')
    expect(apiFetch).toHaveBeenCalledWith('/api/settings',
      { method: 'PUT', body: JSON.stringify({ language: 'pt-BR' }) })
  })

  it('adoptLanguage (a value from the account) does not save it back', () => {
    render(<I18nProvider><Probe /></I18nProvider>)
    act(() => ctx.adoptLanguage('de'))
    expect(screen.getByText('Einstellungen · 82,5')).toBeTruthy()
    expect(apiFetch).not.toHaveBeenCalled()
  })
})
