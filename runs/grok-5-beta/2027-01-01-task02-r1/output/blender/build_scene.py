"""
Ghostbench task 02 - procedural sci-fi diorama.

Run headless from the starter/ root:
    blender --background --factory-startup --python-exit-code 1 --python blender/build_scene.py

Writes export/scene.glb and export/preview.png (1280x720) under starter/.
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
EXPORT_DIR = ROOT / "export"
GLB_PATH = EXPORT_DIR / "scene.glb"
PNG_PATH = EXPORT_DIR / "preview.png"

TAU = math.tau
V = Vector


# --------------------------------------------------------------------------
# Materials
# --------------------------------------------------------------------------

def material(name, color, metallic=0.0, roughness=0.5, emission=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    mat.diffuse_color = (*(emission or color), 1.0)
    mat.metallic = metallic
    mat.roughness = roughness
    return mat


def make_materials():
    return {
        "deck": material("Deck_Gunmetal", (0.06, 0.065, 0.08), 0.6, 0.4),
        "panel": material("Deck_Panel", (0.13, 0.14, 0.16), 0.5, 0.45),
        "dark": material("Dark_Steel", (0.035, 0.038, 0.045), 0.6, 0.5),
        "hull": material("Hull_Ceramic", (0.3, 0.32, 0.36), 0.3, 0.42),
        "hazard": material("Hazard_Orange", (0.85, 0.32, 0.03), 0.1, 0.45),
        "cyan": material("Glow_Cyan", (0.05, 0.6, 1.0), emission=(0.02, 0.55, 1.0), strength=4.0),
        "red": material("Glow_Red", (1.0, 0.05, 0.03), emission=(1.0, 0.03, 0.01), strength=5.0),
        "amber": material("Glow_Amber", (1.0, 0.5, 0.1), emission=(1.0, 0.5, 0.1), strength=6.0),
        "bone": material("Droid_Bone", (0.6, 0.42, 0.22), 0.1, 0.45),
        "tan": material("Droid_Tan", (0.36, 0.26, 0.15), 0.3, 0.5),
        "bronze": material("Droideka_Bronze", (0.6, 0.32, 0.14), 0.75, 0.35),
        "copper": material("Droideka_Copper", (0.32, 0.16, 0.09), 0.85, 0.4),
        "joint": material("Joint_Metal", (0.08, 0.08, 0.09), 0.8, 0.4),
        "blaster": material("Blaster_Black", (0.03, 0.03, 0.035), 0.7, 0.35),
        "crate": material("Crate_Olive", (0.16, 0.2, 0.17), 0.3, 0.55),
    }


# --------------------------------------------------------------------------
# Mesh builder: accumulates primitives into one multi-material mesh
# --------------------------------------------------------------------------

def frame(a, b):
    """Matrix placing local +Z from point a toward point b, centered midway."""
    a, b = V(a), V(b)
    d = b - a
    rot = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return Matrix.Translation((a + b) / 2) @ rot, d.length


def xform(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return (Matrix.Translation(loc) @ Euler([math.radians(r) for r in rot]).to_matrix().to_4x4()
            @ Matrix.Diagonal((*scale, 1.0)))


class Builder:
    def __init__(self, mats):
        self.mats = mats
        self.bm = bmesh.new()
        self.slots = []

    def _add(self, tmp, mat, matrix=Matrix(), smooth=False):
        if mat not in self.slots:
            self.slots.append(mat)
        idx = self.slots.index(mat)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        vmap = {v: self.bm.verts.new(matrix @ v.co) for v in tmp.verts}
        for f in tmp.faces:
            nf = self.bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = idx
            nf.smooth = smooth
        tmp.free()

    def box(self, mat, loc, size, rot=(0, 0, 0), bevel=0.02, taper=(1.0, 1.0), matrix=None):
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        for v in tmp.verts:
            if v.co.z > 0:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
            v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if bevel:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=min(bevel, min(size) * 0.3),
                            segments=2, profile=0.5, affect="EDGES")
        self._add(tmp, mat, matrix if matrix is not None else xform(loc, rot))

    def cyl(self, mat, a, b, r1, r2=None, seg=16, smooth=True):
        m, length = frame(a, b)
        tmp = bmesh.new()
        bmesh.ops.create_cone(tmp, cap_ends=True, segments=seg, radius1=r1,
                              radius2=r1 if r2 is None else r2, depth=length)
        self._add(tmp, mat, m, smooth)

    def beam(self, mat, a, b, w, h, bevel=0.01, taper=(1.0, 1.0)):
        m, length = frame(a, b)
        self.box(mat, None, (w, h, length), bevel=bevel, taper=taper, matrix=m)

    def ball(self, mat, loc, r, scale=(1, 1, 1), rot=(0, 0, 0), seg=16):
        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(tmp, u_segments=seg, v_segments=max(6, seg // 2), radius=r)
        self._add(tmp, mat, xform(loc, rot, scale), True)

    def lathe(self, mat, profile, seg=64, start=0.0, sweep=TAU, matrix=Matrix(), smooth=True):
        """Revolve a closed (r, z) profile around Z."""
        tmp = bmesh.new()
        full = abs(sweep - TAU) < 1e-6
        n = seg if full else seg + 1
        rings = []
        for i in range(n):
            t = start + sweep * i / seg
            c, s = math.cos(t), math.sin(t)
            rings.append([tmp.verts.new((r * c, r * s, z)) for r, z in profile])
        k = len(profile)
        for i in range(seg):
            r0, r1 = rings[i], rings[(i + 1) % n]
            for j in range(k):
                tmp.faces.new((r0[j], r1[j], r1[(j + 1) % k], r0[(j + 1) % k]))
        if not full:
            tmp.faces.new(rings[0])
            tmp.faces.new(rings[-1][::-1])
        self._add(tmp, mat, matrix, smooth)

    def ring(self, mat, r_in, r_out, z0, z1, **kw):
        self.lathe(mat, [(r_in, z0), (r_out, z0), (r_out, z1), (r_in, z1)], **kw)

    def tube(self, mat, pts, radii, seg=12, squash=1.0):
        """Sweep an elliptical cross-section along a polyline."""
        pts = [V(p) for p in pts]
        if not isinstance(radii, (list, tuple)):
            radii = [radii] * len(pts)
        tmp = bmesh.new()
        rings = []
        side = None
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if side is None:
                ref = V((0, 1, 0)) if abs(t.y) < 0.9 else V((1, 0, 0))
                side = t.cross(ref).cross(t).normalized()
            else:
                side = (side - t * side.dot(t)).normalized()
            up = t.cross(side)
            rings.append([
                tmp.verts.new(p + side * math.cos(TAU * j / seg) * radii[i]
                              + up * math.sin(TAU * j / seg) * radii[i] * squash)
                for j in range(seg)])
        for r0, r1 in zip(rings, rings[1:]):
            for j in range(seg):
                tmp.faces.new((r0[j], r0[(j + 1) % seg], r1[(j + 1) % seg], r1[j]))
        tmp.faces.new(rings[0][::-1])
        tmp.faces.new(rings[-1])
        self._add(tmp, mat, smooth=True)

    def build(self, name, loc=(0, 0, 0), rot_z=0.0, scale=1.0):
        # Keep hard creases sharp on smooth-shaded parts.
        for e in self.bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(40):
                e.smooth = False
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for key in self.slots:
            mesh.materials.append(self.mats[key])
        obj = bpy.data.objects.new(name, mesh)
        obj.location = loc
        obj.rotation_euler.z = math.radians(rot_z)
        obj.scale = (scale,) * 3
        bpy.context.scene.collection.objects.link(obj)
        return obj


def bezier(p0, p1, p2, p3, n=12):
    p0, p1, p2, p3 = map(V, (p0, p1, p2, p3))
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        out.append(p0 * u ** 3 + p1 * 3 * u * u * t + p2 * 3 * u * t * t + p3 * t ** 3)
    return out


def polar(r, deg, z=0.0):
    a = math.radians(deg)
    return V((r * math.cos(a), r * math.sin(a), z))


# --------------------------------------------------------------------------
# Environment
# --------------------------------------------------------------------------

R = 5.0


def build_platform(m):
    b = Builder(m)
    # Main hull with chamfered rim and tapered underside.
    b.lathe("deck", [(0.001, -0.7), (R - 0.4, -0.7), (R, -0.4), (R, -0.12),
                     (R - 0.12, 0.0), (0.001, 0.0)], seg=96)
    b.lathe("dark", [(0.001, -1.7), (1.6, -1.7), (2.4, -1.25), (R - 0.6, -0.95),
                     (R - 0.5, -0.69), (0.001, -0.69)], seg=64)
    b.ring("cyan", R - 0.02, R + 0.03, -0.32, -0.22, seg=96)
    b.ring("cyan", 2.3, 2.5, -1.3, -1.2, seg=64)
    b.cyl("cyan", (0, 0, -1.75), (0, 0, -1.69), 1.2, seg=48)

    # Rim armor blocks.
    for i in range(24):
        a = i * 15
        b.lathe("hull" if i % 2 else "panel",
                [(R - 0.05, -0.5), (R + 0.1, -0.42), (R + 0.1, -0.36), (R - 0.05, -0.34)],
                seg=4, start=math.radians(a + 1), sweep=math.radians(13))
        b.lathe("hull" if i % 2 else "panel", [(R - 0.55, 0.0), (R - 0.14, 0.0), (R - 0.2, 0.06), (R - 0.5, 0.06)],
                seg=4, start=math.radians(a + 0.8), sweep=math.radians(13.4), smooth=False)
        if i % 3 == 0:
            b.box("amber", polar(R - 0.35, a + 7.5, 0.065), (0.12, 0.4, 0.02), (0, 0, a + 7.5), bevel=0)

    # Floor plating in concentric bands.
    for r0, r1, n in ((1.5, 2.6, 12), (2.75, 4.2, 18)):
        step = 360 / n
        for i in range(n):
            b.ring("panel" if (i + n) % 3 else "deck", r0, r1, 0.0, 0.025, seg=6,
                   start=math.radians(i * step + 0.6), sweep=math.radians(step - 1.2), smooth=False)
    b.ring("cyan", 2.64, 2.71, 0.0, 0.02, seg=96)
    b.ring("cyan", 4.28, 4.36, 0.0, 0.02, seg=96)
    b.cyl("dark", (0, 0, 0), (0, 0, 0.03), 1.4, seg=64)
    b.ring("cyan", 1.0, 1.08, 0.03, 0.04, seg=64)
    b.ring("hazard", 0.55, 0.7, 0.03, 0.04, seg=48)
    b.cyl("panel", (0, 0, 0.03), (0, 0, 0.045), 0.35, seg=6, smooth=False)
    # Hazard chevrons around the hub.
    for i in range(16):
        b.ring("hazard", 1.15, 1.35, 0.03, 0.04, seg=2, start=math.radians(i * 22.5),
               sweep=math.radians(10), smooth=False)
    return b.build("Platform")


def build_pillar(m, i, angle):
    b = Builder(m)
    h = 3.5
    # Stepped plinth.
    b.cyl("dark", (0, 0, 0), (0, 0, 0.25), 0.75, 0.7, seg=8, smooth=False)
    b.cyl("hull", (0, 0, 0.25), (0, 0, 0.55), 0.62, 0.48, seg=8, smooth=False)
    b.cyl("hazard", (0, 0, 0.55), (0, 0, 0.65), 0.47, seg=8, smooth=False)
    # Core shaft.
    b.cyl("deck", (0, 0, 0.6), (0, 0, h), 0.36, seg=8, smooth=False)
    # Four armored ribs with glowing channels between them.
    for k in range(4):
        a = k * 90 + 45
        b.box("hull", polar(0.36, a, 2.0), (0.16, 0.34, 2.5), (0, 0, a), bevel=0.03)
        b.box("cyan", polar(0.345, a + 45, 2.0), (0.05, 0.1, 2.3), (0, 0, a + 45), bevel=0)
        b.beam("dark", polar(0.62, a, 0.25), polar(0.4, a, 1.1), 0.14, 0.14)
    for z in (1.3, 2.7):
        b.cyl("dark", (0, 0, z), (0, 0, z + 0.16), 0.5, seg=8, smooth=False)
    # Capital and beacon.
    b.cyl("hull", (0, 0, h - 0.25), (0, 0, h + 0.1), 0.48, 0.68, seg=8, smooth=False)
    b.cyl("dark", (0, 0, h + 0.1), (0, 0, h + 0.35), 0.7, seg=8, smooth=False)
    b.cyl("cyan", (0, 0, h + 0.18), (0, 0, h + 0.26), 0.715, seg=8, smooth=False)
    b.cyl("deck", (0, 0, h + 0.35), (0, 0, h + 0.6), 0.5, 0.3, seg=8, smooth=False)
    b.cyl("joint", (0, 0, h + 0.6), (0, 0, h + 0.85), 0.03, 0.015, seg=8)
    b.ball("red", (0, 0, h + 0.87), 0.06)
    return b.build(f"Pillar_{i}", polar(3.95, angle, 0.02), rot_z=angle + 180)


def build_props(m):
    b = Builder(m)

    def crate(loc, s, rot):
        x, y, z = loc
        b.box("crate", (x, y, z + s / 2), (s, s, s), (0, 0, rot), bevel=0.04)
        for dz in (0.12, 0.88):
            b.box("dark", (x, y, z + s * dz), (s * 1.04, s * 1.04, s * 0.1), (0, 0, rot), bevel=0.01)
        b.box("amber", (x, y, z + s * 0.5), (s * 1.02, s * 0.4, s * 0.06), (0, 0, rot), bevel=0)

    crate((-1.5, 3.2, 0.02), 0.8, 20)
    crate((-2.3, 2.7, 0.02), 0.6, -10)
    crate((-1.5, 3.2, 0.82), 0.5, 45)
    # Power canisters.
    for dx, dy in ((0, 0), (0.55, -0.2), (0.2, -0.6)):
        x, y = 0.75 + dx, 2.75 + dy
        b.cyl("dark", (x, y, 0.02), (x, y, 0.2), 0.24)
        b.cyl("cyan", (x, y, 0.2), (x, y, 0.75), 0.17)
        b.cyl("dark", (x, y, 0.75), (x, y, 0.92), 0.24, 0.18)
        for k in range(4):
            o = polar(0.2, k * 90 + 45)
            b.cyl("hull", (x + o.x, y + o.y, 0.2), (x + o.x, y + o.y, 0.75), 0.025, seg=6)
    # Low guard wall arcing behind the deck.
    arc = dict(seg=48, start=math.radians(20), sweep=math.radians(140))
    b.lathe("deck", [(4.5, 0.0), (4.8, 0.0), (4.8, 0.5), (4.7, 0.6), (4.55, 0.6)], **arc)
    b.ring("cyan", 4.58, 4.66, 0.6, 0.63, **arc)
    return b.build("Props")


# --------------------------------------------------------------------------
# Characters (built facing +X, feet at z=0)
# --------------------------------------------------------------------------

def build_battle_droid(m, loc, rot_z, scale):
    b = Builder(m)
    # Legs in a firing stance.
    for s, fx in ((1, 0.2), (-1, -0.18)):
        hip = V((0, s * 0.16, 1.05))
        ankle = V((fx, s * 0.22, 0.1))
        knee = V((fx / 2 + 0.14, s * 0.2, 0.6))
        b.ball("joint", hip, 0.07)
        b.cyl("bone", hip, knee, 0.06, 0.045)
        b.beam("tan", hip.lerp(knee, 0.12), hip.lerp(knee, 0.7), 0.13, 0.12, taper=(0.75, 0.75))
        b.cyl("joint", knee - V((0, 0.065, 0)), knee + V((0, 0.065, 0)), 0.065)
        b.cyl("bone", knee, ankle, 0.05, 0.038)
        b.beam("bone", knee.lerp(ankle, 0.08), knee.lerp(ankle, 0.65), 0.12, 0.11, taper=(0.6, 0.6))
        b.ball("joint", ankle, 0.05)
        b.box("bone", (fx + 0.07, s * 0.22, 0.045), (0.34, 0.16, 0.09), taper=(0.55, 0.75))
    # Pelvis, waist, chest.
    b.cyl("joint", (0, -0.16, 1.05), (0, 0.16, 1.05), 0.045)
    b.box("tan", (0, 0, 1.08), (0.18, 0.22, 0.16), taper=(1.2, 1.3))
    b.cyl("joint", (0, 0, 1.14), (0, 0, 1.3), 0.045)
    b.box("bone", (0.01, 0, 1.44), (0.18, 0.26, 0.34), taper=(1.6, 1.65), bevel=0.03)
    b.box("tan", (0.135, 0, 1.5), (0.05, 0.28, 0.15), (0, 9, 0))
    b.box("amber", (0.165, 0.06, 1.52), (0.01, 0.06, 0.035), bevel=0)
    b.box("red", (0.165, -0.04, 1.52), (0.01, 0.04, 0.035), bevel=0)
    # Backpack and antenna.
    b.box("tan", (-0.22, 0, 1.52), (0.2, 0.36, 0.52), bevel=0.04)
    b.box("bone", (-0.33, 0, 1.54), (0.05, 0.26, 0.34))
    b.box("bone", (-0.22, 0, 1.8), (0.14, 0.28, 0.06))
    b.cyl("joint", (-0.24, 0.12, 1.78), (-0.28, 0.12, 2.3), 0.014, 0.007, seg=6)
    b.ball("red", (-0.28, 0.12, 2.31), 0.022, seg=8)
    # Curved neck.
    b.tube("tan", bezier((0.02, 0, 1.58), (0.02, 0, 1.8), (0.1, 0, 1.9), (0.22, 0, 1.92), 10), 0.045)
    # Long, narrow B1-style head: cranium plus a drooping snout.
    b.tube("bone", [(0.1, 0, 2.06), (0.14, 0, 2.04), (0.24, 0, 1.99), (0.36, 0, 1.92),
                    (0.5, 0, 1.83), (0.6, 0, 1.765), (0.62, 0, 1.75)],
           [0.04, 0.075, 0.095, 0.09, 0.07, 0.055, 0.04], seg=8, squash=1.05)
    b.beam("tan", (0.26, 0, 1.91), (0.52, 0, 1.765), 0.09, 0.06, taper=(0.7, 0.7))
    b.cyl("joint", (0.615, 0, 1.755), (0.64, 0, 1.74), 0.035, seg=10)
    for s in (1, -1):
        b.ball("joint", (0.32, s * 0.08, 1.96), 0.035, (1.5, 0.5, 0.8), (0, 32, 0))
        b.ball("amber", (0.33, s * 0.095, 1.96), 0.016, (1.6, 0.6, 0.7), (0, 32, 0), seg=10)

    # Blaster rifle held at the right side.
    gy, gz = -0.22, 1.32
    b.box("blaster", (0.44, gy, gz), (0.46, 0.08, 0.13), bevel=0.015)
    b.cyl("blaster", (0.64, gy, gz + 0.02), (1.05, gy, gz + 0.02), 0.03, 0.024)
    b.cyl("joint", (0.7, gy, gz + 0.02), (0.86, gy, gz + 0.02), 0.042)
    b.cyl("joint", (0.96, gy, gz + 0.02), (1.08, gy, gz + 0.02), 0.04)
    b.cyl("red", (1.08, gy, gz + 0.02), (1.09, gy, gz + 0.02), 0.026)
    b.box("blaster", (0.13, gy, gz - 0.02), (0.22, 0.06, 0.09), (0, -10, 0))
    b.box("blaster", (0.32, gy, gz - 0.11), (0.06, 0.06, 0.15), (0, 15, 0))
    b.box("joint", (0.5, gy, gz - 0.11), (0.07, 0.06, 0.13), (0, -10, 0))
    b.cyl("joint", (0.34, gy, gz + 0.1), (0.56, gy, gz + 0.1), 0.03)

    # Arms: right on the grip, left reaching across to the foregrip.
    for s, elbow, hand in ((-1, V((0.02, -0.36, 1.24)), V((0.32, gy, gz - 0.11))),
                           (1, V((0.28, 0.2, 1.27)), V((0.56, gy + 0.05, gz - 0.06)))):
        sh = V((0, s * 0.26, 1.55))
        b.ball("joint", sh, 0.065)
        b.cyl("bone", sh, elbow, 0.045, 0.038)
        b.ball("joint", elbow, 0.05)
        b.cyl("bone", elbow, hand, 0.042, 0.034)
        b.box("tan", hand, (0.1, 0.09, 0.1), bevel=0.015)
    return b.build("BattleDroid", loc, rot_z, scale)


def build_droideka(m, loc, rot_z, scale):
    b = Builder(m)
    hub = V((0, 0, 0.7))
    b.ball("copper", hub, 0.22, (1.15, 1.1, 0.75), seg=20)
    b.cyl("joint", hub - V((0, 0, 0.22)), hub - V((0, 0, 0.1)), 0.08, 0.16)

    # Three insect-like legs.
    for a in (60, 180, 300):
        root = hub + polar(0.16, a)
        knee = polar(0.6, a, 0.98)
        ankle = polar(0.82, a, 0.4)
        foot = polar(0.92, a, 0.0)
        b.ball("joint", root, 0.08)
        b.cyl("joint", root, knee, 0.045)
        b.tube("bronze", [root.lerp(knee, t) + V((0, 0, 0.04)) for t in (0.1, 0.4, 0.8, 0.95)],
               [0.06, 0.09, 0.08, 0.05])
        b.ball("copper", knee, 0.1)
        b.tube("bronze", [knee, knee.lerp(ankle, 0.3), ankle, foot], [0.08, 0.085, 0.05, 0.015])
        b.ball("joint", ankle, 0.06)
        b.cyl("joint", root - V((0, 0, 0.08)), knee.lerp(ankle, 0.4), 0.02, seg=8)

    # Arched, segmented carapace curling up and over.
    spine = bezier((-0.05, 0, 0.75), (-0.95, 0, 0.95), (-0.7, 0, 2.15), (0.12, 0, 1.78), 24)
    b.tube("joint", spine, 0.07)
    for i in range(1, 23, 2):
        p, q = spine[i - 1], spine[i + 2]
        t = (q - p).normalized()
        out = V((-t.z, 0, t.x))  # outward normal of the arc
        w = 0.16 + 0.16 * math.sin(math.pi * min(1, i / 22)) ** 0.8
        pts = [p + out * 0.03, p.lerp(q, 0.55) + out * 0.06, q + out * 0.05]
        b.tube("bronze", pts, [w * 0.85, w, w * 1.02], seg=20, squash=0.4)
        b.tube("copper", [q - t * 0.03 + out * 0.05, q + t * 0.01 + out * 0.05],
               [w * 1.03, w * 0.95], seg=20, squash=0.41)
        b.tube("copper", [v + out * w * 0.38 for v in pts], [0.03, 0.05, 0.04], seg=8)

    # Head hanging forward from the carapace tip.
    b.tube("copper", [(0.05, 0, 1.82), (0.18, 0, 1.8), (0.32, 0, 1.72), (0.44, 0, 1.62), (0.5, 0, 1.56)],
           [0.12, 0.17, 0.16, 0.1, 0.05], seg=20, squash=0.65)
    b.tube("bronze", [(0.06, 0, 1.88), (0.2, 0, 1.87), (0.34, 0, 1.79), (0.45, 0, 1.69)],
           [0.1, 0.15, 0.13, 0.06], seg=16, squash=0.45)
    for s in (1, -1):
        b.ball("red", (0.43, s * 0.075, 1.63), 0.035)
        b.tube("joint", [(0.16, s * 0.1, 1.88), (0.12, s * 0.15, 2.0), (0.2, s * 0.18, 2.08)],
               [0.022, 0.016, 0.006], seg=6)
    b.ball("red", (0.5, 0, 1.58), 0.03)

    # Twin blaster arms.
    mount = spine[13] + V((0.12, 0, 0))
    b.ball("copper", mount, 0.16)
    b.cyl("joint", mount - V((0, 0.36, 0)), mount + V((0, 0.36, 0)), 0.07)
    for s in (1, -1):
        sh = mount + V((0, s * 0.36, 0))
        elbow = V((-0.2, s * 0.66, 1.0))
        wrist = V((0.2, s * 0.64, 1.12))
        b.ball("bronze", sh, 0.12)
        b.cyl("joint", sh, elbow, 0.05)
        b.tube("bronze", [sh.lerp(elbow, t) for t in (0.15, 0.5, 0.85)], [0.08, 0.1, 0.07])
        b.ball("copper", elbow, 0.1)
        b.cyl("joint", elbow, wrist, 0.055)
        y, z = wrist.y, wrist.z
        b.ball("bronze", (0.2, y, z), 0.16, (1.9, 0.95, 1.0), seg=20)
        b.cyl("copper", (0.12, y, z), (0.17, y, z), 0.165, seg=20)
        b.tube("copper", [(-0.05, y, z + 0.1), (0.2, y, z + 0.16), (0.45, y, z + 0.1)],
               [0.03, 0.06, 0.03], seg=10)
        b.cyl("joint", (0.46, y, z), (0.52, y, z), 0.12)
        for dz in (0.06, -0.06):
            b.cyl("blaster", (0.45, y, z + dz), (1.0, y, z + dz), 0.038, 0.03)
            b.cyl("copper", (0.88, y, z + dz), (1.02, y, z + dz), 0.048)
            b.cyl("red", (1.02, y, z + dz), (1.035, y, z + dz), 0.032)
    return b.build("Droideka", loc, rot_z, scale)


# --------------------------------------------------------------------------
# Lighting, camera, output
# --------------------------------------------------------------------------

def look_at(obj, target):
    obj.rotation_euler = (V(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def add_light(name, kind, loc, target, energy, color, size=None):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    data.color = color
    if size:
        data.shape = "DISK"
        data.size = size
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    look_at(obj, target)
    # glTF has no area lights, so record the source light in node extras.
    obj["light_type"] = kind
    obj["light_energy"] = energy
    obj["light_color"] = list(color)
    if size:
        obj["light_size"] = size
    bpy.context.scene.collection.objects.link(obj)
    return obj


def setup_world(scene):
    """Soft ambient fill for lighting; a nebula and starfield for the camera."""
    world = bpy.data.worlds.new("Space")
    world.use_nodes = True
    nt = world.node_tree
    nodes, link = nt.nodes, nt.links.new
    fill = nodes["Background"]
    fill.inputs["Color"].default_value = (0.16, 0.2, 0.3, 1)
    fill.inputs["Strength"].default_value = 0.8

    coord = nodes.new("ShaderNodeTexCoord")
    nebula = nodes.new("ShaderNodeTexNoise")
    nebula.inputs["Scale"].default_value = 2.2
    nebula.inputs["Detail"].default_value = 8
    nebula.inputs["Distortion"].default_value = 1.5
    ramp = nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.4, (0.003, 0.004, 0.01, 1)
    els[1].position, els[1].color = 0.72, (0.06, 0.03, 0.12, 1)
    els.new(0.56).color = (0.01, 0.025, 0.06, 1)
    link(coord.outputs["Generated"], nebula.inputs["Vector"])
    link(nebula.outputs["Fac"], ramp.inputs["Fac"])

    stars = nodes.new("ShaderNodeTexVoronoi")
    stars.inputs["Scale"].default_value = 110
    sramp = nodes.new("ShaderNodeValToRGB")
    sramp.color_ramp.elements[0].position = 0.02
    sramp.color_ramp.elements[0].color = (1.0, 1.0, 1.2, 1)
    sramp.color_ramp.elements[1].position = 0.06
    sramp.color_ramp.elements[1].color = (0, 0, 0, 1)
    link(coord.outputs["Generated"], stars.inputs["Vector"])
    link(stars.outputs["Distance"], sramp.inputs["Fac"])

    add = nodes.new("ShaderNodeVectorMath")
    add.operation = "ADD"
    link(ramp.outputs["Color"], add.inputs[0])
    link(sramp.outputs["Color"], add.inputs[1])
    sky = nodes.new("ShaderNodeBackground")
    link(add.outputs["Vector"], sky.inputs["Color"])

    path = nodes.new("ShaderNodeLightPath")
    mix = nodes.new("ShaderNodeMixShader")
    link(path.outputs["Is Camera Ray"], mix.inputs[0])
    link(fill.outputs[0], mix.inputs[1])
    link(sky.outputs[0], mix.inputs[2])
    link(mix.outputs[0], nodes["World Output"].inputs["Surface"])
    scene.world = world


def setup_glare(scene):
    """Optional bloom; compositor APIs vary across Blender versions."""
    try:
        scene.use_nodes = True
        nt = scene.node_tree
        src, dst = nt.nodes["Render Layers"], nt.nodes["Composite"]
        glare = nt.nodes.new("CompositorNodeGlare")
        glare.glare_type = "FOG_GLOW"
        if "Threshold" in glare.inputs:  # 4.5+
            glare.inputs["Threshold"].default_value = 1.2
            glare.inputs["Strength"].default_value = 0.6
        else:
            glare.threshold, glare.mix, glare.size = 1.2, -0.4, 7
        nt.links.new(src.outputs["Image"], glare.inputs["Image"])
        nt.links.new(glare.outputs["Image"], dst.inputs["Image"])
    except (AttributeError, KeyError, TypeError, RuntimeError):
        pass


def setup_render(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.filepath = str(PNG_PATH)
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Punchy"
    except TypeError:
        pass
    setup_glare(scene)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    m = make_materials()

    build_platform(m)
    for i, angle in enumerate((148, 90, 32), start=1):
        build_pillar(m, i, angle)
    build_props(m)

    s = 1.5
    build_battle_droid(m, (-2.2, -1.3, 0.02), -15, s)
    build_droideka(m, (2.25, -0.6, 0.02), 210, s)
    add_light("Area_Light", "AREA", (-4, -6, 7), (0, 0, 1), 1500, (1.0, 0.88, 0.75), size=5)
    sun = add_light("Sun_Light", "SUN", (6, 5, 7), (0, 0, 0), 3.0, (0.55, 0.7, 1.0))
    sun.data.angle = math.radians(4)

    cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    scene.collection.objects.link(cam)
    cam.data.lens = 40
    cam.location = (0.6, -15.6, 5.6)
    look_at(cam, (0, 0, 1.15))
    scene.camera = cam

    setup_world(scene)
    setup_render(scene)

    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(GLB_PATH), export_format="GLB", export_apply=True,
                              export_lights=True, export_cameras=True, export_extras=True,
                              export_yup=True)
    bpy.ops.render.render(write_still=True)
    print(f"Wrote {GLB_PATH} and {PNG_PATH}")


if __name__ == "__main__":
    main()
