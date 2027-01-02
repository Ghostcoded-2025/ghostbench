#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TASK="${1:?Usage: prepare-run.sh <task-id> <dest-dir>}"
DEST="${2:?Usage: prepare-run.sh <task-id> <dest-dir>}"

TASK_DIR="$ROOT/tasks/$TASK"
if [[ ! -d "$TASK_DIR" ]]; then
  echo "Unknown task: $TASK (no $TASK_DIR)" >&2
  exit 1
fi
if [[ ! -f "$TASK_DIR/prompt.md" ]]; then
  echo "Missing prompt.md for $TASK" >&2
  exit 1
fi

mkdir -p "$DEST"
cp "$TASK_DIR/prompt.md" "$DEST/prompt.md"

if [[ -d "$TASK_DIR/starter" ]]; then
  rm -rf "$DEST/starter"
  cp -R "$TASK_DIR/starter" "$DEST/starter"
fi

cat > "$DEST/README.txt" <<EOF
Ghostbench subject bundle — task ${TASK} only.
Do not distribute acceptance.md, rubric-notes.md, scorecard, or other tasks.
EOF

echo "Prepared subject bundle at $DEST"
echo "  prompt.md"
if [[ -d "$DEST/starter" ]]; then
  echo "  starter/"
fi