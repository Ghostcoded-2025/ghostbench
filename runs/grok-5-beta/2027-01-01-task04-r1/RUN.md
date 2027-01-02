# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 04-bug-hunt |
| **Run index** | 1 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 (run folder date; clock times below are UTC) |
| **Environment class** | Cursor Cloud Agent Ubuntu (24.04.5, Node 24.24.0) |
| **Reasoning setting** | on, high |
| **Start** | 2027-01-02T00:28:31Z |
| **End (build)** | 2027-01-02T00:29:13Z |
| **End (with evidence)** | 2027-01-02T00:30:14Z |
| **Wall time** | 42s to a finished deliverable; 103s including evidence capture and packaging (cap 60 min) |
| **Tokens** | not available |
| **Cost** | not available |
| **Output** | `runs/grok-5-beta/2027-01-01-task04-r1/output/` (app root) |
| **Judge report** | pending (private judge) |

## Summary

Fixed all five reported bugs in the invoice calculator with small edits to `src/lib/invoiceMath.js` and `src/App.vue`:

1. Line total is now quantity × unit price (it added one extra unit).
2. Remove deletes the clicked row (it deleted the next row for all but the last).
3. Discount is subtracted from the subtotal (it was added).
4. Tax applies to the discounted amount (it applied to the full subtotal).
5. A cleared or invalid quantity counts as 0 (it produced NaN).

Added `FIXES.md` and three regression tests covering the discount, tax, and cleared-quantity bugs. All three fail on the original code. After the fixes, `npm test` passes (4/4) and `npm run build` passes. A scripted browser check confirmed the totals and middle-row removal in the UI.

Setup note: the checkout was stale and `./scripts/prepare-run.sh 04` was rejected, so main was fetched and `04-bug-hunt` was used. That time is included above.

## Known issues

- The line-total and row-removal bugs have no dedicated test, since the prompt asked for three. A line-total regression would still fail the `grandTotal` tests. Row removal was checked only in the browser.
- The UI still shows only the grand total. The prompt mentions subtotal, discount, and tax, but the starter never displayed them and the UI structure was left unchanged.
- Rows still use the array index as the Vue key. This works with the bound inputs but is less robust than a stable id.
- Out-of-range inputs (negative values, discount over 100%) are accepted, and amounts are not rounded to cents before summing.
- The displayed total goes stale after edits until Calculate is clicked again, as in the starter.

## Automated judge

| Check group | Pass? | Notes |
|-------------|-------|-------|
| (from judge markdown) | | |

**Automated score (0–7):**

## Human scores

| Dimension | Score |
|-----------|-------|
| Polish (0–2) | |
| Efficiency (0–1) | |

## Screenshots

- `./screenshots/fixes.png`: rendered `FIXES.md` (copy in this folder)
- `./screenshots/tests-passing.png`: passing test output (raw text in `test-output.txt`)
- `./screenshots/tests-before-after.png`: the same tests on the original and fixed code (the "before" panel trims stack traces)
- `./screenshots/fixed-*.png` and `./screenshots/original-*.png`: the same steps in both versions. Three lines at 20% discount and 10% tax, then remove the middle "Gadget" row, then add a line with a blank quantity.
- `./video/invoice-demo.mp4`: 15s clip of those steps in the fixed app
