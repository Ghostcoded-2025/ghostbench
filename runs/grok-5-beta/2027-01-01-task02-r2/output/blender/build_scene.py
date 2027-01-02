"""
Ghostbench task 02 — procedural sci-fi diorama.

Run from the starter/ root:
    blender --background --python blender/build_scene.py

Builds a circular platform, three pillars, a battle droid and a droideka,
exports export/scene.glb and renders export/preview.png (1280x720).
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
EXPORT = ROOT / "export"
TAU = math.tau


# ---------------------------------------------------------------- helpers

def material(name, color, metal=0.0, rough=0.5, emit=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    rgba = (*color, 1.0)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = rgba
        bsdf.inputs["Emission Strength"].default_value = emit
    mat.diffuse_color = rgba
    mat.metallic, mat.roughness = metal, rough
    return mat


class Group:
    """Collects primitives per material and emits one mesh object per material."""

    def __init__(self, name, parent=None, loc=(0, 0, 0), yaw=0.0, scale=1.0,
                 collection=None):
        self.name = name
        self.col = collection or DIORAMA
        self.parts = {}
        self.root = bpy.data.objects.new(name, None)
        self.root.parent = parent
        self.root.location = loc
        self.root.rotation_euler = (0, 0, math.radians(yaw))
        self.root.scale = (scale,) * 3
        self.col.objects.link(self.root)

    def _add(self, mat, src, matrix, smooth=False):
        dst = self.parts.setdefault(mat.name, (mat, bmesh.new()))[1]
        vmap = {v: dst.verts.new(matrix @ v.co) for v in src.verts}
        for f in src.faces:
            nf = dst.faces.new([vmap[v] for v in f.verts])
            nf.smooth = smooth and len(f.verts) <= 4
        src.free()

    def box(self, mat, loc, size, rot=(0, 0, 0), bevel=0.02, taper=1.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            k = taper if v.co.z > 0 else 1.0
            v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
        b = min(bevel, min(size) * 0.3)
        if b > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=2,
                            affect="EDGES", profile=0.5)
        m = Matrix.Translation(loc) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
        self._add(mat, bm, m)

    def cyl(self, mat, a, b, r1, r2=None, seg=16):
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1,
                              radius2=r1 if r2 is None else r2, depth=d.length)
        rot = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        self._add(mat, bm, Matrix.Translation((a + b) / 2) @ rot, smooth=seg > 8)

    def ball(self, mat, loc, r, scale=(1, 1, 1), rot=(0, 0, 0), seg=16):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
        m = (Matrix.Translation(loc)
             @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
             @ Matrix.Diagonal((*scale, 1)))
        self._add(mat, bm, m, smooth=True)

    def tube(self, mat, pts, r, seg=12, flat=1.0, n=24):
        """Smooth Catmull-Rom tube through pts; r may be (start, end)."""
        p = [Vector(q) for q in pts]
        p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
        r0, r1 = r if isinstance(r, tuple) else (r, r)
        path = []
        spans = len(p) - 3
        for i in range(n + 1):
            t = i / n * spans
            k = min(int(t), spans - 1)
            u = t - k
            a, b, c, d = p[k:k + 4]
            path.append(0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u
                               + (3 * b - a - 3 * c + d) * u ** 3))
        bm = bmesh.new()
        rings, side = [], None
        for i, c in enumerate(path):
            tan = (path[min(i + 1, n)] - path[max(i - 1, 0)]).normalized()
            if side is None:
                ref = Vector((1, 0, 0)) if abs(tan.x) < 0.9 else Vector((0, 1, 0))
                side = ref
            side = (side - tan * side.dot(tan)).normalized()
            up = tan.cross(side)
            rad = r0 + (r1 - r0) * i / n
            rings.append([bm.verts.new(c + side * math.cos(j * TAU / seg) * rad
                                       + up * math.sin(j * TAU / seg) * rad * flat)
                          for j in range(seg)])
        for ra, rb in zip(rings, rings[1:]):
            for j in range(seg):
                bm.faces.new((ra[j], ra[(j + 1) % seg], rb[(j + 1) % seg], rb[j]))
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        self._add(mat, bm, Matrix(), smooth=True)
        return path

    def ring(self, mat, r_in, r_out, z0, z1, a0=0.0, a1=360.0, seg=96, c=(0, 0)):
        """Annular sector (full ring when a1 - a0 == 360)."""
        full = abs(a1 - a0) >= 360
        steps = seg if full else max(2, int(seg * abs(a1 - a0) / 360))
        bm = bmesh.new()
        cols = []
        for i in range(steps if full else steps + 1):
            a = math.radians(a0 + (a1 - a0) * i / steps)
            ca, sa = math.cos(a), math.sin(a)
            cols.append([bm.verts.new((c[0] + r * ca, c[1] + r * sa, z))
                         for r, z in ((r_in, z0), (r_out, z0), (r_out, z1), (r_in, z1))])
        for i in range(steps):
            A, B = cols[i], cols[(i + 1) % len(cols)]
            for j in range(4):
                bm.faces.new((A[j], B[j], B[(j + 1) % 4], A[(j + 1) % 4]))
        if not full:
            bm.faces.new(cols[0])
            bm.faces.new(cols[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        self._add(mat, bm, Matrix())

    def finish(self):
        for name, (mat, bm) in self.parts.items():
            me = bpy.data.meshes.new(f"{self.name}_{name}")
            bm.to_mesh(me)
            bm.free()
            me.materials.append(mat)
            ob = bpy.data.objects.new(me.name, me)
            ob.parent = self.root
            self.col.objects.link(ob)
        return self.root


def polar(r, deg, z=0.0):
    a = math.radians(deg)
    return Vector((r * math.cos(a), r * math.sin(a), z))


def lerp(a, b, t):
    return Vector(a).lerp(Vector(b), t)


# ---------------------------------------------------------------- scene setup

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
DIORAMA = bpy.data.collections.new("Diorama")
STAGE = bpy.data.collections.new("Stage")
scene.collection.children.link(DIORAMA)
scene.collection.children.link(STAGE)

M = {
    "hull": material("HullSteel", (0.11, 0.125, 0.15), 0.8, 0.4),
    "deck": material("DeckPlate", (0.22, 0.235, 0.26), 0.7, 0.45),
    "dark": material("DarkMetal", (0.04, 0.045, 0.05), 0.7, 0.4),
    "trim": material("LightAlloy", (0.36, 0.38, 0.41), 0.7, 0.38),
    "hazard": material("HazardPaint", (0.85, 0.45, 0.03), 0.1, 0.5),
    "cyan": material("GlowCyan", (0.05, 0.6, 1.0), emit=6),
    "red": material("GlowRed", (1.0, 0.05, 0.02), emit=8),
    "amber": material("GlowAmber", (1.0, 0.4, 0.05), emit=5),
    "bone": material("DroidTan", (0.60, 0.43, 0.24), 0.2, 0.45),
    "bone2": material("DroidTanDark", (0.36, 0.26, 0.15), 0.3, 0.5),
    "mark": material("DroidMarking", (0.8, 0.45, 0.03), 0.2, 0.45),
    "eye": material("BlackGlass", (0.01, 0.01, 0.012), 0.2, 0.15),
    "bronze": material("DroidekaBronze", (0.62, 0.36, 0.16), 0.85, 0.35),
    "bronze2": material("DroidekaBronzeDark", (0.25, 0.14, 0.07), 0.9, 0.4),
    "steel": material("GunSteel", (0.12, 0.12, 0.13), 0.9, 0.3),
}

PILLAR_ANGLES = (90, 160, 20)  # arc behind the droids keeps the front open
PILLAR_R = 3.55


# ---------------------------------------------------------------- platform

def build_platform():
    g = Group("Platform")
    g.cyl(M["dark"], (0, 0, -0.75), (0, 0, -0.45), 3.7, 4.4, 96)
    g.cyl(M["hull"], (0, 0, -0.45), (0, 0, -0.08), 4.4, 4.4, 96)
    g.cyl(M["dark"], (0, 0, -0.1), (0, 0, -0.03), 4.3, 4.3, 96)
    g.ring(M["cyan"], 4.38, 4.43, -0.30, -0.24)
    g.ring(M["trim"], 4.05, 4.45, -0.12, 0.04)
    # deck plating in concentric bands with gaps
    for (ri, ro, n, off) in ((0.75, 1.9, 8, 0), (2.05, 3.0, 12, 7), (3.05, 4.0, 16, 3)):
        step = 360 / n
        for i in range(n):
            mat = M["hull"] if i % 4 == 1 else M["deck"]
            g.ring(mat, ri, ro, -0.05, 0.0, off + i * step + 0.6, off + (i + 1) * step - 0.6)
    g.cyl(M["trim"], (0, 0, -0.05), (0, 0, 0.0), 0.7, 0.7, 48)
    g.cyl(M["dark"], (0, 0, -0.02), (0, 0, 0.005), 0.45, 0.45, 48)
    g.ring(M["cyan"], 0.25, 0.32, 0.0, 0.012, seg=48)
    for i in range(12):
        g.ring(M["cyan"], 1.94, 2.01, -0.04, -0.01, i * 30 + 3, i * 30 + 27)
    # hazard chevrons and rim bolts
    for i in range(48):
        if i % 2 == 0:
            g.ring(M["hazard"], 4.12, 4.38, 0.04, 0.048, i * 7.5, i * 7.5 + 4)
    for i in range(24):
        a = i * 15
        g.box(M["dark"], polar(4.4, a, -0.27), (0.12, 0.35, 0.3), (0, 0, a))
        g.cyl(M["steel"], polar(3.95, a, 0), polar(3.95, a, 0.02), 0.04, seg=8)
    # conduits from centre to each pillar
    for a in PILLAR_ANGLES:
        g.box(M["dark"], polar(2.1, a, 0.005), (2.8, 0.22, 0.02), (0, 0, a), 0.005)
        g.box(M["cyan"], polar(2.1, a, 0.012), (2.8, 0.05, 0.02), (0, 0, a), 0)
    return g.finish()


# ---------------------------------------------------------------- pillars

def build_pillar(i, angle):
    # local -Y faces the platform centre
    g = Group(f"Pillar_{i}", loc=polar(PILLAR_R, angle), yaw=angle - 90)
    g.box(M["dark"], (0, 0, 0.1), (1.05, 1.05, 0.2), bevel=0.04)
    g.box(M["hull"], (0, 0, 0.45), (0.95, 0.95, 0.5), bevel=0.03, taper=0.65)
    g.box(M["dark"], (0, 0, 2.0), (0.46, 0.46, 2.8), bevel=0.04)
    for k in range(4):
        a = k * 90
        d = polar(0.27, a)
        # stacked armour panels split by a glowing seam
        for z in (1.05, 1.95, 2.85):
            for side in (-1, 1):
                off = polar(0.15 * side, a + 90)
                g.box(M["trim"] if z == 1.95 else M["hull"], d + off + Vector((0, 0, z)),
                      (0.12, 0.2, 0.8), (0, 0, a), 0.025)
        g.box(M["cyan"], d + Vector((0, 0, 1.95)), (0.04, 0.07, 2.55), (0, 0, a), 0)
        c = polar(0.36, a + 45)
        g.cyl(M["steel"], c + Vector((0, 0, 0.5)), c + Vector((0, 0, 3.4)), 0.05, seg=10)
    for z in (1.5, 2.4):
        g.box(M["dark"], (0, 0, z), (0.72, 0.72, 0.08), bevel=0.02)
    g.box(M["hazard"], (0, 0, 0.62), (0.7, 0.7, 0.08), bevel=0.01)
    g.box(M["dark"], (0, 0, 3.35), (0.7, 0.7, 0.12), bevel=0.02)
    g.box(M["hull"], (0, 0, 3.6), (0.85, 0.85, 0.4), (180, 0, 0), 0.04, taper=0.8)
    g.box(M["amber"], (0, 0, 3.81), (0.8, 0.8, 0.03), bevel=0)
    g.box(M["trim"], (0, 0, 3.92), (0.75, 0.75, 0.2), bevel=0.02, taper=0.55)
    g.cyl(M["cyan"], (0, 0, 4.0), (0, 0, 4.06), 0.14)
    g.cyl(M["steel"], (0.1, 0.1, 3.98), (0.1, 0.1, 4.5), 0.022, 0.01, 8)
    g.ball(M["red"], (0.1, 0.1, 4.52), 0.035)
    # buttresses
    for sx in (-1, 1):
        g.tube(M["steel"], [(sx * 0.48, 0, 0.15), (sx * 0.52, 0, 0.5), (sx * 0.42, 0, 0.9),
                            (sx * 0.4, 0, 1.3), (sx * 0.3, 0, 1.5)], 0.045)
    return g.finish()


# ---------------------------------------------------------------- battle droid

def limb(g, a, b, r, mat=None, joint=True):
    mat = mat or M["bone"]
    g.cyl(mat, a, b, r, r * 0.85, 12)
    g.cyl(M["bone2"], lerp(a, b, 0.15), lerp(a, b, 0.55), r * 1.35, r * 1.15, 12)
    if joint:
        g.ball(M["dark"], b, r * 1.3, seg=12)


def build_battle_droid(loc, yaw):
    g = Group("BattleDroid", loc=loc, yaw=yaw, scale=1.45)
    bone, bone2 = M["bone"], M["bone2"]

    # legs
    for sx, fy in ((-1, -0.14), (1, 0.12)):
        hip = Vector((sx * 0.11, 0, 1.02))
        knee = Vector((sx * 0.15, fy * 0.5 - 0.08, 0.56))
        ankle = Vector((sx * 0.17, fy, 0.1))
        limb(g, hip, knee, 0.032)
        limb(g, knee, ankle, 0.03)
        g.cyl(bone, knee - Vector((0.04, 0, 0)), knee + Vector((0.04, 0, 0)), 0.05)
        g.box(bone, (sx * 0.17, fy - 0.07, 0.035), (0.13, 0.3, 0.07), bevel=0.015, taper=0.75)
        g.box(bone2, (sx * 0.17, fy - 0.2, 0.02), (0.15, 0.08, 0.04), bevel=0.01)

    # pelvis, spine, torso
    g.cyl(bone2, (-0.14, 0, 1.02), (0.14, 0, 1.02), 0.045)
    g.ball(bone, (0, 0, 1.03), 0.08, (1.0, 0.8, 1.0))
    g.cyl(M["dark"], (0, 0, 1.08), (0, 0, 1.3), 0.028)
    for z in (1.13, 1.18, 1.23):
        g.cyl(bone2, (0, 0, z), (0, 0, z + 0.025), 0.042)
    g.tube(bone, [(0, 0, 1.27), (0, -0.01, 1.38), (0, -0.01, 1.5), (0, 0, 1.57)],
           (0.07, 0.13), flat=0.65)
    g.ball(bone, (0, 0, 1.55), 0.13, (1.15, 0.65, 0.45))
    g.ball(M["mark"], (0, -0.075, 1.48), 0.06, (1.1, 0.3, 1.0), (10, 0, 0))
    g.cyl(bone2, (-0.2, 0, 1.53), (0.2, 0, 1.53), 0.03)

    # backpack + antenna
    g.box(bone, (0, 0.17, 1.42), (0.28, 0.15, 0.4), bevel=0.035)
    g.box(bone2, (0, 0.25, 1.44), (0.2, 0.04, 0.26), bevel=0.012)
    for z in (1.3, 1.36, 1.42):
        g.box(M["dark"], (0, 0.17, z), (0.29, 0.08, 0.02), bevel=0.005)
    g.cyl(M["steel"], (0.09, 0.2, 1.6), (0.09, 0.2, 2.08), 0.009, 0.005, 8)
    g.cyl(M["steel"], (-0.08, 0.2, 1.6), (-0.08, 0.2, 1.74), 0.012, seg=8)

    # neck + elongated snout head
    g.tube(M["dark"], [(0, -0.01, 1.55), (0, -0.02, 1.7), (0, -0.06, 1.84)], 0.022)
    g.cyl(bone2, (0, -0.01, 1.6), (0, -0.02, 1.7), 0.032, 0.028)
    head = Vector((0, -0.06, 1.88))
    tilt = Matrix.Rotation(math.radians(20), 3, "X")

    def h(x, y, z):
        return head + tilt @ Vector((x, y, z))

    g.ball(bone, h(0, 0.05, 0.0), 0.07, (0.85, 1.6, 1.05), (20, 0, 0))
    g.tube(bone, [h(0, 0.08, 0.0), h(0, -0.08, 0.0), h(0, -0.24, -0.015), h(0, -0.38, -0.04)],
           (0.062, 0.03), flat=1.15)
    g.ball(bone, h(0, -0.38, -0.04), 0.03, (1, 1.2, 1.15), (20, 0, 0))
    g.tube(M["mark"], [h(0, 0.1, 0.05), h(0, -0.02, 0.062), h(0, -0.16, 0.04)],
           (0.035, 0.025), flat=0.5)
    g.tube(bone2, [h(0, -0.05, -0.06), h(0, -0.2, -0.07), h(0, -0.32, -0.075)],
           (0.03, 0.018), flat=0.7)
    for sx in (-1, 1):
        g.ball(M["eye"], h(sx * 0.05, -0.07, 0.02), 0.022, (0.7, 1.3, 0.9), (20, 0, 0))
        g.cyl(bone2, h(sx * 0.05, 0.06, 0), h(sx * 0.072, 0.06, 0), 0.028)

    # E-5 blaster
    gx, gz = -0.04, 1.3
    g.box(M["steel"], (gx, -0.42, gz), (0.055, 0.4, 0.09), bevel=0.012)
    g.cyl(M["steel"], (gx, -0.6, gz + 0.01), (gx, -0.88, gz + 0.01), 0.02)
    g.cyl(M["dark"], (gx, -0.84, gz + 0.01), (gx, -0.92, gz + 0.01), 0.03)
    g.cyl(M["dark"], (gx, -0.36, gz + 0.075), (gx, -0.56, gz + 0.075), 0.018)
    g.box(M["dark"], (gx, -0.36, gz - 0.1), (0.04, 0.06, 0.13), (-15, 0, 0), 0.008)
    g.box(M["dark"], (gx, -0.52, gz - 0.1), (0.04, 0.05, 0.12), bevel=0.008)
    g.box(M["steel"], (gx, -0.17, gz - 0.01), (0.04, 0.14, 0.06), bevel=0.01)
    g.ball(M["red"], (gx, -0.925, gz + 0.01), 0.02, (1, 0.4, 1))

    # arms holding the blaster
    for sx, elbow, hand in ((-1, (-0.27, -0.1, 1.25), (gx - 0.01, -0.36, gz - 0.1)),
                            (1, (0.22, -0.3, 1.3), (gx + 0.01, -0.52, gz - 0.1))):
        sh = Vector((sx * 0.2, 0, 1.53))
        g.ball(bone, sh, 0.045)
        limb(g, sh, elbow, 0.024)
        limb(g, elbow, hand, 0.023)
        g.box(bone2, hand, (0.065, 0.075, 0.075), bevel=0.015)
    return g.finish()


# ---------------------------------------------------------------- droideka

def build_droideka(loc, yaw):
    g = Group("Droideka", loc=loc, yaw=yaw, scale=1.35)
    br, br2, dk, st = M["bronze"], M["bronze2"], M["dark"], M["steel"]
    hub = Vector((0, 0.05, 0.7))
    g.ball(br2, hub, 0.15, (1, 1, 0.8))
    g.cyl(br, hub - Vector((0, 0, 0.2)), hub - Vector((0, 0, 0.04)), 0.05, 0.14)

    # three legs: two front, one rear
    for a in (-30, -150, 90):
        d = polar(1, a)
        knee = hub + d * 0.45 + Vector((0, 0, 0.15))
        foot = Vector((hub.x, hub.y, 0.06)) + d * 0.75
        g.cyl(br2, hub, knee, 0.05, 0.045)
        g.ball(dk, knee, 0.065)
        g.tube(br, [knee - d * 0.04 + Vector((0, 0, 0.04)), knee + d * 0.12 - Vector((0, 0, 0.05)),
                    lerp(knee, foot, 0.55) + d * 0.08, foot], (0.05, 0.025), flat=1.8)
        g.cyl(st, hub - Vector((0, 0, 0.12)), lerp(knee, foot, 0.4), 0.018)
        g.cyl(br2, foot - Vector((0, 0, 0.06)), foot + Vector((0, 0, 0.05)), 0.08, 0.035)
        g.cyl(dk, foot, foot + d * 0.17 - Vector((0, 0, 0.05)), 0.03, 0.008, 8)

    # arched spine with overlapping shell plates
    spine = [hub, (0, 0.35, 0.88), (0, 0.5, 1.22), (0, 0.42, 1.58), (0, 0.15, 1.82), (0, -0.18, 1.82)]
    path = g.tube(dk, spine, 0.065, n=48)
    for i in range(4, 48, 4):
        t = i / 48
        w = 0.12 + 0.13 * math.sin(min(t * 1.05, 1) * math.pi)
        tan = (path[i + 1] - path[i - 1]).normalized()
        ang = math.degrees(math.atan2(tan.z, -tan.y))
        out = Vector((0, tan.z, -tan.y))  # outward normal of the arch
        g.ball(br, path[i] + out * 0.05, 1.0, (w, 0.14, 0.06), (-ang - 12, 0, 0), seg=20)
        g.ball(br2, path[i] + out * 0.1, 1.0, (0.03, 0.12, 0.035), (-ang - 12, 0, 0))
    for sx in (-1, 1):
        g.tube(st, [p + Vector((sx * 0.07, 0, 0)) - Vector((0, 0.05, 0.03)) for p in path[4:44:6]],
               0.016, 8)

    # chest core
    core = Vector((0, 0.3, 1.25))
    g.ball(br2, core + Vector((0, 0.04, 0)), 0.13, (1.3, 1.1, 1.4))
    for k in (-1, 0, 1):
        g.ball(br, core + Vector((0, -0.06 + 0.03 * abs(k), 0.09 * k)), 0.1, (1.3 - 0.25 * abs(k), 0.8, 0.55))
    g.cyl(st, core - Vector((0.28, 0, 0)), core + Vector((0.28, 0, 0)), 0.05)

    # head
    hc = Vector((0, -0.34, 1.74))
    tilt = Matrix.Rotation(math.radians(22), 3, "X")

    def h(x, y, z):
        return hc + tilt @ Vector((x, y, z))

    g.ball(br, h(0, 0, 0), 0.13, (0.95, 1.9, 0.8), (22, 0, 0), seg=20)
    g.ball(br2, h(0, -0.05, -0.085), 0.085, (0.85, 1.9, 0.55), (22, 0, 0))
    g.ball(dk, h(0, -0.19, -0.01), 0.085, (1.1, 0.9, 0.5), (22, 0, 0))
    for sx in (-1, 1):
        g.ball(M["red"], h(sx * 0.06, -0.25, -0.01), 0.024)
        g.ball(M["red"], h(sx * 0.105, -0.13, -0.01), 0.018)
        g.cyl(br2, h(sx * 0.1, 0.05, 0), h(sx * 0.14, 0.05, 0), 0.05)
        g.cyl(st, h(sx * 0.04, 0.08, 0.08), h(sx * 0.08, 0.32, 0.3), 0.011, 0.005, 8)

    # twin-blaster arms
    for sx in (-1, 1):
        sh = core + Vector((sx * 0.28, 0, 0))
        el = Vector((sx * 0.55, 0.3, 0.98))
        wr = Vector((sx * 0.55, -0.05, 1.05))
        g.ball(dk, sh, 0.08)
        g.tube(br, [sh, (sx * 0.47, 0.33, 1.18), el], (0.055, 0.045))
        g.ball(dk, el, 0.065)
        g.cyl(br2, el, wr, 0.045, 0.065)
        body = wr + Vector((0, -0.12, 0))
        g.box(br, body, (0.15, 0.42, 0.25), bevel=0.045)
        g.box(br2, body + Vector((sx * 0.08, 0.02, 0)), (0.03, 0.28, 0.16), bevel=0.01)
        g.ball(br, body + Vector((0, 0.06, 0.12)), 0.08, (0.8, 2.4, 0.6))
        g.ball(br2, body + Vector((0, 0.22, 0)), 0.1, (0.7, 1, 1.1))
        for dz in (-0.062, 0.062):
            base = body + Vector((0, -0.19, dz))
            tip = base + Vector((0, -0.45, 0))
            g.cyl(st, base, tip, 0.032, 0.026)
            for k in (0.08, 0.16, 0.24):
                c = base - Vector((0, k, 0))
                g.cyl(br2, c, c - Vector((0, 0.03, 0)), 0.048)
            g.cyl(dk, tip + Vector((0, 0.06, 0)), tip, 0.042, 0.038)
            g.ball(M["red"], tip, 0.028, (1, 0.4, 1))
    return g.finish()


# ---------------------------------------------------------------- props

def build_props():
    g = Group("Props")
    for (x, y, z, s, r) in ((2.45, 2.0, 0, 0.6, 20), (1.9, 2.6, 0, 0.5, -10),
                            (2.45, 2.0, 0.6, 0.4, 45)):
        c = Vector((x, y, z + s / 2))
        g.box(M["hull"], c, (s, s, s), (0, 0, r), 0.04)
        g.box(M["dark"], c, (s * 1.04, s * 1.04, s * 0.18), (0, 0, r), 0.01)
        g.box(M["hazard"], c + Vector((0, 0, s * 0.3)), (s * 1.02, s * 1.02, s * 0.08), (0, 0, r), 0.005)
    for (x, y) in ((-2.5, 1.95), (-2.15, 2.35)):
        g.cyl(M["trim"], (x, y, 0), (x, y, 0.8), 0.2, seg=24)
        for z in (0.05, 0.65):
            g.cyl(M["dark"], (x, y, z), (x, y, z + 0.1), 0.22, seg=24)
        g.cyl(M["cyan"], (x, y, 0.35), (x, y, 0.45), 0.205, seg=24)
    return g.finish()


# ---------------------------------------------------------------- lighting, stage, camera

def look_at(ob, target):
    ob.rotation_euler = (Vector(target) - ob.location).to_track_quat("-Z", "Y").to_euler()


def add_light(name, kind, loc, energy, color, target=(0, 0, 1.2)):
    data = bpy.data.lights.new(name, kind)
    data.energy, data.color = energy, color
    ob = bpy.data.objects.new(name, data)
    ob.location = loc
    look_at(ob, target)
    # glTF has no area lights, so record the type in node extras as well
    ob["light_type"], ob["light_energy"] = kind, energy
    DIORAMA.objects.link(ob)
    return data


def build_stage():
    """Render-only backdrop (floor + sky with stars); excluded from the GLB."""
    horizon = (0.035, 0.07, 0.13, 1)
    g = Group("Backdrop", collection=STAGE)
    floor = material("Floor", (0.012, 0.015, 0.022), 0.4, 0.3)
    # fade the distant floor into the horizon colour
    nt = floor.node_tree
    out, bsdf = nt.nodes["Material Output"], nt.nodes["Principled BSDF"]
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    dist = nt.nodes.new("ShaderNodeVectorMath")
    dist.operation = "LENGTH"
    fade = nt.nodes.new("ShaderNodeMapRange")
    fade.inputs["From Min"].default_value, fade.inputs["From Max"].default_value = 8, 45
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = horizon
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(geo.outputs["Position"], dist.inputs[0])
    nt.links.new(dist.outputs["Value"], fade.inputs["Value"])
    nt.links.new(fade.outputs[0], mix.inputs[0])
    nt.links.new(bsdf.outputs[0], mix.inputs[1])
    nt.links.new(emit.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    g.cyl(floor, (0, 0, -0.85), (0, 0, -0.75), 200, seg=64)
    g.finish()

    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    scene.world = world
    nt = world.node_tree
    bg = nt.nodes["Background"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = horizon
    ramp.color_ramp.elements[1].position = 0.25
    ramp.color_ramp.elements[1].color = (0.004, 0.006, 0.016, 1)
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 160
    stars = nt.nodes.new("ShaderNodeValToRGB")
    stars.color_ramp.elements[0].color = (1.5, 1.6, 2.0, 1)
    stars.color_ramp.elements[1].position = 0.07
    stars.color_ramp.elements[1].color = (0, 0, 0, 1)
    add = nt.nodes.new("ShaderNodeVectorMath")
    add.operation = "ADD"
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], ramp.inputs[0])
    nt.links.new(tc.outputs["Generated"], vor.inputs["Vector"])
    nt.links.new(vor.outputs["Distance"], stars.inputs[0])
    nt.links.new(ramp.outputs[0], add.inputs[0])
    nt.links.new(stars.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], bg.inputs["Color"])


def build_lights_and_camera():
    sun = add_light("SunLight", "SUN", (6, -5, 10), 3.0, (1.0, 0.9, 0.78))
    sun.angle = math.radians(4)
    key = add_light("AreaLight_Key", "AREA", (-5, -6, 6), 1500, (0.85, 0.92, 1.0))
    key.size = 5
    rim = add_light("AreaLight_Rim", "AREA", (3, 6, 5), 1500, (0.3, 0.6, 1.0))
    rim.size = 4

    cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    cam.data.lens = 42
    cam.location = (0, -16.0, 4.3)
    look_at(cam, (0, 0, 1.6))
    DIORAMA.objects.link(cam)
    scene.camera = cam


def add_bloom():
    """Soft glow on emissive parts (compositor API differs across 4.x/5.x)."""
    try:
        if hasattr(scene, "compositing_node_group"):
            tree = bpy.data.node_groups.new("Comp", "CompositorNodeTree")
            tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
            scene.compositing_node_group = tree
            out = tree.nodes.new("NodeGroupOutput")
        else:
            scene.use_nodes = True
            tree = scene.node_tree
            tree.nodes.clear()
            out = tree.nodes.new("CompositorNodeComposite")
        rl = tree.nodes.new("CompositorNodeRLayers")
        glare = tree.nodes.new("CompositorNodeGlare")
        if hasattr(glare, "glare_type"):
            glare.glare_type = "FOG_GLOW"
            glare.quality = "HIGH"
            if hasattr(glare, "threshold"):
                glare.threshold = 1.5
            if hasattr(glare, "mix"):
                glare.mix = -0.6
            if hasattr(glare, "size"):
                glare.size = 8
        else:
            glare.inputs["Type"].default_value = "Fog Glow"
        for k, v in (("Threshold", 1.5), ("Strength", 0.4), ("Size", 0.6)):
            if k in glare.inputs:
                glare.inputs[k].default_value = v
        tree.links.new(rl.outputs["Image"], glare.inputs["Image"])
        tree.links.new(glare.outputs["Image"], out.inputs[0])
    except Exception as exc:  # cosmetic only
        print("Bloom skipped:", exc)
        if hasattr(scene, "compositing_node_group"):
            scene.compositing_node_group = None
        else:
            scene.use_nodes = False


def main():
    build_platform()
    for i, a in enumerate(PILLAR_ANGLES, 1):
        build_pillar(i, a)
    build_battle_droid((-1.6, -1.0, 0), 50)
    build_droideka((1.65, -0.8, 0), -50)
    build_props()
    build_stage()
    build_lights_and_camera()

    EXPORT.mkdir(parents=True, exist_ok=True)
    for ob in DIORAMA.objects:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(EXPORT / "scene.glb"), export_format="GLB",
                              use_selection=True, export_lights=True, export_cameras=True,
                              export_apply=True, export_extras=True)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(EXPORT / "preview.png")
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    add_bloom()
    bpy.ops.render.render(write_still=True)
    print(f"Wrote {EXPORT / 'scene.glb'} and {EXPORT / 'preview.png'}")


main()
