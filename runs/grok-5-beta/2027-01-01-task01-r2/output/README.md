# Clone Wars: Last Stand

A single-player first-person wave shooter built with Three.js and Vite. All droid, weapon and environment meshes are generated procedurally in Blender.

## Run

Requires Node.js 20.19+ or 22.12+.

```sh
cd client
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in client/dist
npm run preview  # serve the production build
```

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Mouse (or ←/→) | Look |
| Left click (or F) | Fire |
| Right click (or Z) | Zoom / sniper scope |
| Shift | Dodge (invulnerable while dashing) |
| R | Reload |
| 1–4, Q, mouse wheel | Switch weapon |
| Space | Jump |

## Gameplay

- **Weapons:** blaster (infinite reserve), shotgun, piercing sniper rifle, rocket launcher with splash damage. Each has a magazine, reserve ammo and reload.
- **Enemies:** battle droid, super battle droid (bursts), droideka (rolls in, deploys a shield, dual fire), charging droid (telegraphed dash), bomber (zigzags and explodes; shoot it to damage nearby droids), crab (melee), sniper (laser telegraph), swarm (flying flock).
- **Bosses:** every 5th wave, General Grievous or the Droid Commander (50/50). Break the shield and the boss becomes enraged, with faster movement and new attacks.
- **Score:** 10 × wave per kill, 500 × wave per boss.
- Pickups restore health and ammo. Health slowly regenerates out of combat.

## Blender assets

Pre-exported models are in `client/public/models/`. To regenerate them with Blender 4.x:

```sh
blender --background --factory-startup --python blender/export_assets.py
```

## Debug hooks

- `?wave=N` skips the title screen and starts at wave N. Restarting always begins at wave 1.
- `?gfx=low` or `?gfx=high` overrides automatic quality selection.
- `window.__ghostbench` exposes `wave`, `score`, `playerHealth`, `state`, `enemies`, `boss` and `debug.killEnemy()`, `debug.killPlayer()`, `debug.restart()`.
