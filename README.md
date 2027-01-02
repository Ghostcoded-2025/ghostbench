# Ghostbench

**Ghostbench** is [Ghostcoded](https://ghostcoded.com)'s fixed-task benchmark for AI coding models. Every major model we ship—**Grok 5 first**, then each new release—runs the same frozen prompts so scores are comparable within a suite version.

This **public** repo holds prompts, starters, the operator runbook, and scorecard templates. **Automated grading, hidden tests, and Task 04 answer keys** live in the private companion repo [**ghostbench-judge**](https://github.com/Ghostcoded-2025/ghostbench-judge) so scores cannot be gamed from the benchmark bundle alone.

## Suite v1.1.0 (tasks 01–04)

| Task | ID | What it measures |
|------|----|------------------|
| Clone Wars FPS + Blender | `01-clonewars-fps` | 3D browser shooter + procedural `.glb` pipeline |
| Blender diorama | `02-blender-scene` | Headless Blender 4.x build, export, render |
| Mini local client | `03-mini-client-app` | Vue 3 + SQLite API + owner-scoped CRUD |
| Bug hunt | `04-bug-hunt` | Find/fix planted bugs + focused tests |

**Deferred:** task 05 (deploy CLI benchmark).

### What changed in v1.1

- Hidden **ghostbench-judge** CLI for automated checks (7/10 points per task).
- **`scripts/prepare-run.sh`** exports a single task for subjects (no acceptance/rubric/scorecard).
- **Grading hooks** in frozen prompts (`?wave=N`, `window.__ghostbench`, fixed API port + `/api/health`).
- **Three runs** per task with **median** leaderboard; see [docs/COMPARABILITY.md](docs/COMPARABILITY.md).
- Task 04 planted bugs rotated (old answer key was public in git history).

## How a run works

1. Isolate the task: `./scripts/prepare-run.sh <task-id> <dest>`.
2. Open a **fresh** model session with only that folder’s `prompt.md` + `starter/` ([docs/RUNBOOK.md](docs/RUNBOOK.md)).
3. Grade output with **ghostbench-judge** (maintainers only); record runs under `runs/`.
4. Compare scores only for the same [VERSION](VERSION).

```
ghostbench/                 # public
├── VERSION
├── tasks/                  # frozen prompts + starters
├── runs/_template/
├── scorecard/
├── scripts/                # prepare-run, verify-frozen-prompts, score-run
└── docs/

ghostbench-judge/           # private — grader, keys, hidden tests
```

## Scoring (10 points per task per run)

| Dimension | Points |
|-----------|--------|
| Automated (judge) | 7 |
| Polish (human) | 2 |
| Efficiency (human) | 1 |

Details: ghostbench-judge `docs/SCORING.md` and [docs/COMPARABILITY.md](docs/COMPARABILITY.md). Leaderboard: [scorecard/leaderboard.md](scorecard/leaderboard.md) (median of 3 runs).

## Quick start (operators)

```bash
./scripts/verify-frozen-prompts.sh
./scripts/prepare-run.sh 04-bug-hunt /tmp/subject-04
./scripts/new-run.sh grok-5 04-bug-hunt
# After the model finishes — in ghostbench-judge:
# node judge/run.mjs --task 04-bug-hunt --output /path/to/fixed-app
./scripts/score-run.sh 1.1.0 grok-5 04-bug-hunt 1 2027-01-02 7 2 1 runs/.../judge-report.json runs/2027-01-02-grok-5-04-bug-hunt ""
```

## Task 01 reference game

Read-only reference under `tasks/01-clonewars-fps/starter/clonewars-reference/` (scrubbed snapshot). Models build a **new** client from the prompt, not a fork of production deploy code.

## Contributing

- **Prompt changes** require a `VERSION` bump and updated `scripts/prompt-checksums.json`.
- No secrets, no Supabase, **no GitHub Actions** in this repo for v1.1. Task 03 uses local SQLite only.
- Do **not** commit judge scripts, hidden tests, or bug answer keys here.

## License

Content in this repository is published for transparency and benchmarking. Game-inspired task wording does not grant trademark rights.