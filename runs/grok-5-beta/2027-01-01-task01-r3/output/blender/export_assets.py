"""Procedurally build and export all GLB assets for the Clone Wars FPS.

Usage (Blender 4.x, headless):
    blender -b --factory-startup -P blender/export_assets.py

Geometry is authored in game space (Y up, +Z forward for characters,
-Z forward for first-person weapons) and converted to Blender space.
Each asset is a handful of named parts; articulated parts keep their
origin at the joint so the game can animate them.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "client", "public", "models")
OUT = os.path.normpath(OUT)

# name: (rgb, metallic, roughness, emission)
PALETTE = {
    "white": ((0.82, 0.83, 0.85), 0.0, 0.45, 0),
    "blue": ((0.08, 0.25, 0.75), 0.1, 0.45, 0),
    "orange": ((0.9, 0.38, 0.05), 0.1, 0.45, 0),
    "dark": ((0.06, 0.065, 0.075), 0.3, 0.55, 0),
    "metal": ((0.28, 0.3, 0.34), 0.5, 0.4, 0),
    "tan": ((0.72, 0.56, 0.34), 0.1, 0.6, 0),
    "tan_dark": ((0.42, 0.3, 0.17), 0.2, 0.6, 0),
    "steel": ((0.3, 0.38, 0.5), 0.4, 0.45, 0),
    "steel_dark": ((0.13, 0.16, 0.22), 0.4, 0.5, 0),
    "bronze": ((0.55, 0.3, 0.14), 0.5, 0.4, 0),
    "red": ((0.6, 0.08, 0.06), 0.2, 0.5, 0),
    "yellow": ((0.85, 0.62, 0.08), 0.1, 0.5, 0),
    "olive": ((0.3, 0.36, 0.22), 0.2, 0.6, 0),
    "bone": ((0.86, 0.82, 0.72), 0.1, 0.4, 0),
    "cape": ((0.35, 0.04, 0.06), 0.0, 0.9, 0),
    "purple": ((0.3, 0.14, 0.45), 0.3, 0.45, 0),
    "stone": ((0.55, 0.4, 0.3), 0.0, 0.95, 0),
    "stone_dark": ((0.36, 0.25, 0.2), 0.0, 0.95, 0),
    "concrete": ((0.45, 0.45, 0.47), 0.0, 0.85, 0),
    "glow_blue": ((0.2, 0.6, 1.0), 0.0, 0.4, 4),
    "glow_red": ((1.0, 0.12, 0.06), 0.0, 0.4, 4),
    "glow_green": ((0.2, 1.0, 0.35), 0.0, 0.4, 4),
    "glow_orange": ((1.0, 0.5, 0.08), 0.0, 0.4, 4),
    "glow_purple": ((0.75, 0.3, 1.0), 0.0, 0.4, 4),
}

MATS = {}


def material(name):
    if name in MATS:
        return MATS[name]
    rgb, metal, rough, emit = PALETTE[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
        bsdf.inputs["Emission Strength"].default_value = emit
    MATS[name] = m
    return m


def to_blender(v):
    return Vector((v[0], -v[2], v[1]))


class Part:
    def __init__(self, name, pivot=(0, 0, 0)):
        self.name = name
        self.pivot = Vector(pivot)
        self.bm = bmesh.new()
        self.slots = []

    def _add(self, tmp, mat, matrix, smooth=False):
        if mat not in self.slots:
            self.slots.append(mat)
        idx = self.slots.index(mat)
        vmap = {v: self.bm.verts.new(to_blender(matrix @ v.co - self.pivot)) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = idx
            nf.smooth = smooth and len(f.verts) <= 4
        tmp.free()
        return self

    @staticmethod
    def _m(pos, rot=(0, 0, 0), scale=(1, 1, 1)):
        r = Euler([math.radians(a) for a in rot], "XYZ").to_matrix().to_4x4()
        return Matrix.Translation(Vector(pos)) @ r @ Matrix.Diagonal((*scale, 1))

    def box(self, mat, pos, size, rot=(0, 0, 0), taper=1.0, bevel=0.0):
        """Box; taper scales the top face in X/Z."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        tx, tz = taper if isinstance(taper, tuple) else (taper, taper)
        for v in bm.verts:
            top = v.co.y > 0
            v.co.x *= size[0] * (tx if top else 1)
            v.co.y *= size[1]
            v.co.z *= size[2] * (tz if top else 1)
        if bevel:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.3),
                            segments=1, affect="EDGES", profile=0.5)
        return self._add(bm, mat, self._m(pos, rot))

    def cyl(self, mat, pos, r, h, axis="y", r2=None, seg=10, rot=(0, 0, 0), scale=(1, 1, 1)):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r, radius2=r if r2 is None else r2, depth=h)
        # cone is along Z; orient so +radius2 points along axis
        fix = {"y": Matrix.Rotation(-math.pi / 2, 4, "X"),
               "x": Matrix.Rotation(math.pi / 2, 4, "Y"),
               "z": Matrix.Identity(4)}[axis]
        bmesh.ops.transform(bm, matrix=fix, verts=bm.verts)
        return self._add(bm, mat, self._m(pos, rot, scale), smooth=seg >= 8)

    def ball(self, mat, pos, r, scale=(1, 1, 1), seg=10, rot=(0, 0, 0)):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(4, seg // 2 + 1), radius=r)
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(-math.pi / 2, 4, "X"), verts=bm.verts)
        return self._add(bm, mat, self._m(pos, rot, scale), smooth=True)

    def limb(self, mat, a, b, r, r2=None, seg=8):
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r, radius2=r if r2 is None else r2, depth=d.length)
        m = Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        return self._add(bm, mat, m, smooth=seg >= 8)

    def rock(self, mat, pos, size, seed=0, rough=0.22, sub=2):
        rng = random.Random(seed)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
        for v in bm.verts:
            v.co *= 1 + rng.uniform(-rough, rough)
            if v.co.y < -0.4:
                v.co.y = -0.4
        return self._add(bm, mat, self._m(pos, (0, rng.uniform(0, 360), 0), size))

    def build(self, root):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for s in self.slots:
            me.materials.append(material(s))
        ob = bpy.data.objects.new(self.name, me)
        ob.location = to_blender(self.pivot)
        ob.parent = root
        bpy.context.scene.collection.objects.link(ob)


def export(name, parts):
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    root = bpy.data.objects.new("root_" + name, None)
    bpy.context.scene.collection.objects.link(root)
    for p in parts:
        p.build(root)
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True,
                              export_apply=True, export_animations=False)
    print("exported", path)


# ---------------------------------------------------------------- player

def fp_arms():
    """First-person clone arms, origin at the weapon grip."""
    p = Part("arms")
    # right arm on the grip
    p.box("dark", (0.005, -0.03, 0.02), (0.075, 0.1, 0.1), rot=(-15, 0, 0), bevel=0.02)
    p.box("white", (0.04, -0.03, 0.03), (0.02, 0.07, 0.07), rot=(-15, 0, 0))
    p.limb("dark", (0.02, -0.06, 0.06), (0.08, -0.13, 0.18), 0.04)
    p.limb("white", (0.07, -0.12, 0.16), (0.2, -0.3, 0.55), 0.05, 0.07, seg=10)
    p.limb("blue", (0.1, -0.16, 0.25), (0.12, -0.19, 0.31), 0.06, 0.062, seg=10)
    # left arm supporting the foregrip
    p.box("dark", (-0.01, 0.0, -0.3), (0.09, 0.08, 0.11), bevel=0.02)
    p.box("white", (-0.055, 0.0, -0.3), (0.02, 0.06, 0.08))
    p.limb("dark", (-0.04, -0.03, -0.27), (-0.12, -0.1, -0.17), 0.04)
    p.limb("white", (-0.11, -0.09, -0.18), (-0.42, -0.38, 0.3), 0.05, 0.07, seg=10)
    p.limb("blue", (-0.17, -0.146, -0.087), (-0.21, -0.183, -0.025), 0.059, 0.062, seg=10)
    return [p]


def clone_trooper():
    b = Part("body")
    b.box("dark", (0, 1.0, 0), (0.36, 0.2, 0.22), bevel=0.03)
    b.box("white", (0, 1.02, 0), (0.42, 0.1, 0.27), bevel=0.02)
    for x in (-0.14, 0, 0.14):
        b.box("white", (x, 1.02, 0.15), (0.1, 0.1, 0.06), bevel=0.01)
    b.box("white", (0, 1.2, 0), (0.32, 0.26, 0.22), taper=1.15, bevel=0.03)
    b.box("white", (0, 1.45, 0), (0.42, 0.3, 0.27), taper=(1.2, 1.1), bevel=0.05)
    b.box("blue", (0.1, 1.47, 0.145), (0.1, 0.2, 0.03))
    b.box("white", (0, 1.42, -0.2), (0.3, 0.36, 0.14), bevel=0.03)
    b.cyl("dark", (0, 1.65, 0), 0.07, 0.12)
    # helmet
    b.ball("white", (0, 1.82, 0), 0.16, scale=(0.95, 1.05, 1.1), seg=14)
    b.box("white", (0, 1.73, 0.05), (0.24, 0.14, 0.24), taper=1.1, bevel=0.04)
    b.box("dark", (0, 1.82, 0.165), (0.22, 0.045, 0.04))
    b.box("dark", (0, 1.76, 0.175), (0.045, 0.12, 0.03))
    b.box("blue", (0, 1.99, -0.01), (0.03, 0.06, 0.24), taper=(1, 0.7))
    b.box("dark", (0, 1.69, 0.175), (0.1, 0.03, 0.02))
    for s in (-1, 1):
        b.ball("blue", (s * 0.3, 1.55, 0), 0.12, scale=(1, 0.8, 1.1))
    # arms holding a rifle
    b.limb("white", (0.3, 1.52, 0), (0.32, 1.25, 0.1), 0.07)
    b.limb("white", (0.32, 1.25, 0.1), (0.12, 1.25, 0.35), 0.065)
    b.limb("white", (-0.3, 1.52, 0), (-0.28, 1.25, 0.15), 0.07)
    b.limb("white", (-0.28, 1.25, 0.15), (-0.1, 1.32, 0.45), 0.065)
    b.box("dark", (0.0, 1.32, 0.42), (0.08, 0.12, 0.7), rot=(-10, -40, 0))
    parts = [b]
    for s, n in ((-1, "leg_l"), (1, "leg_r")):
        x = s * 0.12
        leg = Part(n, (x, 0.95, 0))
        leg.limb("white", (x, 0.95, 0), (x, 0.52, 0.02), 0.1, 0.08)
        leg.ball("dark", (x, 0.5, 0.02), 0.08)
        leg.box("blue", (x, 0.5, 0.09), (0.1, 0.1, 0.05))
        leg.limb("white", (x, 0.48, 0.02), (x, 0.1, 0), 0.085, 0.07)
        leg.box("white", (x, 0.06, 0.05), (0.15, 0.12, 0.28), bevel=0.03)
        parts.append(leg)
    return parts


# ---------------------------------------------------------------- weapons
# Origin at grip, barrel along -Z.

def blaster():
    p = Part("weapon")
    p.box("dark", (0, -0.03, 0.01), (0.045, 0.14, 0.06), rot=(-15, 0, 0), bevel=0.008)
    p.box("dark", (0, 0.08, -0.15), (0.07, 0.1, 0.5), bevel=0.012)
    p.box("metal", (0, 0.09, -0.25), (0.08, 0.06, 0.28), bevel=0.01)
    p.box("dark", (0, 0.05, 0.16), (0.04, 0.07, 0.16), bevel=0.01)
    p.cyl("metal", (0, 0.09, -0.55), 0.022, 0.35, axis="z")
    p.cyl("dark", (0, 0.09, -0.72), 0.032, 0.08, axis="z")
    for i in range(4):
        p.cyl("dark", (0, 0.09, -0.44 - i * 0.05), 0.034, 0.015, axis="z")
    p.cyl("dark", (0, 0.16, -0.14), 0.018, 0.16, axis="z")
    p.box("dark", (0, 0.14, -0.14), (0.02, 0.03, 0.06))
    p.cyl("glow_blue", (0, 0.16, -0.058), 0.011, 0.005, axis="z")
    p.box("glow_blue", (0, 0.09, -0.25), (0.084, 0.015, 0.2))
    p.box("metal", (0, 0.0, -0.12), (0.04, 0.1, 0.07), rot=(10, 0, 0))
    return [p]


def shotgun():
    p = Part("weapon")
    p.box("dark", (0, -0.03, 0.01), (0.05, 0.14, 0.065), rot=(-15, 0, 0), bevel=0.008)
    p.box("metal", (0, 0.08, -0.1), (0.1, 0.12, 0.36), bevel=0.015)
    p.box("orange", (0, 0.145, -0.1), (0.07, 0.02, 0.26))
    for s in (-1, 1):
        p.cyl("dark", (s * 0.028, 0.1, -0.45), 0.028, 0.4, axis="z")
        p.cyl("glow_orange", (s * 0.028, 0.1, -0.652), 0.018, 0.005, axis="z")
    p.box("orange", (0, 0.05, -0.36), (0.1, 0.07, 0.2), bevel=0.015)
    p.box("dark", (0, 0.05, 0.15), (0.045, 0.08, 0.16), bevel=0.012)
    p.cyl("dark", (0, 0.0, -0.13), 0.06, 0.08, axis="x")
    return [p]


def sniper_rifle():
    p = Part("weapon")
    p.box("dark", (0, -0.03, 0.01), (0.045, 0.14, 0.06), rot=(-15, 0, 0), bevel=0.008)
    p.box("olive", (0, 0.08, -0.18), (0.065, 0.09, 0.6), bevel=0.012)
    p.cyl("dark", (0, 0.09, -0.75), 0.016, 0.6, axis="z")
    p.box("dark", (0, 0.09, -1.05), (0.05, 0.04, 0.1))
    p.cyl("dark", (0, 0.19, -0.12), 0.03, 0.32, axis="z")
    p.cyl("dark", (0, 0.19, -0.3), 0.03, 0.08, axis="z", r2=0.045, rot=(0, 180, 0))
    p.cyl("glow_green", (0, 0.19, 0.042), 0.024, 0.005, axis="z")
    for z in (-0.04, -0.2):
        p.box("dark", (0, 0.14, z), (0.025, 0.05, 0.03))
    p.box("olive", (0, 0.06, 0.2), (0.04, 0.08, 0.18), bevel=0.01)
    p.box("glow_green", (0, 0.085, -0.3), (0.07, 0.012, 0.25))
    return [p]


def rocket_launcher():
    p = Part("weapon")
    p.box("dark", (0, -0.03, 0.01), (0.05, 0.14, 0.065), rot=(-15, 0, 0), bevel=0.008)
    p.cyl("olive", (0, 0.14, -0.3), 0.085, 0.8, axis="z", seg=14)
    p.cyl("dark", (0, 0.14, -0.7), 0.1, 0.1, axis="z", seg=14)
    p.cyl("dark", (0, 0.14, 0.1), 0.1, 0.08, axis="z", seg=14)
    for z in (-0.55, -0.45):
        p.cyl("yellow", (0, 0.14, z), 0.089, 0.04, axis="z", seg=14)
    p.cyl("red", (0, 0.14, -0.76), 0.06, 0.12, axis="z", r2=0.01, rot=(0, 180, 0))
    p.box("dark", (-0.11, 0.2, -0.15), (0.05, 0.08, 0.14), bevel=0.01)
    p.box("glow_red", (-0.11, 0.21, -0.078), (0.035, 0.04, 0.005))
    p.box("dark", (0, 0.05, -0.15), (0.06, 0.06, 0.45))
    return [p]


# ---------------------------------------------------------------- droids

def biped_legs(mat, joint, hip_y, spread, r, foot=(0.14, 0.08, 0.28)):
    legs = []
    for s, n in ((-1, "leg_l"), (1, "leg_r")):
        x = s * spread
        knee = hip_y * 0.52
        leg = Part(n, (x, hip_y, 0))
        leg.limb(mat, (x, hip_y, 0), (x, knee, 0.03), r, r * 0.85)
        leg.ball(joint, (x, knee, 0.03), r * 1.15, seg=8)
        leg.limb(mat, (x, knee, 0.03), (x, 0.08, 0), r * 0.85, r * 0.7)
        leg.box(mat, (x, foot[1] / 2, foot[2] * 0.2), foot, bevel=0.02)
        legs.append(leg)
    return legs


def battle_droid():
    b = Part("body")
    b.box("tan", (0, 1.0, 0), (0.3, 0.12, 0.16), bevel=0.03)
    b.cyl("tan_dark", (0, 1.15, 0), 0.05, 0.25)
    b.box("tan", (0, 1.4, 0), (0.26, 0.34, 0.18), taper=(1.5, 1.2), bevel=0.03)
    b.box("tan_dark", (0, 1.42, -0.18), (0.3, 0.42, 0.16), bevel=0.03)
    b.cyl("tan_dark", (0.1, 1.85, -0.2), 0.012, 0.5, seg=6)
    b.limb("tan_dark", (0, 1.55, 0), (0, 1.78, 0.05), 0.03)
    b.box("tan", (0, 1.8, 0.14), (0.13, 0.13, 0.42), rot=(28, 0, 0), taper=(0.9, 0.9), bevel=0.03)
    for s in (-1, 1):
        b.box("dark", (s * 0.066, 1.84, 0.14), (0.02, 0.04, 0.07), rot=(28, 0, 0))
        b.ball("tan_dark", (s * 0.24, 1.52, 0), 0.06, seg=8)
    b.limb("tan", (0.24, 1.52, 0), (0.28, 1.25, 0.08), 0.035)
    b.limb("tan", (0.28, 1.25, 0.08), (0.15, 1.3, 0.35), 0.035)
    b.limb("tan", (-0.24, 1.52, 0), (-0.24, 1.27, 0.15), 0.035)
    b.limb("tan", (-0.24, 1.27, 0.15), (0.1, 1.32, 0.5), 0.035)
    b.box("dark", (0.14, 1.36, 0.5), (0.06, 0.1, 0.55))
    b.cyl("dark", (0.14, 1.38, 0.85), 0.02, 0.2, axis="z", seg=6)
    return [b] + biped_legs("tan", "tan_dark", 0.98, 0.12, 0.045)


def super_battle_droid():
    b = Part("body")
    b.box("steel_dark", (0, 1.05, 0), (0.5, 0.22, 0.32), bevel=0.05)
    b.cyl("steel_dark", (0, 1.25, 0), 0.14, 0.3)
    b.box("steel", (0, 1.65, 0), (0.55, 0.6, 0.45), taper=(1.6, 1.2), bevel=0.07)
    b.box("steel", (0, 2.0, 0.05), (0.8, 0.25, 0.5), taper=(0.5, 0.7), bevel=0.05)
    b.box("steel_dark", (0, 1.92, 0.3), (0.22, 0.22, 0.12), bevel=0.03)
    b.ball("glow_red", (0.12, 1.7, 0.27), 0.05, seg=8)
    b.box("glow_red", (0, 1.94, 0.365), (0.14, 0.03, 0.02))
    for s in (-1, 1):
        b.ball("steel", (s * 0.52, 1.85, 0), 0.18)
        b.limb("steel_dark", (s * 0.55, 1.8, 0), (s * 0.6, 1.4, 0.05), 0.09)
        b.limb("steel", (s * 0.6, 1.4, 0.05), (s * 0.52, 1.42, 0.6), 0.13, 0.11)
        b.cyl("dark", (s * 0.52, 1.42, 0.7), 0.05, 0.25, axis="z")
    return [b] + biped_legs("steel", "steel_dark", 1.02, 0.2, 0.11, (0.26, 0.14, 0.42))


def droideka():
    b = Part("body")
    b.ball("bronze", (0, 0.85, 0), 0.28, scale=(1, 0.8, 1))
    for i in range(3):
        a = math.radians(90 + i * 120 + 180)
        c, s = math.cos(a), math.sin(a)
        knee = (c * 0.6, 1.0, s * 0.6)
        b.limb("bronze", (c * 0.15, 0.8, s * 0.15), knee, 0.06)
        b.ball("dark", knee, 0.08, seg=8)
        b.limb("bronze", knee, (c * 0.8, 0.0, s * 0.8), 0.06, 0.02)
    # curved spine
    spine = [(0, 0.95, -0.1), (0, 1.25, -0.35), (0, 1.6, -0.35), (0, 1.85, -0.12), (0, 1.9, 0.15)]
    for a, c in zip(spine, spine[1:]):
        b.limb("bronze", a, c, 0.13, 0.12)
        b.ball("bronze", c, 0.16, scale=(1.5, 0.8, 1))
    b.box("bronze", (0, 1.85, 0.32), (0.3, 0.14, 0.4), rot=(20, 0, 0), bevel=0.04)
    b.box("glow_red", (0, 1.82, 0.52), (0.2, 0.04, 0.03))
    for s in (-1, 1):
        b.limb("dark", (s * 0.1, 1.3, -0.3), (s * 0.5, 1.2, 0.0), 0.05)
        b.box("bronze", (s * 0.52, 1.2, 0.15), (0.2, 0.22, 0.5), bevel=0.04)
        for dy in (-0.05, 0.05):
            b.cyl("dark", (s * 0.52, 1.2 + dy, 0.55), 0.035, 0.4, axis="z", seg=8)
    return [b]


def charging_droid():
    b = Part("body")
    b.box("red", (0, 1.3, 0.1), (0.5, 0.5, 0.4), rot=(30, 0, 0), taper=1.3, bevel=0.06)
    b.box("dark", (0, 1.0, -0.05), (0.36, 0.2, 0.28), bevel=0.04)
    b.box("red", (0, 1.6, 0.38), (0.26, 0.2, 0.3), rot=(20, 0, 0), bevel=0.04)
    b.box("glow_orange", (0, 1.6, 0.54), (0.2, 0.05, 0.03))
    # ram shield
    b.box("metal", (0, 1.05, 0.65), (0.9, 0.65, 0.1), rot=(15, 0, 0), taper=(0.8, 1), bevel=0.03)
    b.box("yellow", (0, 1.05, 0.71), (0.7, 0.12, 0.03), rot=(15, 0, 0))
    for s in (-1, 1):
        b.limb("metal", (s * 0.3, 1.3, 0.7), (s * 0.38, 1.45, 1.15), 0.07, 0.0, seg=6)
        b.limb("dark", (s * 0.35, 1.45, 0.15), (s * 0.3, 1.1, 0.6), 0.07)
        b.cyl("dark", (s * 0.18, 1.4, -0.3), 0.1, 0.4, axis="z", rot=(20, 0, 0))
        b.cyl("glow_orange", (s * 0.18, 1.33, -0.5), 0.07, 0.04, axis="z", rot=(20, 0, 0))
    return [b] + biped_legs("dark", "red", 0.98, 0.18, 0.08, (0.2, 0.12, 0.36))


def bomber():
    b = Part("body")
    b.ball("red", (0, 0.85, 0), 0.45, seg=14)
    b.cyl("yellow", (0, 0.85, 0), 0.465, 0.14, seg=14)
    b.cyl("dark", (0, 1.32, 0), 0.15, 0.15)
    b.ball("glow_orange", (0, 1.45, 0), 0.1)
    for s in (-1, 1):
        b.ball("glow_orange", (s * 0.14, 1.05, 0.38), 0.06, seg=8)
    legs = []
    for s, n in ((-1, "leg_l"), (1, "leg_r")):
        leg = Part(n, (s * 0.2, 0.5, 0))
        leg.limb("dark", (s * 0.2, 0.5, 0), (s * 0.25, 0.08, 0), 0.06)
        leg.box("dark", (s * 0.25, 0.05, 0.06), (0.18, 0.1, 0.3))
        legs.append(leg)
    return [b] + legs


def crab():
    b = Part("body")
    b.ball("bronze", (0, 0.9, 0), 0.7, scale=(1.3, 0.6, 1.0), seg=14)
    b.ball("red", (0, 1.15, -0.1), 0.45, scale=(1.2, 0.5, 1))
    for x in (-0.25, 0, 0.25):
        b.ball("glow_red", (x, 1.0, 0.66), 0.08, seg=8)
    for s in (-1, 1):
        b.limb("dark", (s * 0.6, 0.85, 0.4), (s * 0.9, 0.9, 0.9), 0.1)
        b.ball("bronze", (s * 0.9, 0.9, 1.05), 0.25, scale=(0.9, 0.8, 1.3))
        b.limb("bronze", (s * 0.9, 1.0, 1.2), (s * 0.75, 1.05, 1.65), 0.12, 0.01, seg=6)
        b.limb("bronze", (s * 0.9, 0.8, 1.2), (s * 0.78, 0.8, 1.55), 0.1, 0.01, seg=6)
    parts = [b]
    for s, n in ((-1, "leg_l"), (1, "leg_r")):
        leg = Part(n, (s * 0.7, 0.9, 0))
        for z in (-0.45, 0, 0.4):
            knee = (s * 1.25, 1.25, z * 1.3)
            leg.limb("dark", (s * 0.7, 0.9, z), knee, 0.07)
            leg.limb("bronze", knee, (s * 1.5, 0, z * 1.6), 0.09, 0.02, seg=6)
        parts.append(leg)
    return parts


def sniper_droid():
    b = Part("body")
    b.box("olive", (0, 1.25, 0), (0.3, 0.14, 0.18), bevel=0.03)
    b.cyl("dark", (0, 1.42, 0), 0.05, 0.3)
    b.box("olive", (0, 1.72, 0), (0.3, 0.4, 0.22), taper=1.3, bevel=0.04)
    b.cyl("dark", (0, 2.0, 0), 0.04, 0.2)
    b.box("olive", (0, 2.15, 0.03), (0.26, 0.18, 0.3), bevel=0.04)
    b.cyl("dark", (0.04, 2.16, 0.2), 0.07, 0.12, axis="z")
    b.cyl("glow_red", (0.04, 2.16, 0.265), 0.05, 0.01, axis="z")
    b.cyl("dark", (-0.1, 2.45, -0.05), 0.01, 0.5, seg=6)
    b.box("olive", (0, 1.6, -0.16), (0.55, 0.8, 0.04), rot=(8, 0, 0), taper=0.8)
    b.limb("dark", (0.22, 1.85, 0), (0.3, 1.6, 0.15), 0.04)
    b.limb("olive", (0.3, 1.6, 0.15), (0.22, 1.7, 0.35), 0.04)
    b.limb("dark", (-0.22, 1.85, 0), (-0.15, 1.6, 0.3), 0.04)
    b.limb("olive", (-0.15, 1.6, 0.3), (0.2, 1.72, 0.65), 0.04)
    b.box("dark", (0.22, 1.78, 0.5), (0.07, 0.12, 0.7))
    b.cyl("dark", (0.22, 1.8, 1.3), 0.022, 1.0, axis="z", seg=6)
    b.cyl("metal", (0.22, 1.9, 0.5), 0.035, 0.3, axis="z", seg=8)
    return [b] + biped_legs("olive", "dark", 1.22, 0.13, 0.045)


def swarm():
    b = Part("body")
    b.ball("metal", (0, 0, 0), 0.25, scale=(1, 0.75, 1.1))
    b.ball("glow_red", (0, 0, 0.24), 0.09, seg=8)
    b.cyl("dark", (0, -0.2, 0.15), 0.03, 0.3, axis="z", seg=6)
    for s in (-1, 1):
        b.box("dark", (s * 0.38, 0.05, 0), (0.35, 0.04, 0.1))
        b.cyl("orange", (s * 0.58, 0.08, 0), 0.18, 0.06, seg=10)
        b.cyl("glow_orange", (s * 0.58, 0.04, 0), 0.1, 0.03, seg=8)
    return [b]


# ---------------------------------------------------------------- bosses

def grievous():
    b = Part("body")
    b.box("dark", (0, 1.9, 0), (0.6, 0.3, 0.4), bevel=0.06)
    b.cyl("dark", (0, 2.3, 0), 0.14, 0.7)
    b.ball("glow_green", (0, 2.55, 0.15), 0.2)
    for s in (-1, 1):
        b.box("bone", (s * 0.3, 2.95, 0.05), (0.45, 0.8, 0.6), rot=(0, 0, -s * 12), taper=(1.3, 1.1), bevel=0.08)
        b.ball("bone", (s * 0.75, 3.3, 0), 0.3, scale=(1.2, 0.7, 1))
    b.limb("dark", (0, 3.3, 0), (0, 3.6, 0.2), 0.1)
    # skull mask
    b.box("bone", (0, 3.75, 0.28), (0.28, 0.6, 0.3), taper=(1.7, 1.2), bevel=0.05)
    for s in (-1, 1):
        b.box("dark", (s * 0.11, 3.82, 0.45), (0.14, 0.1, 0.04), rot=(0, 0, s * 25))
        b.box("glow_orange", (s * 0.11, 3.82, 0.475), (0.07, 0.04, 0.02), rot=(0, 0, s * 25))
        b.box("bone", (s * 0.27, 3.95, 0.25), (0.05, 0.45, 0.2), rot=(0, 0, -s * 10), taper=0.3)
    b.box("cape", (0, 2.0, -0.45), (2.0, 2.7, 0.06), rot=(-8, 0, 0), taper=(0.6, 1))
    parts = [b]
    arms = Part("arms", (0, 3.1, 0.2))
    for i, (s, up) in enumerate(((-1, 1), (1, 1), (-1, -1), (1, -1))):
        sh = (s * 0.7, 3.2 + up * 0.1, 0.1)
        el = (s * 1.4, 3.1 + up * 0.6, 0.3)
        ha = (s * 1.8, 3.1 + up * 1.1, 0.8)
        tip = (s * 2.5, 3.1 + up * 2.3, 1.1)
        arms.limb("dark", sh, el, 0.07)
        arms.limb("bone", el, ha, 0.1, 0.08)
        arms.ball("dark", ha, 0.11, seg=8)
        d = (Vector(tip) - Vector(ha)).normalized()
        arms.limb("metal", Vector(ha) - d * 0.15, Vector(ha) + d * 0.2, 0.05)
        arms.limb("glow_blue" if i % 3 == 0 else "glow_green", Vector(ha) + d * 0.2, tip, 0.05, 0.04)
    parts.append(arms)
    for s, n in ((-1, "leg_l"), (1, "leg_r")):
        x = s * 0.35
        leg = Part(n, (x, 1.9, 0))
        leg.limb("bone", (x, 1.9, 0), (x * 1.5, 1.1, 0.35), 0.16, 0.12)
        leg.ball("dark", (x * 1.5, 1.1, 0.35), 0.13, seg=8)
        leg.limb("bone", (x * 1.5, 1.1, 0.35), (x * 1.6, 0.15, 0), 0.12, 0.08)
        for t in (-1, 0, 1):
            leg.limb("dark", (x * 1.6, 0.15, 0), (x * 1.6 + t * 0.2, 0.03, 0.45), 0.07, 0.03, seg=6)
        parts.append(leg)
    return parts


def commander():
    b = Part("body")
    b.box("dark", (0, 1.8, 0), (1.2, 0.5, 0.8), bevel=0.1)
    b.cyl("metal", (0, 2.2, 0), 0.4, 0.5)
    b.box("purple", (0, 3.0, 0), (1.3, 1.3, 1.0), taper=(1.5, 1.2), bevel=0.15)
    b.box("yellow", (0, 3.1, 0.58), (0.9, 0.5, 0.1), rot=(4, 0, 0), taper=1.3)
    b.ball("glow_purple", (0, 3.1, 0.65), 0.18)
    b.box("purple", (0, 4.0, 0.05), (0.7, 0.6, 0.65), taper=(0.8, 0.9), bevel=0.1)
    b.box("glow_purple", (0, 4.02, 0.37), (0.5, 0.1, 0.05))
    b.box("yellow", (0, 4.45, 0), (0.1, 0.4, 0.6), taper=(1, 0.5))
    b.box("cape", (0, 2.2, -0.75), (2.2, 2.8, 0.08), rot=(-8, 0, 0), taper=(0.8, 1))
    for s in (-1, 1):
        b.box("yellow", (s * 1.25, 3.6, 0), (0.8, 0.4, 1.1), rot=(0, 0, -s * 15), taper=0.7, bevel=0.08)
        b.box("dark", (s * 0.7, 4.05, -0.3), (0.5, 0.5, 0.7), bevel=0.06)
        for dx in (-0.12, 0.12):
            for dy in (-0.12, 0.12):
                b.cyl("glow_red", (s * 0.7 + dx, 4.05 + dy, 0.06), 0.08, 0.04, axis="z", seg=8)
    arms = Part("arms", (0, 3.3, 0))
    for s in (-1, 1):
        arms.limb("dark", (s * 1.25, 3.4, 0), (s * 1.4, 2.6, 0.1), 0.2)
        arms.cyl("purple", (s * 1.4, 2.6, 0.6), 0.32, 1.3, axis="z", r2=0.26, seg=12)
        arms.cyl("dark", (s * 1.4, 2.6, 1.5), 0.14, 0.7, axis="z")
        arms.cyl("glow_purple", (s * 1.4, 2.6, 1.86), 0.1, 0.03, axis="z")
    legs = biped_legs("purple", "dark", 1.75, 0.45, 0.26, (0.6, 0.3, 0.9))
    return [b, arms] + legs


# ---------------------------------------------------------------- environment

def pillar():
    p = Part("pillar")
    p.box("concrete", (0, 0.4, 0), (2.6, 0.8, 2.6), taper=0.85, bevel=0.08)
    p.cyl("stone", (0, 3.5, 0), 1.0, 5.6, r2=0.85, seg=8)
    for y in (1.6, 3.6, 5.4):
        p.cyl("metal", (0, y, 0), 1.05, 0.25, seg=8)
    p.cyl("glow_blue", (0, 4.5, 0), 0.93, 0.15, seg=8)
    p.box("concrete", (0, 6.6, 0), (1.9, 0.7, 1.9), taper=1.35, bevel=0.08)
    return [p]


def crate():
    p = Part("crate")
    p.box("olive", (0, 0.7, 0), (1.6, 1.4, 1.6), bevel=0.08)
    for y in (0.15, 1.25):
        p.box("dark", (0, y, 0), (1.68, 0.18, 1.68), bevel=0.03)
    for s in (-1, 1):
        p.box("yellow", (0, 0.7, s * 0.81), (0.9, 0.2, 0.03))
        p.box("yellow", (s * 0.81, 0.7, 0), (0.03, 0.2, 0.9))
        p.box("glow_blue", (0.5, 1.0, s * 0.81), (0.15, 0.08, 0.03))
    return [p]


def barricade():
    p = Part("barricade")
    p.box("concrete", (0, 0.6, 0), (4.0, 1.2, 1.0), taper=(0.95, 0.45), bevel=0.06)
    p.box("metal", (0, 1.25, 0), (3.9, 0.12, 0.55))
    for x in (-1.4, -0.7, 0, 0.7, 1.4):
        for s in (-1, 1):
            p.box("orange", (x, 0.75, s * 0.34), (0.3, 0.4, 0.04), rot=(-s * 13, 0, 20))
    for x in (-1.7, 1.7):
        p.box("glow_orange", (x, 1.36, 0), (0.2, 0.1, 0.2))
    return [p]


def rock():
    p = Part("rock")
    p.rock("stone", (0, 0.7, 0), (2.2, 1.9, 1.8), seed=3)
    p.rock("stone_dark", (1.6, 0.3, 0.8), (1.1, 0.9, 1.0), seed=7, sub=1)
    p.rock("stone_dark", (-1.5, 0.25, -0.6), (1.0, 0.7, 1.1), seed=11, sub=1)
    return [p]


def wall():
    p = Part("wall")
    p.box("concrete", (0, 3, 0), (10, 6, 2), taper=(1, 0.7))
    p.box("metal", (0, 6.2, 0), (10, 0.5, 1.8))
    p.box("dark", (0, 0.5, 0), (10, 1, 2.2))
    for x in (-4, 0, 4):
        p.box("metal", (x, 3, 0), (0.8, 6.4, 2.6), taper=(0.7, 0.7))
    for x in (-2, 2):
        p.box("glow_orange", (x, 4.2, 0), (2.2, 0.2, 1.7))
    return [p]


def spire():
    p = Part("spire")
    rng = random.Random(5)
    y = 0
    r = 9
    for i in range(6):
        h = rng.uniform(5, 8)
        r2 = r * rng.uniform(0.7, 0.95)
        p.cyl("stone" if i % 2 else "stone_dark", (rng.uniform(-0.8, 0.8), y + h / 2, rng.uniform(-0.8, 0.8)),
              r, h, r2=r2, seg=7, rot=(0, rng.uniform(0, 50), 0))
        y += h * 0.95
        r = r2 * 1.05
    p.cyl("stone", (0, y + 1, 0), r * 1.15, 3, r2=r * 0.8, seg=7)
    return [p]


def generator():
    p = Part("generator")
    p.cyl("dark", (0, 0.3, 0), 1.6, 0.6, r2=1.4, seg=8)
    p.cyl("glow_blue", (0, 1.8, 0), 0.6, 2.4, seg=12)
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        p.box("metal", (math.cos(a) * 1.0, 1.8, math.sin(a) * 1.0), (0.3, 2.6, 0.3))
    p.cyl("white", (0, 3.3, 0), 1.4, 0.6, r2=0.9, seg=8)
    p.cyl("blue", (0, 3.7, 0), 0.8, 0.25, seg=8)
    p.cyl("metal", (0, 4.6, 0), 0.08, 1.6, seg=6)
    p.ball("glow_red", (0, 5.45, 0), 0.15, seg=8)
    return [p]


def pickup():
    p = Part("pickup")
    p.box("white", (0, 0, 0), (0.6, 0.6, 0.6), bevel=0.1)
    p.box("glow_green", (0, 0, 0), (0.64, 0.14, 0.42))
    p.box("glow_green", (0, 0, 0), (0.64, 0.42, 0.14))
    p.box("glow_green", (0, 0, 0), (0.42, 0.14, 0.64))
    p.box("glow_green", (0, 0, 0), (0.14, 0.42, 0.64))
    return [p]


ASSETS = {
    "arms": fp_arms,
    "clone_trooper": clone_trooper,
    "blaster": blaster,
    "shotgun": shotgun,
    "sniper_rifle": sniper_rifle,
    "rocket_launcher": rocket_launcher,
    "battle_droid": battle_droid,
    "super_battle_droid": super_battle_droid,
    "droideka": droideka,
    "charging_droid": charging_droid,
    "bomber": bomber,
    "crab": crab,
    "sniper": sniper_droid,
    "swarm": swarm,
    "grievous": grievous,
    "commander": commander,
    "pillar": pillar,
    "crate": crate,
    "barricade": barricade,
    "rock": rock,
    "wall": wall,
    "spire": spire,
    "generator": generator,
    "pickup": pickup,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for name, fn in ASSETS.items():
        if not only or name in only:
            export(name, fn())


if __name__ == "__main__":
    main()
