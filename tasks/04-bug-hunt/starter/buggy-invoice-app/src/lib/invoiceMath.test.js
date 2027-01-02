import { describe, it, expect } from 'vitest'
import { lineTotal } from './invoiceMath.js'

// Starter includes one trivial test; model adds 3 focused tests after fixes.
describe('invoiceMath (starter)', () => {
  it('exports lineTotal', () => {
    expect(typeof lineTotal).toBe('function')
  })
})