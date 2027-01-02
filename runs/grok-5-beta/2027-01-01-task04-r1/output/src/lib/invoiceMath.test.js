import { describe, it, expect } from 'vitest'
import { lineTotal, grandTotal } from './invoiceMath.js'

// Starter includes one trivial test; model adds 3 focused tests after fixes.
describe('invoiceMath (starter)', () => {
  it('exports lineTotal', () => {
    expect(typeof lineTotal).toBe('function')
  })
})
describe('invoiceMath (regressions)', () => {
  const lines = [{ description: 'Widget', quantity: '2', unitPrice: '50' }]

  it('subtracts the discount from the subtotal', () => {
    expect(grandTotal(lines, 20, 0)).toBeCloseTo(80)
  })

  it('applies tax to the discounted amount', () => {
    expect(grandTotal(lines, 20, 10)).toBeCloseTo(88)
  })

  it('treats a cleared quantity as zero', () => {
    const withBlank = [...lines, { description: '', quantity: '', unitPrice: '5' }]
    expect(grandTotal(withBlank, 0, 0)).toBe(100)
  })
})
