// @vitest-environment jsdom
/**
 * New-account intro — the save flow (code-review regressions):
 *  - on iOS everything is saved BEFORE the Apple Health screen, whose
 *    Shortcut link leaves the app (iOS may reload it on return);
 *  - a retry after a failed save re-sends the current weight (an upsert);
 *  - once the Upper/Lower routines were created, the card locks.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = []
let failSettings = 0
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url, opts = {}) => {
    calls.push({ url, method: opts.method, body: opts.body && JSON.parse(opts.body) })
    if (url === '/api/settings' && failSettings > 0) { failSettings -= 1; throw new Error('Network down') }
    return {}
  }),
}))
let ios = true
vi.mock('./health/HealthSync', () => ({ isIOS: () => ios }))
vi.mock('../lib/env', () => ({ HEALTH_SHORTCUT_URL: 'https://www.icloud.com/shortcuts/test' }))

import Onboarding from './Onboarding'

const click = name => fireEvent.click(screen.getByRole('radio', { name: new RegExp(name) }))
const cta = () => screen.getByRole('button', { name: /^(Continue|Finish|Save and continue|Done|Saving…)$/ })
const cont = () => fireEvent.click(cta())
const type = v => fireEvent.change(screen.getByRole('textbox'), { target: { value: v } })
const flush = () => act(() => new Promise(r => setTimeout(r, 0)))

/** Answer every question up to Your plan ("not sure" days → Upper/Lower card). */
function answerToPlan(weight = '80') {
  cont()   // all three areas start on
  click('Lose fat'); cont()
  click('Lose fat'); cont()
  click('1–3 years'); cont()
  click('−0.5% a week'); cont()
  click('I’m not sure'); cont()
  click('Male'); cont()
  type('25'); cont()
  type('180'); cont()
  type(weight); cont()
  fireEvent.click(screen.getByRole('checkbox', { name: /Vegetarian/ })); cont()
  click('No, suggest one'); cont()
}

beforeEach(() => { calls.length = 0; failSettings = 0; ios = true })
afterEach(() => cleanup())

describe('Onboarding save flow', () => {
  it('on iOS saves everything before the Apple Health screen, which has no Back', async () => {
    const onDone = vi.fn()
    render(<Onboarding onDone={onDone} />)
    answerToPlan()
    expect(screen.getByRole('heading', { name: 'Your plan' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await flush()
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
      'POST /api/health/weight', 'POST /api/generator/apply', 'PUT /api/settings',
    ])
    expect(calls[2].body).toMatchObject({ calorie_target: 2360, goal_pct_per_week: -0.5, protein_g_per_kg: 2, onboarded: true, dietary_prefs: ['vegetarian'] })
    expect(screen.getByText('Connect Apple Health')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(onDone).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('elsewhere, Finish on Your plan saves and hands off', async () => {
    ios = false
    const onDone = vi.fn()
    render(<Onboarding onDone={onDone} />)
    answerToPlan()
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    await flush()
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('areas can be switched off, but not the last one; Diet off skips its question', async () => {
    ios = false
    const onDone = vi.fn()
    render(<Onboarding onDone={onDone} />)
    const area = name => screen.getByRole('checkbox', { name: new RegExp(name) })
    fireEvent.click(area('^Diet')); fireEvent.click(area('^Health')); fireEvent.click(area('^Training'))
    expect(area('^Training').getAttribute('aria-checked')).toBe('true')
    cont()
    click('Lose fat'); cont()
    click('Lose fat'); cont()
    click('1–3 years'); cont()
    click('−0.5% a week'); cont()
    click('^4 days'); cont()
    click('Male'); cont()
    type('25'); cont()
    type('180'); cont()
    type('80'); cont()
    click('No, suggest one'); cont()
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    await flush()
    expect(calls.at(-1).body.enabled_areas).toEqual(['training'])
    expect(onDone).toHaveBeenCalledWith(['training'])
  })

  it('a retry re-sends the weight edited after a failed save, and locks a created routine', async () => {
    ios = false
    failSettings = 1
    const onDone = vi.fn()
    render(<Onboarding onDone={onDone} />)
    answerToPlan('80')
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    await flush()
    expect(screen.getByRole('alert').textContent).toMatch('Network down')
    expect(onDone).not.toHaveBeenCalled()
    const toggle = screen.getByRole('switch')
    expect(toggle.disabled).toBe(true)
    expect(screen.getByText(/Already created/)).toBeTruthy()

    // back to the weight screen (past calories and diet preferences), change it, return to the plan
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    type('78,5'); cont()
    cont()
    cont()
    calls.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    await flush()
    expect(calls.find(c => c.url === '/api/health/weight').body.weight_kg).toBe(78.5)
    expect(onDone).toHaveBeenCalledOnce()
  })
})
