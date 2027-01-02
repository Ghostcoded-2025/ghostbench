# Comparability and versioning

Ghostbench scores are comparable **only within one suite version**.

## VERSION file

The repo root `VERSION` file (semver, e.g. `1.1.0`) tags the entire task suite. When publishing results, always record `suite_version` in `scorecard/scores.csv`.

## Fixed run conditions (suite 1.1+)

Report scores only when these match across compared runs:

| Condition | Rule |
|-----------|------|
| Environment | Same **environment class** (e.g. Cursor Cloud Agent Ubuntu image documented in the run record) |
| Wall clock | **60 minutes** maximum per task attempt (hard stop) |
| Attempts | **3 independent runs** per model per task; publish the **median** total for that task |
| Reasoning | Record the model **reasoning / thinking** setting (on/off and level if applicable) |
| Cost | Record **tokens and USD cost** when the provider exposes them |

See `runs/_template/RUN.md` for the fields to capture.

## Frozen prompts

Each task’s `prompt.md` is frozen for a given `VERSION`. If you change any `prompt.md` (wording, requirements, or scope), you **must** bump `VERSION` (at minimum the minor component for material requirement changes).

`meta.json` in each task includes `"suite": "<VERSION>"` and ties the prompt to that suite.

## Local enforcement

```bash
./scripts/verify-frozen-prompts.sh
```

Maintainers run this before tagging or merging prompt changes. This public repo has **no GitHub Actions** in v1.1.

## Scoring v1.1 (10 points per task per run)

| Dimension | Points | Source |
|-----------|--------|--------|
| Automated | 0–7 | Private **ghostbench-judge** CLI (`automated` field maps 1:1 from judge report) |
| Polish | 0–2 | Human judge |
| Efficiency | 0–1 | Time/cost vs thresholds in judge docs |

Leaderboard rows use the **median** of three runs’ totals per task.

## What can change without a VERSION bump

- Starters (bug fixes, dependency bumps) **only if** they do not alter what the prompt asks the model to do.
- Documentation, scripts, scorecard formatting (non-weight changes).
- Reference snapshots (with updated `meta.json` `reference_commit`).

## What requires a VERSION bump

- Any edit to `tasks/*/prompt.md`.
- Adding or removing acceptance objectives that affect scoring.
- Changing scoring rubric weights (e.g. 1.0 → 1.1).