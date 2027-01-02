# Clone Wars: Last Stand

A single-player first-person wave shooter built with Three.js and Vite. All character, weapon and environment models are generated procedurally by a Blender script.

## Requirements

- Node.js 20.19+ or 22.12+ (required by Vite)
- A desktop browser with WebGL
- Blender 4.x, only needed to regenerate the models (pre-exported `.glb` files are included)

## Install and run

```sh
cd client
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173) and click **Deploy**.

## Production build

```sh
cd client
npm run build     # outputs to client/dist/
npm run preview   # serves the production build
```

## Regenerate models

From this folder:

```sh
blender --background --factory-startup --python blender/export_assets.py
```

This writes 22 `.glb` files to `client/public/models/`: 8 droid types, 2 bosses, a clone trooper, first-person arms, 4 weapons and 6 environment pieces.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Mouse (or arrow keys) | Look |
| Left click | Fire |
| Right click | Scope (sniper rifle) |
| Shift | Dodge (brief invulnerability) |
| Space | Jump |
| R | Reload |
| 1–4, Q, mouse wheel | Switch weapon |
| Esc / P | Pause |

## Gameplay

- Waves grow in size and toughness. New droid types join over the first four waves: battle droid, commando charger, swarm drones, super battle droid, bomber, crab droid, sniper droid and shielded droideka.
- Every 5th wave a boss appears, chosen 50/50 between General Grievous and the Droid Commander. Break its shield and it becomes enraged.
- Kills score 10 × wave; boss kills score 500 × wave.
- Weapons: blaster (unlimited reserve), scattergun, sniper rifle and rocket launcher. Heavy weapons are more effective against shields. Enemies drop health and ammo.

## Debug

- `N` skips to the next wave, `B` skips to the next boss wave, `G` toggles god mode.
- URL parameters: `?wave=5` starts on a given wave, `?boss=grievous` or `?boss=commander` forces a boss, `?noshadow` disables shadows.
