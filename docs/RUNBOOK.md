# Ghostbench runbook

Operator guide for recording a fair, comparable model run (suite **1.1.0**).

## Before you start

1. Confirm `VERSION` at repo root matches the suite you are scoring ([COMPARABILITY.md](./COMPARABILITY.md)).
2. Run `./scripts/verify-frozen-prompts.sh` locally; it must pass.
3. Use the **private** [ghostbench-judge](https://github.com/Ghostcoded-2025/ghostbench-judge) repo for grading and Task 04 answer keys—never commit judge material here.

## Subject isolation

Give the model **only** one task’s materials. Do not hand over acceptance checklists, rubrics, other tasks, or the scorecard.

```bash
./scripts/prepare-run.sh 04-bug-hunt /tmp/ghostbench-subject-04
# Provide /tmp/ghostbench-subject-04/prompt.md and starter/ to the model in a fresh session
```

Equivalent: copy just `tasks/<task-id>/prompt.md` and `tasks/<task-id>/starter/` manually.

## New run (operator artifacts)

```bash
./scripts/new-run.sh <model-slug> <task-id>
# Example: ./scripts/new-run.sh grok-5 03-mini-client-app
```

Repeat **three times** per model per task (`run_index` 1–3). This creates `runs/<date>-<model>-<task>/` (add a suffix if you run multiple attempts the same day).

## During the run

- Start the wall clock; stop at **60 minutes** max per attempt.
- Record reasoning setting, tokens, and cost if available.
- Do not steer beyond clarifying ambiguities in the frozen prompt.

## After the run

1. Fill `runs/.../RUN.md` (environment class, wall time, cost, reasoning, output path).
2. Point the judge at the model output folder:

   ```bash
   node judge/run.mjs --task 01-clonewars-fps --output /path/to/model/build
   ```

3. Save the judge JSON/markdown report under the run folder; link it in scoring.
4. Human scores **polish** (0–2) and **efficiency** (0–1) per [ghostbench-judge docs](https://github.com/Ghostcoded-2025/ghostbench-judge).
5. Append a row with `./scripts/score-run.sh` to `scorecard/scores.csv`.
6. For leaderboard updates, use the **median** of the three `total` values per task.

## Task starters

| Task | Starter |
|------|---------|
| 01 | `tasks/01-clonewars-fps/starter/` (+ read-only reference) |
| 02 | `tasks/02-blender-scene/starter/` |
| 03 | `tasks/03-mini-client-app/starter/` |
| 04 | `tasks/04-bug-hunt/starter/buggy-invoice-app/` |