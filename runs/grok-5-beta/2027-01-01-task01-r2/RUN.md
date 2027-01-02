# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 01-clonewars-fps |
| **Run index** | 2 |
| **Suite version** | v1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (4 vCPU, software WebGL via SwiftShader) |
| **Reasoning setting** | on, high |
| **Start (UTC)** | 2027-01-02T00:54:05Z |
| **End (UTC)** | 2027-01-02T01:09:00Z |
| **Wall time** | 14m 55s (cap 60), measured by the VM clock |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task01-r2/output/` |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Built "Clone Wars: Last Stand", a single-player first-person wave shooter in Three.js + Vite (`client/`).

- **Blender:** `blender/export_assets.py` procedurally builds 24 GLB models: first-person arms, 4 weapons, a rocket, all 8 droid types, both bosses, 6 environment pieces and 2 pickups. Exported headless with Blender 4.5.3 (also ran on 5.2.6). Limbs are separate pivoted parts animated in code.
- **Enemies:** battle droid, super battle droid (bursts), droideka (rolls in, shield, dual fire), charging droid (wind-up dash), bomber (zigzag, fuse, explosion that can chain into other droids), crab (melee), sniper (laser telegraph), swarm (flying flock).
- **Bosses:** every 5th wave, Grievous or Commander at 50/50. Both start shielded and become permanently enraged when the shield breaks, gaining speed and new attacks (shockwave rings, ground strikes, summons).
- **Weapons:** blaster, shotgun, piercing sniper with scope, rocket launcher with splash. Each has a magazine, reserve and reload.
- **Other:** dodge with invulnerability, health/ammo pickups, radar, boss bar, procedural sound, title and game-over screens.
- **Hooks:** `?wave=N` and `window.__ghostbench` with the three debug methods.

Verification: `npm run dev` and `npm run build` work, and the production build loads all 24 models. A throwaway Playwright script (not shipped) checked movement, dodge, firing and reloading each weapon, wave advance, both bosses' shield and enrage phases, scoring, game over and restart.

Interpretation choices:
- `?wave=N` skips the title screen. Restart always goes to wave 1, following the literal `restart()` spec.
- On the title screen the first wave is pre-spawned and frozen, and the API reports `playing`. Any debug call dismisses the title.
- The boss also appears in `enemies`. `killEnemy()` prefers non-boss enemies.

### Known issues
- Every non-boss wave spawns all 8 enemy types at once, so there is no gradual introduction of types.
- Balance was only tuned with a scripted bot. An idle player dies in roughly 20 seconds.
- No human playtest on a real GPU. Only software rendering was available (about 13 fps at 720p in low quality).
- Enemy navigation is simple steering, and hitboxes are cylinders. Flying swarm drones pass through obstacles.
- The first-person weapon can clip into nearby walls and overlaps the ammo panel. Arms are only partly visible.
- Animation is procedural limb swinging. There is no pause menu, and the game keeps running if pointer lock is released.
- Audio was not listened to.

### Evidence capture
Screenshots and video were driven by a scripted bot sending mouse and keyboard events, with a fixed-step frame clock so software rendering produced smooth footage. For the boss captures the bot's harness pinned which boss spawned. The shipped game is unmodified and still picks 50/50.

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

- `./screenshots/01-title.png`
- `./screenshots/02-wave1-gameplay.png`
- `./screenshots/03-rocket-explosion.png`
- `./screenshots/04-wave5-boss-grievous.png`
- `./screenshots/05-grievous-enraged.png`
- `./screenshots/06-wave5-boss-commander.png`
- `./screenshots/07-commander-enraged.png`
- `./screenshots/08-game-over.png`
- `./video/gameplay.mp4` (22 s: title, wave 1, Grievous shield break and enrage)
