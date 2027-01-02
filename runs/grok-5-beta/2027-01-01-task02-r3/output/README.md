# Task 02 — Sci-fi diorama

`blender/build_scene.py` procedurally builds a sci-fi diorama, exports it to glTF and renders a preview. No manual Blender UI steps are needed.

**Tested Blender version:** 4.5.18 LTS (Linux x64, Cycles CPU)

## Run

From this directory (the `starter/` root):

```bash
blender --background --python blender/build_scene.py
```

The script creates `export/` if needed and writes:

- `export/scene.glb` — meshes and PBR materials
- `export/preview.png` — 1280×720 Cycles render

Output paths are resolved from the script location, so they always land in `export/` next to `blender/`. The script exits non-zero on failure. A full run takes about 30 seconds on 4 CPU cores.

## Scene contents

| Object | Description |
| --- | --- |
| `Platform` | Circular floating platform with tiled deck, hazard trim and glowing rings |
| `Pillar_1`, `Pillar_2`, `Pillar_3` | Three pillars with light channels and cantilever arms |
| `BattleDroid` | B1-style battle droid holding a blaster |
| `Droideka` | Three-legged destroyer droid with segmented carapace and twin blasters |
| `BlasterBolts` | Bolts exchanged between the droids |
| `KeyArea`, `RimArea` | Area lights (warm key, cool rim) |
| `Sun` | Sun light |
| `Camera` | Render camera |

Lights, camera, the starfield world and compositor bloom are used for the render only; the GLB contains the geometry and materials.
