# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 03-mini-client-app |
| **Run index** | 1 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 (run folder label; actual UTC date 2027-01-02) |
| **Environment class** | Cursor Cloud Agent Ubuntu (Node 24.24.0, npm 10.9.9) |
| **Reasoning setting** | high |
| **Start (UTC)** | 2027-01-02T00:28:27Z |
| **End (UTC)** | 2027-01-02T00:31:52Z |
| **Wall time** | 3.4 minutes (3m 25s, cap 60), including setup and evidence capture |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task03-r1/output/` (contents of `starter/`) |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Delivered "Build Notes", a Vue 3 + Express + SQLite app that starts with `npm install && npm run dev` and no env vars.

- Auth with email and password, scrypt hashing with per-user salt, random bearer tokens stored as SHA-256 digests (7-day expiry, revoked on sign out).
- Separate `profiles` table; display name is set at signup and editable in the header.
- Full notes CRUD on the required API contract. Every note query is scoped by `user_id`; other users get 404.
- Migration `001_initial.sql` runs automatically on start inside a transaction.
- UI: sign up / sign in, add, inline edit, confirmed delete, search, per-note links (`#/notes/<id>`), inline error messages, responsive layout.
- `npm run build` now also type-checks. Added `npm test` (3 API tests) and `scripts/verify-ownership.sh` (two-user curl check). README covers install, dev, build and ownership checks.
- Verified in headless Chrome: signup, validation errors, CRUD, profile edit, persistence across reload, bad login, duplicate email, and second-user isolation.

Setup note: `./scripts/prepare-run.sh 03` failed with "Unknown task", so I listed the `tasks/03*` directory name to find `03-mini-client-app`. I did not open any task files in the repo.

### Known issues

- No minimum password length and no login rate limiting. Validation was kept lenient because the contract does not specify limits.
- Email validation only requires `x@y`.
- If `displayName` is missing or blank at API signup, it defaults to the email prefix. The UI requires it.
- Login with an empty or missing field returns 400; wrong non-empty credentials return 401.
- The bearer token is kept in `localStorage`. Two tabs in the same browser share one session.
- The API does not serve the production build; the UI is meant to run through `npm run dev`.
- Kept the starter's `better-sqlite3` 11.x, a native module that took about 40s to install here. `npm install` reports 3 moderate audit warnings from starter dependencies.
- No automated UI tests are included in the deliverable. On narrow screens the header wraps onto three rows.
- `scripts/verify-ownership.sh` leaves two throwaway users in the local database per run.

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
- `./screenshots/02-empty-notes.png`: empty state
- `./screenshots/03-validation-error.png`: missing title
- `./screenshots/04-notes-list.png`: notes list
- `./screenshots/05-edit-note.png`: inline edit
- `./screenshots/06-owner-note-link.png`: owner opens a note link
- `./screenshots/07-invalid-credentials.png`: bad login
- `./screenshots/08-second-user-empty-list.png`: second user sees no notes
- `./screenshots/09-second-user-isolation.png`: second user opens the same link and gets 404
- `./screenshots/10-mobile.png`: mobile layout
- `./video/walkthrough.mp4`: 24s walkthrough
- `./test-output.txt`: API tests and ownership check output
