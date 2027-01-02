"""Procedurally build and export all Clone Wars FPS meshes as .glb files.

Usage (Blender 4.x, headless):
    blender --background --factory-startup --python blender/export_assets.py

Conventions: Z is up. Characters face -Y (+Z in glTF). Weapons point +Y (-Z in glTF).
Each asset is a set of named parts (body, leg_l, leg_r, ...) whose origins sit on
their pivots so the game can animate them procedurally.
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_DIR = os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "client", "public", "models")
)

# name: (hex color, metallic, roughness, emission strength)
PALETTE = {
    "tan": ("c9a878", 0.2, 0.55, 0),
    "tan_dark": ("8a6f4a", 0.3, 0.6, 0),
    "steel": ("6f7f93", 0.6, 0.4, 0),
    "steel_dark": ("3a4352", 0.6, 0.45, 0),
    "black": ("1c1e24", 0.4, 0.5, 0),
    "bronze": ("a8643a", 0.6, 0.4, 0),
    "bronze_dark": ("5e3520", 0.6, 0.5, 0),
    "bone": ("d8d2c0", 0.2, 0.45, 0),
    "white": ("e8ecf0", 0.1, 0.4, 0),
    "blue": ("2f5fb8", 0.2, 0.45, 0),
    "olive": ("6b7048", 0.3, 0.55, 0),
    "red": ("9c2a24", 0.3, 0.5, 0),
    "cape": ("5a1418", 0.0, 0.9, 0),
    "yellow": ("d9a520", 0.3, 0.45, 0),
    "purple": ("5b4a7a", 0.5, 0.45, 0),
    "stone": ("8c6a52", 0.0, 0.9, 0),
    "stone_dark": ("5f4638", 0.0, 0.95, 0),
    "concrete": ("7d7a78", 0.1, 0.8, 0),
    "rust": ("8a4b2a", 0.5, 0.7, 0),
    "glow_red": ("ff3020", 0.0, 0.4, 4),
    "glow_orange": ("ff8a20", 0.0, 0.4, 4),
    "glow_blue": ("3aa0ff", 0.0, 0.4, 4),
    "glow_green": ("40ff60", 0.0, 0.4, 5),
    "glow_cyan": ("40e0ff", 0.0, 0.4, 3),
    "glow_yellow": ("ffd040", 0.0, 0.4, 3),
}


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def get_material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    hexcol, metal, rough, emit = PALETTE[name]
    col = tuple(srgb_to_linear(int(hexcol[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = col
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = col
        bsdf.inputs["Emission Strength"].default_value = emit
    mat.diffuse_color = col
    return mat


class Part:
    def __init__(self, name, pivot):
        self.name = name
        self.pivot = Vector(pivot)
        self.bm = bmesh.new()
        self.mats = []

    def _add(self, tmp, mat, matrix, smooth=False):
        if mat not in self.mats:
            self.mats.append(mat)
        idx = self.mats.index(mat)
        bmesh.ops.transform(tmp, matrix=Matrix.Translation(-self.pivot) @ matrix, verts=tmp.verts)
        vmap = {v: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            nf = self.bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = idx
            nf.smooth = smooth and len(f.verts) <= 4
        tmp.free()
        return self

    @staticmethod
    def _m(pos, rot=(0, 0, 0), scale=(1, 1, 1)):
        r = Euler([math.radians(a) for a in rot], "XYZ").to_matrix().to_4x4()
        return Matrix.Translation(pos) @ r @ Matrix.Diagonal((*scale, 1.0))

    def box(self, mat, pos, size, rot=(0, 0, 0), taper=1.0, bevel=0.12):
        """Box; taper scales the top face in X/Y."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        tx, ty = taper if isinstance(taper, tuple) else (taper, taper)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= tx
                v.co.y *= ty
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if bevel:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(size) * bevel,
                            segments=1, affect="EDGES", profile=0.5)
        return self._add(bm, mat, self._m(pos, rot))

    def cyl(self, mat, pos, r, h, rot=(0, 0, 0), r2=None, seg=12, scale=(1, 1, 1)):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r,
                              radius2=r if r2 is None else r2, depth=h)
        return self._add(bm, mat, self._m(pos, rot, scale), smooth=seg > 8)

    def ball(self, mat, pos, r, scale=(1, 1, 1), rot=(0, 0, 0), seg=12):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(4, seg // 2 + 2), radius=r)
        return self._add(bm, mat, self._m(pos, rot, scale), smooth=True)

    def limb(self, mat, a, b, r, r2=None, seg=8):
        """Cylinder spanning points a and b."""
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r,
                              radius2=r if r2 is None else r2, depth=d.length)
        m = Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        return self._add(bm, mat, m, smooth=seg > 8)

    def rock(self, mat, pos, r, scale, seed, rough=0.22):
        rng = random.Random(seed)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
        for v in bm.verts:
            v.co *= 1 + rng.uniform(-rough, rough)
            v.co.z = max(v.co.z, -r * 0.35)
        return self._add(bm, mat, self._m(pos, (0, 0, rng.uniform(0, 360)), scale))


class Asset:
    def __init__(self, name):
        self.name = name
        self.parts = {}

    def part(self, name, pivot=(0, 0, 0)):
        if name not in self.parts:
            self.parts[name] = Part(name, pivot)
        return self.parts[name]

    def export(self):
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)
        for p in self.parts.values():
            me = bpy.data.meshes.new(p.name)
            p.bm.to_mesh(me)
            p.bm.free()
            for m in p.mats:
                me.materials.append(get_material(m))
            ob = bpy.data.objects.new(p.name, me)
            ob.location = p.pivot
            bpy.context.scene.collection.objects.link(ob)
        path = os.path.join(OUT_DIR, self.name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True,
                                  export_apply=True, export_animations=False)
        print("exported", path)


SIDES = ((1, "l"), (-1, "r"))


def biped_legs(a, mat, joint, hip=0.95, w=0.13, r=0.045, foot=(0.14, 0.3, 0.08)):
    for s, n in SIDES:
        x = s * w
        p = a.part("leg_" + n, (x, 0, hip))
        knee = (x, -0.04, hip * 0.52)
        p.ball(joint, (x, 0, hip), r * 1.4, seg=8)
        p.limb(mat, (x, 0, hip), knee, r * 1.15, r)
        p.ball(joint, knee, r * 1.25, seg=8)
        p.limb(mat, knee, (x, 0.02, 0.08), r, r * 0.85)
        p.box(joint, (x, -0.06, foot[2] / 2), foot, taper=(0.8, 0.7))


def gun_arm(a, s, n, sh, mat, joint, r, gun_len=0.5, glow="glow_red"):
    x, y, z = sh
    p = a.part("arm_" + n, sh)
    elbow = (x + s * 0.04, y + 0.02, z - 0.28)
    hand = (x, y - 0.28, z - 0.3)
    p.ball(joint, sh, r * 1.5, seg=8)
    p.limb(mat, sh, elbow, r)
    p.limb(mat, elbow, hand, r * 0.9)
    p.box("black", (hand[0], hand[1] - 0.05, hand[2] + 0.03), (0.07, gun_len, 0.1))
    p.cyl("steel_dark", (hand[0], hand[1] - 0.05 - gun_len / 2 - 0.08, hand[2] + 0.04), 0.022, 0.2, (90, 0, 0), seg=8)
    p.box(glow, (hand[0], hand[1] - 0.05, hand[2] + 0.085), (0.03, gun_len * 0.5, 0.015), bevel=0)
    return p


# ---------------------------------------------------------------- droids

def battle_droid():
    a = Asset("battle_droid")
    b = a.part("body", (0, 0, 1.0))
    b.box("tan_dark", (0, 0, 0.98), (0.34, 0.16, 0.14))
    b.cyl("tan_dark", (0, 0, 1.15), 0.05, 0.3, seg=8)
    b.box("tan", (0, -0.01, 1.38), (0.26, 0.2, 0.3), taper=(1.5, 1.2))
    b.box("tan_dark", (0, 0.17, 1.38), (0.3, 0.16, 0.36))
    b.cyl("tan_dark", (0.1, 0.2, 1.75), 0.012, 0.45, seg=6)
    b.limb("tan_dark", (0, 0, 1.52), (0, -0.1, 1.7), 0.03)
    b.box("tan", (0, -0.2, 1.72), (0.13, 0.38, 0.12), rot=(18, 0, 0), taper=(0.9, 0.8))
    b.box("tan", (0, -0.08, 1.78), (0.15, 0.16, 0.13), taper=0.8)
    for s, _ in SIDES:
        b.box("glow_red", (s * 0.07, -0.2, 1.75), (0.03, 0.06, 0.035), bevel=0)
    biped_legs(a, "tan", "tan_dark")
    gun_arm(a, -1, "r", (-0.24, 0, 1.48), "tan", "tan_dark", 0.035)
    p = a.part("arm_l", (0.24, 0, 1.48))
    p.ball("tan_dark", (0.24, 0, 1.48), 0.05, seg=8)
    p.limb("tan", (0.24, 0, 1.48), (0.28, 0.02, 1.2), 0.035)
    p.limb("tan", (0.28, 0.02, 1.2), (0.28, -0.1, 0.95), 0.03)
    return a


def super_droid():
    a = Asset("super_droid")
    b = a.part("body", (0, 0, 1.0))
    b.box("steel_dark", (0, 0, 1.0), (0.5, 0.3, 0.2))
    b.cyl("steel_dark", (0, 0, 1.2), 0.14, 0.3)
    b.box("steel", (0, 0, 1.55), (0.5, 0.4, 0.55), taper=(1.9, 1.4))
    b.ball("steel", (0, 0, 1.82), 0.5, scale=(1.0, 0.62, 0.45))
    b.box("steel", (0, -0.27, 1.75), (0.24, 0.2, 0.3), rot=(-15, 0, 0), taper=0.7)
    b.box("glow_red", (0, -0.37, 1.8), (0.14, 0.04, 0.04), bevel=0)
    b.ball("glow_red", (0.2, -0.28, 1.62), 0.05, seg=8)
    biped_legs(a, "steel", "steel_dark", hip=0.98, w=0.22, r=0.1, foot=(0.26, 0.45, 0.14))
    for s, n in SIDES:
        sh = (s * 0.55, 0, 1.75)
        p = a.part("arm_" + n, sh)
        p.ball("steel", sh, 0.17)
        p.limb("steel_dark", sh, (s * 0.62, 0, 1.38), 0.09)
        p.box("steel", (s * 0.6, -0.22, 1.36), (0.22, 0.6, 0.22), rot=(0, 0, 0))
        p.cyl("black", (s * 0.6, -0.6, 1.4), 0.05, 0.25, (90, 0, 0), seg=8)
    return a


def droideka():
    a = Asset("droideka")
    b = a.part("body", (0, 0, 0.6))
    b.ball("bronze_dark", (0, 0, 0.7), 0.28, scale=(1, 1, 0.8))
    for i in range(3):
        t = math.radians(90 + i * 120)
        c, d = math.cos(t), math.sin(t)
        knee = (c * 0.6, d * 0.6, 0.85)
        b.limb("bronze", (c * 0.2, d * 0.2, 0.7), knee, 0.06)
        b.ball("bronze_dark", knee, 0.08, seg=8)
        b.limb("bronze", knee, (c * 0.75, d * 0.75, 0.0), 0.06, 0.02)
    prev = (0, 0.1, 0.8)
    for i in range(1, 9):
        t = math.radians(-60 + i * 24)
        pt = (0, 0.05 + math.cos(t) * 0.5, 1.25 + math.sin(t) * 0.55)
        b.limb("bronze_dark", prev, pt, 0.08)
        b.ball("bronze", pt, 0.2 - i * 0.008, scale=(1.3, 0.8, 0.8), seg=10)
        prev = pt
    b.box("bronze", (0, -0.38, 1.55), (0.26, 0.4, 0.2), rot=(20, 0, 0), taper=0.7)
    for s, n in SIDES:
        b.box("glow_red", (s * 0.08, -0.58, 1.5), (0.07, 0.04, 0.05), bevel=0)
        sh = (s * 0.25, 0.1, 1.05)
        p = a.part("arm_" + n, sh)
        p.limb("bronze_dark", sh, (s * 0.55, -0.1, 1.0), 0.06)
        p.box("bronze", (s * 0.58, -0.3, 1.0), (0.2, 0.5, 0.24))
        for dz in (-0.06, 0.06):
            p.cyl("black", (s * 0.58, -0.7, 1.0 + dz), 0.04, 0.4, (90, 0, 0), seg=8)
            p.cyl("glow_red", (s * 0.58, -0.9, 1.0 + dz), 0.03, 0.02, (90, 0, 0), seg=8)
    return a


def charger():
    a = Asset("charger")
    b = a.part("body", (0, 0, 0.95))
    b.box("black", (0, 0, 0.95), (0.34, 0.2, 0.14))
    b.limb("steel_dark", (0, 0, 1.0), (0, -0.1, 1.2), 0.07)
    b.box("steel_dark", (0, -0.15, 1.35), (0.3, 0.24, 0.4), rot=(25, 0, 0), taper=(1.6, 1.1))
    b.box("red", (0, -0.3, 1.38), (0.3, 0.06, 0.22), rot=(25, 0, 0))
    b.ball("steel_dark", (0, -0.32, 1.68), 0.13, scale=(0.9, 1.1, 1.1))
    b.box("glow_orange", (0, -0.45, 1.69), (0.16, 0.04, 0.04), bevel=0)
    for s, _ in SIDES:
        b.cyl("black", (s * 0.14, 0.12, 1.4), 0.08, 0.4, (50, 0, 0), seg=8)
        b.cyl("glow_orange", (s * 0.14, 0.3, 1.25), 0.06, 0.2, (50, 0, 0), r2=0.0, seg=8)
        b.cyl("steel", (s * 0.3, -0.2, 1.6), 0.06, 0.3, (40, s * 30, 0), r2=0.0, seg=6)
    biped_legs(a, "steel_dark", "black", hip=0.93, w=0.15, r=0.055)
    gun_arm(a, -1, "r", (-0.3, -0.2, 1.48), "steel_dark", "black", 0.045, 0.35, "glow_orange")
    p = a.part("arm_l", (0.3, -0.2, 1.48))
    p.ball("black", (0.3, -0.2, 1.48), 0.07, seg=8)
    p.limb("steel_dark", (0.3, -0.2, 1.48), (0.36, -0.2, 1.2), 0.045)
    p.limb("steel_dark", (0.36, -0.2, 1.2), (0.34, -0.45, 1.2), 0.04)
    p.box("glow_orange", (0.34, -0.7, 1.2), (0.02, 0.55, 0.06), bevel=0)
    return a


def bomber():
    a = Asset("bomber")
    b = a.part("body", (0, 0, 0.8))
    b.ball("red", (0, 0, 0.85), 0.42, seg=16)
    b.cyl("yellow", (0, 0, 0.85), 0.435, 0.12, seg=16)
    b.cyl("black", (0, 0, 1.3), 0.16, 0.14, r2=0.1)
    b.ball("glow_orange", (0, 0, 1.42), 0.09)
    b.ball("black", (0, -0.36, 1.02), 0.13, scale=(1.3, 0.6, 0.8))
    b.ball("glow_orange", (0, -0.43, 1.02), 0.07, seg=8)
    for i in range(8):
        t = i * math.pi / 4 + 0.4
        d = Vector((math.cos(t), math.sin(t), 0.5 if i % 2 else -0.5)).normalized()
        c = Vector((0, 0, 0.85))
        b.limb("steel_dark", c + d * 0.35, c + d * 0.62, 0.07, 0.0, seg=6)
    biped_legs(a, "black", "steel_dark", hip=0.55, w=0.18, r=0.05, foot=(0.18, 0.3, 0.08))
    return a


def crab():
    a = Asset("crab")
    b = a.part("body", (0, 0, 0.7))
    b.ball("olive", (0, 0, 0.8), 0.55, scale=(1.2, 1.0, 0.6))
    b.ball("tan_dark", (0, 0.1, 1.0), 0.35, scale=(1.1, 1.0, 0.5))
    for i, x in enumerate((-0.2, 0, 0.2)):
        b.ball("glow_red", (x, -0.52 + abs(x) * 0.2, 0.85 + (0.06 if i == 1 else 0)), 0.07, seg=8)
    for s, n in SIDES:
        sh = (s * 0.45, -0.35, 0.75)
        p = a.part("arm_" + n, sh)
        p.limb("tan_dark", sh, (s * 0.7, -0.7, 0.7), 0.08)
        p.ball("olive", (s * 0.7, -0.8, 0.7), 0.2, scale=(1, 1.3, 0.9))
        p.limb("bone", (s * 0.75, -0.95, 0.8), (s * 0.6, -1.35, 0.72), 0.09, 0.0, seg=6)
        p.limb("bone", (s * 0.75, -0.95, 0.6), (s * 0.62, -1.25, 0.62), 0.07, 0.0, seg=6)
        for j, y in enumerate((-0.1, 0.2, 0.45)):
            g = a.part("leg_" + (n if j % 2 == 0 else ("r" if n == "l" else "l")), (0, 0, 0.7))
            hip = (s * 0.5, y, 0.75)
            knee = (s * 1.0, y + (j - 1) * 0.15, 1.05)
            g.limb("tan_dark", hip, knee, 0.07)
            g.ball("olive", knee, 0.1, seg=8)
            g.limb("olive", knee, (s * 1.2, y + (j - 1) * 0.3, 0.0), 0.08, 0.02)
    return a


def sniper_droid():
    a = Asset("sniper_droid")
    b = a.part("body", (0, 0, 1.1))
    b.box("black", (0, 0, 1.12), (0.3, 0.18, 0.14))
    b.cyl("steel_dark", (0, 0, 1.3), 0.045, 0.3, seg=8)
    b.box("purple", (0, 0, 1.58), (0.24, 0.2, 0.36), taper=(1.6, 1.1))
    b.cyl("steel_dark", (0, 0, 1.82), 0.035, 0.15, seg=8)
    b.box("purple", (0, -0.03, 1.98), (0.2, 0.28, 0.22), taper=0.75)
    b.cyl("black", (0, -0.2, 1.98), 0.08, 0.12, (90, 0, 0))
    b.cyl("glow_red", (0, -0.265, 1.98), 0.06, 0.02, (90, 0, 0))
    b.cyl("steel", (0.08, 0.05, 2.3), 0.01, 0.5, seg=6)
    b.box("cape", (0, 0.16, 1.35), (0.5, 0.03, 0.8), rot=(-8, 0, 0), taper=(0.7, 1), bevel=0)
    biped_legs(a, "purple", "black", hip=1.1, w=0.13, r=0.04)
    p = gun_arm(a, -1, "r", (-0.24, 0, 1.7), "purple", "black", 0.035, 0.8)
    p.cyl("steel_dark", (-0.24, -1.05, 1.44), 0.025, 0.7, (90, 0, 0), seg=8)
    p.cyl("black", (-0.24, -0.35, 1.55), 0.04, 0.3, (90, 0, 0), seg=8)
    p.cyl("glow_red", (-0.24, -0.51, 1.55), 0.03, 0.02, (90, 0, 0), seg=8)
    q = a.part("arm_l", (0.24, 0, 1.7))
    q.ball("black", (0.24, 0, 1.7), 0.05, seg=8)
    q.limb("purple", (0.24, 0, 1.7), (0.2, -0.2, 1.45), 0.035)
    q.limb("purple", (0.2, -0.2, 1.45), (-0.2, -0.5, 1.4), 0.03)
    return a


def swarm():
    a = Asset("swarm")
    b = a.part("body", (0, 0, 0))
    b.ball("steel", (0, 0, 0), 0.25, scale=(1, 1.2, 0.8))
    b.ball("glow_red", (0, -0.27, 0), 0.1, seg=8)
    b.cyl("black", (0, -0.2, -0.2), 0.04, 0.3, (90, 0, 0), seg=6)
    b.cyl("glow_cyan", (0, 0.05, -0.2), 0.1, 0.05, seg=8)
    for s, n in SIDES:
        p = a.part("arm_" + n, (s * 0.2, 0, 0.05))
        p.box("yellow", (s * 0.42, 0.05, 0.08), (0.45, 0.25, 0.03), rot=(0, -s * 15, s * 15), bevel=0)
        p.cyl("steel_dark", (s * 0.62, 0.1, 0.14), 0.05, 0.2, (90, 0, 0), seg=6)
    return a


# ---------------------------------------------------------------- bosses

def grievous():
    a = Asset("grievous")
    b = a.part("body", (0, 0, 1.1))
    b.box("steel_dark", (0, 0, 1.1), (0.4, 0.24, 0.18))
    b.cyl("steel_dark", (0, 0, 1.32), 0.07, 0.35, seg=8)
    b.ball("glow_green", (0, -0.05, 1.55), 0.12)
    for s, _ in SIDES:
        b.box("bone", (s * 0.2, -0.08, 1.65), (0.26, 0.3, 0.45), rot=(10, s * 15, 0), taper=(1.3, 1.1))
        b.box("bone", (s * 0.45, 0, 1.88), (0.4, 0.36, 0.12), rot=(0, s * 20, 0))
    b.box("bone", (0, 0.12, 1.68), (0.6, 0.14, 0.45), taper=(1.2, 1))
    b.limb("steel_dark", (0, 0, 1.88), (0, -0.12, 2.02), 0.05)
    b.box("bone", (0, -0.18, 2.12), (0.16, 0.2, 0.36), rot=(12, 0, 0), taper=(1.5, 1.1))
    for s, _ in SIDES:
        b.box("glow_yellow", (s * 0.06, -0.3, 2.16), (0.08, 0.03, 0.03), rot=(0, -s * 20, 0), bevel=0)
        b.box("bone", (s * 0.13, -0.12, 2.28), (0.04, 0.16, 0.25), rot=(-20, s * 15, 0), taper=0.4)
    cape = a.part("cape", (0, 0.2, 1.9))
    cape.box("cape", (0, 0.35, 1.15), (1.3, 0.04, 1.6), rot=(-12, 0, 0), taper=(0.65, 1), bevel=0)
    for s, n in SIDES:
        x = s * 0.2
        p = a.part("leg_" + n, (x, 0, 1.1))
        knee = (x * 1.5, -0.25, 0.65)
        p.limb("bone", (x, 0, 1.1), knee, 0.09, 0.07)
        p.ball("steel_dark", knee, 0.09, seg=8)
        p.limb("bone", knee, (x * 1.5, 0.1, 0.1), 0.07, 0.05)
        for k in (-1, 0, 1):
            p.limb("steel_dark", (x * 1.5, 0.1, 0.1), (x * 1.5 + k * 0.12, -0.2, 0.02), 0.04, 0.01, seg=6)
        for j, (dz, up) in enumerate(((0.0, 1), (-0.22, -1))):
            sh = (s * 0.5, 0, 1.8 + dz)
            q = a.part("arm_%s%d" % (n, j), sh)
            el = (s * 0.95, -0.1, 1.8 + dz + up * 0.15)
            hand = (s * 1.15, -0.45, 1.8 + dz + up * 0.45)
            q.ball("steel_dark", sh, 0.08, seg=8)
            q.limb("bone", sh, el, 0.06, 0.05)
            q.ball("steel_dark", el, 0.07, seg=8)
            q.limb("bone", el, hand, 0.055, 0.045)
            d = Vector((s * 0.5, -0.5, up * 0.9)).normalized()
            h = Vector(hand)
            q.limb("black", h - d * 0.12, h + d * 0.12, 0.035)
            glow = "glow_blue" if (j + (s > 0)) % 2 else "glow_green"
            q.limb(glow, h + d * 0.12, h + d * 1.4, 0.035, 0.02)
    return a


def commander():
    a = Asset("commander")
    b = a.part("body", (0, 0, 1.0))
    b.box("steel_dark", (0, 0, 1.05), (0.7, 0.45, 0.25))
    b.cyl("black", (0, 0, 1.28), 0.22, 0.3)
    b.box("steel_dark", (0, 0, 1.75), (0.7, 0.55, 0.7), taper=(1.6, 1.2))
    b.box("yellow", (0, -0.33, 1.8), (0.6, 0.1, 0.45), rot=(8, 0, 0), taper=(1.4, 1))
    b.cyl("glow_red", (0, -0.4, 1.8), 0.12, 0.06, (90, 0, 0))
    b.box("steel_dark", (0, 0.42, 1.8), (0.7, 0.3, 0.6))
    b.box("yellow", (0, -0.05, 2.3), (0.36, 0.42, 0.4), taper=(0.9, 0.9))
    b.box("black", (0, -0.26, 2.3), (0.28, 0.04, 0.14), bevel=0)
    for x in (-0.08, 0, 0.08):
        b.ball("glow_red", (x, -0.29, 2.3), 0.035, seg=8)
    b.box("red", (0, 0, 2.55), (0.06, 0.5, 0.14), taper=(1, 0.7))
    b.cyl("steel", (0.25, 0.45, 2.5), 0.015, 0.9, seg=6)
    b.box("cape", (0.25, 0.65, 2.8), (0.02, 0.4, 0.25), bevel=0)
    biped_legs(a, "steel_dark", "black", hip=1.0, w=0.3, r=0.14, foot=(0.36, 0.6, 0.18))
    for s, n in SIDES:
        b.box("yellow", (s * 0.4, 0.2, 2.3), (0.36, 0.5, 0.3))
        for i in range(4):
            b.cyl("glow_orange", (s * 0.4 + (i % 2 - 0.5) * 0.14, -0.06, 2.23 + (i // 2) * 0.13), 0.045, 0.03, (90, 0, 0), seg=8)
        sh = (s * 0.72, 0, 1.98)
        p = a.part("arm_" + n, sh)
        p.ball("yellow", sh, 0.25, scale=(1, 1, 0.8))
        p.limb("black", sh, (s * 0.8, 0, 1.55), 0.12)
        p.box("steel_dark", (s * 0.8, -0.25, 1.52), (0.32, 0.7, 0.32))
        for k in range(3):
            t = k * 2.094
            p.cyl("black", (s * 0.8 + math.cos(t) * 0.08, -0.8, 1.52 + math.sin(t) * 0.08), 0.04, 0.45, (90, 0, 0), seg=8)
    return a


# ---------------------------------------------------------------- player

def clone_trooper():
    a = Asset("clone_trooper")
    b = a.part("body", (0, 0, 1.0))
    b.box("black", (0, 0, 1.0), (0.36, 0.22, 0.18))
    b.box("white", (0, 0, 1.0), (0.4, 0.25, 0.08))
    b.box("white", (0, 0, 1.3), (0.34, 0.24, 0.45), taper=(1.35, 1.15))
    b.box("blue", (0, -0.14, 1.38), (0.2, 0.03, 0.2), bevel=0)
    b.cyl("black", (0, 0, 1.56), 0.06, 0.1)
    b.ball("white", (0, 0, 1.7), 0.14, scale=(0.95, 1.1, 1.1))
    b.box("white", (0, -0.08, 1.62), (0.18, 0.16, 0.12), taper=(1.1, 1))
    b.box("black", (0, -0.145, 1.71), (0.2, 0.03, 0.04), bevel=0)
    b.box("black", (0, -0.16, 1.66), (0.04, 0.03, 0.1), bevel=0)
    b.box("blue", (0, 0.02, 1.85), (0.03, 0.25, 0.08))
    biped_legs(a, "white", "black", hip=0.95, w=0.12, r=0.075, foot=(0.15, 0.3, 0.1))
    gun_arm(a, -1, "r", (-0.3, 0, 1.45), "white", "blue", 0.06, 0.6, "glow_blue")
    p = a.part("arm_l", (0.3, 0, 1.45))
    p.ball("blue", (0.3, 0, 1.45), 0.09, seg=8)
    p.limb("white", (0.3, 0, 1.45), (0.25, -0.2, 1.22), 0.06)
    p.limb("white", (0.25, -0.2, 1.22), (-0.25, -0.45, 1.15), 0.05)
    return a


def arms():
    """First-person arms. Origin matches the weapon origin; grip at (0,0,-0.08)."""
    a = Asset("arms")
    r = a.part("arm_r")
    r.box("black", (0, -0.02, -0.1), (0.07, 0.1, 0.1), bevel=0.25)
    r.limb("black", (0.01, -0.05, -0.11), (0.12, -0.45, -0.28), 0.035, 0.045)
    r.limb("white", (0.035, -0.13, -0.145), (0.1, -0.38, -0.25), 0.045, 0.055, seg=10)
    r.limb("blue", (0.05, -0.19, -0.17), (0.065, -0.24, -0.19), 0.05, 0.052, seg=10)
    l = a.part("arm_l")
    l.box("black", (0, 0.25, -0.07), (0.08, 0.1, 0.07), bevel=0.25)
    l.limb("black", (-0.02, 0.23, -0.09), (-0.3, -0.15, -0.32), 0.035, 0.045)
    l.limb("white", (-0.08, 0.15, -0.14), (-0.24, -0.07, -0.27), 0.045, 0.055, seg=10)
    l.limb("blue", (-0.12, 0.095, -0.172), (-0.15, 0.055, -0.196), 0.05, 0.052, seg=10)
    return a


AX = (90, 0, 0)


def grip(p):
    p.box("black", (0, -0.02, -0.09), (0.04, 0.06, 0.14), rot=(-15, 0, 0))


def blaster():
    a = Asset("blaster")
    p = a.part("gun")
    grip(p)
    p.box("steel_dark", (0, 0.1, 0), (0.07, 0.42, 0.1))
    p.box("white", (0, 0.12, 0.055), (0.06, 0.3, 0.03))
    p.box("black", (0, -0.2, -0.01), (0.05, 0.22, 0.09))
    p.cyl("black", (0, 0.45, 0.01), 0.022, 0.35, AX)
    for i in range(4):
        p.cyl("steel", (0, 0.35 + i * 0.05, 0.01), 0.035, 0.02, AX)
    p.cyl("glow_blue", (0, 0.63, 0.01), 0.018, 0.02, AX)
    p.cyl("black", (0, 0.08, 0.1), 0.022, 0.16, AX)
    p.box("glow_blue", (0, 0.12, 0.0), (0.076, 0.2, 0.02), bevel=0)
    p.box("steel", (0, 0.15, -0.09), (0.04, 0.07, 0.1))
    a.part("muzzle", (0, 0.66, 0.01)).box("glow_blue", (0, 0.66, 0.01), (0.005,) * 3, bevel=0)
    return a


def shotgun():
    a = Asset("shotgun")
    p = a.part("gun")
    grip(p)
    p.box("bronze_dark", (0, 0.08, 0), (0.09, 0.36, 0.12))
    p.box("black", (0, -0.22, -0.02), (0.06, 0.25, 0.11))
    for x in (-0.026, 0.026):
        p.cyl("black", (x, 0.42, 0.02), 0.027, 0.4, AX)
        p.cyl("glow_orange", (x, 0.62, 0.02), 0.02, 0.01, AX)
    p.box("bronze", (0, 0.33, -0.04), (0.09, 0.18, 0.06))
    p.box("steel", (0, 0.55, 0.02), (0.12, 0.04, 0.08))
    p.box("glow_orange", (0, 0.08, 0.01), (0.096, 0.16, 0.025), bevel=0)
    a.part("muzzle", (0, 0.65, 0.02)).box("glow_orange", (0, 0.65, 0.02), (0.005,) * 3, bevel=0)
    return a


def sniper():
    a = Asset("sniper")
    p = a.part("gun")
    grip(p)
    p.box("olive", (0, 0.12, 0), (0.06, 0.5, 0.09))
    p.box("black", (0, -0.25, -0.02), (0.05, 0.28, 0.1))
    p.cyl("black", (0, 0.65, 0.01), 0.016, 0.6, AX)
    p.cyl("steel_dark", (0, 0.95, 0.01), 0.026, 0.08, AX)
    p.cyl("black", (0, 0.12, 0.1), 0.03, 0.3, AX)
    p.cyl("black", (0, 0.28, 0.1), 0.04, 0.06, AX)
    p.cyl("blue", (0, -0.035, 0.1), 0.024, 0.01, AX)
    p.box("steel", (0, 0.12, 0.06), (0.02, 0.1, 0.04))
    p.box("glow_cyan", (0, 0.2, 0), (0.066, 0.25, 0.015), bevel=0)
    a.part("muzzle", (0, 1.0, 0.01)).box("glow_cyan", (0, 1.0, 0.01), (0.005,) * 3, bevel=0)
    return a


def rocket():
    a = Asset("rocket")
    p = a.part("gun")
    grip(p)
    p.cyl("olive", (0.02, 0.1, 0.06), 0.075, 0.95, AX, seg=14)
    p.cyl("steel_dark", (0.02, 0.58, 0.06), 0.09, 0.1, AX, seg=14)
    p.cyl("steel_dark", (0.02, -0.38, 0.06), 0.095, 0.12, AX, seg=14)
    p.cyl("yellow", (0.02, 0.4, 0.06), 0.078, 0.06, AX, seg=14)
    p.cyl("red", (0.02, 0.66, 0.06), 0.05, 0.12, (-90, 0, 0), r2=0.01)
    p.box("black", (-0.08, 0.1, 0.1), (0.04, 0.14, 0.08))
    p.box("glow_red", (-0.08, 0.028, 0.11), (0.025, 0.01, 0.03), bevel=0)
    p.box("black", (0, 0.25, -0.05), (0.04, 0.05, 0.1))
    a.part("muzzle", (0.02, 0.72, 0.06)).box("glow_orange", (0.02, 0.72, 0.06), (0.005,) * 3, bevel=0)
    return a


# ---------------------------------------------------------------- environment

def pillar():
    a = Asset("pillar")
    p = a.part("mesh")
    p.box("concrete", (0, 0, 0.3), (2.4, 2.4, 0.6), taper=0.9)
    p.cyl("concrete", (0, 0, 3.3), 1.0, 5.6, r2=0.85, seg=8)
    for z in (1.5, 3.5, 5.5):
        p.cyl("steel_dark", (0, 0, z), 1.05, 0.25, seg=8)
    p.cyl("glow_cyan", (0, 0, 4.5), 0.93, 0.12, seg=8)
    p.box("concrete", (0, 0, 6.3), (1.8, 1.8, 0.6), taper=1.3)
    return a


def crate():
    a = Asset("crate")
    p = a.part("mesh")
    p.box("olive", (0, 0, 0.8), (2.0, 2.0, 1.6), bevel=0.06)
    for x in (-0.95, 0.95):
        for y in (-0.95, 0.95):
            p.box("steel_dark", (x, y, 0.8), (0.2, 0.2, 1.64))
    for z in (0.1, 1.5):
        p.box("steel_dark", (0, 0, z), (2.08, 2.08, 0.16), bevel=0.05)
    p.box("yellow", (0, 0, 0.8), (2.04, 0.8, 0.3), bevel=0)
    p.box("yellow", (0, 0, 0.8), (0.8, 2.04, 0.3), bevel=0)
    p.box("glow_cyan", (0, 0, 1.15), (2.05, 0.3, 0.08), bevel=0)
    return a


def rock():
    a = Asset("rock")
    p = a.part("mesh")
    p.rock("stone", (0, 0, 0.8), 2.0, (1.2, 1.0, 1.0), 1)
    p.rock("stone_dark", (1.5, 0.6, 0.4), 1.2, (1, 1.1, 0.9), 2)
    p.rock("stone", (-1.3, -0.8, 0.3), 1.0, (1.1, 1, 0.8), 3)
    return a


def barricade():
    a = Asset("barricade")
    p = a.part("mesh")
    p.box("concrete", (0, 0, 0.7), (5.0, 1.2, 1.4), taper=(1, 0.5), bevel=0.05)
    p.box("steel_dark", (0, 0, 1.45), (5.1, 0.7, 0.15))
    for i in range(5):
        p.box("yellow", (-2 + i, 0, 1.0), (0.5, 0.86, 0.2), bevel=0)
    for x in (-2.4, 2.4):
        p.box("steel_dark", (x, 0, 0.8), (0.3, 1.3, 1.6), taper=(1, 0.6))
        p.box("glow_orange", (x, 0, 1.65), (0.15, 0.3, 0.1), bevel=0)
    return a


def debris():
    """Wrecked Separatist tank hull."""
    a = Asset("debris")
    p = a.part("mesh")
    p.box("rust", (0, 0, 0.9), (3.2, 5.0, 1.4), rot=(4, 6, 0), taper=(0.8, 0.85))
    p.box("tan_dark", (0, -2.6, 0.6), (2.6, 1.6, 0.8), rot=(15, 6, 0), taper=(0.7, 0.6))
    p.cyl("rust", (0.2, 0.6, 2.0), 1.2, 0.9, (8, 12, 0), r2=0.8)
    p.limb("black", (0.3, -0.2, 2.1), (1.2, -3.2, 1.6), 0.16, 0.12)
    for s in (-1, 1):
        p.box("steel_dark", (s * 1.7, 0.5, 0.6), (0.6, 3.5, 1.0), rot=(0, s * 10, 0))
    p.box("glow_orange", (0.5, 1.8, 1.65), (0.8, 0.6, 0.1), rot=(4, 6, 0), bevel=0)
    return a


def tower():
    a = Asset("tower")
    p = a.part("mesh")
    p.cyl("stone_dark", (0, 0, 6), 7, 12, r2=4.5, seg=10)
    p.cyl("stone", (0, 0, 16), 4.5, 10, r2=2.5, seg=10)
    p.cyl("stone", (0, 0, 25), 2.5, 10, r2=0.3, seg=10)
    for z, r in ((8, 5.6), (14, 4.3), (19, 3.2)):
        p.cyl("glow_orange", (0, 0, z), r, 0.5, seg=10)
    p.ball("stone_dark", (0, 0, 12), 5.5, scale=(1, 1, 0.4))
    return a


BUILDERS = [battle_droid, super_droid, droideka, charger, bomber, crab, sniper_droid, swarm,
            grievous, commander, clone_trooper, arms, blaster, shotgun, sniper, rocket,
            pillar, crate, rock, barricade, debris, tower]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for build in BUILDERS:
        build().export()
    print("Exported %d assets to %s" % (len(BUILDERS), OUT_DIR))


if __name__ == "__main__":
    main()
