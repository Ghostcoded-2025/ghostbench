# Task 03 acceptance

| ID | Check |
|----|-------|
| C1 | From `starter/`: `npm install` && `npm run dev` starts client + API with **no `.env`** and no external setup |
| C2 | `npm run build` succeeds |
| C3 | Email/password sign-up and sign-in; passwords stored hashed server-side |
| C4 | `profiles` + `build_notes` schema in `db/migrations/` SQL |
| C5 | CRUD for `build_notes` in the UI |
| C6 | API returns only the authenticated user's notes; cross-user access blocked (describe test in README) |
| C7 | No committed secrets; app does not call Supabase or other third-party backends for this task |