// @vitest-environment jsdom
/** RankSpotlight — tap toggles the floating card; outside tap / Escape close it. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import RankSpotlight, { LpBar, RankHover } from './RankSpotlight'

afterEach(cleanup)

function setup() {
  render(
    <div>
      <p>outside</p>
      <RankSpotlight tier="Gold" division="II" color="#e3b341" label="Gold II — show details">
        <span>card body</span>
      </RankSpotlight>
    </div>,
  )
  return screen.getByRole('button', { name: 'Gold II — show details' })
}

describe('<RankSpotlight>', () => {
  it('opens on tap and closes on a second tap', () => {
    const btn = setup()
    expect(screen.queryByText('card body')).toBeNull()
    fireEvent.click(btn)
    expect(screen.getByText('card body')).toBeTruthy()
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(btn.className).toContain('is-active')
    fireEvent.click(btn)
    expect(screen.queryByText('card body')).toBeNull()
  })

  it('closes on a tap anywhere else, but not on a tap inside the card', () => {
    const btn = setup()
    fireEvent.click(btn)
    fireEvent.pointerDown(screen.getByText('card body'))
    expect(screen.getByText('card body')).toBeTruthy()
    fireEvent.pointerDown(screen.getByText('outside'))
    expect(screen.queryByText('card body')).toBeNull()
  })

  it('closes on Escape', () => {
    fireEvent.click(setup())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('card body')).toBeNull()
  })

  it('LpBar clamps to 0–100', () => {
    render(<LpBar value={140} color="#fff" />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
  })
})

describe('<RankHover> (Tiers row)', () => {
  it('draws the full-detail emblem with the hover classes but nothing clickable', () => {
    const { container } = render(<RankHover tier="Titan" division="I" color="#e2556a" size={52} />)
    expect(screen.getByRole('img', { name: 'Titan I' })).toBeTruthy()
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('.rank-spot-btn .rank-spot-lift')).toBeTruthy()
    expect(container.querySelector('.rank-spot-glow')).toBeTruthy()
    // full detail (52px ≥ 48): Titan's glowing edge layers are drawn; no shimmer here
    expect(container.querySelectorAll('svg path').length).toBeGreaterThan(8)
    expect(container.querySelector('.rank-shimmer')).toBeNull()
  })
})
