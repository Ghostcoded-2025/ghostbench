# Acceptance results: task 01 (grok-5-beta)

**9 / 9 PASS.** No changes were made to `output/` after reading `acceptance.md`.

Setup: a clean copy of the committed build (`git archive HEAD`) in `/tmp/acc`. Gameplay checks ran in headless Chrome (SwiftShader WebGL) driven by Playwright against the dev server. Inputs for A3 and the restart in A9 were real keyboard and mouse events. Later checks stepped the simulation through the exposed `window.game` object and used god mode or direct damage to move quickly.

| ID | Result | Evidence |
|----|--------|----------|
| A1 | PASS | `npm install` exited 0 with 0 vulnerabilities. `npm run dev` printed `VITE v8.4.6 ready in 170 ms`; `curl /` returned 200. The page loaded all 22 `.glb` files with no console or page errors. |
| A2 | PASS | `npm run build` printed `built in 215ms` and produced `dist/` (JS 686 kB, 177 kB gzipped). |
| A3 | PASS | Holding each key 0.4 s moved the player (x, z): W (0, -3.40), A (-3.36, 0), S (0, 3.38), D (3.53, 0). With pointer lock active, mouse movement changed yaw 0 → -0.74 and pitch 0 → 0.07. A left click took the clip from 30 to 29 on the HUD. R refilled it to 30 and Shift started the dodge cooldown. |
| A4 | PASS | Played waves 1→5 through the normal clear-and-advance flow. HUD read 1, 2, 3, 4. Battle droid HP rose 50, 55, 60, 65 and new types joined each wave. Spawn groups were 8, 14, 17, 17 (a swarm group holds 4 drones, so equal group counts can hide different totals; the target count is 8 + 3 × wave). |
| A5 | PASS | Clearing wave 4 led to wave 5 with a Commander in the shield phase (1600 shield, HUD "Shielded"). Over 200 forced wave-5 starts: 99 Grievous, 101 Commander. For both, 100 damage left 1500 shield and full health; breaking the shield set the phase to `enraged` and the HUD to "Enraged", with up to 7 (Grievous) and 10 (Commander) bolts in the air. |
| A6 | PASS | Each type ran alone for 9 s from 20 m away. See the table below. |
| A7 | PASS | Deleted `client/public/models/`, then ran Blender 4.2.3 LTS: `blender --background --factory-startup --python blender/export_assets.py`. Exit 0, "Exported 22 assets", 22 `.glb` files written. |
| A8 | PASS | Five seconds into wave 1, 11 distinct exported models were inside the view frustum or in the viewmodel: pillar, barricade, crate, rock, debris, tower, clone_trooper, battle_droid, swarm, arms, blaster. Confirmed visually in `screenshots/02-wave1-gameplay.png`. |
| A9 | PASS | One kill scored 10, 20, 30, 40 on waves 1–4; each boss kill on wave 5 scored 2500. Dying to enemies on wave 3 (1230 points preset) showed the game over screen with wave "3" and score "1,230". Clicking Restart returned to wave 1, score 0, 100 health. |

## A6 behaviour observations

| Type | Moved in 1 s | Final distance | Shots fired | Observed behaviour |
|------|-------------|----------------|-------------|--------------------|
| Battle droid | 3.6 m | 13.9 m | 4 | Keeps mid range, single shots |
| Super battle droid | 3.5 m | 7.7 m | 9 | Advances steadily, 3-round bursts |
| Droideka | 1.5 m | 18.5 m | 32 | 156 shield, holds position, paired bursts |
| Charger | 6.3 m | 8.0 m | 0 | windup → dash → recover cycle, melee damage |
| Bomber | 8.2 m | 1.9 m | 0 | Rushes in and self-destructs |
| Crab | 8.2 m | 2.0 m | 0 | Closes to melee and attacks repeatedly |
| Sniper | 0.1 m | 20.0 m | 2 | Holds long range, enters aim state before firing |
| Swarm | 7.2 m | 10.0 m | 9 | Pack of 4 flying at about 3 m height |

## What I'd fix

- The droideka's paired bursts dealt 113 damage in 9 s to a stationary target, which is harsher than intended.
- Crab and super battle droid behaviours are the simplest of the set; a pounce or knockback would set them apart more.
