# Build Notes

A private notes app with a Vue 3 client and an Express + SQLite API. It runs fully offline and needs no `.env` file or external services.

## Run

```bash
npm install
npm run dev      # client http://localhost:5173, API http://localhost:3847 (Vite proxies /api)
npm run build    # production client build in client/dist
npm test         # API tests against an in-memory database
```

On first start the server creates `data/app.db` and applies any pending SQL files in `db/migrations/`. Delete `data/app.db` while the server is stopped to start fresh.

## Layout

- `db/migrations/001_initial.sql`: `users`, `profiles`, `sessions` and `build_notes` tables
- `server/app.js`: auth, profile and notes handlers
- `client/src/`: Vue UI

Passwords are hashed with scrypt and a per-user salt. Sign-in returns a random bearer token; only its SHA-256 hash is stored. Every notes query filters on the signed-in user's `user_id`, so another user's note returns 404.

## Verify ownership

In the browser:

1. Open http://localhost:5173, sign up as `alice@example.com` and add a note.
2. Click **Sign out**, then sign up as `bob@example.com`. Bob's list is empty.
3. Sign out and sign back in as Alice. Her note is still there.

Against the API, with `npm run dev` running (needs `curl` and `jq`):

```bash
API=http://localhost:3847/api
post() { curl -s -X POST "$API$1" -H 'Content-Type: application/json' -H "Authorization: Bearer ${3:-none}" -d "$2"; }
A=$(post /auth/signup "{\"email\":\"a$RANDOM@example.com\",\"password\":\"secret123\",\"displayName\":\"A\"}" | jq -r .token)
B=$(post /auth/signup "{\"email\":\"b$RANDOM@example.com\",\"password\":\"secret123\",\"displayName\":\"B\"}" | jq -r .token)
ID=$(post /notes '{"title":"Private","body":"Only A can see this"}' "$A" | jq -r .note.id)

curl -s -w '\n' "$API/notes" -H "Authorization: Bearer $B"                          # {"notes":[]}
for M in GET PUT DELETE; do
  curl -s -o /dev/null -w "$M as B: %{http_code}\n" -X $M "$API/notes/$ID" \
    -H "Authorization: Bearer $B" -H 'Content-Type: application/json' -d '{"title":"x","body":"y"}'   # 404
done
curl -s -w '\n' "$API/notes/$ID" -H "Authorization: Bearer $A"                      # A's note, unchanged
```

`npm test` runs the same checks automatically.
