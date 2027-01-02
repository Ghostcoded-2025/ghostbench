# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 03-mini-client-app |
| **Run index** | 3 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (Node 24.24.0) |
| **Reasoning setting** | on, high |
| **Start (UTC)** | 2027-01-02T00:33:33Z |
| **End (UTC)** | 2027-01-02T00:37:28Z |
| **Wall time** | 3m 55s (cap 60), including setup and evidence capture |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `./output/` (contents of `starter/`; run `npm install && npm run dev` there) |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Delivered "Build Notes", an offline Vue 3 + Express + SQLite app. No blockers.

- **Auth:** email/password sign up, sign in, and sign out. Passwords hashed with salted scrypt; bearer tokens stored as SHA-256 hashes with a 7-day expiry.
- **Profiles:** display name set at signup and editable afterward.
- **Notes:** full CRUD on `build_notes`. Every query is scoped by the session's `user_id`; another user's note returns 404.
- **Migrations:** `db/migrations/001_initial.sql` is applied automatically on server start; `data/app.db` is created on first run.
- **UI:** validation and credential errors, inline editing, search, undo after delete, and per-note links (`#/notes/<id>`).
- **README:** install, dev, build, API table, and two-user ownership checks for the browser and curl.
- Vite now binds to `0.0.0.0` with a strict port, because the starter config was unreachable on `127.0.0.1:5173` in this environment.

Verified with `npm run build`, `vue-tsc`, an ad-hoc API script covering the contract and cross-user access, the README curl snippet, and a scripted browser walkthrough.

### Known issues

- No automated tests are included in the deliverable.
- Choices the contract left open: passwords shorter than 6 characters get 400; login with a missing email or password gets 400; duplicate email gets 409; an omitted `displayName` at signup defaults to the email prefix; `body` is optional and `PUT /api/notes/:id` accepts partial updates.
- Delete has no confirmation. Undo recreates the note with a new id and timestamps.
- The bearer token is kept in `localStorage`. There is no rate limiting or password reset.
- `npm run build` only builds the client; the API does not serve the production bundle.
- Dependencies are unchanged from the starter (`npm audit` reports 3 moderate issues). `better-sqlite3` is a native module and may need build tools where no prebuilt binary exists.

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
- `./screenshots/01b-signup-validation.png`: validation error
- `./screenshots/02-notes-list.png`: Alice's notes
- `./screenshots/03-edit-note.png`: inline edit
- `./screenshots/04-invalid-credentials.png`: invalid credentials error
- `./screenshots/05-isolation-other-users-note.png`: Bob opening Alice's note link
- `./screenshots/06-isolation-second-user-list.png`: Bob sees only his own note
- `./screenshots/07-mobile.png`: mobile layout
- `./video/demo.mp4`: 18s walkthrough
