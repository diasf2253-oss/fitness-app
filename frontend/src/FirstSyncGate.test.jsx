// @vitest-environment jsdom
/** FirstSyncGate — holds the opening screen until the first sync settles. */
import { act, cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

let localFirst = true
let release
vi.mock('./local/mode', () => ({ isLocalFirst: () => localFirst }))
const letGo = vi.fn()
const holdSplash = vi.fn(() => letGo)
vi.mock('./components/loading/splash', () => ({
  SplashHold: () => { React.useEffect(holdSplash, []); return null },
  settleSplash: () => {}, splashSteps: () => {},
}))
vi.mock('./local/sync', () => ({
  ensureFirstSync: vi.fn(() => new Promise(r => { release = r })),
}))

const { FirstSyncGate } = await import('./App')
const { ensureFirstSync } = await import('./local/sync')

afterEach(() => { cleanup(); localFirst = true; vi.clearAllMocks() })

const renderGate = () => render(
  <MemoryRouter><FirstSyncGate user={{ id: 5 }}><p>the app</p></FirstSyncGate></MemoryRouter>,
)

describe('<FirstSyncGate>', () => {
  it('keeps the opening screen until the first sync settles, then shows the app', async () => {
    renderGate()
    expect(holdSplash).toHaveBeenCalledTimes(1)
    expect(letGo).not.toHaveBeenCalled()
    expect(screen.queryByText('the app')).toBeNull()
    expect(ensureFirstSync).toHaveBeenCalledWith(5)
    await act(async () => { release('synced') })
    expect(letGo).toHaveBeenCalledTimes(1)
    expect(screen.getByText('the app')).toBeTruthy()
  })

  it('opens the app even when the first sync times out or fails', async () => {
    renderGate()
    await act(async () => { release('timeout') })
    expect(screen.getByText('the app')).toBeTruthy()
  })

  it('does nothing in server mode (no local copy to fill)', () => {
    localFirst = false
    renderGate()
    expect(screen.getByText('the app')).toBeTruthy()
    expect(ensureFirstSync).not.toHaveBeenCalled()
  })
})
