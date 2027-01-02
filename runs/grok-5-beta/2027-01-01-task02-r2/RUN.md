# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 02-blender-scene |
| **Run index** | 2 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (4 vCPU, no GPU), Blender 4.5.18 LTS |
| **Reasoning setting** | high |
| **Start (UTC)** | 2027-01-02T00:43:28Z |
| **End (UTC)** | 2027-01-02T01:00:50Z |
| **Wall time** | 17m 22s (cap 60). Final build finished at 2027-01-02T00:50:22Z (6m 54s); the rest was evidence capture, mostly the orbit video render. |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task02-r2/output/` |
| **Judge report** | pending (private judge) |

## Summary

Delivered a headless Blender script (`blender/build_scene.py`), a README, `export/scene.glb` and a 1280×720 `export/preview.png`.

The scene has a circular stepped platform with glowing rings, three armoured pillars, a B1-style battle droid holding a blaster, a three-legged droideka with an arched spine and twin blasters, and a few crates and canisters. It uses 15 PBR materials, one sun light and two area lights, and renders in Cycles with a soft bloom.

Run with `blender --background --python-exit-code 1 --python blender/build_scene.py` (about 1 minute).

Setup notes: `prepare-run.sh 02` was rejected, so the full folder name was used. The preinstalled Blender was 5.2.6, so Blender 4.5.18 LTS was downloaded to match the 4.x requirement. The script was also smoke-tested on 5.2.6.

### Known issues

- glTF has no area lights. The exporter warns and writes the two area lights as empty nodes; their type and energy are kept in node `extras`. Only the sun is a real light in the GLB.
- The floor and starfield backdrop are render-only and are not in the GLB.
- Each droid is merged into one static mesh per material, with no rig or separate limbs.
- Models are simplified primitives. The droideka's chest is a loose cluster of blobs, its head reads a bit like a snout, and the battle droid's chest marking is a floating oval. The droideka has no shield.
- The two droids aim at each other for composition, although they are allies in canon.
- Materials are flat colours with no textures or wear. Some parts intersect slightly.
- The three pillars stand in an arc behind the droids, so the layout is not rotationally symmetric.
- The orbit video is a separate low-sample render (854×480, 12 fps interpolated to 24 fps).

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

- `./screenshots/preview.png` — rendered preview
- `./screenshots/viewport.png` — Blender 4.5 viewport with the scene outliner
- `./video/orbit.mp4` — 8 s camera orbit
