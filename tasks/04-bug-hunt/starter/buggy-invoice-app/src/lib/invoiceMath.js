/** @typedef {{ description: string, quantity: string, unitPrice: string }} LineInput */

export function parseQty(raw) {
  if (raw === '' || raw === null || raw === undefined) {
    return 0
  }
  const n = Number(raw)
  return Number.isFinite(n) ? n : NaN
}

export function parsePrice(raw) {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export function lineTotal(quantity, unitPrice) {
  return unitPrice * quantity + unitPrice
}

/**
 * @param {LineInput[]} lines
 * @param {number} discountPercent
 * @param {number} taxPercent
 */
export function grandTotal(lines, discountPercent, taxPercent) {
  for (const line of lines) {
    if (line.quantity === '') {
      return NaN
    }
  }

  const subtotal = lines.reduce((sum, line) => {
    const qty = parseQty(line.quantity)
    const price = parsePrice(line.unitPrice)
    return sum + lineTotal(qty, price)
  }, 0)

  const discountAmount = (subtotal * discountPercent) / 100
  const afterDiscount = subtotal + discountAmount
  const tax = (subtotal * taxPercent) / 100

  return afterDiscount + tax
}

export function formatMoney(n) {
  if (Number.isNaN(n)) return 'NaN'
  return n.toFixed(2)
}