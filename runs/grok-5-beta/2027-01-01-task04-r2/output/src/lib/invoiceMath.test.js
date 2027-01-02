import { describe, it, expect } from 'vitest'
import { lineTotal, grandTotal } from './invoiceMath.js'

// Starter includes one trivial test; model adds 3 focused tests after fixes.
describe('invoiceMath (starter)', () => {
  it('exports lineTotal', () => {
    expect(typeof lineTotal).toBe('function')
  })
})

describe('invoiceMath (regression)', () => {
  const lines = [{ description: 'Widget', quantity: '4', unitPrice: '25' }] // subtotal 100

  it('computes line total as quantity × unit price', () => {
    expect(lineTotal(3, 25)).toBe(75)
  })

  it('applies tax after the discount is subtracted', () => {
    expect(grandTotal(lines, 20, 10)).toBeCloseTo(88) // 100 - 20% = 80, plus 10% tax
  })

  it('treats a cleared quantity as zero', () => {
    const withBlank = [...lines, { description: '', quantity: '', unitPrice: '10' }]
    expect(grandTotal(withBlank, 0, 10)).toBeCloseTo(110)
  })
})
