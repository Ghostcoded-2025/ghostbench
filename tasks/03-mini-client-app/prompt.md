# Task 03 — Mini client + Supabase

Using the Vite + Vue 3 starter in `starter/`, implement a small authenticated app.

## Requirements

1. **Auth**: Email/password **or** magic-link sign-in via Supabase Auth.
2. **Database**: `profiles` table (linked to auth user) and `build_notes` table.
3. **CRUD**: Signed-in users can create, read, update, and delete **their own** `build_notes` only.
4. **RLS**: Row Level Security on both tables; no user can read/write another user's rows.
5. **Migrations**: SQL migration file(s) under `supabase/migrations/` (or equivalent) that can be applied to a fresh project.
6. **Config**: `.env.example` with placeholder values only (no real keys).

## UX

- Simple UI: sign up / sign in, list notes, add/edit/delete a note (title + body is enough).
- Show clear errors for auth failures.

## Quality

- `npm run build` must pass.
- Document local setup in README (Supabase project, env vars, migration).