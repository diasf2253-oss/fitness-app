// @vitest-environment jsdom
/** The sign-in screens have their own language picker (device-only — there's no account yet). */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const apiFetch = vi.fn(() => Promise.resolve({}))
vi.mock('../lib/api', () => ({ apiFetch: (...args) => apiFetch(...args) }))
vi.mock('../lib/supabase', () => ({ supabase: { auth: {} }, landing: {}, appRedirectUrl: () => '/' }))
vi.mock('./auth', () => ({ friendlyAuthError: e => e.message, useAuth: () => ({ setEntering() {} }) }))

import { I18nProvider } from '../i18n/I18nProvider'
import Login from '../pages/Login'

beforeEach(() => { localStorage.clear(); apiFetch.mockClear() })
afterEach(cleanup)

const renderLogin = () => render(
  <I18nProvider><MemoryRouter><Login /></MemoryRouter></I18nProvider>)

describe('sign-in language picker', () => {
  it('switches the login screen and remembers it on the device only', () => {
    renderLogin()
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'pt-BR' } })
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeTruthy()
    expect(screen.getByText('Criar uma conta')).toBeTruthy()
    expect(localStorage.getItem('language')).toBe('pt-BR')
    expect(apiFetch).not.toHaveBeenCalled()   // not signed in: nothing to save on
  })

  it('opens in the language last picked on this device', () => {
    localStorage.setItem('language', 'de')
    renderLogin()
    expect(screen.getByRole('heading', { name: 'Anmelden' })).toBeTruthy()
    expect(screen.getByText('Weiter mit Google')).toBeTruthy()
  })
})
