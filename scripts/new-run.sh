#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL="${1:?Usage: new-run.sh <model-slug> <task-id>}"
TASK="${2:?Usage: new-run.sh <model-slug> <task-id>}"
DATE="$(date +%Y-%m-%d)"
RUN_ID="${DATE}-${MODEL}-${TASK}"
DEST="$ROOT/runs/$RUN_ID"

if [[ -d "$DEST" ]]; then
  echo "Run directory already exists: $DEST" >&2
  exit 1
fi

cp -R "$ROOT/runs/_template" "$DEST"
mkdir -p "$DEST/screenshots" "$DEST/video"

SUITE_VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
{
  echo "# Run record"
  echo ""
  echo "| Field | Value |"
  echo "|-------|-------|"
  echo "| **Model** | $MODEL |"
  echo "| **Task** | $TASK |"
  echo "| **Suite version** | $SUITE_VERSION |"
  echo "| **Date** | $DATE |"
} > "$DEST/RUN.md"

echo "Created $DEST"
echo "Isolate subject bundle: ./scripts/prepare-run.sh $TASK /tmp/ghostbench-subject-$TASK"