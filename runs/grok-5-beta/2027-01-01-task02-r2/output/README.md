# Task 02 — Sci-fi diorama

`blender/build_scene.py` procedurally builds a sci-fi diorama, exports it to glTF and renders a preview. No Blender UI steps are needed.

**Tested Blender version:** 4.5.18 LTS (Linux x64). Also smoke-tested on 5.2.6 LTS.

## Run

From this directory (the `starter/` root):

```bash
blender --background --python-exit-code 1 --python blender/build_scene.py
```

Takes about a minute on 4 CPU cores. The script creates `export/` and writes:

- `export/scene.glb` — the diorama, camera and lights
- `export/preview.png` — 1280×720 Cycles render (64 samples, denoised)

Output paths are resolved from the script's location, so they land in `export/` even when run from another directory.

## Scene

| Object | Description |
| --- | --- |
| `Platform` | Circular stepped deck with plating, glowing rings and conduits |
| `Pillar_1`–`Pillar_3` | Three armoured pylons with emissive seams |
| `BattleDroid` | B1-style droid with snout head, backpack and blaster |
| `Droideka` | Three-legged destroyer droid with arched spine and twin blasters |
| `Props` | Crates and canisters |
| `SunLight` | Warm sun light |
| `AreaLight_Key`, `AreaLight_Rim` | Cool key and blue rim area lights |

Each group is an empty parent with one mesh child per material (e.g. `Droideka_DroidekaBronze`).

## Notes

- glTF cannot store area lights, so the exporter warns `Unsupported light source AREA`. Their nodes are still in the GLB with `light_type` and `light_energy` in `extras`. The sun exports as a directional light.
- The floor and starfield backdrop are render-only and are left out of the GLB.
