// @vitest-environment jsdom
/** Opening the app: at once on the saved account, then corrected by the server. */
import React from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let signedInAs = 'uid-a'
let answer   // settles GET /api/auth/me
vi.mock('../lib/supabase', async (importOriginal) => ({
  ...(await importOriginal()),
  landing: { recovery: false, error: null },
  savedSessionUser: () => signedInAs,
  supabase: { auth: {
    getSession: async () => ({ data: { session: { user: { id: 'uid-a' } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => {},
  } },
}))
vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal()),
  apiFetch: () => new Promise((resolve, reject) => { answer = { resolve, reject } }),
}))
const { AuthProvider, saveCachedAccount, useAuth } = await import('./auth')

const Status = () => { const { status, user } = useAuth(); return <p>{status} {user?.name}</p> }
const open = async () => { await act(async () => { render(<AuthProvider><Status /></AuthProvider>) }) }
const me = { id: 3, name: 'Ana', status: 'active' }

beforeEach(() => { localStorage.clear(); signedInAs = 'uid-a'; window.location.hash = '' })
afterEach(cleanup)

it('opens before the server has answered', async () => {
  saveCachedAccount(me, 'uid-a')
  await open()
  expect(screen.getByText('ready Ana')).toBeTruthy()
})

it('closes again when the server says the account is disabled', async () => {
  saveCachedAccount(me, 'uid-a')
  await open()
  await act(async () => { answer.resolve({ ...me, status: 'disabled' }) })
  expect(screen.getByText('disabled Ana')).toBeTruthy()
})

it.each([
  ['nobody is signed in on this device', () => { signedInAs = 'nobody' }, me],
  ['the saved account is someone else\'s', () => { signedInAs = 'uid-b' }, me],
  ['the saved account was not approved yet', () => {}, { ...me, status: 'pending' }],
  ['arriving from a sign-in link', () => { window.location.hash = '#access_token=x' }, me],
])('waits for the server when %s', async (_why, arrange, account) => {
  saveCachedAccount(account, 'uid-a')
  arrange()
  await open()
  expect(screen.getByText('loading')).toBeTruthy()
})
