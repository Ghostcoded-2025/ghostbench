# Comparability and versioning

Ghostbench scores are comparable **only within one suite version**.

## VERSION file

The repo root `VERSION` file (semver, e.g. `1.0.0`) tags the entire task suite. When publishing results, always record `suite_version` in `scorecard/scores.csv`.

## Frozen prompts

Each task’s `prompt.md` is frozen for a given `VERSION`. If you change any `prompt.md` (wording, requirements, or scope), you **must** bump `VERSION` (at minimum the minor component for material requirement changes).

`meta.json` in each task includes `"suite": "<VERSION>"` and a hash or note tying the prompt to that suite.

## Local enforcement

```bash
./scripts/verify-frozen-prompts.sh
```

This script checks that prompt checksums match the recorded values for the current `VERSION`. CI is intentionally omitted for v1; maintainers run this before tagging or merging prompt changes.

## What can change without a VERSION bump

- Starters (bug fixes, dependency bumps) **only if** they do not alter what the prompt asks the model to do.
- Documentation, scripts, scorecard formatting.
- Reference snapshots (with updated `meta.json` `reference_commit`).

## What requires a VERSION bump

- Any edit to `tasks/*/prompt.md`.
- Adding or removing acceptance objectives that affect scoring.
- Changing the scoring rubric weights.