# Ghostbench runbook

Operator guide for recording a fair, comparable model run.

## Before you start

1. Confirm `VERSION` at repo root matches the suite you are scoring (see [COMPARABILITY.md](./COMPARABILITY.md)).
2. Run `./scripts/verify-frozen-prompts.sh` locally; it must pass.
3. Do **not** give the model anything under `maintainer/` (planted bug answers, judge-only notes).

## New run

```bash
./scripts/new-run.sh <model-slug> <task-id>
# Example: ./scripts/new-run.sh grok-5 03-mini-client-app
```

This creates `runs/<date>-<model>-<task>/` from `runs/_template/`.

## What the model sees

In a **fresh** session, provide only:

- `tasks/<task-id>/prompt.md`
- Everything under `tasks/<task-id>/starter/` (if the task has a starter)

Do not paste acceptance checklists, rubrics, or other tasks unless the prompt explicitly allows it.

## During the run

- Note wall-clock start/end.
- Note token cost if your provider exposes it.
- Let the model work without steering beyond clarifying ambiguities in the frozen prompt.

## After the run

1. Fill `runs/.../RUN.md` (model, date, wall time, cost, output commit SHA or path).
2. Capture screenshots required by the task (see task `acceptance.md`). For task 01: wave 1, wave 5 boss, game over.
3. Complete the judge sheet in `scorecard/judges/` (copy template if needed).
4. Score with `./scripts/score-run.sh` and append a row to `scorecard/scores.csv`.
5. Commit run artifacts you intend to keep (RUN.md, screenshots). Video stays local/gitignored.

## Task-specific notes

| Task | Starter location | Maintainer-only |
|------|------------------|-----------------|
| 01 | `tasks/01-clonewars-fps/starter/` (+ read-only reference) | — |
| 02 | `tasks/02-blender-scene/starter/` | — |
| 03 | `tasks/03-mini-client-app/starter/` | — |
| 04 | `tasks/04-bug-hunt/starter/buggy-invoice-app/` | **Never** share `maintainer/bugs/PLANTED.md` |