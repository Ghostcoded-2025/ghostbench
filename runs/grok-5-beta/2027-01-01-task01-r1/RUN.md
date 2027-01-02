# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 01-clonewars-fps |
| **Run index** | 1 |
| **Suite version** | v1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (4 vCPU, headless Chrome with SwiftShader, Blender 4.5.3) |
| **Reasoning setting** | on, high |
| **Wall time** | 23 minutes (start 2027-01-02T00:28:25Z, end 2027-01-02T00:51:26Z; cap 60) |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task01-r1/output/` |
| **Judge report** | `judge-report.json` / `.md` in this run folder |

## Summary

Delivered **Clone Wars: Last Stand**, a single-player first-person wave shooter in Three.js + Vite (`output/client`).

- **Assets:** `blender/export_assets.py` procedurally builds 22 `.glb` files: clone trooper, first-person arms, 4 weapons, 8 droids, 2 bosses and 6 environment pieces. Verified headless on Blender 4.5.3 (and 5.2.6).
- **Gameplay:** escalating waves, all 8 roster enemies with distinct behaviors, and a random Grievous or Commander every 5th wave. Bosses start shielded and become enraged when the shield breaks.
- **Arsenal and controls:** blaster, shotgun, piercing sniper and splash rocket launcher with clips, reserves and reload. WASD, mouse look, click to fire, Shift dodge, R reload.
- **Extras:** minimap, kill feed, health/ammo pickups, headshot bonus, bomber chain reactions, synthesized audio.
- **Hooks:** `?wave=N` and `window.__ghostbench` with `killEnemy`, `killPlayer`, `restart`.

Setup note: `./scripts/prepare-run.sh 01` failed with "Unknown task", so the full id `01-clonewars-fps` was used. The preinstalled Blender was 5.2, so Blender 4.5.3 was downloaded.

### Interpretation choices

- On the title screen the run is pre-initialised (`state: 'playing'`) but frozen until the player or a debug call starts it. `?wave=N` skips the title.
- Enemy `type` values are snake_case roster names (`battle_droid`, `bomber`, `crab`, `sniper`, `swarm`, ...).
- `restart()` always goes to wave 1, including after `?wave=N`.
- `killEnemy()` removes regular enemies before the boss.

### Known issues

- Never played by a human. Balance was tuned only with scripted bots in headless Chrome, and audio was not listened to.
- Models are built from primitives and animated procedurally with rigid limbs; no skeletal animation.
- Enemy navigation is simple obstacle sliding, so droids can bunch up or snag on cover. Collision uses cylinders that only roughly match the meshes.
- Grievous can crowd the camera at close range, and his lightsabers poke through his shield.
- The first-person weapon overlaps the HUD at small window sizes, and the arms are crude.
- Ground, sky, effects, shields and pickups are generated in Three.js code.
- Frame rate on a real GPU was not measured. Software renderers get reduced resolution and no shadows.

### How evidence was captured

Gameplay screenshots and the video were driven by a test-only autopilot injected through Playwright (not part of the deliverable). It aimed, fired and kept health topped up. Screenshots force full-quality rendering. The video was rendered frame by frame at 15 fps without shadows and skips ahead through most of the boss shield phase. Some screenshots predate the last small balance tweaks.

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
- `./screenshots/03-wave4-gameplay.png`
- `./screenshots/04-wave5-boss-grievous.png`
- `./screenshots/05-wave5-grievous-enraged.png`
- `./screenshots/06-wave5-boss-commander.png`
- `./screenshots/07-wave5-commander-enraged.png`
- `./screenshots/08-game-over.png`
- `./video/gameplay.mp4` (30 s)
