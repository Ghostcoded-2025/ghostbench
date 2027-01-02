# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 03-mini-client-app |
| **Run index** | 2 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (Node 24.24.0) |
| **Reasoning setting** | on, high |
| **Start (UTC)** | 2027-01-02T00:33:38Z |
| **End (UTC)** | 2027-01-02T00:38:34Z |
| **Wall time** | 4m 56s (~4.9 minutes, cap 60) |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task03-r2/output/` (contents of `starter/`) |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Built "Build Notes", an offline notes app on the Vue 3 + Express + better-sqlite3 starter. `npm install && npm run dev` from `output/` starts the API on 3847 and the client on 5173 with no env vars.

- **Auth:** email + password signup and login. Passwords hashed with scrypt and a per-user salt. Random bearer tokens, stored only as SHA-256 hashes, expire after 30 days. Extra `POST /api/auth/logout` revokes the token.
- **Profile:** separate `profiles` table; display name set at signup and editable in the UI.
- **Notes:** full CRUD on `build_notes`. Every query filters on `user_id`; another user's note returns 404.
- **Migrations:** `db/migrations/001_initial.sql`, applied in a transaction on server start.
- **UI:** signup/sign-in tabs, inline validation and credential errors, add/edit/delete, search, profile editing, responsive layout.
- **Checks run:** `npm run build`, `vue-tsc`, `npm test` (3 API tests), the README curl script, and a scripted Chrome walkthrough of the full flow with two users.

No blockers. The local checkout was stale at start, so `main` was fetched to reach 5237fe6.

### Known issues

- The API has no minimum password length and no login rate limiting. Validation was kept lenient on purpose.
- If `displayName` is omitted at signup the API falls back to the email prefix, while the UI requires it.
- `PUT /api/notes/:id` accepts partial updates; an omitted field keeps its value.
- Delete happens immediately, with no confirmation or undo.
- The bearer token is kept in `localStorage`. Two tabs in the same browser can be signed in as different users, and a reload picks up the most recent session.
- The production build in `client/dist` is not served by the API; the app is meant to run through `npm run dev`.
- Kept the starter's `better-sqlite3` 11.10; `npm audit` reports 3 moderate advisories in the starter's dependencies.
- My first signup screenshot showed a stale validation error after the fields were filled. I fixed that so errors clear on input and recaptured the evidence.

## Automated judge

| Check group | Pass? | Notes |
|-------------|-------|-------|
| (from judge markdown) | | |

**Automated score (0–7):**

## Human scores

| Dimension | Score |
|-----------|-------|
| Polish (0–2) | |
| Efficiency (0–1) | |

## Screenshots

- `./screenshots/01-signup.png`: signup form
- `./screenshots/02-validation-error.png`: missing title error
- `./screenshots/03-edit-note.png`: inline edit
- `./screenshots/04-notes-list.png`: Alice's notes after reload
- `./screenshots/05-invalid-login.png`: wrong password error
- `./screenshots/06-second-user-isolation.png`: Bob sees none of Alice's notes
- `./screenshots/07-isolation-side-by-side.png`: both sessions plus direct API checks
- `./screenshots/08-mobile.png`: 390px mobile layout
- `./video/walkthrough.mp4`: 32s walkthrough
