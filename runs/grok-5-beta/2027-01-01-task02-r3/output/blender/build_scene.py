"""
Ghostbench task 02 — procedural sci-fi diorama.

Builds a circular platform, three pillars, a battle droid and a droideka,
lights the scene with an Area and a Sun light, exports export/scene.glb and
renders export/preview.png (1280x720). Paths are relative to the starter root.

Run from the starter root: blender --background --python blender/build_scene.py
"""

import math
import os
import sys
import traceback
from math import cos, pi, radians, sin

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPORT_DIR = os.path.join(ROOT, "export")
GLB_PATH = os.path.join(EXPORT_DIR, "scene.glb")
PNG_PATH = os.path.join(EXPORT_DIR, "preview.png")

# ---------------------------------------------------------------- materials

MATS = {}


def material(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    mat.diffuse_color = (*(emit or color), 1.0)
    mat.metallic = metal
    mat.roughness = rough
    MATS[name] = mat


def make_materials():
    material("Deck", (0.09, 0.10, 0.12), 0.5, 0.45)
    material("DeckLight", (0.17, 0.18, 0.21), 0.5, 0.4)
    material("Hull", (0.07, 0.075, 0.085), 0.7, 0.45)
    material("Trim", (0.40, 0.42, 0.46), 0.8, 0.35)
    material("Panel", (0.20, 0.21, 0.23), 0.2, 0.55)
    material("Hazard", (0.85, 0.45, 0.03), 0.2, 0.45)
    material("GlowCyan", (0.0, 0.6, 1.0), emit=(0.03, 0.55, 1.0), strength=4.0)
    material("GlowAmber", (1.0, 0.5, 0.1), emit=(1.0, 0.45, 0.08), strength=5.0)
    material("DroidTan", (0.60, 0.40, 0.18), 0.15, 0.5)
    material("DroidTanDark", (0.36, 0.25, 0.13), 0.2, 0.55)
    material("DroidMark", (0.75, 0.52, 0.04), 0.1, 0.45)
    material("Joint", (0.05, 0.05, 0.055), 0.8, 0.4)
    material("Blaster", (0.04, 0.04, 0.045), 0.85, 0.35)
    material("Bronze", (0.50, 0.22, 0.08), 0.7, 0.35)
    material("BronzeDark", (0.16, 0.09, 0.06), 0.8, 0.4)
    material("EyeRed", (1.0, 0.05, 0.02), emit=(1.0, 0.04, 0.02), strength=6.0)
    material("BoltRed", (1.0, 0.1, 0.05), emit=(1.0, 0.08, 0.04), strength=8.0)


# ---------------------------------------------------------------- geometry


def V(*a):
    return Vector(a[0] if len(a) == 1 else a)


def rot(x=0, y=0, z=0):
    return Euler((radians(x), radians(y), radians(z))).to_matrix().to_4x4()


def align(p1, p2):
    """Matrix mapping local +Z onto the segment p1->p2, origin at midpoint."""
    p1, p2 = V(p1), V(p2)
    d = p2 - p1
    q = d.to_track_quat("Z", "Y")
    return Matrix.Translation((p1 + p2) / 2) @ q.to_matrix().to_4x4(), d.length


class Builder:
    """Accumulates primitives into one multi-material mesh object."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []
        self.frame = Matrix()

    def _merge(self, tmp, mat, matrix, smooth=False, sharp=40):
        if mat not in self.mats:
            self.mats.append(mat)
        idx = self.mats.index(mat)
        tmp.normal_update()
        m = self.frame @ matrix
        vmap = {v: self.bm.verts.new(m @ v.co) for v in tmp.verts}
        for f in tmp.faces:
            nf = self.bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = idx
            nf.smooth = smooth
        if smooth:
            limit = radians(sharp)
            for e in tmp.edges:
                if len(e.link_faces) == 2 and e.calc_face_angle(0) > limit:
                    ne = self.bm.edges.get([vmap[v] for v in e.verts])
                    if ne:
                        ne.smooth = False
        tmp.free()

    @staticmethod
    def _bevel(tmp, width, segs=2):
        if width > 0:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=width, segments=segs,
                            profile=0.5, affect="EDGES", clamp_overlap=True)

    def box(self, c, size, mat, bevel=0.01, r=(0, 0, 0), taper=None, m=None):
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        for v in tmp.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
            if taper and v.co.z > 0:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
        self._bevel(tmp, min(bevel, min(size) * 0.45))
        mat4 = Matrix.Translation(V(c)) @ (m if m is not None else rot(*r))
        self._merge(tmp, mat, mat4, smooth=bevel > 0, sharp=60)

    def beam(self, p1, p2, w, d, mat, bevel=0.008):
        m, length = align(p1, p2)
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        for v in tmp.verts:
            v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * length))
        self._bevel(tmp, min(bevel, min(w, d) * 0.45))
        self._merge(tmp, mat, m, smooth=bevel > 0, sharp=60)

    def cyl(self, p1, p2, r1, mat, r2=None, seg=20, bevel=0.0):
        m, length = align(p1, p2)
        tmp = bmesh.new()
        bmesh.ops.create_cone(tmp, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r1, radius2=r1 if r2 is None else r2, depth=length)
        if bevel > 0:
            caps = [e for e in tmp.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(tmp, geom=caps, offset=bevel, segments=2, profile=0.5,
                            affect="EDGES", clamp_overlap=True)
        self._merge(tmp, mat, m, smooth=seg > 8, sharp=50)

    def ball(self, c, s, mat, r=(0, 0, 0), seg=20, m=None):
        if isinstance(s, (int, float)):
            s = (s, s, s)
        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(tmp, u_segments=seg, v_segments=max(6, seg // 2), radius=1.0)
        mat4 = (Matrix.Translation(V(c)) @ (m if m is not None else rot(*r))
                @ Matrix.Diagonal((*s, 1.0)))
        self._merge(tmp, mat, mat4, smooth=True, sharp=80)

    def lathe(self, profile, mat, seg=96, a0=0.0, a1=360.0, c=(0, 0, 0), sharp=35):
        """Revolve a list of (radius, z) points around Z."""
        tmp = bmesh.new()
        full = abs(a1 - a0) >= 360
        n = seg if full else seg + 1
        rings = []
        for i in range(n):
            a = radians(a0 + (a1 - a0) * i / seg)
            rings.append([tmp.verts.new((r * cos(a), r * sin(a), z)) for r, z in profile])
        k = len(profile)
        for i in range(seg):
            ra, rb = rings[i], rings[(i + 1) % n]
            for j in range(k):
                j2 = (j + 1) % k
                tmp.faces.new((ra[j], rb[j], rb[j2], ra[j2]))
        if not full:
            tmp.faces.new(rings[0])
            tmp.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        self._merge(tmp, mat, Matrix.Translation(V(c)), smooth=seg > 8 or not full, sharp=sharp)

    def ring(self, r_in, r_out, z0, z1, mat, **kw):
        self.lathe([(r_in, z0), (r_out, z0), (r_out, z1), (r_in, z1)], mat, **kw)

    def tube(self, pts, radii, mat, seg=12, flat=1.0):
        """Swept tube through points; flat squashes the cross-section."""
        pts = [V(p) for p in pts]
        if isinstance(radii, (int, float)):
            radii = [radii] * len(pts)
        tmp = bmesh.new()
        rings = []
        side = None
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if side is None:
                ref = V(0, 1, 0) if abs(t.y) < 0.9 else V(1, 0, 0)
                side = t.cross(ref).normalized()
            side = (side - t * side.dot(t)).normalized()
            up = t.cross(side)
            rings.append([
                tmp.verts.new(p + side * cos(2 * pi * j / seg) * radii[i]
                              + up * sin(2 * pi * j / seg) * radii[i] * flat)
                for j in range(seg)])
        for a, b in zip(rings, rings[1:]):
            for j in range(seg):
                tmp.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
        tmp.faces.new(rings[0])
        tmp.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        self._merge(tmp, mat, Matrix(), smooth=True, sharp=70)

    def shell(self, c, r, a0, a1, w0, w1, thick, mat, cup=0.5, n=10, m=12):
        """Curved armour plate in the XZ plane around centre c, cupped in Y."""
        tmp = bmesh.new()
        c = V(c)
        grid = []
        for i in range(n + 1):
            f = i / n
            a = radians(a0 + (a1 - a0) * f)
            w = w0 + (w1 - w0) * f
            radial = V(cos(a), 0, sin(a))
            outer, inner = [], []
            for j in range(m + 1):
                u = -1 + 2 * j / m
                base = c + radial * (r - cup * w * u * u) + V(0, w * u, 0)
                outer.append(tmp.verts.new(base))
                inner.append(tmp.verts.new(base - radial * thick))
            grid.append(outer + inner[::-1])
        k = len(grid[0])
        for g0, g1 in zip(grid, grid[1:]):
            for j in range(k):
                tmp.faces.new((g0[j], g0[(j + 1) % k], g1[(j + 1) % k], g1[j]))
        tmp.faces.new(grid[0])
        tmp.faces.new(grid[-1])
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        self._merge(tmp, mat, Matrix(), smooth=True, sharp=50)

    def build(self, loc=(0, 0, 0), yaw=0.0, scale=1.0):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for name in self.mats:
            mesh.materials.append(MATS[name])
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = loc
        obj.rotation_euler = (0, 0, radians(yaw))
        obj.scale = (scale,) * 3
        bpy.context.scene.collection.objects.link(obj)
        return obj


def bezier(p0, p1, p2, p3, n=16):
    p0, p1, p2, p3 = map(V, (p0, p1, p2, p3))
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        out.append(p0 * u ** 3 + p1 * 3 * u * u * t + p2 * 3 * u * t * t + p3 * t ** 3)
    return out


def polar(r, deg, z=0.0):
    a = radians(deg)
    return V(r * cos(a), r * sin(a), z)


# ---------------------------------------------------------------- platform


def build_platform():
    b = Builder("Platform")
    # Main hull: top at z=0, tapered underside.
    b.lathe([(0.001, -0.06), (4.0, -0.06), (4.12, -0.14), (4.12, -0.42), (3.95, -0.55),
             (3.6, -0.55), (3.5, -0.75), (2.2, -1.25), (1.2, -1.35), (1.0, -1.6),
             (0.001, -1.6)], "Hull", seg=128)
    b.ring(4.10, 4.15, -0.32, -0.25, "GlowCyan", seg=128)
    b.ring(3.52, 3.62, -0.62, -0.56, "GlowCyan", seg=128)
    b.ring(0.4, 0.95, -1.64, -1.58, "GlowAmber")

    # Deck tiles in concentric bands.
    b.cyl((0, 0, -0.06), (0, 0, 0.0), 0.9, "DeckLight", seg=64, bevel=0.015)
    b.ring(0.55, 0.62, -0.01, 0.006, "GlowCyan")
    b.ring(0.95, 1.05, -0.06, -0.01, "GlowCyan")
    bands = [(1.1, 2.3, 12), (2.36, 3.55, 18)]
    for bi, (r0, r1, n) in enumerate(bands):
        step = 360 / n
        for i in range(n):
            a = i * step + bi * 7
            mat = "DeckLight" if (i + bi) % 3 == 0 else "Deck"
            b.lathe([(r0, -0.06), (r1, -0.06), (r1, -0.012), (r1 - 0.012, 0.0),
                     (r0 + 0.012, 0.0), (r0, -0.012)], mat, seg=8,
                    a0=a + 0.6, a1=a + step - 0.6)
    b.ring(2.3, 2.36, -0.06, -0.02, "GlowAmber")
    # Inlaid deck markings and grates.
    for i in range(24):
        a = i * 15
        b.ring(1.25, 1.32, -0.01, 0.005, "Trim", seg=3, a0=a, a1=a + 9)
    for i in range(6):
        a = i * 60 + 20
        for k in range(4):
            b.ring(2.7 + k * 0.12, 2.76 + k * 0.12, -0.01, 0.006, "Hull", seg=4, a0=a, a1=a + 10)
    # Outer rim with hazard chevrons.
    b.lathe([(3.6, -0.06), (4.0, -0.06), (4.0, 0.02), (3.96, 0.05), (3.64, 0.05), (3.6, 0.02)],
            "Trim", seg=128)
    for i in range(36):
        a = i * 10
        b.ring(3.7, 3.9, 0.04, 0.058, "Hazard" if i % 2 else "Hull", seg=3, a0=a, a1=a + 6)
    # Side clamps and underside fins.
    for i in range(12):
        a = i * 30 + 15
        b.box(polar(4.12, a, -0.3), (0.22, 0.42, 0.5), "Deck", bevel=0.03, r=(0, 0, a))
        b.box(polar(4.235, a, -0.3), (0.02, 0.2, 0.06), "GlowAmber", bevel=0, r=(0, 0, a))
        b.beam(polar(3.45, a, -0.8), polar(2.1, a, -1.35), 0.18, 0.25, "Deck", bevel=0.02)
    for i in range(6):
        a = i * 60
        p = polar(2.6, a)
        b.cyl(p + V(0, 0, -1.0), p + V(0, 0, -1.4), 0.3, "Hull", r2=0.22, bevel=0.02)
        b.cyl(p + V(0, 0, -1.39), p + V(0, 0, -1.42), 0.16, "GlowCyan")
    return b.build()


# ---------------------------------------------------------------- pillars


def build_pillar(index, angle, height=3.8, radius=3.05):
    """Local +X faces the platform centre."""
    b = Builder(f"Pillar_{index}")
    h = height
    b.box((0, 0, 0.12), (0.95, 0.95, 0.24), "Hull", bevel=0.04)
    b.box((0, 0, 0.36), (0.8, 0.8, 0.26), "Deck", bevel=0.03, taper=(0.8, 0.8))
    b.box((0, 0, 0.5), (0.62, 0.62, 0.05), "GlowCyan", bevel=0)
    b.box((0, 0, 0.5 + (h - 1.0) / 2), (0.5, 0.5, h - 1.0), "Panel", bevel=0.03,
          taper=(0.85, 0.85))
    # Corner rails.
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.beam((sx * 0.26, sy * 0.26, 0.5), (sx * 0.225, sy * 0.225, h - 0.5),
                   0.1, 0.1, "Hull", bevel=0.015)
    # Inward-facing light channel.
    b.beam((0.255, 0, 0.75), (0.225, 0, h - 0.75), 0.06, 0.22, "Hull", bevel=0.01)
    b.beam((0.30, 0, 0.85), (0.27, 0, h - 0.85), 0.06, 0.1, "GlowCyan", bevel=0)
    # Collars.
    for z in (1.3, h - 1.2):
        b.box((0, 0, z), (0.66, 0.66, 0.14), "Trim", bevel=0.025)
        b.box((0, 0, z), (0.68, 0.3, 0.05), "Hazard", bevel=0.005)
        b.box((0, 0, z), (0.3, 0.68, 0.05), "Hazard", bevel=0.005)
    # Capital.
    b.box((0, 0, h - 0.42), (0.55, 0.55, 0.22), "Deck", bevel=0.03, taper=(1.45, 1.45))
    b.box((0, 0, h - 0.22), (0.88, 0.88, 0.2), "Hull", bevel=0.035)
    b.box((0, 0, h - 0.1), (0.7, 0.7, 0.05), "GlowAmber", bevel=0)
    b.box((0, 0, h + 0.02), (0.6, 0.6, 0.2), "Panel", bevel=0.03, taper=(0.6, 0.6))
    b.cyl((0, 0, h + 0.1), (0, 0, h + 0.4), 0.03, "Trim", r2=0.012, seg=10)
    b.ball((0, 0, h + 0.42), 0.05, "EyeRed", seg=12)
    # Side vents.
    for sy in (-1, 1):
        for k in range(5):
            b.box((0, sy * 0.235, 1.7 + k * 0.1), (0.26, 0.05, 0.05), "Hull", bevel=0.01)
    # Cantilever arm reaching inward.
    b.beam((0.3, 0, h - 0.25), (1.1, 0, h + 0.05), 0.22, 0.2, "Deck", bevel=0.03)
    b.beam((0.25, 0, h - 0.9), (0.85, 0, h - 0.08), 0.1, 0.1, "Hull")
    b.box((1.15, 0, h + 0.02), (0.3, 0.34, 0.22), "Hull", bevel=0.03)
    b.box((1.15, 0, h - 0.1), (0.2, 0.24, 0.04), "GlowAmber", bevel=0)
    # Buttress feet.
    for sy in (-1, 1):
        b.beam((0, sy * 0.55, 0.05), (0, sy * 0.25, 1.0), 0.16, 0.14, "Deck", bevel=0.02)
        b.box((0, sy * 0.55, 0.06), (0.3, 0.25, 0.12), "Hull", bevel=0.02)
    return b.build(loc=polar(radius, angle), yaw=angle + 180)


# ---------------------------------------------------------------- battle droid


def build_battle_droid(loc, yaw, scale=1.0):
    """B1-style droid. Local +X is forward, +Y is its left."""
    b = Builder("BattleDroid")
    tan, dark, joint = "DroidTan", "DroidTanDark", "Joint"

    # Legs in a firing stance.
    for s, fx in ((1, 0.28), (-1, -0.26)):
        hip = V(0, s * 0.13, 1.02)
        ankle = V(fx, s * 0.2, 0.1)
        knee = (hip + ankle) / 2 + V(0.14, 0, 0.03)
        b.ball(hip, 0.06, joint)
        b.ball(knee, 0.06, dark)
        b.cyl(knee + V(0, -0.06, 0), knee + V(0, 0.06, 0), 0.045, tan, seg=14)
        b.cyl(hip, knee, 0.035, tan, r2=0.03, seg=14)
        b.beam(hip.lerp(knee, 0.15) + V(0.02, 0, 0), hip.lerp(knee, 0.7) + V(0.02, 0, 0),
               0.09, 0.09, tan, bevel=0.02)
        b.cyl(knee, ankle, 0.035, tan, r2=0.025, seg=14)
        b.beam(knee.lerp(ankle, 0.1) + V(0.02, 0, 0), knee.lerp(ankle, 0.6) + V(0.02, 0, 0),
               0.08, 0.08, tan, bevel=0.02)
        b.cyl(knee + V(-0.05, 0, -0.05), ankle + V(-0.04, 0, 0.12), 0.012, joint, seg=8)
        b.ball(ankle, 0.045, joint)
        b.box((fx + 0.07, s * 0.2, 0.04), (0.3, 0.13, 0.08), tan, bevel=0.02, taper=(0.6, 0.8))
        b.box((fx - 0.1, s * 0.2, 0.03), (0.1, 0.08, 0.06), dark, bevel=0.015)

    # Pelvis and spine.
    b.box((0, 0, 1.03), (0.16, 0.26, 0.13), tan, bevel=0.03)
    b.box((0.07, 0, 0.98), (0.06, 0.1, 0.14), dark, bevel=0.015)
    b.cyl((0, 0, 1.08), (0.02, 0, 1.32), 0.035, joint, seg=12)
    for z in (1.14, 1.2, 1.26):
        b.cyl((0.01, 0, z), (0.01, 0, z + 0.03), 0.05, dark, seg=12)
    b.cyl((0.06, 0, 1.08), (0.08, 0, 1.3), 0.015, tan, seg=8)

    # Torso.
    b.box((0.02, 0, 1.45), (0.2, 0.26, 0.34), tan, bevel=0.03, taper=(1.25, 1.5))
    b.box((0.14, 0, 1.5), (0.05, 0.3, 0.18), tan, bevel=0.02, r=(0, 8, 0))
    b.box((0.165, 0, 1.52), (0.03, 0.16, 0.07), "DroidMark", bevel=0.008, r=(0, 8, 0))
    b.cyl((0.02, -0.24, 1.57), (0.02, 0.24, 1.57), 0.05, dark, seg=14)
    # Backpack and antenna.
    b.box((-0.19, 0, 1.47), (0.18, 0.32, 0.38), dark, bevel=0.04)
    b.box((-0.29, 0, 1.5), (0.05, 0.24, 0.24), tan, bevel=0.015)
    for s in (-1, 1):
        b.box((-0.19, s * 0.17, 1.45), (0.12, 0.04, 0.26), tan, bevel=0.015)
    b.cyl((-0.22, 0.12, 1.66), (-0.22, 0.12, 2.2), 0.012, joint, r2=0.006, seg=8)
    b.ball((-0.22, 0.12, 2.2), 0.018, "EyeRed", seg=10)

    # Long curved neck.
    neck = bezier((0.02, 0, 1.6), (0.0, 0, 1.8), (0.08, 0, 1.9), (0.16, 0, 1.93), 10)
    b.tube(neck, [0.04 - 0.012 * i / 10 for i in range(11)], tan)
    b.tube([p + V(-0.04, 0, 0) for p in neck], 0.012, joint, seg=8)

    # Head: elongated skull sloping into a snout.
    b.frame = Matrix.Translation((0.17, 0, 1.95)) @ rot(0, 24, 0) @ Matrix.Scale(1.15, 4)
    b.ball((0.0, 0, 0.04), (0.13, 0.075, 0.085), tan)
    b.tube([(-0.02, 0, 0.04), (0.12, 0, 0.03), (0.28, 0, 0.0), (0.38, 0, -0.02)],
           [0.075, 0.058, 0.04, 0.032], tan, seg=16, flat=0.85)
    b.ball((0.38, 0, -0.02), (0.03, 0.028, 0.032), dark, seg=12)
    b.box((0.0, 0, 0.12), (0.14, 0.05, 0.02), "DroidMark", bevel=0.008)
    for s in (-1, 1):
        b.ball((0.13, s * 0.045, 0.05), (0.035, 0.015, 0.018), joint, seg=12)
        b.ball((0.145, s * 0.055, 0.052), 0.009, "GlowAmber", seg=8)
    b.frame = Matrix()

    # Blaster held at chest height, on the right side.
    gy, gz = -0.12, 1.36
    b.box((0.45, gy, gz), (0.42, 0.07, 0.11), "Blaster", bevel=0.015)
    b.cyl((0.64, gy, gz + 0.01), (0.95, gy, gz + 0.01), 0.025, "Blaster", seg=12)
    b.cyl((0.9, gy, gz + 0.01), (0.98, gy, gz + 0.01), 0.035, "Trim", seg=12)
    b.box((0.45, gy, gz + 0.08), (0.18, 0.035, 0.04), "Blaster", bevel=0.008)
    b.box((0.36, gy, gz - 0.1), (0.06, 0.05, 0.13), "Blaster", r=(0, 15, 0))
    b.box((0.52, gy, gz - 0.1), (0.07, 0.05, 0.12), "Blaster", r=(0, -10, 0))
    b.box((0.18, gy, gz - 0.01), (0.16, 0.05, 0.08), "Blaster")
    b.box((0.45, gy - 0.037, gz + 0.01), (0.2, 0.01, 0.02), "GlowAmber", bevel=0)

    # Arms reaching the grips.
    arms = [(-1, V(0.36, gy, gz - 0.12), V(0.05, -0.36, 1.3)),
            (1, V(0.62, gy + 0.02, gz - 0.06), V(0.3, 0.22, 1.3))]
    for s, hand, elbow in arms:
        sh = V(0.02, s * 0.26, 1.57)
        b.ball(sh, 0.065, tan)
        b.box(sh + V(0, s * 0.03, 0.04), (0.16, 0.12, 0.07), "DroidMark", bevel=0.02,
              r=(-s * 20, 0, 0))
        b.cyl(sh, elbow, 0.03, tan, r2=0.025, seg=12)
        b.ball(elbow, 0.042, joint)
        b.cyl(elbow, hand, 0.028, tan, r2=0.022, seg=12)
        b.cyl(elbow.lerp(hand, 0.15), elbow.lerp(hand, 0.65), 0.042, tan, r2=0.035, seg=12)
        b.ball(hand, 0.045, dark)
    return b.build(loc=loc, yaw=yaw, scale=scale)


# ---------------------------------------------------------------- droideka


def build_droideka(loc, yaw, scale=1.0):
    """Destroyer droid. Local +X is forward, +Y is its left."""
    b = Builder("Droideka")
    br, dk, joint = "Bronze", "BronzeDark", "Joint"
    core = V(-0.05, 0, 0.78)

    # Three legs.
    for a in (55, 180, 305):
        d = polar(1, a)
        side = polar(1, a + 90)
        hip = core + d * 0.2 + V(0, 0, -0.05)
        knee = core + d * 0.6 + V(0, 0, 0.12)
        ankle = core + d * 0.8
        ankle.z = 0.12
        foot = core + d * 0.9
        foot.z = 0.02
        b.ball(hip, 0.09, joint)
        b.beam(hip, knee, 0.1, 0.1, dk, bevel=0.02)
        b.beam(hip.lerp(knee, 0.15) + V(0, 0, 0.07), hip.lerp(knee, 0.85) + V(0, 0, 0.07),
               0.16, 0.06, br, bevel=0.02)
        b.cyl(knee - side * 0.08, knee + side * 0.08, 0.09, br, seg=18, bevel=0.015)
        b.cyl(knee - side * 0.095, knee + side * 0.095, 0.045, joint, seg=12)
        b.cyl(knee, ankle, 0.045, joint, r2=0.03, seg=12)
        b.tube([knee + d * 0.08 + V(0, 0, 0.08), knee.lerp(ankle, 0.25) + d * 0.1,
                knee.lerp(ankle, 0.65) + d * 0.07, ankle + d * 0.04],
               [0.05, 0.075, 0.05, 0.02], br, flat=1.1)
        b.cyl(knee - d * 0.08, ankle - d * 0.06 + V(0, 0, 0.25), 0.018, "Trim", seg=8)
        b.ball(ankle, 0.05, joint)
        b.cyl(ankle, foot, 0.055, br, r2=0.02, seg=12)
        b.cyl(ankle, foot + d * 0.12 + V(0, 0, 0.01), 0.035, dk, r2=0.012, seg=10)

    # Core body.
    b.ball(core, (0.3, 0.28, 0.2), dk, seg=28)
    b.ball(core + V(0.08, 0, -0.06), (0.26, 0.24, 0.17), br)
    b.cyl(core + V(0.05, -0.34, 0.05), core + V(0.05, 0.34, 0.05), 0.12, dk, seg=20, bevel=0.02)

    # C-shaped carapace wrapping up the back and over the top, leaning forward.
    lean = Matrix.Translation(core) @ rot(0, 10, 0) @ Matrix.Translation(-core)
    b.frame = lean
    c = core + V(0.05, 0, 0.5)
    R = 0.6

    def arc(deg, r=R):
        t = radians(deg)
        return c + V(r * cos(t), 0, r * sin(t))

    b.shell(c, R - 0.04, 255, 60, 0.26, 0.14, 0.08, dk, n=24)
    widths = [0.28, 0.35, 0.38, 0.37, 0.33, 0.27, 0.21, 0.15]
    for i in range(7):
        a0 = 252 - i * 27
        a1 = a0 - 23
        b.shell(c, R + 0.04, a0, a1, widths[i], widths[i + 1], 0.09, br, cup=0.75, n=6)
        b.shell(c, R + 0.075, a0 - 3, a1 + 3, 0.05, 0.045, 0.05, dk, cup=0.3, n=5, m=4)
        b.shell(c, R + 0.055, a1 + 5, a1, widths[i + 1] * 0.98, widths[i + 1], 0.03, dk,
                cup=0.75, n=2)

    # Inner torso strut and sensor pod.
    b.cyl(core + V(0.0, 0, 0.1), c + V(-0.15, 0, 0.1), 0.07, joint, seg=14)
    b.cyl(c + V(-0.15, 0, 0.1), arc(120, R - 0.1), 0.06, joint, seg=12)
    b.ball(c + V(-0.15, 0, 0.1), (0.17, 0.16, 0.17), dk)
    b.ball(c + V(-0.04, 0, 0.1), (0.1, 0.12, 0.12), br)
    b.ball(c + V(0.05, 0, 0.1), 0.035, "EyeRed", seg=12)

    # Head hanging from the front of the carapace.
    b.frame = lean @ Matrix.Translation(arc(66, R - 0.1)) @ rot(0, 15, 0)
    b.ball((0.1, 0, 0), (0.24, 0.15, 0.1), br, seg=24)
    b.ball((0.08, 0, 0.07), (0.22, 0.07, 0.06), dk)
    b.box((0.2, 0, -0.07), (0.2, 0.14, 0.06), dk, bevel=0.02)
    b.ball((0.32, 0, -0.01), (0.035, 0.08, 0.025), "EyeRed")
    for s in (-1, 1):
        b.ball((0.24, s * 0.12, 0.0), (0.05, 0.025, 0.022), "EyeRed", seg=10)
        b.cyl((0.12, s * 0.08, 0.08), (0.08, s * 0.13, 0.32), 0.013, "Trim", r2=0.006, seg=8)
    b.frame = Matrix()

    # Twin blaster arms.
    for s in (-1, 1):
        sh = core + V(0.05, s * 0.36, 0.05)
        elbow = core + V(0.1, s * 0.58, 0.12)
        wrist = core + V(0.45, s * 0.56, 0.45)
        b.ball(sh, 0.11, br)
        b.cyl(sh, elbow, 0.06, dk, seg=14)
        b.ball(elbow, 0.09, joint)
        b.cyl(elbow, wrist, 0.06, dk, r2=0.05, seg=14)
        b.cyl(elbow.lerp(wrist, 0.2), elbow.lerp(wrist, 0.8), 0.085, br, r2=0.07, seg=14)
        b.ball(wrist, (0.28, 0.13, 0.16), br, seg=24)
        b.box(wrist + V(0.05, 0, 0.14), (0.32, 0.07, 0.05), dk, bevel=0.015)
        b.cyl(wrist + V(0.17, 0, 0), wrist + V(0.32, 0, 0), 0.11, dk, seg=16, bevel=0.01)
        for dz in (-0.055, 0.055):
            o = wrist + V(0, 0, dz)
            b.cyl(o + V(0.25, 0, 0), o + V(0.7, 0, 0), 0.032, "Blaster", seg=12)
            b.cyl(o + V(0.42, 0, 0), o + V(0.48, 0, 0), 0.045, "Trim", seg=12)
            b.cyl(o + V(0.68, 0, 0), o + V(0.74, 0, 0), 0.042, "Blaster", seg=12)
            b.cyl(o + V(0.74, 0, 0), o + V(0.746, 0, 0), 0.026, "BoltRed", seg=10)
    return b.build(loc=loc, yaw=yaw, scale=scale)


def build_bolts(droid, deka):
    """Blaster bolts exchanged between the two droids."""
    bpy.context.view_layer.update()
    b = Builder("BlasterBolts")
    dm, km = droid.matrix_world, deka.matrix_world
    shots = [(dm @ V(1.0, -0.12, 1.37), km @ V(0.3, 0.1, 1.5), 0.3),
             (km @ V(1.16, 0.56, 1.28), dm @ V(0, -0.5, 1.75), 0.5),
             (km @ V(1.16, -0.56, 1.18), dm @ V(0, 0.5, 1.0), 0.15)]
    for src, dst, t in shots:
        d = (dst - src).normalized()
        b.cyl(src + d * t, src + d * (t + 0.4), 0.02, "BoltRed", seg=10)
    return b.build()


# ---------------------------------------------------------------- lighting & camera


def add_light(name, kind, loc, target, energy, color, **kw):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    data.color = color
    for k, v in kw.items():
        setattr(data, k, v)
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    obj.rotation_euler = (V(target) - V(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def setup_world(scene):
    world = bpy.data.worlds.new("SpaceWorld")
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mapr = nt.nodes.new("ShaderNodeMapRange")
    mapr.inputs["From Min"].default_value = -0.6
    mapr.inputs["From Max"].default_value = 0.6
    cr = ramp.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.004, 0.005, 0.012, 1)
    cr.elements[1].position = 1.0
    cr.elements[1].color = (0.01, 0.015, 0.04, 1)
    mid = cr.elements.new(0.35)
    mid.color = (0.035, 0.045, 0.10, 1)
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], mapr.inputs["Value"])
    nt.links.new(mapr.outputs[0], ramp.inputs[0])

    # Sparse stars from a thresholded voronoi pattern.
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 60
    stars = nt.nodes.new("ShaderNodeValToRGB")
    stars.color_ramp.elements[0].position = 0.03
    stars.color_ramp.elements[0].color = (1, 1, 1, 1)
    stars.color_ramp.elements[1].position = 0.07
    stars.color_ramp.elements[1].color = (0, 0, 0, 1)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.2
    noise.inputs["Detail"].default_value = 6
    neb = nt.nodes.new("ShaderNodeValToRGB")
    neb.color_ramp.elements[0].position = 0.45
    neb.color_ramp.elements[0].color = (0, 0, 0, 1)
    neb.color_ramp.elements[1].position = 0.75
    neb.color_ramp.elements[1].color = (0.10, 0.03, 0.12, 1)
    nt.links.new(coord.outputs["Generated"], noise.inputs["Vector"])
    nt.links.new(noise.outputs[0], neb.inputs[0])
    sky = nt.nodes.new("ShaderNodeMix")
    sky.data_type = "RGBA"
    sky.blend_type = "ADD"
    sky.inputs[0].default_value = 1.0
    nt.links.new(ramp.outputs[0], sky.inputs[6])
    nt.links.new(neb.outputs[0], sky.inputs[7])
    nt.links.new(coord.outputs["Generated"], vor.inputs["Vector"])
    nt.links.new(vor.outputs["Distance"], stars.inputs[0])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "ADD"
    mix.inputs[0].default_value = 0.35
    nt.links.new(sky.outputs[2], mix.inputs[6])
    nt.links.new(stars.outputs[0], mix.inputs[7])
    nt.links.new(mix.outputs[2], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world


def setup_scene(scene):
    add_light("KeyArea", "AREA", (-5, -6, 6), (0, 0, 1), 1400, (1.0, 0.88, 0.75), size=4)
    add_light("RimArea", "AREA", (4, 6, 5), (0, 0, 1.2), 2500, (0.35, 0.6, 1.0), size=4)
    add_light("Sun", "SUN", (6, -5, 8), (0, 0, 0), 1.8, (1.0, 0.85, 0.7), angle=radians(3))
    setup_world(scene)

    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 45
    cam = bpy.data.objects.new("Camera", cam_data)
    cam.location = (1.5, -16.2, 5.6)
    cam.rotation_euler = (V(0, 0, 1.1) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.filepath = PNG_PATH
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass


def setup_bloom(scene):
    """Add a soft glow in the compositor (Blender 4.x API); skipped elsewhere."""
    if not hasattr(scene, "node_tree"):
        return
    scene.use_nodes = True
    nt = scene.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new("CompositorNodeRLayers")
    glare = nt.nodes.new("CompositorNodeGlare")
    out = nt.nodes.new("CompositorNodeComposite")
    try:
        glare.glare_type = "BLOOM"
    except TypeError:
        glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    if "Threshold" in glare.inputs:
        glare.inputs["Threshold"].default_value = 1.5
        glare.inputs["Strength"].default_value = 0.5
    else:
        glare.threshold = 1.5
        glare.mix = -0.5
    nt.links.new(rl.outputs["Image"], glare.inputs["Image"])
    nt.links.new(glare.outputs["Image"], out.inputs["Image"])


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    os.makedirs(EXPORT_DIR, exist_ok=True)

    make_materials()
    build_platform()
    for i, (angle, h) in enumerate(((172, 3.4), (95, 3.9), (18, 3.4)), start=1):
        build_pillar(i, angle, h)
    droid = build_battle_droid((-1.95, -1.6, 0), yaw=10, scale=1.35)
    deka = build_droideka((1.95, -1.25, 0), yaw=204, scale=1.3)
    build_bolts(droid, deka)
    setup_scene(scene)
    setup_bloom(scene)

    bpy.ops.export_scene.gltf(filepath=GLB_PATH, export_format="GLB", export_apply=True)
    bpy.ops.render.render(write_still=True)
    print(f"Wrote {GLB_PATH} and {PNG_PATH}")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Blender exits 0 on script errors unless --python-exit-code is given.
        traceback.print_exc()
        sys.exit(1)
