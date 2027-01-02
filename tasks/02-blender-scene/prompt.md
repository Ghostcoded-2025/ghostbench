# Task 02 — Blender diorama scene

In `starter/`, implement a Blender **4.x** workflow that runs **headless**.

## Script

Create or complete `blender/build_scene.py` so that when invoked headless it:

1. Builds a small **sci-fi diorama**:
   - Circular platform
   - **3** pillars
   - **Battle droid** and **droideka** (simple procedural meshes are fine)
   - Materials on major pieces
   - **Area** light + **Sun** light
2. Exports `export/scene.glb`
3. Renders `export/preview.png` at **1280×720**

## README

Document exact Blender version tested and the headless command to run.

## Constraints

- No manual steps in Blender UI required for export.
- Output paths relative to the task `starter/` root.