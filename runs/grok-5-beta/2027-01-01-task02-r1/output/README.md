# Task 02 — Sci-fi diorama

`blender/build_scene.py` procedurally builds a sci-fi diorama, exports it to glTF and renders a preview. No Blender UI steps are needed.

Tested Blender version: **4.5.18 LTS** (Linux x64, official build)

## Run

From this directory (the `starter/` root):

```bash
blender --background --factory-startup --python-exit-code 1 --python blender/build_scene.py
```

The shorter `blender --background --python blender/build_scene.py` works too. Outputs are resolved relative to the script's parent directory, so they always land here:

- `export/scene.glb` — meshes, PBR materials, camera and lights
- `export/preview.png` — 1280×720 Cycles CPU render (96 samples, denoised; about a minute on 4 cores)

The script creates `export/` if it is missing.

## Scene contents

| Object | Description |
| --- | --- |
| `Platform` | Circular floating deck with plating, hazard markings and glowing trim |
| `Pillar_1`, `Pillar_2`, `Pillar_3` | Three armored columns with light channels |
| `BattleDroid` | B1-style battle droid holding a blaster rifle |
| `Droideka` | Three-legged destroyer droid with twin blasters |
| `Props` | Crates, power canisters and a guard wall |
| `Area_Light` | Warm key light (AREA) |
| `Sun_Light` | Cool rim light (SUN) |
| `Camera` | Preview camera |

Each mesh is a single multi-material object. glTF cannot store area lights, so `Area_Light` is exported as an empty node whose extras record its type, energy, color and size (Blender prints an "Unsupported light source AREA" warning). The starfield background and bloom are render-only.
