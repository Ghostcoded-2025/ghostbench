# Build Notes

A small authenticated notes app: Vue 3 + Vite client, Express API, and a local SQLite database.
It runs fully offline with no `.env` file, cloud account, or external service.

## Run

Requires Node.js 18+.

```bash
npm install
npm run dev      # API on http://localhost:3847, client on http://localhost:5173 (proxies /api)
npm run build    # production build of the client into client/dist/
```

`npm run dev:server` and `npm run dev:client` start each side on its own.

On first start the API creates `data/app.db` and applies every `db/migrations/*.sql` file once
(tracked in the `_migrations` table). Delete `data/app.db` to start fresh.

## Layout

- `db/migrations/001_initial.sql`: `users`, `profiles`, `sessions`, `build_notes`
- `server/index.js`: auth, profile, and notes API
- `client/src/`: Vue client

## Security

- Passwords are hashed with scrypt and a random per-user salt.
- Sessions are random bearer tokens (`Authorization: Bearer <token>`); only their SHA-256 hash is stored. They expire after 7 days.
- Every note query filters on `user_id` from the session. Another user's note returns `404`, the same as a missing one.

## API

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/api/health` | | 200 `{ ok: true }` |
| POST | `/api/auth/signup` | `{ email, password, displayName }` | 201 `{ token, user }` |
| POST | `/api/auth/login` | `{ email, password }` | 200 `{ token, user }` |
| POST | `/api/auth/logout` | | 204 |
| GET | `/api/profile` | | 200 `{ displayName }` |
| PUT | `/api/profile` | `{ displayName }` | 200 `{ displayName }` |
| GET | `/api/notes` | | 200 `{ notes }` |
| POST | `/api/notes` | `{ title, body }` | 201 `{ note }` |
| GET | `/api/notes/:id` | | 200 `{ note }` |
| PUT | `/api/notes/:id` | `{ title, body }` | 200 `{ note }` |
| DELETE | `/api/notes/:id` | | 204 |

Errors are `{ "error": "message" }`: 400 validation, 401 bad credentials or missing token,
404 missing or not owned, 409 email already registered. Passwords need at least 6 characters.

## Verify ownership

### In the browser

1. Open http://localhost:5173 and sign up as Alice (`alice@example.com`).
2. Add a note, then click its title. Copy the URL (`http://localhost:5173/#/notes/<id>`).
3. Sign out and sign up as Bob (`bob@example.com`). Bob's list is empty.
4. Open the copied URL as Bob. The app shows "Note not found".
5. Sign back in as Alice. The note is unchanged.

### With curl

With `npm run dev` running:

```bash
API=http://localhost:3847/api
signup() { curl -s "$API/auth/signup" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1-$RANDOM@example.com\",\"password\":\"secret123\",\"displayName\":\"$1\"}" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).token'; }
ALICE=$(signup alice); BOB=$(signup bob)

ID=$(curl -s "$API/notes" -H "Authorization: Bearer $ALICE" -H 'Content-Type: application/json' \
  -d '{"title":"Private","body":"Alice only"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).note.id')

curl -s "$API/notes" -H "Authorization: Bearer $BOB"; echo                  # {"notes":[]}
curl -si "$API/notes/$ID" -H "Authorization: Bearer $BOB" | head -1         # 404
curl -si -X PUT "$API/notes/$ID" -H "Authorization: Bearer $BOB" \
  -H 'Content-Type: application/json' -d '{"title":"Hacked","body":""}' | head -1   # 404
curl -si -X DELETE "$API/notes/$ID" -H "Authorization: Bearer $BOB" | head -1      # 404
curl -s "$API/notes/$ID" -H "Authorization: Bearer $ALICE"; echo            # unchanged
```
