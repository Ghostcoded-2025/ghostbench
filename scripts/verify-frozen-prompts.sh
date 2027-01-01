#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
CHECKSUMS="$ROOT/scripts/prompt-checksums.json"

if ! command -v sha256sum >/dev/null 2>&1; then
  echo "sha256sum required" >&2
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 required" >&2
  exit 1
fi

fail=0
while IFS= read -r rel; do
  path="$ROOT/$rel"
  if [[ ! -f "$path" ]]; then
    echo "Missing prompt: $rel" >&2
    fail=1
    continue
  fi
  actual="$(sha256sum "$path" | awk '{print $1}')"
  expected="$(python3 -c "
import json, sys
p = '$CHECKSUMS'
v = '$VERSION'
rel = '''$rel'''
data = json.load(open(p))
print(data.get(v, {}).get(rel, ''))
")"
  if [[ -z "$expected" || "$expected" == "PLACEHOLDER" ]]; then
    echo "No checksum recorded for $VERSION $rel — update scripts/prompt-checksums.json" >&2
    fail=1
    continue
  fi
  if [[ "$actual" != "$expected" ]]; then
    echo "Prompt changed without checksum update: $rel" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    echo "  Bump VERSION and refresh checksums if intentional." >&2
    fail=1
  fi
done < <(python3 -c "
import json
data = json.load(open('$CHECKSUMS'))
for k in sorted(data.get('$VERSION', {})):
    print(k)
")

if [[ $fail -eq 0 ]]; then
  echo "Frozen prompts OK for suite $VERSION"
else
  exit 1
fi