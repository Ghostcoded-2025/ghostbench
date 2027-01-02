# Fixes

## 1. Wrong line totals when quantity > 1

`lineTotal` in `src/lib/invoiceMath.js` returned `unitPrice * quantity + unitPrice`, adding one extra unit to every line. It now returns `unitPrice * quantity`, so 3 units at $25 total $75.

## 2. Removing a middle line deletes the wrong row

`removeLine` in `src/App.vue` spliced `index + 1` for every row except the last, which deleted the row below the one clicked. It now always calls `lines.splice(index, 1)` and removes the clicked row.

## 3. Discount percent wrong on the final total

`grandTotal` computed `afterDiscount` as `subtotal + discountAmount`, so a discount raised the total. It now subtracts the discount (`subtotal - discountAmount`), so 10% off $100 gives $90 before tax.

## 4. Tax too high when a discount is applied

`grandTotal` calculated tax on the pre-discount `subtotal`. Tax is now calculated on `afterDiscount`, so $100 with a 50% discount and 10% tax is charged $5 tax for a $55 total.

## 5. Cleared quantity shows `NaN`

`grandTotal` returned `NaN` early whenever any line had an empty quantity, bypassing `parseQty`, which already treated `''` as 0. That early return is gone, and `parseQty` now returns 0 for empty or non-numeric input, the same way `parsePrice` does. A line with a cleared quantity contributes $0 and the rest of the invoice still totals.
