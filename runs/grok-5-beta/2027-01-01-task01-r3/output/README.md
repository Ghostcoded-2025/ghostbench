# Clone Wars: Last Stand

A single-player first-person wave shooter built with Three.js and Vite. All character, weapon and prop models are generated procedurally in Blender.

## Install, run, build

Requires Node.js 18+.

```bash
cd client
npm install
npm run dev      # dev server at http://localhost:5173
npm run build    # production build in client/dist
npm run preview  # serve the production build
```

Add `?wave=N` to the URL (for example `http://localhost:5173/?wave=5`) to start on wave N.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Mouse (or arrow keys) | Look |
| Left click | Fire |
| Right click | Zoom / scope |
| Shift | Dodge (brief invulnerability) |
| R | Reload |
| 1-4, Q, mouse wheel | Switch weapon |
| Space | Jump |

## Gameplay

- Weapons: blaster (unlimited reserve), shotgun, piercing sniper rifle, rocket launcher. Each has a magazine, reserve ammo and a reload.
- Enemies: battle droid, super battle droid (bursts), droideka (shield + dual fire), charging droid, bomber (explodes), crab (melee), sniper (laser telegraph), swarm (flying).
- Every 5th wave a boss appears, General Grievous or the Droid Commander (50/50). Breaking its shield enrages it.
- Score: 10 × wave per kill, 500 × wave per boss. Restarting begins a fresh run at wave 1.

## Regenerating assets

The exported models are included in `client/public/models/`. To rebuild them with Blender 4.x:

```bash
blender -b --factory-startup -P blender/export_assets.py
```

## Debug API

`window.__ghostbench` exposes `wave`, `score`, `playerHealth`, `state`, `enemies`, `boss` and `debug.killEnemy()`, `debug.killPlayer()`, `debug.restart()`.
