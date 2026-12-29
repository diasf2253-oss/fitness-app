// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'

let recent = []
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn(async () => recent) }))
vi.mock('../../lib/foodSearch', async real => ({ ...(await real()), loadDatabase: async () => [] }))
vi.mock('../../lib/scan/openFoodFacts', () => ({ lookupBarcode: vi.fn() }))
vi.mock('../scan/BarcodeScanner', () => ({ default: ({ onCode }) => <button onClick={() => onCode('123')}>read it</button> }))
import { lookupBarcode } from '../../lib/scan/openFoodFacts'
import AddFood from './AddFood'

Element.prototype.animate ??= () => ({ cancel() {}, set onfinish(fn) { fn() } })
window.matchMedia ??= () => ({ matches: false })
afterEach(cleanup)
const oats = { key: 'c_1', name: 'My oats', kcal: 400, protein_g: 10, carbs_g: 60, fat_g: 9 }

it('a late barcode answer doesn’t replace what the user moved on to', async () => {
  let answer
  lookupBarcode.mockReturnValue(new Promise(r => { answer = r }))
  render(<AddFood meal="lunch" onAdd={() => {}} onClose={() => {}} />)
  fireEvent.click(await screen.findByText('Scan barcode'))
  fireEvent.click(await screen.findByText('read it'))
  fireEvent.click(await screen.findByText('Just numbers'))
  await act(async () => answer({ name: 'Cereal', kcal: 370, serving: '30 g' }))
  expect(screen.queryByText('Cereal')).toBeNull()
  expect(screen.getByLabelText('Calories (kcal)')).toBeTruthy()
})

it('a corrected food of your own is logged with its new values', async () => {
  recent = [{ id: 'e1', name: 'My oats', grams: 80, meal: 'lunch', source: 'custom', source_id: 'c_1', nutrients: { kcal: 40 } }]
  const onAdd = vi.fn()
  render(<AddFood meal="lunch" customFoods={[oats]} onAdd={onAdd} onClose={() => {}} />)
  fireEvent.click(await screen.findByText('My oats'))
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await vi.waitFor(() => expect(onAdd).toHaveBeenCalled())
  expect(onAdd.mock.calls[0][0]).toMatchObject({ grams: 80, nutrients: { kcal: 400 } })
})
