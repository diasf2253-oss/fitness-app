// @vitest-environment jsdom
/** Pressing Log in: the opening screen is there at once, and always lets go. */
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let onEvent, passwordChecked, meAnswered, session
vi.mock('../lib/supabase', async (importOriginal) => ({
  ...(await importOriginal()),
  landing: { recovery: false, error: null },
  savedSessionUser: () => 'nobody',
  supabase: { auth: {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: fn => { onEvent = fn; return { data: { subscription: { unsubscribe() {} } } } },
    signInWithPassword: () => new Promise((resolve, reject) => { passwordChecked = { resolve, reject } }),
    signOut: async () => {},
  } },
}))
vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal()),
  apiFetch: () => new Promise((resolve, reject) => { meAnswered = { resolve, reject } }),
}))
let holding = 0
vi.mock('../components/loading/splash', () => ({
  SplashHold: () => { React.useEffect(() => { holding++; return () => { holding-- } }, []); return null },
}))
const { AuthProvider, useAuth } = await import('./auth')
const { default: Login } = await import('../pages/Login')

const Screen = () => { const { status } = useAuth(); return status === 'signed_out' ? <Login /> : <p>{status}</p> }

beforeEach(async () => {
  localStorage.clear(); session = null
  vi.stubEnv('VITE_DEV_AUTOLOGIN_EMAIL', '')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
  await act(async () => { render(<MemoryRouter><AuthProvider><Screen /></AuthProvider></MemoryRouter>) })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@example.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-only' } })
  expect(holding).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const passwordIsRight = () => act(async () => {
  session = { user: { id: 'uid-a' } }
  onEvent('SIGNED_IN')
  passwordChecked.resolve({ error: null })
  await new Promise(r => setTimeout(r, 20))
})

it('covers the whole wait, from the press to the account', async () => {
  expect(holding).toBe(1)
  await passwordIsRight()
  expect(holding).toBe(1)
  await act(async () => { meAnswered.resolve({ id: 3, status: 'active' }) })
  expect(screen.getByText('ready')).toBeTruthy()
  expect(holding).toBe(0)
})

it.each([
  ['refused', () => passwordChecked.resolve({ error: { code: 'invalid_credentials' } }), /Incorrect email or password/],
  ['broken', () => passwordChecked.reject(new Error('Something odd')), /Something odd/],
])('goes back to the form when the password check is %s', async (_how, end, message) => {
  await act(async () => { end() })
  expect(holding).toBe(0)
  expect(screen.getByText(message)).toBeTruthy()
  expect(screen.getByLabelText('Password').value).toBe('test-only')
})

it('goes back to the form when our server refuses the login', async () => {
  await passwordIsRight()
  await act(async () => { meAnswered.reject(Object.assign(new Error('no'), { status: 401 })) })
  expect(holding).toBe(0)
  expect(screen.getByRole('button', { name: 'Log in' })).toBeTruthy()
})

it('wakes the server while the person is still typing', () => {
  expect(fetch.mock.calls.map(c => c[0])).toContain('/api/ping')
})
