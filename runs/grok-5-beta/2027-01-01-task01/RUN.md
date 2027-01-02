# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta (reasoning high) |
| **Task** | 01-clonewars-fps |
| **Suite version** | 1.0.0 |
| **Date** | 2027-01-01 (run label; actual UTC date 2027-01-02) |
| **Start** | 2027-01-02T00:12:07Z |
| **End** | 2027-01-02T00:21:09Z |
| **Wall time** | 9m 02s (build only, excludes self-check and evidence capture) |
| **Cost** | Unknown; token usage and cost were not available to the agent |
| **Output** | Branch `cursor/grok-5-beta-task01-d875`, folder `output/` |

## Summary

"Clone Wars: Last Stand", a single-player first-person wave shooter in Three.js + Vite (plain JavaScript).

- Escalating waves with HUD wave counter, score, health, ammo, radar and boss bar.
- All 8 roster enemy types, each with its own model and behaviour: battle droid, super battle droid (bursts), droideka (shield, dual fire), charger (telegraphed dash), bomber (zig-zag, explodes), crab (melee), sniper (laser telegraph), swarm (flying pack).
- Boss every 5th wave, 50/50 General Grievous or Droid Commander. Both start shielded and become enraged when the shield breaks.
- Four weapons (blaster, shotgun, sniper, rocket launcher) with ammo and reload. Dodge with invulnerability frames, health and ammo pickups, synthesized sound.
- Scoring 10 × wave per kill and 500 × wave per boss. Game over screen with restart.
- `blender/export_assets.py` procedurally builds 22 `.glb` models, all used in game.

## Known issues

- Models are built from primitives and animated procedurally by rotating rigid parts; there are no skeletal animations.
- Enemy navigation is simple steering around obstacles, so enemies can occasionally snag on cover.
- Balance was only tuned with a scripted bot. Boss fights, especially the Commander, may be too hard for a human player.
- Low barricades and crates cannot be jumped onto.
- The loader bakes glTF materials into vertex colours to cut draw calls, so per-material metalness and roughness are lost in game.
- No touch controls and no saved high score.

## What didn't work

- The preinstalled Blender was 5.2, and download.blender.org returned 403. Blender 4.2.3 LTS was fetched from a mirror and used for the export.
- The first playable build rendered a black world because the camera read coordinates from the wrong object. Fixed during the build.
- Early tuning was too punishing and close-range explosions filled the screen; both were toned down.
- Headless software rendering ran at roughly 6 fps, so testing stepped the simulation manually. Real-GPU performance and audio were not checked by a person.

## Objective results

Self-assessed. Evidence is in `acceptance-results.md`.

| ID | Pass? | Notes |
|----|-------|-------|
| A1 | PASS | |
| A2 | PASS | |
| A3 | PASS | |
| A4 | PASS | |
| A5 | PASS | |
| A6 | PASS | |
| A7 | PASS | |
| A8 | PASS | |
| A9 | PASS | |

## Screenshots

- `./screenshots/01-title.png`
- `./screenshots/02-wave1-gameplay.png`
- `./screenshots/03-wave4-enemy-variety.png`
- `./screenshots/04-wave5-boss-shielded.png`
- `./screenshots/05-wave5-boss-enraged.png`
- `./screenshots/06-wave5-other-boss.png`
- `./screenshots/07-game-over.png`
- `./video/gameplay.mp4` (34 s, no audio)

Capture notes: headless Chrome only managed about 6 fps in software rendering, so the video was rendered frame by frame at a fixed 24 fps timestep and encoded with ffmpeg. A script aimed, moved and fired. Wave 5 was reached with the `B` debug key and god mode (`G`) was on. For staging, the script placed some enemies, preset score and kills, applied extra damage to advance boss phases, and lowered health to trigger game over. The second boss was spawned directly for its screenshot.

## Judge

See `scorecard/judges/` and final row in `scorecard/scores.csv`.
