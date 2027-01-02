# Run record

| Field | Value |
|-------|-------|
| **Model** | grok-5-beta |
| **Task** | 02-blender-scene |
| **Run index** | 1 |
| **Suite version** | 1.1.0 (main @ 5237fe6) |
| **Date** | 2027-01-01 |
| **Environment class** | Cursor Cloud Agent Ubuntu (4 vCPU, CPU only), Blender 4.5.18 LTS |
| **Reasoning setting** | on, high |
| **Wall time** | 10.0 minutes (cap 60). Start 2027-01-02T00:28:33Z, end 2027-01-02T00:38:30Z |
| **Tokens** | unknown |
| **Cost** | unknown |
| **Output** | `runs/grok-5-beta/2027-01-01-task02-r1/output/` |
| **Judge report** | Pending (`judge-report.json` / `.md` in this run folder) |

## Summary

Delivered a single headless Blender script, `blender/build_scene.py`, that procedurally builds a sci-fi diorama, exports `export/scene.glb` and renders `export/preview.png` at 1280×720. `README.md` records the tested version and the run command:

```bash
blender --background --factory-startup --python-exit-code 1 --python blender/build_scene.py
```

The scene contains a circular floating platform with glowing trim, three armored pillars, a B1-style battle droid with a blaster rifle, a three-legged droideka with twin blasters, a few props, a warm area key light and a cool sun rim light. Geometry is generated with bmesh and uses 15 PBR materials. The preview is a Cycles CPU render (96 samples, about one minute) with a procedural starfield and bloom.

The preinstalled Blender was 5.2.6, so Blender 4.5.18 LTS was downloaded from an official mirror. Wall time includes that download and the viewport capture. The orbit clip was rendered afterwards.

### Known issues

- glTF has no area light type. `Area_Light` exists in the Blender scene but is exported as an empty node with its settings in extras, and the exporter prints a warning.
- The starfield and bloom exist only in the render, so the GLB looks flatter in other viewers.
- Each character is one merged, unrigged mesh. The models are simplified: the battle droid's head is a loose approximation of a B1, and the droideka's legs and arms overlap visually from the preview angle.
- The droids face partly toward the camera, so their blasters are not aimed at each other.
- Materials are flat colors with no textures. The tapered underside of the platform is barely visible in the preview.
- Only tested on Blender 4.5.18. A full run takes about a minute on 4 CPU cores.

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

- `./screenshots/preview.png`: final 1280×720 render
- `./screenshots/viewport.png`: exported `scene.glb` re-imported into the Blender 4.5 viewport
- `./video/orbit.mp4`: short low-sample camera sweep around the diorama
