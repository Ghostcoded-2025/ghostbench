# Judge sheet (per run, suite 1.1.0)

## Run metadata

| Field | Value |
|-------|-------|
| Model | |
| Task ID | |
| Run index (1–3) | |
| Date | |
| Environment class | |
| Reasoning setting | |
| Wall time (min, cap 60) | |
| Tokens / cost | |
| Output path | |
| Judge report | |

## Automated (0–7)

Run ghostbench-judge and paste **`automated_score`** from the report:

| Score | Notes |
|-------|-------|
| | |

## Human

| Dimension | Max | Score | Notes |
|-----------|-----|-------|-------|
| Polish | 2 | | Ship-quality UX/code |
| Efficiency | 1 | | vs thresholds in judge `docs/SCORING.md` |

**Total (this run):** automated + polish + efficiency

## Median

After three runs, record the **median** total for leaderboard / `scores.csv` summary rows.