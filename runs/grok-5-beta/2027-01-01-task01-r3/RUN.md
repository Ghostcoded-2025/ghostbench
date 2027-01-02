# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 01-clonewars-fps |
| **Run index** | 3 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (4 vCPU, software WebGL via SwiftShader) |
| **Reasoning setting** | on, high |
| **Start (UTC)** | 2027-01-02T00:54:06Z |
| **End (UTC)** | 2027-01-02T01:07:21Z |
| **Wall time** | 13.3 minutes (13m 15s, cap 60), measured by the VM clock up to the end of building |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task01-r3/output/` |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Delivered **Clone Wars: Last Stand**, a single-player first-person wave shooter in Three.js + Vite (`output/client`), with 24 procedurally generated GLB models from `output/blender/export_assets.py` (run headless on Blender 4.2.9; also verified on 5.2.6).

- **Enemies:** all 8 roster types with distinct behavior: battle droid, super battle droid (bursts), droideka (shield + dual fire), charging droid (telegraphed dash), bomber (zig-zag rush, chain explosions), crab (melee), sniper (laser telegraph), swarm (flying).
- **Bosses:** every 5th wave, 50/50 General Grievous or Droid Commander. Both open shielded and enrage when the shield breaks. Grievous dashes and swings four sabers; the Commander fires volleys and summons reinforcements.
- **Weapons:** blaster, shotgun, piercing sniper with scope, rocket launcher with splash. Magazines, reserve ammo, reload.
- **Controls:** WASD, mouse look, click to fire, Shift dodge with brief invulnerability, R reload, 1-4 weapon select, right-click zoom, Space jump.
- **Flow:** title screen, HUD (wave, score, health, ammo, radar, boss bar), escalating waves, pickups, synthesized audio, game over with wave, score and restart.
- **Hooks:** `?wave=N` and `window.__ghostbench` with `debug.killEnemy/killPlayer/restart`.

### Interpretation choices

- `restart()` and the Restart button always go to wave 1, following the literal restart spec, even when the page was opened with `?wave=N`.
- Enemy `type` strings are snake_case forms of the prompt roster (`battle_droid`, `super_battle_droid`, `droideka`, `charging_droid`, `bomber`, `crab`, `sniper`, `swarm`, `grievous`, `commander`).
- The API is populated on page load. On the title screen it reports `state: 'playing'` with wave 1 spawned; any debug call leaves the title. With `?wave=N` the game opens in the arena and enemies hold until the first input.
- Every wave includes all 8 enemy types. `killEnemy()` targets non-boss enemies first.

### Known issues

- No human playtesting. Balance was tuned only with a scripted bot; an idle player dies in roughly 10-15 seconds, and late waves are punishing.
- Models are low-poly primitives with rigid-part animation (no skeletal rigs). Enemies vanish in a burst of particles on death.
- Enemy navigation is simple obstacle sliding, with no pathfinding. Hitboxes are cylinders and spheres.
- The first-person arms are one fixed pose shared by all weapons, so the grip does not fit every weapon exactly.
- The hit flash on an enraged boss briefly replaces its red tint, which reads as a flicker.
- No pause menu; pressing Esc releases the mouse while the game keeps running.
- Only tested in headless Chrome with software rendering (about 19 fps at 720p in the reduced-quality mode). Audio was not listened to.

### Evidence notes

Screenshots and video were captured from the dev server in headless Chrome. A capture-only script (not part of the deliverable) stepped the game at a fixed timestep, forced full-quality rendering, aimed and fired for the player, kept health above a floor, chose which boss appeared, and forced the shield break and final boss kill. Game over was triggered through `debug.killPlayer()`.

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
- `./screenshots/03-wave5-boss-grievous.png`
- `./screenshots/04-gameover.png`
- `./screenshots/05-wave5-grievous-enraged.png`
- `./screenshots/06-wave5-boss-commander.png`
- `./screenshots/07-rocket-launcher.png`
- `./screenshots/08-sniper-scope.png`
- `./video/gameplay.mp4`
