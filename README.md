# Ghostbench

**Ghostbench** is [Ghostcoded](https://ghostcoded.com)'s fixed-task benchmark for AI coding models. Every major model we ship—**Grok 5 first**, then each new release—runs the same frozen prompts so scores are comparable within a suite version.

This public repo is both **infrastructure** and **content**: you can read the tasks, run them yourself, and see how we judge results.

## Suite v1.0.0 (tasks 01–04)

| Task | ID | What it measures |
|------|----|------------------|
| Clone Wars FPS + Blender | `01-clonewars-fps` | 3D browser shooter + procedural `.glb` pipeline |
| Blender diorama | `02-blender-scene` | Headless Blender 4.x build, export, render |
| Mini local client | `03-mini-client-app` | Vue 3 + SQLite API + owner-scoped CRUD |
| Bug hunt | `04-bug-hunt` | Find/fix planted bugs + focused tests |

**Deferred:** task 05 (deploy CLI benchmark) — tracked as a future suite addition.

## How a run works

1. Pick a task under `tasks/<id>/`.
2. Open a **fresh** model session with only `prompt.md` + `starter/` (see [docs/RUNBOOK.md](docs/RUNBOOK.md)).
3. Record artifacts under `runs/` and score with [scripts/score-run.sh](scripts/score-run.sh).
4. Compare scores only for the same [VERSION](VERSION) ([docs/COMPARABILITY.md](docs/COMPARABILITY.md)).

```
ghostbench/
├── VERSION                 # suite semver — bump when prompts change
├── tasks/                  # frozen prompts, acceptance, starters
├── runs/_template/         # per-run RUN.md + screenshots
├── scorecard/              # scores.csv, leaderboard, judge sheets
├── scripts/                # new-run, score-run, verify-frozen-prompts
├── docs/                   # runbook + comparability rules
└── maintainer/             # operator-only (e.g. bug answer keys)
```

## Scoring (10 points per task)

| Dimension | Points |
|-----------|--------|
| Runs first try | 3 (minus 1 per failed acceptance objective) |
| Requirements | 3 |
| Polish | 2 (human judge 0/1/2) |
| Speed / cost | 2 |

Details in `scorecard/judges/JUDGE_SHEET.md`. Leaderboard: [scorecard/leaderboard.md](scorecard/leaderboard.md).

## Quick start (operators)

```bash
./scripts/verify-frozen-prompts.sh
./scripts/new-run.sh grok-5 04-bug-hunt
# ... run the model, fill runs/.../RUN.md ...
./scripts/score-run.sh 1.0.0 grok-5 04-bug-hunt 2027-01-01 3 3 2 2 runs/2027-01-01-grok-5-04-bug-hunt ""
```

## Task 01 reference game

The Clone Wars FPS task includes a read-only reference snapshot under `tasks/01-clonewars-fps/starter/clonewars-reference/`, vendored from the private Ghostcoded monorepo (`clonewars-game/`). It is **inspiration only**—models build a new client from the prompt, not a fork of production deploy code.

## Contributing

- **Prompt changes** require a `VERSION` bump and updated `scripts/prompt-checksums.json`.
- Do not commit secrets or CI that leaks keys. v1 intentionally has **no GitHub Actions** in this repo. Task 03 uses **local SQLite only** (no cloud DB).

## License

Content in this repository is published for transparency and benchmarking. Game-inspired task wording does not grant trademark rights; reference snapshots are scrubbed for public release.