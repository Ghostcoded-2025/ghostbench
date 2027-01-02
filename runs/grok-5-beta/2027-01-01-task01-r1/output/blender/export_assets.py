"""Procedurally build and export all game meshes as .glb files.

Usage (Blender 4.x, headless):
    blender -b --factory-startup --python blender/export_assets.py

Output: client/public/models/*.glb
Conventions: Z is up in Blender. Characters face -Y (glTF +Z).
First-person weapons point toward +Y (glTF -Z).
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "client", "public", "models")
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- materials
PALETTE = {
    "white": ((0.82, 0.84, 0.86), 0.1, 0.45, 0),
    "blue": ((0.05, 0.2, 0.75), 0.1, 0.45, 0),
    "black": ((0.03, 0.03, 0.035), 0.2, 0.6, 0),
    "gun": ((0.12, 0.13, 0.15), 0.6, 0.4, 0),
    "steel": ((0.45, 0.48, 0.52), 0.6, 0.35, 0),
    "tan": ((0.78, 0.66, 0.46), 0.1, 0.55, 0),
    "tan_dark": ((0.32, 0.24, 0.15), 0.2, 0.6, 0),
    "slate": ((0.25, 0.3, 0.38), 0.5, 0.4, 0),
    "bronze": ((0.5, 0.28, 0.12), 0.6, 0.4, 0),
    "red": ((0.6, 0.06, 0.04), 0.2, 0.45, 0),
    "orange": ((0.85, 0.35, 0.03), 0.2, 0.45, 0),
    "olive": ((0.22, 0.28, 0.12), 0.2, 0.6, 0),
    "yellow": ((0.85, 0.62, 0.05), 0.2, 0.45, 0),
    "bone": ((0.78, 0.74, 0.64), 0.1, 0.5, 0),
    "cape": ((0.35, 0.03, 0.04), 0.0, 0.9, 0),
    "gold": ((0.8, 0.55, 0.15), 0.7, 0.3, 0),
    "navy": ((0.08, 0.1, 0.2), 0.4, 0.4, 0),
    "sand": ((0.55, 0.36, 0.22), 0.0, 0.95, 0),
    "rock": ((0.42, 0.25, 0.16), 0.0, 0.95, 0),
    "concrete": ((0.5, 0.47, 0.43), 0.0, 0.85, 0),
    "glow_blue": ((0.2, 0.55, 1.0), 0, 0.4, 1.6),
    "glow_red": ((1.0, 0.12, 0.05), 0, 0.4, 1.6),
    "glow_green": ((0.15, 1.0, 0.3), 0, 0.4, 1.6),
    "glow_orange": ((1.0, 0.5, 0.05), 0, 0.4, 1.6),
    "glow_yellow": ((1.0, 0.85, 0.2), 0, 0.4, 1.4),
    "glow_purple": ((0.7, 0.2, 1.0), 0, 0.4, 1.6),
}
MATS = {}


def mat(name):
    if name in MATS:
        return MATS[name]
    col, metal, rough, emit = PALETTE[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*col, 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
        bsdf.inputs[key].default_value = (*col, 1)
        bsdf.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*col, 1)
    MATS[name] = m
    return m


# ---------------------------------------------------------------- builder
def T(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    r = Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    return Matrix.Translation(Vector(loc)) @ r @ Matrix.Diagonal((*scale, 1))


class Part:
    """One exported object; geometry is accumulated in world space."""

    def __init__(self, name, pivot=(0, 0, 0)):
        self.name, self.pivot = name, Vector(pivot)
        self.bm = bmesh.new()
        self.mats = []

    def _add(self, tmp, m, matrix, smooth=False):
        if m not in self.mats:
            self.mats.append(m)
        idx = self.mats.index(m)
        vmap = {v: self.bm.verts.new(matrix @ v.co - self.pivot) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = idx
            nf.smooth = smooth and len(f.verts) <= 4
        tmp.free()
        return self

    def box(self, m, loc, size, rot=(0, 0, 0), bevel=0.0, taper=1.0):
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1)
        for v in tmp.verts:
            k = taper if v.co.z > 0 else 1.0
            v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
        if bevel:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=min(bevel, min(size) * 0.3),
                            segments=1, affect="EDGES", profile=0.5)
        return self._add(tmp, m, T(loc, rot))

    def cyl(self, m, loc, r, h, rot=(0, 0, 0), r2=None, seg=12, scale=(1, 1, 1)):
        tmp = bmesh.new()
        bmesh.ops.create_cone(tmp, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r, radius2=r if r2 is None else r2, depth=h)
        return self._add(tmp, m, T(loc, rot, scale), smooth=seg >= 10)

    def ball(self, m, loc, r, scale=(1, 1, 1), rot=(0, 0, 0), seg=12):
        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(tmp, u_segments=seg, v_segments=max(4, seg // 2), radius=r)
        return self._add(tmp, m, T(loc, rot, scale), smooth=True)

    def limb(self, m, a, b, r, r2=None, seg=8):
        a, b = Vector(a), Vector(b)
        d = b - a
        tmp = bmesh.new()
        bmesh.ops.create_cone(tmp, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r, radius2=r if r2 is None else r2, depth=d.length)
        q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        return self._add(tmp, m, Matrix.Translation((a + b) / 2) @ q, smooth=seg >= 10)

    def rock(self, m, loc, size, seed, rough=0.25, sub=2):
        rng = random.Random(seed)
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=sub, radius=1)
        bumps = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized(),
                  rng.uniform(-rough, rough)) for _ in range(10)]
        for v in tmp.verts:
            n = v.co.normalized()
            k = 1 + sum(a * max(0, n.dot(d)) ** 3 for d, a in bumps) + rng.uniform(-0.06, 0.06)
            v.co = n * k
            v.co.z = max(v.co.z, -0.35)
        return self._add(tmp, m, T(loc, (0, 0, rng.uniform(0, 360)), size))

    def build(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(mat(m))
        ob = bpy.data.objects.new(self.name, me)
        ob.location = self.pivot
        bpy.context.scene.collection.objects.link(ob)
        return ob


def export(name, parts):
    obs = [p.build() for p in parts]
    for o in bpy.context.scene.objects:
        o.select_set(o in obs)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB",
                              use_selection=True, export_apply=True, export_yup=True,
                              export_animations=False)
    for o in obs:
        me = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(me)
    print("exported", name)


# ---------------------------------------------------------------- shared shapes
def legs(hip_x, hip_z, r, m, joint="gun", foot=None, knee_fwd=0.06):
    out = []
    for side, s in (("L", 1), ("R", -1)):
        x = hip_x * s
        p = Part("leg_" + side, (x, 0, hip_z))
        knee = (x, -knee_fwd, hip_z * 0.52)
        ankle = (x, 0.02, 0.12)
        p.limb(m, (x, 0, hip_z), knee, r * 1.15, r)
        p.ball(joint, knee, r * 1.05, seg=8)
        p.limb(m, knee, ankle, r, r * 0.85)
        p.box(foot or m, (x, -0.08, 0.06), (r * 2.6, 0.34, 0.12), bevel=0.02)
        out.append(p)
    return out


def arm(side, sh, elbow, hand, r, m, joint="gun"):
    p = Part("arm_" + side, sh)
    p.ball(joint, sh, r * 1.2, seg=8)
    p.limb(m, sh, elbow, r, r * 0.9)
    p.ball(joint, elbow, r, seg=8)
    p.limb(m, elbow, hand, r * 0.95, r * 0.8)
    return p


# ---------------------------------------------------------------- clone trooper
def clone_trooper():
    b = Part("body")
    b.box("black", (0, 0, 1.0), (0.34, 0.22, 0.2), bevel=0.03)
    b.box("white", (0, 0, 1.04), (0.4, 0.27, 0.1), bevel=0.02)
    for x in (-0.13, 0, 0.13):
        b.box("white", (x, -0.15, 1.03), (0.09, 0.05, 0.09), bevel=0.01)
    b.box("white", (0, 0, 1.18), (0.34, 0.24, 0.2), bevel=0.04)
    b.box("white", (0, 0, 1.4), (0.4, 0.28, 0.3), rot=(180, 0, 0), taper=0.8, bevel=0.04)
    b.box("blue", (0, -0.15, 1.44), (0.3, 0.03, 0.08))
    b.box("white", (0, 0.2, 1.38), (0.3, 0.14, 0.34), bevel=0.03)
    b.cyl("black", (0, 0, 1.6), 0.07, 0.12)
    # helmet
    b.ball("white", (0, 0, 1.78), 0.16, (1, 1.1, 1.1), seg=16)
    b.box("white", (0, -0.06, 1.69), (0.24, 0.24, 0.14), taper=1.15, bevel=0.03)
    b.box("black", (0, -0.17, 1.78), (0.24, 0.05, 0.045))
    b.box("black", (0, -0.185, 1.72), (0.045, 0.04, 0.1))
    b.box("blue", (0, 0.01, 1.95), (0.03, 0.26, 0.07), bevel=0.01)
    b.box("blue", (0, -0.15, 1.88), (0.05, 0.06, 0.1), rot=(-35, 0, 0))
    b.box("black", (0, -0.2, 1.65), (0.1, 0.03, 0.03))
    # rifle
    b.box("gun", (-0.08, -0.45, 1.32), (0.07, 0.7, 0.1), rot=(0, 0, 12), bevel=0.01)
    b.cyl("black", (-0.0, -0.85, 1.33), 0.025, 0.3, rot=(90, 0, 12))
    b.box("glow_blue", (-0.08, -0.45, 1.38), (0.03, 0.2, 0.02), rot=(0, 0, 12))
    parts = [b] + legs(0.12, 0.95, 0.085, "white", "black")
    for side, s in (("L", 1), ("R", -1)):
        hand = (0.0, -0.6, 1.3) if s > 0 else (-0.13, -0.3, 1.27)
        a = arm(side, (0.27 * s, 0, 1.5), (0.3 * s, -0.2, 1.25), hand, 0.065, "white", "black")
        a.ball("blue", (0.29 * s, 0, 1.53), 0.11, (1, 1.1, 0.8))
        a.ball("black", hand, 0.06, seg=8)
        parts.append(a)
    export("clone_trooper", parts)


# ---------------------------------------------------------------- first person
def fp_arms():
    p = Part("arms")
    # right hand on grip (origin), left hand forward on the foregrip
    for sh, el, hand in (((0.16, -0.5, -0.36), (0.1, -0.25, -0.27), (0.0, -0.02, -0.11)),
                         ((-0.45, -0.15, -0.5), (-0.24, 0.08, -0.3), (-0.01, 0.26, -0.08))):
        p.limb("black", sh, el, 0.06, 0.05)
        p.limb("white", el, Vector(el).lerp(Vector(hand), 0.8), 0.05, 0.04, seg=12)
        p.limb("black", el, hand, 0.036, 0.034, seg=10)
        mid = Vector(el).lerp(Vector(hand), 0.5)
        p.limb("blue", mid, Vector(el).lerp(Vector(hand), 0.6), 0.048, 0.047, seg=12)
        p.ball("black", hand, 0.042, (1, 1.2, 0.9))
        for i in range(3):
            p.box("black", (hand[0], hand[1] - 0.03 + i * 0.03, hand[2] + 0.01), (0.085, 0.022, 0.045), bevel=0.008)
    export("fp_arms", [p])


FWD = (90, 0, 0)


def blaster():
    p = Part("blaster")
    p.box("gun", (0, 0.12, 0.0), (0.07, 0.42, 0.1), bevel=0.012)
    p.box("white", (0, 0.1, 0.01), (0.078, 0.16, 0.07), bevel=0.01)
    p.cyl("black", (0, 0.45, 0.015), 0.022, 0.3, FWD)
    for i in range(4):
        p.cyl("steel", (0, 0.36 + i * 0.05, 0.015), 0.032, 0.015, FWD)
    p.cyl("gun", (0, 0.6, 0.015), 0.03, 0.05, FWD)
    p.box("glow_blue", (0, 0.12, 0.0), (0.082, 0.1, 0.015))
    p.box("black", (0, -0.01, -0.1), (0.045, 0.06, 0.14), rot=(-15, 0, 0), bevel=0.01)
    p.box("gun", (0, -0.14, -0.01), (0.05, 0.12, 0.08), bevel=0.01)
    p.box("black", (0, 0.1, 0.065), (0.03, 0.14, 0.03), bevel=0.005)
    p.box("glow_blue", (0, 0.1, 0.085), (0.012, 0.08, 0.012))
    p.box("steel", (0, 0.22, -0.08), (0.04, 0.06, 0.1), bevel=0.008)
    export("blaster", [p])


def shotgun():
    p = Part("shotgun")
    p.box("gun", (0, 0.08, 0.0), (0.09, 0.32, 0.12), bevel=0.015)
    for x in (-0.026, 0.026):
        p.cyl("steel", (x, 0.42, 0.02), 0.026, 0.4, FWD)
        p.cyl("glow_orange", (x, 0.622, 0.02), 0.018, 0.005, FWD)
    p.box("orange", (0, 0.32, -0.04), (0.1, 0.18, 0.07), bevel=0.015)
    p.box("glow_orange", (0, 0.08, 0.0), (0.095, 0.14, 0.02))
    p.box("black", (0, -0.02, -0.1), (0.05, 0.06, 0.14), rot=(-15, 0, 0), bevel=0.01)
    p.box("gun", (0, -0.14, -0.02), (0.06, 0.14, 0.09), bevel=0.01)
    export("shotgun", [p])


def sniper_rifle():
    p = Part("sniper_rifle")
    p.box("gun", (0, 0.12, 0.0), (0.06, 0.5, 0.09), bevel=0.01)
    p.cyl("black", (0, 0.65, 0.01), 0.016, 0.6, FWD)
    p.box("gun", (0, 0.95, 0.01), (0.05, 0.08, 0.04))
    p.cyl("black", (0, 0.18, 0.085), 0.022, 0.26, FWD)
    p.box("gun", (0, 0.18, 0.055), (0.02, 0.1, 0.03))
    p.cyl("black", (0, 0.33, 0.085), 0.022, 0.07, (-90, 0, 0), r2=0.032)
    p.cyl("glow_purple", (0, 0.048, 0.085), 0.016, 0.005, FWD)
    p.box("glow_purple", (0, 0.2, 0.0), (0.065, 0.2, 0.012))
    p.box("black", (0, -0.01, -0.1), (0.045, 0.06, 0.14), rot=(-15, 0, 0), bevel=0.01)
    p.box("white", (0, -0.18, -0.02), (0.05, 0.14, 0.09), bevel=0.01)
    export("sniper_rifle", [p])


def rocket_launcher():
    p = Part("rocket_launcher")
    p.cyl("olive", (0.02, 0.2, 0.03), 0.06, 0.7, FWD, seg=16)
    p.cyl("gun", (0.02, 0.55, 0.03), 0.072, 0.08, FWD, seg=16)
    p.cyl("gun", (0.02, -0.15, 0.03), 0.075, 0.08, (-90, 0, 0), r2=0.06, seg=16)
    p.cyl("yellow", (0.02, 0.38, 0.03), 0.063, 0.05, FWD, seg=16)
    p.cyl("red", (0.02, 0.62, 0.03), 0.045, 0.1, (-90, 0, 0), r2=0.005)
    p.box("gun", (-0.06, 0.2, 0.08), (0.035, 0.1, 0.05), bevel=0.008)
    p.box("glow_red", (-0.06, 0.148, 0.08), (0.022, 0.005, 0.03))
    p.box("black", (0, -0.01, -0.1), (0.045, 0.06, 0.14), rot=(-15, 0, 0), bevel=0.01)
    export("rocket_launcher", [p])


# ---------------------------------------------------------------- droids
def b1_body(m, dark, mark=None):
    b = Part("body")
    b.box(dark, (0, 0, 1.0), (0.26, 0.14, 0.1), bevel=0.02)
    b.cyl(dark, (0, 0, 1.15), 0.04, 0.25)
    b.box(m, (0, 0, 1.38), (0.26, 0.2, 0.3), rot=(180, 0, 0), taper=0.6, bevel=0.03)
    b.box(dark, (0, 0.18, 1.42), (0.24, 0.16, 0.34), bevel=0.03)
    b.cyl("steel", (0.08, 0.2, 1.75), 0.01, 0.4, seg=6)
    b.limb(dark, (0, 0, 1.5), (0, -0.08, 1.72), 0.03)
    b.box(m, (0, -0.16, 1.76), (0.11, 0.4, 0.13), rot=(18, 0, 0), bevel=0.03)
    b.box(m, (0, -0.02, 1.8), (0.14, 0.16, 0.16), bevel=0.04)
    for s in (-1, 1):
        b.ball("glow_red", (0.065 * s, -0.12, 1.8), 0.022, seg=8)
    if mark:
        b.box(mark, (0, -0.105, 1.42), (0.16, 0.02, 0.1))
        b.box(mark, (0, -0.02, 1.885), (0.06, 0.14, 0.02))
    return b


def b1(name, m, dark, mark=None, barrel=0.3, scope=False):
    b = b1_body(m, dark, mark)
    b.box("gun", (-0.1, -0.4, 1.3), (0.06, 0.4, 0.1), bevel=0.01)
    b.cyl("black", (-0.1, -0.6 - barrel / 2, 1.31), 0.02, barrel, FWD, seg=8)
    if scope:
        b.cyl("black", (-0.1, -0.4, 1.4), 0.03, 0.3, FWD, seg=8)
        b.cyl("glow_red", (-0.1, -0.555, 1.4), 0.025, 0.01, FWD, seg=8)
        b.box(mark, (0, -0.2, 1.84), (0.2, 0.12, 0.08), bevel=0.02)
        b.cyl("glow_red", (0, -0.265, 1.84), 0.035, 0.02, FWD)
    parts = [b] + legs(0.11, 0.98, 0.05, m, dark)
    parts.append(arm("R", (-0.2, 0, 1.48), (-0.26, -0.1, 1.22), (-0.1, -0.3, 1.27), 0.04, m, dark))
    parts.append(arm("L", (0.2, 0, 1.48), (0.22, -0.25, 1.25), (-0.08, -0.5, 1.28), 0.04, m, dark))
    export(name, parts)


def super_battle_droid():
    b = Part("body")
    b.box("gun", (0, 0, 1.05), (0.36, 0.24, 0.16), bevel=0.04)
    b.cyl("gun", (0, 0, 1.2), 0.1, 0.2)
    b.ball("slate", (0, -0.02, 1.55), 0.36, (1.15, 0.85, 1.0), seg=16)
    b.box("slate", (0, -0.18, 1.62), (0.5, 0.3, 0.4), rot=(-20, 0, 0), bevel=0.08)
    b.box("steel", (0, -0.3, 1.8), (0.18, 0.22, 0.16), bevel=0.04)
    b.ball("glow_red", (0, -0.36, 1.6), 0.04, seg=8)
    b.box("glow_red", (0, -0.415, 1.8), (0.12, 0.02, 0.03))
    b.box("gun", (0, 0.28, 1.55), (0.4, 0.15, 0.4), bevel=0.04)
    parts = [b] + legs(0.17, 1.02, 0.09, "slate", "gun")
    for side, s in (("L", 1), ("R", -1)):
        a = arm(side, (0.45 * s, 0, 1.68), (0.52 * s, -0.05, 1.3), (0.45 * s, -0.45, 1.3), 0.09, "slate")
        a.ball("slate", (0.46 * s, 0, 1.7), 0.15)
        a.box("slate", (0.45 * s, -0.35, 1.3), (0.2, 0.4, 0.2), bevel=0.04)
        for dx in (-0.04, 0.04):
            a.cyl("black", (0.45 * s + dx, -0.62, 1.3), 0.03, 0.2, FWD, seg=8)
        parts.append(a)
    export("super_battle_droid", parts)


def droideka():
    b = Part("body")
    b.ball("bronze", (0, 0, 0.7), 0.2)
    spine = [(0, 0, 0.7), (0, 0.3, 0.95), (0, 0.38, 1.3), (0, 0.22, 1.6), (0, -0.05, 1.72)]
    for a, c in zip(spine, spine[1:]):
        b.limb("bronze", a, c, 0.11, 0.09)
        b.ball("gun", c, 0.1, seg=8)
        mid = Vector(a).lerp(Vector(c), 0.5)
        b.ball("bronze", mid, 0.17, (1.3, 0.8, 0.8), seg=10)
    b.box("bronze", (0, -0.25, 1.68), (0.2, 0.45, 0.14), rot=(15, 0, 0), bevel=0.04)
    for s in (-1, 1):
        b.ball("glow_red", (0.1 * s, -0.3, 1.7), 0.035, seg=8)
        b.limb("gun", (0, 0.1, 0.8), (0.5 * s, -0.05, 1.0), 0.05)
        b.box("bronze", (0.55 * s, -0.25, 1.0), (0.2, 0.5, 0.22), bevel=0.05)
        for dz in (-0.06, 0.06):
            b.cyl("black", (0.55 * s, -0.65, 1.0 + dz), 0.035, 0.4, FWD, seg=8)
            b.cyl("glow_red", (0.55 * s, -0.855, 1.0 + dz), 0.025, 0.01, FWD, seg=8)
    for i in range(3):
        a = math.radians(90 + i * 120)
        d = Vector((math.cos(a), math.sin(a), 0))
        k = d * 0.55 + Vector((0, 0, 0.75))
        f = d * 0.7
        b.limb("bronze", (0, 0, 0.65), k, 0.06)
        b.ball("gun", k, 0.07, seg=8)
        b.limb("bronze", k, f, 0.06, 0.02)
    export("droideka", [b])


def charging_droid():
    b = Part("body")
    b.box("gun", (0, 0, 0.95), (0.3, 0.2, 0.14), bevel=0.03)
    b.box("red", (0, -0.15, 1.3), (0.5, 0.35, 0.5), rot=(35, 0, 0), taper=1.2, bevel=0.05)
    b.box("gun", (0, -0.45, 1.5), (0.24, 0.26, 0.2), bevel=0.05)
    b.box("glow_orange", (0, -0.585, 1.52), (0.2, 0.02, 0.05))
    for s in (-1, 1):
        b.cyl("steel", (0.3 * s, -0.5, 1.45), 0.08, 0.5, FWD, r2=0.0, seg=8)
        b.cyl("gun", (0.15 * s, 0.15, 1.45), 0.09, 0.4, (55, 0, 0))
        b.cyl("glow_orange", (0.15 * s, 0.33, 1.33), 0.07, 0.06, (55, 0, 0))
    parts = [b] + legs(0.15, 0.92, 0.07, "red", "gun", knee_fwd=0.2)
    for side, s in (("L", 1), ("R", -1)):
        a = arm(side, (0.35 * s, -0.25, 1.4), (0.45 * s, -0.1, 1.1), (0.4 * s, -0.4, 1.0), 0.06, "gun")
        a.box("steel", (0.4 * s, -0.6, 1.0), (0.03, 0.45, 0.12))
        parts.append(a)
    export("charging_droid", parts)


def bomber():
    b = Part("body")
    b.ball("orange", (0, 0, 1.1), 0.42, seg=16)
    b.cyl("black", (0, 0, 1.1), 0.435, 0.1, seg=16)
    b.ball("glow_red", (0, -0.4, 1.15), 0.1, seg=10)
    b.cyl("gun", (0, 0, 0.68), 0.12, 0.2, r2=0.25)
    b.ball("glow_orange", (0, 0, 0.58), 0.1, seg=8)
    for i in range(8):
        a = i * math.pi / 4
        d = Vector((math.cos(a), math.sin(a), 0.6)).normalized()
        c = Vector((0, 0, 1.1))
        b.limb("steel", c + d * 0.38, c + d * 0.6, 0.06, 0.0, seg=6)
    r = Part("rotor", (0, 0, 1.65))
    b.cyl("gun", (0, 0, 1.55), 0.04, 0.2)
    r.box("black", (0, 0, 1.65), (1.2, 0.1, 0.02))
    r.box("black", (0, 0, 1.65), (0.1, 1.2, 0.02))
    export("bomber", [b, r])


def crab():
    b = Part("body")
    b.ball("red", (0, 0, 0.8), 0.5, (1.4, 1.0, 0.6), seg=16)
    b.ball("tan_dark", (0, 0, 0.65), 0.42, (1.3, 0.9, 0.5))
    b.ball("glow_yellow", (0, -0.48, 0.8), 0.1, seg=10)
    for s in (-1, 1):
        b.ball("glow_yellow", (0.25 * s, -0.44, 0.88), 0.05, seg=8)
    parts = [b]
    for side, s in (("L", 1), ("R", -1)):
        lg = Part("leg_" + side, (0.5 * s, 0, 0.75))
        for y in (-0.3, 0, 0.3):
            k = (1.0 * s, y * 1.5, 1.05)
            lg.limb("gun", (0.5 * s, y, 0.75), k, 0.07)
            lg.ball("gun", k, 0.08, seg=8)
            lg.limb("red", k, (1.25 * s, y * 1.9, 0), 0.08, 0.01)
        parts.append(lg)
        c = Part("arm_" + side, (0.4 * s, -0.35, 0.75))
        c.limb("gun", (0.4 * s, -0.35, 0.75), (0.7 * s, -0.6, 0.75), 0.07)
        c.ball("red", (0.7 * s, -0.75, 0.75), 0.17, (1, 1.3, 0.8))
        c.limb("steel", (0.78 * s, -0.9, 0.75), (0.68 * s, -1.2, 0.75), 0.07, 0.0)
        c.limb("steel", (0.62 * s, -0.9, 0.75), (0.6 * s, -1.12, 0.75), 0.06, 0.0)
        parts.append(c)
    export("crab", parts)


def swarm():
    b = Part("body")
    b.ball("gun", (0, 0, 0), 0.2, seg=10)
    b.ball("glow_green", (0, -0.17, 0), 0.08, seg=8)
    for s in (-1, 1):
        b.box("steel", (0.32 * s, 0.05, 0.05), (0.35, 0.2, 0.02), rot=(0, -20 * s, 0))
        b.box("steel", (0.28 * s, 0.1, -0.1), (0.25, 0.15, 0.02), rot=(0, 25 * s, 0))
    b.cyl("steel", (0, -0.15, -0.15), 0.03, 0.2, FWD, seg=6)
    export("swarm", [b])


# ---------------------------------------------------------------- bosses
def grievous():
    b = Part("body")
    b.box("bone", (0, 0, 1.2), (0.36, 0.22, 0.16), bevel=0.04)
    b.cyl("gun", (0, 0, 1.4), 0.07, 0.35)
    b.ball("glow_green", (0, -0.05, 1.65), 0.12)
    for s in (-1, 1):
        b.box("bone", (0.17 * s, -0.08, 1.75), (0.22, 0.3, 0.45), rot=(0, 15 * s, 20 * s), bevel=0.05)
        b.box("bone", (0.4 * s, 0, 2.0), (0.4, 0.3, 0.12), rot=(0, -20 * s, 0), bevel=0.04)
        b.box("bone", (0.14 * s, 0, 2.4), (0.04, 0.12, 0.25), rot=(0, 15 * s, 0))
        b.ball("glow_yellow", (0.06 * s, -0.2, 2.3), 0.03, seg=8)
    b.box("bone", (0, 0.1, 1.8), (0.5, 0.2, 0.45), bevel=0.05)
    b.limb("gun", (0, 0, 2.0), (0, -0.08, 2.15), 0.05)
    b.box("bone", (0, -0.1, 2.28), (0.2, 0.2, 0.36), rot=(180, 0, 0), taper=0.5, bevel=0.03)
    b.box("black", (0, -0.2, 2.3), (0.2, 0.02, 0.06))
    b.box("cape", (0, 0.32, 1.2), (1.3, 0.04, 1.6), rot=(-8, 0, 0), taper=0.55)
    b.box("black", (0, 0.35, 1.2), (1.32, 0.03, 1.6), rot=(-8, 0, 0), taper=0.55)
    parts = [b] + legs(0.18, 1.18, 0.07, "bone", "gun", knee_fwd=0.15)
    for side, s in (("L", 1), ("R", -1)):
        a = Part("arm_" + side, (0.45 * s, 0, 1.95))
        for dz, col, tilt in ((0.35, "glow_blue", 25), (-0.45, "glow_green", 55)):
            el = (0.85 * s, -0.1, 1.9 + dz * 0.6)
            hd = Vector((1.05 * s, -0.45, 1.9 + dz))
            a.limb("gun", (0.45 * s, 0, 1.95), el, 0.045)
            a.ball("bone", el, 0.07, seg=8)
            a.limb("bone", el, hd, 0.05)
            d = Vector((math.sin(math.radians(tilt)) * s, -0.3, math.cos(math.radians(tilt)))).normalized()
            a.limb("steel", hd - d * 0.12, hd + d * 0.12, 0.035)
            a.limb(col, hd + d * 0.12, hd + d * 1.15, 0.035, seg=8)
        parts.append(a)
    export("grievous", parts)


def commander():
    b = Part("body")
    b.box("navy", (0, 0, 1.15), (0.6, 0.4, 0.25), bevel=0.05)
    b.box("navy", (0, 0, 1.7), (0.7, 0.55, 0.9), rot=(180, 0, 0), taper=0.65, bevel=0.08)
    b.box("gold", (0, -0.3, 1.85), (0.6, 0.08, 0.4), bevel=0.03)
    b.ball("glow_purple", (0, -0.35, 1.85), 0.1)
    b.box("gold", (0, 0, 1.3), (0.75, 0.5, 0.1), bevel=0.02)
    b.box("cape", (0, -0.27, 0.95), (0.35, 0.04, 0.7))
    b.box("cape", (0, 0.38, 1.3), (1.4, 0.05, 1.7), rot=(-6, 0, 0), taper=0.6)
    b.box("navy", (0, -0.02, 2.4), (0.34, 0.36, 0.4), bevel=0.08)
    b.box("glow_purple", (0, -0.205, 2.42), (0.28, 0.02, 0.06))
    b.box("gold", (0, 0, 2.7), (0.05, 0.45, 0.25), bevel=0.01)
    b.box("gun", (0, 0.4, 1.95), (0.7, 0.35, 0.6), bevel=0.05)
    for s in (-1, 1):
        b.box("gun", (0.45 * s, 0.15, 2.45), (0.35, 0.5, 0.3), bevel=0.04)
        for dx in (-0.08, 0.08):
            for dz in (-0.07, 0.07):
                b.cyl("glow_red", (0.45 * s + dx, -0.105, 2.45 + dz), 0.045, 0.02, FWD, seg=8)
    parts = [b] + legs(0.25, 1.1, 0.13, "navy", "gold")
    for side, s in (("L", 1), ("R", -1)):
        a = arm(side, (0.65 * s, 0, 2.0), (0.8 * s, -0.05, 1.55), (0.75 * s, -0.5, 1.5), 0.13, "navy", "gold")
        a.ball("gold", (0.7 * s, 0, 2.08), 0.25, (1.1, 1.1, 0.7))
        a.cyl("gun", (0.75 * s, -0.55, 1.5), 0.16, 0.8, FWD)
        a.cyl("glow_purple", (0.75 * s, -0.96, 1.5), 0.11, 0.03, FWD)
        parts.append(a)
    export("commander", parts)


# ---------------------------------------------------------------- environment
def pillar():
    p = Part("pillar")
    p.box("concrete", (0, 0, 0.4), (3.2, 3.2, 0.8), bevel=0.1)
    p.box("concrete", (0, 0, 4.0), (2.4, 2.4, 7), taper=0.8, bevel=0.15)
    p.box("concrete", (0, 0, 7.7), (2.8, 2.8, 0.6), bevel=0.1)
    p.cyl("gun", (0, 0, 8.6), 0.6, 1.2, r2=0.2, seg=8)
    for i in range(4):
        a = math.radians(i * 90)
        x, y = math.cos(a) * 1.12, math.sin(a) * 1.12
        p.box("gun", (x, y, 4), (0.2, 0.9, 5), rot=(0, 0, i * 90))
        p.box("glow_orange", (x * 1.1, y * 1.1, 4), (0.05, 0.2, 4), rot=(0, 0, i * 90))
    export("pillar", [p])


def rock():
    p = Part("rock")
    p.rock("rock", (0, 0, 0.8), (3, 2.5, 2.6), 1)
    p.rock("sand", (2.2, 0.8, 0.4), (1.6, 1.4, 1.4), 2)
    p.rock("rock", (-1.8, -1.2, 0.3), (1.2, 1.0, 1.0), 3)
    export("rock", [p])


def barricade():
    p = Part("barricade")
    p.box("concrete", (0, 0, 0.3), (5, 1.2, 0.6), bevel=0.08)
    p.box("steel", (0, 0, 0.95), (4.8, 0.5, 0.8), bevel=0.08)
    for i in range(5):
        p.box("yellow" if i % 2 == 0 else "black", (-1.8 + i * 0.9, 0, 0.95), (0.8, 0.54, 0.2))
    for x in (-2.4, 2.4):
        p.box("gun", (x, 0, 0.8), (0.4, 1.3, 1.6), bevel=0.05)
        p.box("glow_blue", (x, 0, 1.63), (0.25, 0.6, 0.06))
    export("barricade", [p])


def crate():
    p = Part("crate")
    p.box("olive", (0, 0, 0.75), (1.5, 1.5, 1.5), bevel=0.08)
    for z in (0.15, 1.35):
        p.box("gun", (0, 0, z), (1.58, 1.58, 0.2), bevel=0.03)
    for x in (-0.72, 0.72):
        for y in (-0.72, 0.72):
            p.box("gun", (x, y, 0.75), (0.16, 0.16, 1.5))
    p.box("yellow", (0, 0, 0.75), (1.53, 0.6, 0.3))
    p.box("yellow", (0, 0, 0.75), (0.6, 1.53, 0.3))
    export("crate", [p])


def spire():
    p = Part("spire")
    rng = random.Random(7)
    # jagged mesa built from tilted, tapered slabs
    p.cyl("rock", (0, 0, 9), 11, 18, r2=7, seg=7)
    p.cyl("sand", (0.5, 0, 19.5), 7.2, 3, r2=6.5, seg=7, rot=(0, 0, 10))
    p.cyl("rock", (0.5, 0, 23), 6.5, 4, r2=5, seg=7, rot=(0, 0, 20))
    for i in range(6):
        a = i * 1.05 + rng.uniform(0, 0.5)
        h = rng.uniform(8, 20)
        d = rng.uniform(7, 10)
        p.cyl("sand" if i % 2 else "rock", (math.cos(a) * d, math.sin(a) * d, h / 2 - 1),
              rng.uniform(3.5, 5), h, r2=rng.uniform(0.8, 2.5), seg=5,
              rot=(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 90)))
    export("spire", [p])


def wreck():
    p = Part("wreck")
    p.box("tan", (0, 0, 1.2), (4, 6, 1.6), rot=(6, 8, 0), taper=0.75, bevel=0.3)
    p.box("tan_dark", (0, -3.2, 0.9), (4.6, 2, 1.0), rot=(10, 8, 0), bevel=0.3)
    p.cyl("tan", (0.3, 0.5, 2.4), 1.3, 1.0, (6, 8, 0), r2=1.0)
    p.limb("gun", (0.4, -0.5, 2.6), (1.2, -5, 2.2), 0.2, 0.15)
    p.rock("black", (1.5, 2.5, 0.2), (1.5, 1.2, 0.6), 11, sub=1)
    p.ball("glow_orange", (-1.2, 1.5, 2.0), 0.4, (1, 1, 0.4), seg=8)
    export("wreck", [p])


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    clone_trooper()
    fp_arms()
    blaster()
    shotgun()
    sniper_rifle()
    rocket_launcher()
    b1("battle_droid", "tan", "tan_dark")
    b1("sniper", "olive", "gun", mark="black", barrel=0.8, scope=True)
    super_battle_droid()
    droideka()
    charging_droid()
    bomber()
    crab()
    swarm()
    grievous()
    commander()
    pillar()
    rock()
    barricade()
    crate()
    spire()
    wreck()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
