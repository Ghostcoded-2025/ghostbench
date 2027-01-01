# Clone Wars reference snapshot (read-only)

This folder should contain a **scrubbed, read-only** snapshot of `clonewars-game/` from the private [Ghostcoded](https://github.com/tannerwoodrum/Ghostcoded) repository.

## Status: placeholder

This environment could **not** clone `tannerwoodrum/Ghostcoded` (repository not found with available credentials). A maintainer with access must:

1. Check out the default branch at a known commit SHA.
2. Copy `clonewars-game/` into this directory **excluding**:
   - `.env`, `.env.*`, keys, tokens, Supabase URLs/anon keys
   - Fly.io / Netlify config with account-specific IDs
   - `node_modules/`, build output, large binaries not needed for reference
3. Replace any remaining secrets with placeholders and document replacements here.
4. Run a secret scan before commit.
5. Set `reference_commit` in `../meta.json` to that Git SHA.

## Intended use

Benchmark models may read this code for **mechanics and feel only**. They must implement a **new** browser FPS per `prompt.md`, not deploy or extend this snapshot as-is.