"""Procedurally build and export all GLB assets for the Clone Wars FPS.

Usage (Blender 4.x, headless):
    blender --background --factory-startup --python blender/export_assets.py

Outputs to client/public/models/*.glb. Models face -Y in Blender (+Z in glTF).
Animated parts are separate named objects with their origin at the joint.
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
if "--" in sys.argv:
    extra = sys.argv[sys.argv.index("--") + 1:]
    if extra:
        OUT = os.path.abspath(extra[0])
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- materials
PALETTE = {
    # name: (rgb, metallic, roughness, emission)
    "white": ((0.82, 0.83, 0.85), 0.1, 0.4, 0),
    "blue": ((0.05, 0.22, 0.75), 0.2, 0.4, 0),
    "black": ((0.03, 0.03, 0.035), 0.2, 0.6, 0),
    "steel": ((0.32, 0.34, 0.38), 0.6, 0.4, 0),
    "gun": ((0.12, 0.13, 0.15), 0.6, 0.45, 0),
    "tan": ((0.62, 0.48, 0.30), 0.15, 0.55, 0),
    "tan2": ((0.40, 0.30, 0.18), 0.2, 0.6, 0),
    "b2": ((0.30, 0.36, 0.45), 0.5, 0.45, 0),
    "bronze": ((0.50, 0.30, 0.16), 0.6, 0.4, 0),
    "red": ((0.65, 0.07, 0.05), 0.2, 0.45, 0),
    "orange": ((0.85, 0.35, 0.05), 0.2, 0.45, 0),
    "yellow": ((0.85, 0.62, 0.08), 0.2, 0.45, 0),
    "olive": ((0.25, 0.32, 0.18), 0.3, 0.55, 0),
    "purple": ((0.35, 0.15, 0.50), 0.3, 0.45, 0),
    "bone": ((0.80, 0.76, 0.66), 0.1, 0.45, 0),
    "cape": ((0.10, 0.09, 0.10), 0.0, 0.9, 0),
    "capein": ((0.45, 0.04, 0.05), 0.0, 0.9, 0),
    "rock": ((0.42, 0.25, 0.17), 0.0, 0.95, 0),
    "rock2": ((0.55, 0.34, 0.22), 0.0, 0.95, 0),
    "concrete": ((0.45, 0.43, 0.40), 0.0, 0.85, 0),
    "hull": ((0.55, 0.56, 0.58), 0.4, 0.5, 0),
    "crate": ((0.28, 0.33, 0.30), 0.3, 0.6, 0),
    "glow_red": ((1.0, 0.1, 0.05), 0, 0.3, 4),
    "glow_blue": ((0.15, 0.55, 1.0), 0, 0.3, 4),
    "glow_green": ((0.2, 1.0, 0.3), 0, 0.3, 4),
    "glow_orange": ((1.0, 0.5, 0.1), 0, 0.3, 4),
    "glow_purple": ((0.8, 0.2, 1.0), 0, 0.3, 4),
}
MATS = {}


def mat(name):
    if name in MATS:
        return MATS[name]
    rgb, metal, rough, emit = PALETTE[name]
    m = bpy.data.materials.new(name)
    if hasattr(m, "use_nodes"):
        try:
            m.use_nodes = True
        except Exception:
            pass
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
        bsdf.inputs[key].default_value = (*rgb, 1)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1)
    MATS[name] = m
    return m


# ---------------------------------------------------------------- builder
class Model:
    def __init__(self, name):
        self.name = name
        self.parts = {}
        self.part("body", (0, 0, 0))

    def part(self, name, pivot):
        if name not in self.parts:
            self.parts[name] = {"bm": bmesh.new(), "mats": [], "pivot": Vector(pivot)}
        self.cur = self.parts[name]
        return self

    def _add(self, tmp, m, matrix, smooth=False):
        bmesh.ops.transform(tmp, matrix=matrix, verts=tmp.verts)
        p = self.cur
        if m not in p["mats"]:
            p["mats"].append(m)
        idx = p["mats"].index(m)
        vmap = {v: p["bm"].verts.new(v.co - p["pivot"]) for v in tmp.verts}
        for f in tmp.faces:
            nf = p["bm"].faces.new([vmap[v] for v in f.verts])
            nf.material_index = idx
            nf.smooth = smooth and len(f.verts) <= 4
        tmp.free()

    @staticmethod
    def _mx(loc, rot=(0, 0, 0), scale=(1, 1, 1)):
        r = Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
        return Matrix.Translation(loc) @ r @ Matrix.Diagonal((*scale, 1))

    def box(self, m, loc, size, rot=(0, 0, 0), taper=1.0, bevel=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        tx, ty = (taper, taper) if isinstance(taper, (int, float)) else taper
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= tx
                v.co.y *= ty
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if bevel:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.3),
                            segments=1, affect="EDGES")
        self._add(bm, m, self._mx(loc, rot))

    def cyl(self, m, loc, r, h, rot=(0, 0, 0), r2=None, seg=12, scale=(1, 1, 1)):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r, radius2=r if r2 is None else r2, depth=h)
        self._add(bm, m, self._mx(loc, rot, scale), smooth=seg >= 10)

    def ball(self, m, loc, r, scale=(1, 1, 1), rot=(0, 0, 0), sub=2, jitter=0.0, seed=0):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        if jitter:
            rng = random.Random(seed)
            for v in bm.verts:
                v.co *= 1 + rng.uniform(-jitter, jitter)
        self._add(bm, m, self._mx(loc, rot, scale), smooth=not jitter and sub >= 2)

    def limb(self, m, a, b, r, r2=None, seg=8):
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r, radius2=r if r2 is None else r2, depth=d.length)
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        self._add(bm, m, Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4(), smooth=seg >= 10)

    def export(self):
        objs = []
        for pname, p in self.parts.items():
            if not p["bm"].verts:
                p["bm"].free()
                continue
            me = bpy.data.meshes.new(f"{self.name}_{pname}")
            bmesh.ops.recalc_face_normals(p["bm"], faces=p["bm"].faces)
            p["bm"].to_mesh(me)
            p["bm"].free()
            for mn in p["mats"]:
                me.materials.append(mat(mn))
            ob = bpy.data.objects.new(pname, me)
            ob.location = p["pivot"]
            bpy.context.scene.collection.objects.link(ob)
            objs.append(ob)
        path = os.path.join(OUT, f"{self.name}.glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True,
                                  export_apply=True, export_animations=False)
        for ob in objs:
            me = ob.data
            bpy.data.objects.remove(ob)
            bpy.data.meshes.remove(me)
        print("exported", path)


X90 = (90, 0, 0)  # cylinder axis along Y
Y90 = (0, 90, 0)  # cylinder axis along X


def biped_legs(M, m, joint, hip=0.95, w=0.14, r=0.05, foot=None, armor=None):
    for side, s in (("L", 1), ("R", -1)):
        x = w * s
        M.part("leg" + side, (x, 0, hip))
        knee = (x, -0.05, hip * 0.52)
        M.ball(joint, (x, 0, hip), r * 1.3, sub=1)
        M.limb(m, (x, 0, hip), knee, r)
        M.ball(joint, knee, r * 1.25, sub=1)
        M.limb(m, knee, (x, 0.03, 0.08), r * 0.9)
        if armor:
            M.box(armor, (x, -0.04, hip * 0.76), (r * 2.8, r * 2.8, hip * 0.3), bevel=0.02)
            M.box(armor, (x, -0.01, hip * 0.3), (r * 2.6, r * 2.8, hip * 0.34), taper=1.2, bevel=0.02)
        M.box(foot or m, (x, -0.07, 0.05), (r * 3, r * 6, 0.1), taper=(0.8, 0.7))
    M.part("body", (0, 0, 0))


def b1(name, body="tan", trim="tan2", glow="black", mark=None, gun_len=0.6, scope=False):
    M = Model(name)
    biped_legs(M, body, trim)
    M.box(trim, (0, 0, 0.98), (0.3, 0.14, 0.12), taper=1.2)
    M.limb(trim, (0, 0, 1.0), (0, 0, 1.3), 0.045)
    M.box(body, (0, 0, 1.4), (0.26, 0.16, 0.32), taper=(1.4, 1.2), bevel=0.02)
    M.box(mark or trim, (0, -0.1, 1.45), (0.16, 0.03, 0.12))
    M.box(body, (0, 0.18, 1.4), (0.3, 0.18, 0.36), bevel=0.03)
    M.limb(trim, (0.1, 0.22, 1.55), (0.1, 0.24, 1.95), 0.012)
    M.limb(trim, (0, 0, 1.55), (0, -0.04, 1.75), 0.035)
    M.part("head", (0, -0.04, 1.75))
    M.box(body, (0, -0.04, 1.82), (0.13, 0.2, 0.14), bevel=0.02)
    M.box(body, (0, -0.2, 1.76), (0.11, 0.24, 0.09), rot=(25, 0, 0), taper=(0.9, 0.8))
    M.box(mark or trim, (0, -0.04, 1.9), (0.04, 0.18, 0.03))
    for s in (1, -1):
        M.ball(glow, (0.06 * s, -0.13, 1.83), 0.025, sub=1)
    for side, s in (("L", 1), ("R", -1)):
        sh = (0.22 * s, 0, 1.52)
        M.part("arm" + side, sh)
        el = (0.26 * s, -0.08, 1.25)
        hand = (0.12 * s, -0.35 if s < 0 else -0.5, 1.3)
        M.ball(trim, sh, 0.06, sub=1)
        M.limb(body, sh, el, 0.035)
        M.ball(trim, el, 0.045, sub=1)
        M.limb(body, el, hand, 0.032)
        M.ball(trim, hand, 0.045, sub=1)
        if s < 0:
            M.box("gun", (-0.08, -0.4, 1.36), (0.07, 0.4, 0.11))
            M.limb("gun", (-0.08, -0.55, 1.38), (-0.08, -0.4 - gun_len, 1.38), 0.025)
            M.ball("glow_red", (-0.08, -0.4 - gun_len, 1.38), 0.03, sub=1)
            if scope:
                M.cyl("steel", (-0.08, -0.42, 1.47), 0.035, 0.3, rot=X90)
                M.cyl("glow_red", (-0.08, -0.575, 1.47), 0.03, 0.01, rot=X90)
                for k in (1, -1):
                    M.limb("steel", (-0.08, -1.0, 1.36), (-0.08 + 0.12 * k, -1.1, 1.15), 0.012)
    return M


def battle_droid():
    b1("battle_droid", mark="yellow", glow="glow_orange").export()


def sniper():
    M = b1("sniper", body="olive", trim="gun", glow="glow_red", mark="red", gun_len=1.1, scope=True)
    M.part("head", (0, 0, 0))
    M.box("glow_red", (0, -0.15, 1.84), (0.15, 0.03, 0.035))
    M.part("body", (0, 0, 0))
    M.box("olive", (0, 0.29, 1.15), (0.5, 0.03, 0.8), rot=(-8, 0, 0), taper=(0.7, 1))
    M.limb("steel", (-0.1, 0.22, 1.55), (-0.12, 0.25, 2.2), 0.012)
    M.ball("glow_red", (-0.12, 0.25, 2.2), 0.03, sub=1)
    M.export()


def charging_droid():
    M = Model("charging_droid")
    biped_legs(M, "gun", "steel", hip=0.85, w=0.17, r=0.06, armor="red")
    M.box("gun", (0, 0, 0.88), (0.4, 0.22, 0.16))
    M.box("red", (0, -0.12, 1.2), (0.4, 0.3, 0.5), rot=(25, 0, 0), taper=(1.5, 1.2), bevel=0.04)
    M.box("gun", (0, 0.15, 1.25), (0.36, 0.25, 0.4), rot=(25, 0, 0))
    for s in (1, -1):
        M.cyl("steel", (0.13 * s, 0.32, 1.2), 0.09, 0.3, rot=X90, r2=0.12)
        M.cyl("glow_orange", (0.13 * s, 0.48, 1.2), 0.09, 0.03, rot=X90)
    M.part("head", (0, -0.25, 1.45))
    M.box("gun", (0, -0.32, 1.5), (0.2, 0.26, 0.2), bevel=0.04)
    M.box("glow_orange", (0, -0.455, 1.52), (0.16, 0.02, 0.04))
    for side, s in (("L", 1), ("R", -1)):
        sh = (0.36 * s, -0.2, 1.38)
        M.part("arm" + side, sh)
        M.ball("red", sh, 0.14, sub=1)
        M.limb("steel", (0.36 * s, -0.25, 1.45), (0.42 * s, -0.6, 1.6), 0.06, r2=0.005, seg=6)
        M.limb("gun", sh, (0.4 * s, -0.35, 1.05), 0.06)
        M.limb("red", (0.4 * s, -0.35, 1.05), (0.4 * s, -0.7, 1.1), 0.09, r2=0.07)
        M.limb("glow_orange", (0.4 * s, -0.7, 1.1), (0.4 * s, -1.15, 1.12), 0.04, r2=0.005, seg=6)
    M.export()


def heavy(name, body, trim, glow, k=1.0):
    M = Model(name)
    biped_legs(M, "gun", "steel", hip=1.0, w=0.22, r=0.08, foot=trim, armor=body)
    M.box(trim, (0, 0, 1.02), (0.5, 0.3, 0.2), bevel=0.03)
    M.box("gun", (0, 0, 1.25), (0.36, 0.28, 0.3), taper=1.3)
    M.box(body, (0, -0.02, 1.65), (0.55, 0.4, 0.6), taper=(1.6, 1.3), bevel=0.06)
    M.box(body, (0, 0.02, 2.0), (0.8, 0.5, 0.25), taper=(0.6, 0.7), bevel=0.04)
    M.ball(glow, (0, -0.27, 1.72), 0.06, sub=1)
    M.box(trim, (0, -0.25, 1.55), (0.3, 0.06, 0.12))
    M.part("head", (0, -0.15, 2.05))
    M.box(trim, (0, -0.24, 2.08), (0.24, 0.2, 0.18), bevel=0.04)
    M.box(glow, (0, -0.345, 2.1), (0.16, 0.02, 0.04))
    for side, s in (("L", 1), ("R", -1)):
        sh = (0.55 * s, 0, 1.88)
        M.part("arm" + side, sh)
        M.ball(body, sh, 0.2 * k, sub=2)
        M.limb("gun", sh, (0.6 * s, -0.05, 1.45), 0.1)
        M.box(body, (0.6 * s, -0.3, 1.42), (0.24, 0.6, 0.24), bevel=0.04)
        for o in (-0.05, 0.05):
            M.limb("steel", (0.6 * s + o, -0.55, 1.45), (0.6 * s + o, -0.85, 1.45), 0.035)
            M.ball(glow, (0.6 * s + o, -0.86, 1.45), 0.035, sub=1)
    M.part("body", (0, 0, 0))
    return M


def super_battle_droid():
    heavy("super_battle_droid", "b2", "steel", "glow_red").export()


def commander():
    M = heavy("commander", "yellow", "gun", "glow_red", k=1.2)
    for s in (1, -1):
        M.box("red", (0.55 * s, 0, 2.12), (0.5, 0.6, 0.12), rot=(0, 20 * s, 0), bevel=0.03)
        M.box("gun", (0.4 * s, 0.2, 2.4), (0.36, 0.6, 0.3), bevel=0.03)
        for i in (-1, 1):
            for j in (-1, 1):
                M.cyl("glow_orange", (0.4 * s + 0.08 * i, -0.11, 2.4 + 0.07 * j), 0.05, 0.04, rot=X90, seg=8)
    M.box("red", (0, 0.32, 1.1), (0.9, 0.04, 1.5), rot=(-10, 0, 0), taper=(0.8, 1))
    M.box("red", (0, -0.29, 1.8), (0.5, 0.04, 0.08))
    M.part("head", (0, 0, 0))
    M.box("yellow", (0, -0.25, 2.2), (0.3, 0.3, 0.22), taper=(0.8, 0.9), bevel=0.03)
    M.box("red", (0, -0.22, 2.38), (0.05, 0.4, 0.18), taper=(1, 0.6))
    M.box("glow_red", (0, -0.4, 2.22), (0.22, 0.03, 0.05))
    M.box("glow_red", (0, -0.4, 2.15), (0.05, 0.03, 0.14))
    M.export()


def droideka():
    M = Model("droideka")
    M.ball("bronze", (0, 0, 0.75), 0.25, scale=(1, 1, 0.7))
    for i in range(3):
        a = math.radians(90 + i * 120)
        c, s = math.cos(a), math.sin(a)
        knee = (c * 0.6, s * 0.6, 0.95)
        M.limb("gun", (c * 0.15, s * 0.15, 0.72), knee, 0.05)
        M.ball("bronze", knee, 0.08, sub=1)
        M.limb("bronze", knee, (c * 0.75, s * 0.75, 0.02), 0.07, r2=0.015)
    # curved spine
    pts = [(0, 0.05 + 0.35 * math.sin(t / 8 * math.pi), 0.8 + t / 8 * 0.95) for t in range(9)]
    for i in range(8):
        M.limb("bronze" if i % 2 else "tan2", pts[i], pts[i + 1], 0.13 - i * 0.006, seg=10)
        M.ball("gun", pts[i + 1], 0.1, sub=1)
    M.part("head", pts[-1])
    M.ball("bronze", (0, -0.12, 1.75), 0.18, scale=(0.8, 1.6, 0.7), rot=(15, 0, 0))
    for s in (1, -1):
        M.ball("glow_red", (0.08 * s, -0.36, 1.7), 0.035, sub=1)
        M.limb("gun", (0.06 * s, 0.0, 1.85), (0.15 * s, 0.1, 2.15), 0.012)
    for side, s in (("L", 1), ("R", -1)):
        sh = (0.15 * s, 0.3, 1.35)
        M.part("arm" + side, sh)
        M.limb("gun", sh, (0.55 * s, 0.15, 1.15), 0.05)
        M.ball("bronze", (0.55 * s, 0.15, 1.15), 0.1, sub=1)
        M.box("bronze", (0.55 * s, -0.1, 1.12), (0.2, 0.4, 0.16), bevel=0.03)
        for o in (-0.055, 0.055):
            M.limb("gun", (0.55 * s + o, -0.25, 1.12), (0.55 * s + o, -0.75, 1.12), 0.035)
            M.ball("glow_red", (0.55 * s + o, -0.76, 1.12), 0.035, sub=1)
    M.export()


def bomber():
    M = Model("bomber")
    M.box("steel", (0, 0, 0.45), (0.5, 0.5, 0.2))
    for s in (1, -1):
        M.cyl("gun", (0.36 * s, 0, 0.3), 0.3, 0.16, rot=Y90, seg=14)
        M.cyl("steel", (0.36 * s, 0, 0.3), 0.14, 0.2, rot=Y90)
    M.part("head", (0, 0, 0.9))
    M.ball("orange", (0, 0, 0.95), 0.5, sub=3)
    M.cyl("black", (0, 0, 0.95), 0.515, 0.12, seg=20)
    M.cyl("yellow", (0, 0, 0.95), 0.52, 0.04, seg=20)
    M.ball("glow_red", (0, -0.45, 1.12), 0.1)
    M.cyl("steel", (0, 0, 1.47), 0.15, 0.12)
    M.ball("glow_orange", (0, 0, 1.58), 0.09)
    for i in range(6):
        a = i / 6 * math.tau
        M.limb("steel", (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.95),
               (math.cos(a) * 0.68, math.sin(a) * 0.68, 0.95), 0.06, r2=0.005, seg=6)
    M.export()


def crab():
    M = Model("crab")
    M.ball("bronze", (0, 0, 0.9), 0.6, scale=(1.2, 1, 0.65))
    M.ball("tan2", (0, 0.05, 1.15), 0.4, scale=(1.2, 1, 0.6), sub=1)
    for x in (-0.2, 0, 0.2):
        M.ball("glow_red", (x, -0.56 + abs(x) * 0.3, 0.95 + (0.08 if x == 0 else 0)), 0.07, sub=1)
    for side, s in (("L", 1), ("R", -1)):
        M.part("leg" + side, (0.5 * s, 0, 0.9))
        for y in (-0.3, 0.1, 0.45):
            knee = (1.15 * s, y * 1.6, 1.45)
            M.limb("gun", (0.5 * s, y, 0.9), knee, 0.07)
            M.ball("bronze", knee, 0.11, sub=1)
            M.limb("bronze", knee, (1.4 * s, y * 2.1, 0.0), 0.1, r2=0.01)
        M.part("arm" + side, (0.35 * s, -0.45, 0.8))
        M.limb("gun", (0.35 * s, -0.45, 0.8), (0.55 * s, -0.9, 0.75), 0.07)
        M.ball("red", (0.55 * s, -1.0, 0.78), 0.18, scale=(1, 1.3, 0.8), sub=1)
        M.limb("steel", (0.6 * s, -1.1, 0.85), (0.4 * s, -1.5, 0.85), 0.08, r2=0.005, seg=6)
        M.limb("steel", (0.5 * s, -1.1, 0.7), (0.4 * s, -1.4, 0.68), 0.06, r2=0.005, seg=6)
    M.export()


def swarm():
    M = Model("swarm")
    M.ball("purple", (0, 0, 0), 0.28, sub=2)
    M.cyl("gun", (0, 0, 0), 0.32, 0.08, seg=12)
    M.ball("glow_purple", (0, -0.25, 0.02), 0.1)
    M.limb("gun", (0, -0.1, -0.2), (0, -0.45, -0.22), 0.03)
    for side, s in (("L", 1), ("R", -1)):
        M.part("arm" + side, (0.25 * s, 0, 0.1))
        M.box("steel", (0.5 * s, 0.05, 0.15), (0.5, 0.25, 0.02), rot=(0, -15 * s, 15 * s))
        M.box("glow_purple", (0.75 * s, 0.1, 0.22), (0.05, 0.2, 0.03))
    M.export()


def grievous():
    M = Model("grievous")
    for side, s in (("L", 1), ("R", -1)):
        x = 0.25 * s
        M.part("leg" + side, (x, 0, 1.3))
        knee, ank = (x * 1.3, -0.3, 0.85), (x * 1.3, 0.15, 0.4)
        M.ball("gun", (x, 0, 1.3), 0.12, sub=1)
        M.limb("bone", (x, 0, 1.3), knee, 0.11, r2=0.08)
        M.ball("gun", knee, 0.1, sub=1)
        M.limb("bone", knee, ank, 0.08, r2=0.06)
        M.limb("gun", ank, (x * 1.3, -0.05, 0.08), 0.06)
        for o in (-0.15, 0, 0.15):
            M.limb("bone", (x * 1.3, -0.05, 0.08), (x * 1.3 + o, -0.4, 0.02), 0.05, r2=0.01, seg=6)
    M.part("body", (0, 0, 0))
    M.box("gun", (0, 0, 1.32), (0.5, 0.25, 0.18))
    M.limb("gun", (0, 0, 1.35), (0, -0.05, 1.8), 0.08)
    M.ball("glow_green", (0, -0.12, 1.65), 0.12)
    for s in (1, -1):
        M.box("bone", (0.2 * s, -0.12, 1.95), (0.32, 0.3, 0.5), rot=(10, 15 * s, 0), taper=(1.3, 1), bevel=0.04)
        M.box("bone", (0.48 * s, 0, 2.2), (0.35, 0.35, 0.12), rot=(0, 25 * s, 0), bevel=0.03)
        M.box("cape", (0.35 * s, 0.3, 1.25), (0.8, 0.04, 1.9), rot=(-8, 0, -15 * s), taper=(0.5, 1))
        M.box("capein", (0.35 * s, 0.27, 1.25), (0.6, 0.03, 1.7), rot=(-8, 0, -15 * s), taper=(0.5, 1))
    M.limb("gun", (0, -0.1, 2.15), (0, -0.22, 2.35), 0.06)
    M.part("head", (0, -0.22, 2.35))
    M.box("bone", (0, -0.28, 2.5), (0.16, 0.2, 0.42), taper=(1.8, 1.3), bevel=0.02)
    for s in (1, -1):
        M.box("black", (0.07 * s, -0.41, 2.55), (0.1, 0.03, 0.06), rot=(0, -20 * s, 0))
        M.box("glow_orange", (0.07 * s, -0.425, 2.55), (0.06, 0.02, 0.025), rot=(0, -20 * s, 0))
        M.box("bone", (0.17 * s, -0.25, 2.6), (0.04, 0.15, 0.35), rot=(0, 15 * s, 0), taper=(1, 0.4))
    for i, (s, up, glow) in enumerate(((1, 1, "glow_blue"), (-1, 1, "glow_green"),
                                       (1, -1, "glow_green"), (-1, -1, "glow_blue"))):
        sh = Vector((0.5 * s, 0, 2.05 + 0.08 * up))
        M.part(f"saber{i}", sh)
        el = sh + Vector((0.45 * s, -0.1, 0.25 * up))
        hand = el + Vector((0.3 * s, -0.3, 0.3 * up))
        M.limb("gun", sh, el, 0.05)
        M.ball("bone", el, 0.07, sub=1)
        M.limb("bone", el, hand, 0.06, r2=0.04)
        d = Vector((0.5 * s, -0.3, 0.8 * up)).normalized()
        M.limb("steel", hand - d * 0.1, hand + d * 0.15, 0.035)
        M.limb(glow, hand + d * 0.15, hand + d * 1.5, 0.06, r2=0.045)
    M.export()


# ---------------------------------------------------------------- weapons (barrel toward -Y)
def arms():
    M = Model("fp_arms")
    # right hand on grip, left hand under the foregrip
    for hand, elbow in (((0.01, 0.02, -0.11), (0.2, 0.4, -0.32)), ((-0.02, -0.36, -0.07), (-0.5, -0.05, -0.3))):
        h, e = Vector(hand), Vector(elbow)
        M.box("black", h, (0.1, 0.12, 0.1), bevel=0.02)
        M.box("white", h + Vector((-0.05, 0.0, 0.02)), (0.03, 0.1, 0.07))
        M.limb("black", h, e, 0.045, r2=0.06)
        M.limb("white", h.lerp(e, 0.18), h.lerp(e, 0.9), 0.06, r2=0.08, seg=10)
        M.limb("blue", h.lerp(e, 0.3), h.lerp(e, 0.42), 0.068, r2=0.072, seg=10)
    M.export()


def blaster():
    M = Model("blaster")
    M.box("gun", (0, -0.15, 0), (0.07, 0.5, 0.1), bevel=0.01)
    M.box("white", (0, -0.12, 0.01), (0.08, 0.22, 0.07))
    M.box("blue", (0, -0.12, 0.01), (0.085, 0.04, 0.075))
    M.box("black", (0, 0.0, -0.1), (0.05, 0.07, 0.14), rot=(-15, 0, 0))
    M.box("gun", (0, 0.16, -0.02), (0.05, 0.14, 0.07))
    M.cyl("steel", (0, -0.55, 0.01), 0.025, 0.35, rot=X90)
    for i in range(4):
        M.cyl("gun", (0, -0.45 - i * 0.06, 0.01), 0.038, 0.02, rot=X90)
    M.cyl("glow_blue", (0, -0.73, 0.01), 0.02, 0.02, rot=X90)
    M.cyl("gun", (0, -0.12, 0.09), 0.025, 0.18, rot=X90)
    M.cyl("glow_blue", (0, -0.025, 0.09), 0.018, 0.01, rot=X90)
    M.box("glow_blue", (0.042, -0.3, 0.0), (0.01, 0.12, 0.015))
    M.box("glow_blue", (-0.042, -0.3, 0.0), (0.01, 0.12, 0.015))
    M.export()


def shotgun():
    M = Model("shotgun")
    M.box("gun", (0, -0.1, 0), (0.1, 0.4, 0.13), bevel=0.015)
    M.box("black", (0, 0.02, -0.11), (0.05, 0.07, 0.14), rot=(-15, 0, 0))
    M.box("tan2", (0, 0.17, -0.03), (0.07, 0.16, 0.1))
    for x in (-0.03, 0.03):
        M.cyl("steel", (x, -0.48, 0.02), 0.03, 0.4, rot=X90)
        M.cyl("glow_orange", (x, -0.685, 0.02), 0.022, 0.01, rot=X90)
    M.box("orange", (0, -0.42, -0.04), (0.1, 0.2, 0.07), bevel=0.01)
    M.cyl("orange", (0, -0.15, -0.1), 0.07, 0.08, rot=Y90)
    M.export()


def rifle():
    M = Model("rifle")
    M.box("olive", (0, -0.15, 0), (0.07, 0.55, 0.1), bevel=0.01)
    M.box("black", (0, 0.02, -0.1), (0.05, 0.07, 0.14), rot=(-15, 0, 0))
    M.box("gun", (0, 0.2, -0.02), (0.05, 0.16, 0.09))
    M.cyl("gun", (0, -0.75, 0.01), 0.02, 0.7, rot=X90)
    M.box("gun", (0, -1.1, 0.01), (0.06, 0.1, 0.05))
    M.cyl("glow_green", (0, -1.155, 0.01), 0.018, 0.01, rot=X90)
    M.cyl("black", (0, -0.15, 0.11), 0.035, 0.35, rot=X90)
    M.cyl("black", (0, -0.35, 0.11), 0.05, 0.08, rot=X90, r2=0.05)
    M.cyl("glow_green", (0, 0.03, 0.11), 0.028, 0.01, rot=X90)
    M.box("gun", (0, -0.15, 0.06), (0.03, 0.15, 0.05))
    M.export()


def launcher():
    M = Model("launcher")
    M.cyl("hull", (0, -0.22, 0.04), 0.08, 0.76, rot=X90, seg=14)
    M.cyl("red", (0, -0.6, 0.04), 0.09, 0.08, rot=X90, seg=14)
    M.cyl("red", (0, -0.1, 0.04), 0.085, 0.1, rot=X90, seg=14)
    M.cyl("steel", (0, 0.17, 0.04), 0.085, 0.05, rot=X90, seg=14)
    M.cyl("glow_orange", (0, -0.645, 0.04), 0.06, 0.01, rot=X90)
    M.box("black", (0, 0.0, -0.1), (0.05, 0.07, 0.14))
    M.box("black", (0, -0.3, -0.09), (0.05, 0.06, 0.12))
    M.box("gun", (-0.12, -0.15, 0.1), (0.05, 0.15, 0.08))
    M.box("glow_green", (-0.12, -0.07, 0.1), (0.035, 0.01, 0.05))
    M.export()


def rocket():
    M = Model("rocket")
    M.cyl("hull", (0, 0, 0), 0.08, 0.5, rot=X90)
    M.cyl("red", (0, -0.35, 0), 0.08, 0.2, rot=X90, r2=0.0)
    M.cyl("glow_orange", (0, 0.3, 0), 0.07, 0.1, rot=X90)
    for a in (0, 90):
        M.box("gun", (0, 0.2, 0), (0.3, 0.12, 0.02), rot=(0, a, 0))
    M.export()


# ---------------------------------------------------------------- environment
def pillar():
    M = Model("pillar")
    M.box("concrete", (0, 0, 0.4), (3.2, 3.2, 0.8), taper=0.85, bevel=0.08)
    M.cyl("concrete", (0, 0, 4.5), 1.2, 8, r2=1.0, seg=8)
    for z in (2.5, 5.5):
        M.cyl("steel", (0, 0, z), 1.3, 0.4, seg=8)
        M.cyl("glow_orange", (0, 0, z + 0.3), 1.2, 0.12, seg=8)
    M.box("concrete", (0, 0, 8.8), (2.2, 2.2, 0.8), taper=1.4, bevel=0.08)
    for i in range(4):
        a = math.radians(45 + 90 * i)
        M.box("steel", (math.cos(a) * 1.15, math.sin(a) * 1.15, 4.5), (0.25, 0.25, 7.5), rot=(0, 0, 45))
    M.export()


def rock():
    M = Model("rock")
    M.ball("rock", (0, 0, 1.0), 2.2, scale=(1.3, 1, 0.9), sub=2, jitter=0.18, seed=1)
    M.ball("rock2", (1.8, 0.6, 0.6), 1.3, sub=1, jitter=0.2, seed=2)
    M.ball("rock2", (-1.6, -0.8, 0.5), 1.1, scale=(1, 1.2, 0.8), sub=1, jitter=0.2, seed=3)
    M.ball("rock", (0.3, 0.2, 2.6), 1.1, scale=(1, 0.9, 1.1), sub=1, jitter=0.2, seed=4)
    M.export()


def crate():
    M = Model("crate")

    def one(x, y, z, s, rz):
        M.box("crate", (x, y, z + s / 2), (s, s, s), rot=(0, 0, rz), bevel=0.06)
        M.box("steel", (x, y, z + s / 2), (s * 1.03, s * 1.03, s * 0.12), rot=(0, 0, rz))
        M.box("steel", (x, y, z + s / 2), (s * 0.15, s * 1.03, s * 1.02), rot=(0, 0, rz))
        M.box("yellow", (x, y, z + s * 0.8), (s * 1.02, s * 1.02, s * 0.06), rot=(0, 0, rz))
        M.box("glow_blue", (x, y, z + s * 0.25), (s * 0.5, s * 1.04, s * 0.05), rot=(0, 0, rz))
    one(-0.7, 0, 0, 1.5, 0)
    one(0.85, 0.2, 0, 1.4, 10)
    one(-0.3, 0.1, 1.5, 1.2, 25)
    M.export()


def barricade():
    M = Model("barricade")
    M.box("concrete", (0, 0, 0.7), (5, 1.0, 1.4), taper=(0.95, 0.45), bevel=0.05)
    M.box("hull", (0, 0, 1.5), (4.8, 0.5, 0.25), bevel=0.04)
    for i in range(5):
        M.box("yellow" if i % 2 == 0 else "black", (-2 + i, 0, 1.0), (0.9, 0.75, 0.2))
    for x in (-2.2, 2.2):
        M.box("glow_red", (x, 0, 1.68), (0.25, 0.25, 0.12))
    M.export()


def spire():
    M = Model("spire")
    rng = random.Random(7)
    for i, (x, y, r, h) in enumerate(((0, 0, 10, 34), (9, 4, 7, 20), (-8, -3, 6, 15))):
        M.ball("rock", (x, y, h * 0.35), 1, scale=(r, r * 0.85, h * 0.75), sub=2, jitter=0.12, seed=10 + i)
        M.ball("rock2", (x, y, h * 0.55), 1, scale=(r * 0.95, r * 0.8, h * 0.12), rot=(0, 0, rng.uniform(0, 90)),
               sub=2, jitter=0.15, seed=20 + i)
        M.ball("rock2", (x + 1, y, h * 0.95), 1, scale=(r * 0.6, r * 0.55, h * 0.18), sub=1, jitter=0.2, seed=30 + i)
    M.export()


def wreck():
    M = Model("wreck")
    M.box("hull", (0, 0, 1.6), (3.5, 8, 2.6), rot=(6, 12, 0), taper=(0.7, 0.8), bevel=0.2)
    M.box("red", (0.2, 0, 2.2), (3.4, 8.05, 0.3), rot=(6, 12, 0))
    M.ball("black", (0.3, -3.8, 1.6), 1.2, scale=(1, 1.2, 0.8), sub=1)
    M.box("hull", (3.5, 0.5, 1.8), (6, 2.5, 0.3), rot=(0, 25, -10))
    M.ball("hull", (6.2, 0.2, 0.6), 0.8, sub=1)
    M.box("steel", (-3, 1, 0.6), (3, 2, 0.3), rot=(10, -15, 20))
    for x in (-1, 1):
        M.cyl("gun", (x, 4.2, 2.0 + x * 0.2), 0.7, 1.2, rot=X90)
        M.cyl("glow_orange", (x, 4.82, 2.0 + x * 0.2), 0.45, 0.05, rot=X90)
    M.box("hull", (0.5, 3, 3.6), (0.3, 2, 2), rot=(0, 12, 0), taper=(1, 0.4))
    M.export()


def pickup(name, glow):
    M = Model(name)
    M.box("white" if glow == "glow_green" else "gun", (0, 0, 0), (0.6, 0.6, 0.6), bevel=0.08)
    M.box(glow, (0, 0, 0), (0.64, 0.64, 0.14))
    M.box(glow, (0, 0, 0), (0.14, 0.64, 0.4) if glow == "glow_green" else (0.4, 0.64, 0.4))
    M.export()


def main():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    for fn in (battle_droid, super_battle_droid, droideka, charging_droid, bomber, crab, sniper, swarm,
               grievous, commander, arms, blaster, shotgun, rifle, launcher, rocket,
               pillar, rock, crate, barricade, spire, wreck):
        fn()
    pickup("pickup_health", "glow_green")
    pickup("pickup_ammo", "glow_orange")


main()
