// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import ErrorBoundary from './ErrorBoundary'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('shows a message and a way on instead of a blank page', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Broken = () => { throw new Error('boom') }
  render(<ErrorBoundary><Broken /></ErrorBoundary>)
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(screen.getByRole('button')).toBeTruthy()
})

it('stays out of the way otherwise', () => {
  render(<ErrorBoundary><p>fine</p></ErrorBoundary>)
  expect(screen.getByText('fine')).toBeTruthy()
})
