# Fixes

## 1. Wrong line totals

`lineTotal` in `src/lib/invoiceMath.js` returned `unitPrice * quantity + unitPrice`, charging one extra unit on every line. It now returns `quantity * unitPrice`.

## 2. Remove deletes the wrong row

`removeLine` in `src/App.vue` spliced at `index + 1` for every row except the last, so clicking Remove deleted the row below. It now always splices at `index`, removing the row that was clicked.

## 3. Discount applied incorrectly

`grandTotal` added the discount to the subtotal (`subtotal + discountAmount`), so a discount raised the total. It now subtracts it (`subtotal - discountAmount`).

## 4. Tax too high with a discount

`grandTotal` calculated tax on the pre-discount `subtotal`. Tax is now calculated on `afterDiscount`, so customers are taxed only on what they pay.

## 5. NaN after clearing a quantity

`grandTotal` returned `NaN` as soon as any line had an empty quantity, before `parseQty` could handle it. That early return is gone, so `parseQty` treats a cleared quantity as 0 and the line adds nothing to the total.
