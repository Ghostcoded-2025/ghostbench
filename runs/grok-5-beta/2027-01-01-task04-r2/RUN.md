# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 04-bug-hunt |
| **Run index** | 2 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 (run label; actual UTC start was 2027-01-02) |
| **Environment class** | Cursor Cloud Agent Ubuntu (24.04, Node 24.24.0, npm 10.9.9) |
| **Reasoning setting** | on, high |
| **Start (UTC)** | 2027-01-02T00:31:39Z |
| **End (UTC)** | 2027-01-02T00:33:29Z |
| **Wall time** | 1m 50s (cap 60 min). Fixes, tests and build were done at 00:32:22Z (43s); the rest was evidence capture and submission. |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task04-r2/output/` |
| **Judge report** | Pending (private judge) |

## Summary

Fixed the five reported bugs in the invoice calculator with small edits to `src/lib/invoiceMath.js` and `src/App.vue`, kept the UI unchanged, and documented each fix in `FIXES.md`:

1. Line total is now quantity × unit price (it added an extra unit).
2. Remove now deletes the clicked row (it deleted the next one).
3. Discount is subtracted (it was added).
4. Tax is calculated after the discount (it used the pre-discount subtotal).
5. A cleared quantity counts as 0 (it made the total `NaN`).

Added three regression tests covering bugs 1, 4 and 5. The tax test also fails if the discount is added. All three failed on the original code (`test-before.txt`) and pass now (`test-output.txt`). `npm run build` passes (`build-output.txt`). All five scenarios were also exercised in headless Chrome (`ui-check.txt`).

Setup notes: the local checkout was stale and had to be fetched, and `prepare-run.sh 04` was rejected, so the task id `04-bug-hunt` came from the runbook usage line.

## Known issues

- The UI still shows only the grand total. The prompt intro mentions subtotal, discount and tax, and `style.css` has unused `.totals` styles, but no breakdown was added because it was not one of the five symptoms and the prompt asked to keep the same UI structure.
- The row-removal fix has no automated test; it was checked only in the browser.
- `parseQty` still returns `NaN` for non-numeric strings. The number input in the UI cannot produce one.
- No clamping of negative values or discounts over 100%, and no per-line rounding to cents.
- The displayed total stays stale after edits until Calculate is clicked again, as in the starter.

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

- `./FIXES.md` and `./screenshots/fixes-md.png`
- `./screenshots/tests-passing.png` and `./screenshots/tests-before.png`
- `./screenshots/bug1-line-total.png` through `bug5-cleared-qty.png`: original and fixed app side by side
- `./video/before-after.mp4`: 23s before/after walkthrough assembled from captured frames
