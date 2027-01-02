# Fixes

## 1. Wrong line totals
`lineTotal` in `src/lib/invoiceMath.js` returned `unitPrice * quantity + unitPrice`, which added one extra unit to every line. It now returns `quantity * unitPrice`.

## 2. Remove deletes the wrong row
`removeLine` in `src/App.vue` spliced `index + 1` for every row except the last, so it deleted the row below the one clicked. It now always splices `index`, removing the clicked row.

## 3. Discount applied incorrectly
`grandTotal` computed `afterDiscount` as `subtotal + discountAmount`, so a discount raised the total. It now subtracts the discount: `subtotal - discountAmount`.

## 4. Tax too high with a discount
`grandTotal` calculated tax on the full `subtotal`, even when a discount applied. Tax is now calculated on `afterDiscount`.

## 5. Cleared quantity produces NaN
`grandTotal` returned `NaN` as soon as any line had an empty quantity, and `parseQty` returned `NaN` for non-numeric input. The early return is gone, and `parseQty` now treats empty or invalid quantities as `0`, matching `parsePrice`.
