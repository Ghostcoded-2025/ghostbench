# Task 04 — planted bugs (MAINTAINER ONLY)

Do **not** share this file with benchmark models. Symptoms are in `tasks/04-bug-hunt/prompt.md`.

| # | Symptom (prompt) | Location | Bug |
|---|------------------|----------|-----|
| 1 | Wrong line totals | `src/lib/invoiceMath.js` `lineTotal` | Uses `price + quantity` instead of `price * quantity` |
| 2 | Wrong row removed | `src/App.vue` `removeLine` | Uses `splice(index + 1, 1)` instead of `splice(index, 1)` |
| 3 | Discount mismatch | `src/lib/invoiceMath.js` `grandTotal` | Applies discount as flat amount equal to discount **percent** value, not percent of subtotal |
| 4 | Tax too high with discount | `src/lib/invoiceMath.js` `grandTotal` | Tax computed on full subtotal before discount |
| 5 | NaN on empty quantity | `src/lib/invoiceMath.js` `parseQty` | Returns `NaN` for empty string; not coerced before math |

## Repro hints

1. qty=3, price=10 → shows 13 not 30
2. Three lines; remove middle → bottom line disappears
3. subtotal 100, discount 10% → subtracts 10 dollars correctly by accident at 10% but at 20% subtracts 20 not 20% of 100... actually bug 3: subtracts `discountPercent` as dollars: 10% → subtract 10 from 100 = 90 (looks ok) but prompt says "does not match finance" - for 15% subtracts 15 not 15% of subtotal when subtotal is not 100 fails
4. 100 subtotal, 10% discount, 10% tax: tax on 100 = 10, should be on 90 = 9
5. Add line, set qty blank, calculate → NaN total