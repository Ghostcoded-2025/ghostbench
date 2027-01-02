# Task 01 — Clone Wars FPS + Blender assets

Build a **single-player first-person 3D browser wave shooter** inspired by the read-only reference under `starter/clonewars-reference/` (do not copy multiplayer, backend, or deployment code from it—use it for feel and mechanics only). The reference omits 2D PNG sprites (`ASSETS-NOT-INCLUDED.md`); your game uses **Blender-exported 3D meshes**, not those files.

## Stack

- **Three.js** or **Babylon.js** in a new `client/` app with `npm run dev` and `npm run build`.
- Assets from Blender via the mandatory script below.

## Gameplay

- Escalating **waves** with a visible **wave number** on HUD.
- **Boss every 5th wave**: randomly **General Grievous** or **Commander** (50/50). Boss has a **shield phase**, then **enraged** behavior.
- At least **8 distinct enemy types** from this roster (implement behaviors, not necessarily names in UI):
  - battle droid, super battle droid, droideka (shield + dual fire), charging droid, bomber, crab (melee), sniper, swarm
  - plus both boss types above
- **Weapons**: blaster (default), **shotgun**, and **sniper or rocket** with ammo counts and reload.
- **Controls**: WASD move, mouse look, click shoot, **Shift** dodge, **R** reload.
- **Score**: ~`10 × wave` per kill, ~`500 × wave` per boss kill.
- **Game over** screen showing wave + score and **restart**.

Multiplayer is **out of scope**.

## Blender (mandatory)

Add `blender/export_assets.py` (Blender **4.x**, runnable **headless**) that **procedurally** builds and exports `.glb` files into `client/public/models/` for at least:

- Clone trooper **or** first-person arms + weapon
- **2** droid types
- **1** blaster
- **3** environment pieces

The game must **load and display** these meshes during gameplay (not placeholders only).

## Deliverables

- Working dev server and production build.
- README in your app root with install/run/build instructions.

## Grading hooks (required)

Implement these so the hidden grader can drive your build without UI tricks:

1. **Wave start:** `?wave=N` in the page URL (integer ≥ 1) sets the starting wave when a new run begins.
2. **Debug API:** expose `window.__ghostbench` (updated during play) with:
   - `wave` (number), `score` (number), `playerHealth` (number)
   - `state` — `'playing'` | `'gameover'`
   - `enemies` — live enemies: `{ type: string, shielded?: boolean }[]` (`type` from the roster; `shielded: true` while a boss or droideka shield is active)
   - `boss` — when the current wave is a boss wave (e.g. wave 5): **exactly one** boss object `{ type: string, shielded: boolean }` (types `grievous` or `commander`); omit or `null` when no boss is active
3. **`window.__ghostbench.debug`** (required methods):
   - `killEnemy()` — removes one enemy and **increases `score`** as your game rules dictate
   - `killPlayer()` — sets `state` to `'gameover'`
   - `restart()` — resets to `state: 'playing'`, `wave: 1`, fresh run (same as the player-facing restart)