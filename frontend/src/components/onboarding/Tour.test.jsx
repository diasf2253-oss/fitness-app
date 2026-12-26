// @vitest-environment jsdom
/** The tour component: steps forward/back, Done and Skip both close it. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Tour from './Tour'
import { tourSteps } from './tourLogic'

afterEach(cleanup)

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))

describe('Tour', () => {
  it('walks every stop, Back works, Done closes', () => {
    const onClose = vi.fn()
    render(<Tour onClose={onClose} />)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText(`1 of ${tourSteps(true).length}`)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    next()
    expect(screen.getByRole('heading', { name: 'This area’s pages' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'Switch area' })).toBeTruthy()
    for (let i = 1; i < tourSteps(true).length; i++) next()
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Skip tour' })).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Skip and Escape close it straight away', () => {
    const onClose = vi.fn()
    render(<Tour onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('spotlights the visible nav link for the current stop', () => {
    const link = document.createElement('a')
    link.setAttribute('data-tour', 'switch')
    link.getBoundingClientRect = () => ({ top: 790, left: 0, width: 78, height: 54 })
    document.body.appendChild(link)
    const { container } = render(<Tour onClose={() => {}} />)
    const spot = container.querySelector('.tour-spot')
    expect(spot).toBeTruthy()
    expect(spot.style.top).toBe('784px')    // 790 − 6px padding
    link.remove()
  })
})
