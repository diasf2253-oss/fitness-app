import { expect, it } from 'vitest'
import { sessionKey } from './supabase'

it('keeps the session where supabase-js kept it, so nobody is signed out', () => {
  expect(sessionKey('https://abcdefgh.supabase.co')).toBe('sb-abcdefgh-auth-token')
  expect(sessionKey('http://127.0.0.1:54321')).toBe('sb-127-auth-token')
})
