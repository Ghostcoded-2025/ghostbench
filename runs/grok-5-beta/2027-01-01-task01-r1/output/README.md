# Clone Wars: Last Stand

A single-player first-person wave shooter built with Three.js and Vite. All character, weapon and environment meshes are generated procedurally in Blender.

## Run

Requires Node.js 20.19+ or 22.12+.

```sh
cd client
npm install
npm run dev       # http://localhost:5173
npm run build     # production build in client/dist
npm run preview   # serve the production build
```

The same commands also work from this root folder.

## Controls

| Input | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Look (arrow keys also turn) |
| Left click (or F) | Fire |
| Right click | Aim / sniper scope |
| Shift | Dodge (brief invulnerability) |
| R | Reload |
| 1–4, Q, mouse wheel | Switch weapon |
| Space | Jump |
| Esc / P | Pause |
| M | Mute |

## Gameplay

- Waves grow in size and toughness. Kills score `10 × wave`, bosses `500 × wave`.
- Every 5th wave brings **General Grievous** or **the Commander** (50/50). Break the shield and the boss becomes enraged.
- Eight enemy types unlock over waves 1–4: battle droid, charging droid, swarm, super battle droid, bomber, crab, sniper and shielded droideka.
- Weapons: blaster, shotgun, sniper rifle, rocket launcher. Shotgun, sniper and rockets are stronger against shields. Green pickups heal, yellow ones restore ammo.

## Blender assets

The exported `.glb` files are already in `client/public/models/`. To regenerate them with Blender 4.x:

```sh
blender -b --factory-startup --python blender/export_assets.py
```

## Grading hooks

- `?wave=N` skips the title screen and starts a run on wave N.
- `window.__ghostbench` exposes `wave`, `score`, `playerHealth`, `state`, `enemies`, `boss` and `debug.killEnemy()`, `debug.killPlayer()`, `debug.restart()`.
- On the title screen the first run is already initialised but frozen; calling a debug method starts play.
- Restarting always begins at wave 1.

## Layout

- `blender/export_assets.py` – procedural modelling and glTF export
- `client/src/config.js` – weapon, enemy and wave balance
- `client/src/main.js` – game loop, AI, combat, HUD, debug API
- `client/src/world.js`, `fx.js`, `audio.js` – arena, effects, synthesized sound
