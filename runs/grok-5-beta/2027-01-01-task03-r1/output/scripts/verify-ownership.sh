#!/usr/bin/env bash
# Verifies note isolation against the running API (npm run dev).
set -euo pipefail
API=http://localhost:3847/api
RUN=$(date +%s)$$

field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(process.argv[1].split(".").reduce((o,k)=>o[k],JSON.parse(s))))' "$1"; }
signup() {
  curl -fsS -X POST "$API/auth/signup" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1-$RUN@example.com\",\"password\":\"test-password\",\"displayName\":\"$1\"}" | field token
}
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
check() {
  if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 (expected $2, got $3)"; exit 1; fi
}

ALICE=$(signup alice)
BOB=$(signup bob)
ID=$(curl -fsS -X POST "$API/notes" -H "Authorization: Bearer $ALICE" -H 'Content-Type: application/json' \
  -d '{"title":"Alice private note","body":"Only Alice can read this"}' | field note.id)

check "Alice reads her note" 200 "$(status "$API/notes/$ID" -H "Authorization: Bearer $ALICE")"
check "Bob's list is empty" '{"notes":[]}' "$(curl -fsS "$API/notes" -H "Authorization: Bearer $BOB")"
check "Bob cannot read it" 404 "$(status "$API/notes/$ID" -H "Authorization: Bearer $BOB")"
check "Bob cannot update it" 404 "$(status -X PUT "$API/notes/$ID" -H "Authorization: Bearer $BOB" -H 'Content-Type: application/json' -d '{"title":"hacked","body":""}')"
check "Bob cannot delete it" 404 "$(status -X DELETE "$API/notes/$ID" -H "Authorization: Bearer $BOB")"
check "Anonymous cannot read it" 401 "$(status "$API/notes/$ID")"
check "Alice's note is unchanged" "Alice private note" "$(curl -fsS "$API/notes/$ID" -H "Authorization: Bearer $ALICE" | field note.title)"
check "Alice deletes her note" 204 "$(status -X DELETE "$API/notes/$ID" -H "Authorization: Bearer $ALICE")"
