# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 04-bug-hunt |
| **Run index** | 3 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (Node 24.24, npm 10.9) |
| **Reasoning setting** | on, high |
| **Start (UTC)** | 2027-01-02T00:31:42Z |
| **End (UTC)** | 2027-01-02T00:34:10Z |
| **Wall time** | 2m 28s (2.5 minutes) (cap 60) |
| **Tokens** | not available |
| **Cost** | not available |
| **Output** | `runs/grok-5-beta/2027-01-01-task04-r3/output/` |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Fixed all five reported bugs in the invoice calculator with small edits to `src/lib/invoiceMath.js` and `src/App.vue`. The UI template, dependencies, and exported function signatures are unchanged. `FIXES.md` explains each cause and fix.

1. `lineTotal` no longer adds an extra unit price.
2. `removeLine` removes the clicked row.
3. The discount is subtracted from the subtotal.
4. Tax is calculated on the discounted subtotal.
5. A cleared quantity counts as 0. `parseQty` also returns 0 for non-numeric input.

Added three Vitest tests covering bugs 1, 3, and 4. All three failed on the original code (`test-before.txt`), and each one fails when its own bug is reintroduced alone. `npm test` passes 4/4 and `npm run build` passes (`test-output.txt`).

A throwaway Playwright script, kept outside the deliverable, ran all five scenarios in headless Chrome against the original and fixed apps:

| Scenario | Original | Fixed |
|----------|----------|-------|
| 3 x $25 | $100.00 | $75.00 |
| Remove middle row "Gadget" of Widget, Gadget, Gizmo | Widget, Gadget | Widget, Gizmo |
| $100, 10% discount | $220.00 | $90.00 |
| $100, 50% discount, 10% tax | $320.00 | $55.00 |
| Cleared quantity on a second line | $NaN | $27.50 |

No blockers. `./scripts/prepare-run.sh 04` rejected the short id, so I used `04-bug-hunt` from the runbook. Wall time includes evidence capture and packaging.

## Known issues

- Bugs 2 and 5 have no committed regression test, because the prompt asked for three. They were checked only in the browser.
- The discount and tax tests use fixed expected totals, so they also fail if `lineTotal` regresses.
- The prompt describes seeing subtotal, discount, tax, and grand total, and `style.css` has unused `.totals` rules. The starter UI shows only the grand total, and I left it that way to stay within the five bugs.
- Rows still use the array index as the Vue key. This works with the controlled inputs here.
- Out-of-range input is not validated: negative quantities and discounts above 100% are accepted. A non-numeric discount or tax passed directly to `grandTotal` still yields `NaN`.
- Money math uses plain floating point, rounded only for display.
- The displayed total stays stale after edits until "Calculate total" is clicked again, as in the starter.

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

- `./screenshots/before-after.png`: all five scenarios, original vs fixed
- `./screenshots/fixes.png`: rendered `FIXES.md`
- `./screenshots/tests-passing.png`: passing tests and build
- `./screenshots/tests-before-fix.png`: the new tests failing on the original code
- `./screenshots/1-line-total.png` through `./screenshots/5-cleared-qty.png`: each fix in the app
- `./video/five-fixes-demo.mp4`: 29-second walkthrough of the five fixes and the test output
