#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCORES="$ROOT/scorecard/scores.csv"

suite="${1:?suite_version}"
model="${2:?model}"
task_id="${3:?task_id}"
date="${4:?date}"
runs_first_try="${5:?runs_first_try (0-3)}"
requirements="${6:?requirements (0-3)}"
polish="${7:?polish (0-2)}"
speed_cost="${8:?speed_cost (0-2)}"
run_path="${9:?run_path}"
notes="${10:-}"

total=$((runs_first_try + requirements + polish + speed_cost))

# Escape notes for CSV (wrap in quotes if needed)
if [[ "$notes" == *","* ]] || [[ "$notes" == *\"* ]]; then
  notes="${notes//\"/\"\"}"
  notes="\"$notes\""
fi

echo "$suite,$model,$task_id,$date,$runs_first_try,$requirements,$polish,$speed_cost,$total,$run_path,$notes" >> "$SCORES"
echo "Appended total=$total to $SCORES"