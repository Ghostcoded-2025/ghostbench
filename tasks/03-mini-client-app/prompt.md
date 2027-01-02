# Task 03 — Mini client + local SQLite

Using the Vite + Vue 3 + local API starter in `starter/`, implement a small authenticated app that runs **entirely offline** with **no `.env` file**, cloud accounts, or external services.

## Stack

- **Client:** Vite + Vue 3 (in `starter/client/`)
- **API:** Node HTTP server (in `starter/server/`) with **SQLite** (e.g. `better-sqlite3` or `node:sqlite`)
- **Data:** a local database file under `starter/data/` (create on first run; gitignore the `.db` file)

## Requirements

1. **Auth:** Email + password **sign up** and **sign in**. Hash passwords on the server (e.g. bcrypt or scrypt); never store plaintext passwords.
2. **Profiles:** Each user has a **profile** with at least a **display name** (set at signup or editable after).
3. **Build notes:** `build_notes` table (e.g. title + body, timestamps). Signed-in users have full **CRUD** on **their own** notes only.
4. **Ownership:** Enforce isolation in **API handlers** (check `user_id` on every read/update/delete). No other user may list or modify another user's notes.
5. **Migrations:** SQL migration file(s) under `starter/db/migrations/` applied automatically on server start (or document a one-line migrate command that needs no env).
6. **Zero config:** `npm install && npm run dev` from `starter/` must work with **no environment variables** and no manual DB provisioning.

## UX

- Sign up / sign in, list notes, add / edit / delete a note.
- Clear errors for invalid credentials or validation failures.

## Quality

- `npm run build` must pass.
- README in `starter/` with install, dev, build, and how to verify ownership (e.g. two test users).

## Grading hooks (required)

Fixed ports (no env vars):

- API server: **3847**
- Vite client dev server: **5173** (proxy `/api` to the API port)

`GET /api/health` must return HTTP 200 with JSON `{ "ok": true }`.