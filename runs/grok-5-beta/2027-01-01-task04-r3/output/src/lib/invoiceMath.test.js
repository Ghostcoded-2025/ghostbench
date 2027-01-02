import { describe, it, expect } from 'vitest'
import { lineTotal, grandTotal } from './invoiceMath.js'

// Starter includes one trivial test; model adds 3 focused tests after fixes.
describe('invoiceMath (starter)', () => {
  it('exports lineTotal', () => {
    expect(typeof lineTotal).toBe('function')
  })
})
describe('invoiceMath fixes', () => {
  const lines = [{ description: 'Widget', quantity: '2', unitPrice: '50' }]

  it('computes a line total as quantity times unit price', () => {
    expect(lineTotal(3, 25)).toBe(75)
  })

  it('subtracts the discount percentage from the subtotal', () => {
    expect(grandTotal(lines, 10, 0)).toBeCloseTo(90)
  })

  it('applies tax to the discounted subtotal', () => {
    expect(grandTotal(lines, 50, 10)).toBeCloseTo(55)
  })
})
