#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCORES="$ROOT/scorecard/scores.csv"

suite="${1:?suite_version}"
model="${2:?model}"
task_id="${3:?task_id}"
run_index="${4:?run_index (1-3)}"
date="${5:?date}"
automated="${6:?automated (0-7 from judge)}"
polish="${7:?polish (0-2 human)}"
efficiency="${8:?efficiency (0-1)}"
judge_report="${9:?judge_report path or URL}"
run_path="${10:?run_path}"
notes="${11:-}"

total=$((automated + polish + efficiency))

if [[ "$notes" == *","* ]] || [[ "$notes" == *\"* ]]; then
  notes="${notes//\"/\"\"}"
  notes="\"$notes\""
fi

echo "$suite,$model,$task_id,$run_index,$date,$automated,$polish,$efficiency,$total,$judge_report,$run_path,$notes" >> "$SCORES"
echo "Appended total=$total to $SCORES"