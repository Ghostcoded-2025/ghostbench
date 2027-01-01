# Task 04 — Bug hunt (invoice calculator)

The app in `starter/buggy-invoice-app/` is a small invoice **line-item total calculator**. Users add lines (description, quantity, unit price), optional **discount %**, and **tax %**, then see subtotal, discount, tax, and grand total.

## Symptoms (reported by QA)

1. Line totals look wrong when quantity is greater than 1.
2. Removing a middle line sometimes deletes the wrong row.
3. Discount percent does not match what finance expects on the final total.
4. Tax seems high when a discount is applied.
5. Adding a line then clearing quantity before calculate shows `NaN` or breaks the total.

## Your job

1. Fix **all five** issues in application code.
2. Add `FIXES.md` in the app root: one short paragraph per bug (cause + fix).
3. Add **3 focused automated tests** that would have caught three of these bugs.
4. Ensure `npm test` passes and `npm run build` still passes.

Do not rewrite as a different product; keep the same UI structure.