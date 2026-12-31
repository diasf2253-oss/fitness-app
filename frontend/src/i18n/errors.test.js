/**
 * API errors in the user's language: the server's coded errors
 * (backend app/core/errors.py) and the on-device twin's (LocalApiError)
 * both come out of apiFetch translated, with the English kept in `detail`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localizeError, setCurrentLanguage } from './index'
import { LocalApiError, notFound } from '../local/api/util'
import { settingsSaveError } from '../local/settingsRules'

afterEach(() => setCurrentLanguage('en'))

const err = (props) => Object.assign(new Error(props.detail ?? 'x'), props)

describe('localizeError', () => {
  it('translates a coded error and keeps the English in detail', () => {
    setCurrentLanguage('de')
    const e = localizeError(err({ status: 422, detail: 'Training 7 days a week needs 3+ years of training.', code: 'days_needs_veteran' }))
    expect(e.message).toBe('7 Trainingstage pro Woche setzen 3+ Jahre Training voraus.')
    expect(e.detail).toBe('Training 7 days a week needs 3+ years of training.')
  })

  it('names the missing thing in the language', () => {
    setCurrentLanguage('pt-BR')
    const e = localizeError(err({ status: 404, code: 'not_found', params: { what: 'routine' } }))
    expect(e.message).toMatch(/^Rotina não encontrad/)
  })

  it('formats numbers in params', () => {
    setCurrentLanguage('de')
    const e = localizeError(err({ status: 422, code: 'calorie_min', params: { min: 1600 } }))
    expect(e.message).toBe('Kalorienziele dürfen nicht unter 1.600 kcal liegen.')
  })

  it('translates field names for "invalid"', () => {
    setCurrentLanguage('pt-BR')
    const e = localizeError(err({ status: 422, code: 'invalid', params: { fields: ['training_days_per_week'] } }))
    expect(e.message).toBe('Esse valor não é permitido: dias de treino.')
  })

  it('gives 5xx a generic message and leaves uncoded errors alone', () => {
    setCurrentLanguage('de')
    expect(localizeError(err({ status: 500, detail: 'HTTP 500' })).message).toMatch(/Server/)
    // Uncoded messages are compared by some callers (e.g. 'no_account'): untouched.
    expect(localizeError(err({ status: 403, detail: 'no_account' })).message).toBe('no_account')
  })

  it('an unknown code keeps the server text', () => {
    setCurrentLanguage('de')
    expect(localizeError(err({ status: 400, detail: 'Mystery', code: 'brand_new' })).message).toBe('Mystery')
  })
})

describe('the twin throws the same codes as the server', () => {
  it('notFound', () => {
    const e = notFound('Session exercise')
    expect(e).toBeInstanceOf(LocalApiError)
    expect(e.code).toBe('not_found')
    expect(e.params).toEqual({ what: 'session_exercise' })
    expect(e.detail).toBe('Session exercise not found')
  })

  it('settings rules', () => {
    expect(settingsSaveError({ training_experience: '1to3' }, { goal_pct_per_week: -1.0 }).code).toBe('goal_needs_veteran')
    expect(settingsSaveError({}, { training_days_per_week: 7 }).code).toBe('days_needs_veteran')
    expect(settingsSaveError({}, { calorie_floor: 1500 })).toMatchObject({ code: 'calorie_min', params: { min: 1600 } })
    expect(settingsSaveError({}, { training_days_per_week: 9 })).toMatchObject({ code: 'invalid', params: { fields: ['training_days_per_week'] } })
  })
})

describe('apiFetch', () => {
  it('translates a coded server error and a lost connection', async () => {
    vi.resetModules()
    vi.doMock('../local/mode', () => ({ isLocalFirst: () => false }))
    vi.doMock('../lib/supabase', () => ({ getAccessToken: async () => null }))
    const i18n = await import('./index')
    const { apiFetch } = await import('../lib/api')
    await i18n.loadLanguage('pt-BR')   // a fresh copy of the module: nothing loaded yet
    i18n.setCurrentLanguage('pt-BR')
    globalThis.fetch = vi.fn(async () => new Response(
      JSON.stringify({ detail: 'Exercise name already exists', code: 'exercise_exists', params: {} }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    ))
    await expect(apiFetch('/api/exercises', { method: 'POST', body: '{}' }))
      .rejects.toMatchObject({ status: 409, message: 'Você já tem um exercício com esse nome.', detail: 'Exercise name already exists' })

    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    await expect(apiFetch('/api/exercises')).rejects.toMatchObject({ code: 'network', message: expect.stringMatching(/conexão/) })
    i18n.setCurrentLanguage('en')
    vi.doUnmock('../local/mode'); vi.doUnmock('../lib/supabase')
  })
})
