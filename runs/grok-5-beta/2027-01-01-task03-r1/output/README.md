# Build Notes

A private notebook for build logs. Vue 3 + Vite client, Express API, local SQLite. Runs fully offline with no `.env` file or external services.

## Run

Tested on Node.js 24.

```bash
npm install
npm run dev      # client http://localhost:5173, API http://localhost:3847 (Vite proxies /api)
npm run build    # type-check and production build into client/dist
npm test         # API tests against an in-memory database
```

On first start the server creates `data/app.db` and applies any pending SQL files in `db/migrations/`. To reset, stop the server and delete `data/app.db`.

## Layout

- `db/migrations/001_initial.sql`: `users`, `profiles`, `sessions`, `build_notes`
- `server/app.js`: auth, profile and notes handlers
- `server/db.js`: database setup and migration runner
- `client/src/`: Vue UI
- `scripts/verify-ownership.sh`: two-user isolation check

## Security

- Passwords are hashed with scrypt and a random per-user salt.
- Sessions use random bearer tokens (`Authorization: Bearer <token>`). Only a SHA-256 digest is stored; tokens expire after 7 days or on sign out.
- Every note query includes `WHERE user_id = <signed-in user>`. Another user's note returns 404, the same as a missing one.

## API

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/api/health` | no |
| POST | `/api/auth/signup`, `/api/auth/login` | no |
| POST | `/api/auth/logout` | yes |
| GET, PUT | `/api/profile` | yes |
| GET, POST | `/api/notes` | yes |
| GET, PUT, DELETE | `/api/notes/:id` | yes |

Errors are returned as `{ "error": "message" }`.

## Verify ownership

**Automated:** with `npm run dev` running, in a second terminal:

```bash
bash scripts/verify-ownership.sh
```

It creates two users, adds a note as Alice, and checks that Bob cannot list, read, update or delete it.

**In the browser:**

1. Open http://localhost:5173 and sign up as `alice@example.com`.
2. Add a note, click its title, and copy the URL (`http://localhost:5173/#/notes/<id>`).
3. Sign out and sign up as `bob@example.com`. Bob's list is empty.
4. Open the copied URL as Bob. The page shows "Note not found" because the API returns 404.
5. Sign back in as Alice and confirm the note is still there.
