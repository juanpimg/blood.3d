#!/usr/bin/env python3
"""Deterministic glTF 2.0 skinned guardian for «El taller del faro».

Generates ``films/showcase/assets/keeper.glb`` with Python stdlib only:

* 14-joint skeleton (hips → spine → chest → head, arms, legs and hand lamp)
  with explicit inverse bind matrices and local rest translations;
* one skinned mesh primitive (POSITION, NORMAL, TEXCOORD_0, JOINTS_0,
  WEIGHTS_0) plus one morph target (``SaluteBreath``) on POSITION;
* four embedded 128×128 PBR PNG maps (base color, normal, ORM, emissive)
  arranged as a 2×2 material atlas (wool, skin, brass, boot leather);
* one looping 2.4 s animation clip ``KeeperWalk`` with rotation channels for
  every joint, a hips translation channel and a morph weight channel.

Every byte depends on fixed constants only; rerunning yields the same SHA-256.
"""
from __future__ import annotations

import json
import math
import struct
import zlib

# name, parent index (-1 for root), local translation from parent
JOINTS: list[tuple[str, int, tuple[float, float, float]]] = [
    ("hips", -1, (0.00, 0.94, 0.00)),           # 0
    ("spine", 0, (0.00, 0.28, 0.00)),           # 1
    ("chest", 1, (0.00, 0.30, 0.00)),           # 2
    ("neck", 2, (0.00, 0.26, 0.00)),            # 3
    ("head", 3, (0.00, 0.16, 0.00)),            # 4
    ("left_shoulder", 2, (-0.27, 0.18, 0.00)),  # 5
    ("left_elbow", 5, (-0.22, -0.28, 0.00)),    # 6
    ("right_shoulder", 2, (0.27, 0.18, 0.00)),  # 7
    ("right_elbow", 7, (0.22, -0.28, 0.00)),    # 8
    ("left_hip", 0, (-0.15, -0.08, 0.00)),      # 9
    ("left_knee", 9, (0.00, -0.42, 0.00)),      # 10
    ("right_hip", 0, (0.15, -0.08, 0.00)),      # 11
    ("right_knee", 11, (0.00, -0.42, 0.00)),    # 12
    ("lamp", 8, (0.06, -0.24, 0.10)),           # 13
]
JOINT_COUNT = len(JOINTS)
MESH_NODE = JOINT_COUNT

# Base color atlas quadrants: 0 wool, 1 skin, 2 brass, 3 boot leather.
QUAD_UV = ((0.0, 0.0), (0.5, 0.0), (0.0, 0.5), (0.5, 0.5))
WICK_UV = (0.25, 0.75)


def rest_world() -> list[tuple[float, float, float]]:
    out: list[tuple[float, float, float]] = []
    for _, parent, t in JOINTS:
        if parent < 0:
            out.append(t)
        else:
            p = out[parent]
            out.append((p[0] + t[0], p[1] + t[1], p[2] + t[2]))
    return out


REST = rest_world()


def png_rgba(width: int, height: int, pixels: bytearray) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    raw = bytearray()
    for y in range(height):
        raw.append(0)
        row = y * width * 4
        raw.extend(pixels[row:row + width * 4])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def atlas_pngs(size: int = 128) -> list[bytes]:
    """Four deterministic 128x128 PBR maps split into 64x64 material tiles."""
    half = size // 2
    base = bytearray(size * size * 4)
    nrm = bytearray(size * size * 4)
    orm = bytearray(size * size * 4)
    em = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            qx, qy = x // half, y // half
            q = qy * 2 + qx
            lx, ly = x % half, y % half
            at = (y * size + x) * 4
            grain = ((x * 37 + y * 17) % 23) / 23.0
            weave = math.sin((lx + ly) * 0.55)
            if q == 0:  # readable slate-blue wool coat
                r, g, b = int(78 + 18 * weave + 10 * grain), int(106 + 20 * weave + 10 * grain), int(146 + 24 * weave + 12 * grain)
                rough, metal, bump = 0.68, 0.00, 0.03 * weave
            elif q == 1:  # weathered skin
                r, g, b = int(186 + 18 * grain), int(138 + 14 * grain), int(108 + 12 * grain)
                rough, metal, bump = 0.58, 0.00, 0.03 * grain
            elif q == 2:  # brushed brass, with amber wick dot at tile centre
                streak = ((lx * 29 + ly * 7) % 17) / 17.0
                band = 0.5 + 0.5 * math.sin((ly + 0.5 * math.sin(lx * 0.2)) * 0.35)
                r, g, b = int(160 + 62 * band + 20 * streak), int(114 + 52 * band + 16 * streak), int(44 + 32 * band + 10 * streak)
                rough, metal, bump = 0.32, 0.72, 0.05 * streak
                dx, dy = lx - half / 2.0, ly - half / 2.0
                if dx * dx + dy * dy < 25.0:
                    r, g, b = 255, 210, 120
                    em[at:at + 4] = bytes((255, 190, 90, 255))
            else:  # waxed chestnut boot leather
                r, g, b = int(78 + 18 * grain), int(56 + 14 * grain), int(40 + 10 * grain)
                rough, metal, bump = 0.48, 0.04, 0.06 * grain
            base[at:at + 4] = bytes((min(r, 255), min(g, 255), min(b, 255), 255))
            nx, ny, nz = -bump, bump * 0.6, 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            nrm[at:at + 4] = bytes((
                int((nx * inv * 0.5 + 0.5) * 255),
                int((ny * inv * 0.5 + 0.5) * 255),
                int((nz * inv * 0.5 + 0.5) * 255),
                255,
            ))
            orm[at:at + 4] = bytes((230, int(rough * 255), int(metal * 255), 255))
            if q != 2 or em[at] == 0:
                em[at:at + 4] = bytes((0, 0, 0, 255))
    return [png_rgba(size, size, m) for m in (base, nrm, orm, em)]


class SkinnedMesh:
    """Single-primitive triangle soup with skinning weights and a morph target."""

    def __init__(self) -> None:
        self.pos: list[float] = []
        self.norm: list[float] = []
        self.uv: list[float] = []
        self.joints: list[int] = []
        self.weights: list[float] = []
        self.morph: list[float] = []
        self.idx: list[int] = []

    def _vertex(self, p, n, uv, jw, morph):
        self.pos.extend(p)
        self.norm.extend(n)
        self.uv.extend(uv)
        pairs = list(jw)[:4]
        while len(pairs) < 4:
            pairs.append((0, 0.0))
        for j, w in pairs:
            self.joints.append(j)
            self.weights.append(w)
        self.morph.extend(morph)
        return len(self.pos) // 3 - 1

    def tri(self, a, b, c, uv_a, uv_b, uv_c, jw_a, jw_b, jw_c,
            morph_a=(0.0, 0.0, 0.0), morph_b=(0.0, 0.0, 0.0), morph_c=(0.0, 0.0, 0.0)):
        ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        n = (nx / ln, ny / ln, nz / ln)
        self.tri_norm(a, b, c, uv_a, uv_b, uv_c, jw_a, jw_b, jw_c,
                      n, n, n, morph_a, morph_b, morph_c)

    def tri_norm(self, a, b, c, uv_a, uv_b, uv_c, jw_a, jw_b, jw_c,
                 n_a, n_b, n_c,
                 morph_a=(0.0, 0.0, 0.0), morph_b=(0.0, 0.0, 0.0), morph_c=(0.0, 0.0, 0.0)):
        i0 = self._vertex(a, n_a, uv_a, jw_a, morph_a)
        i1 = self._vertex(b, n_b, uv_b, jw_b, morph_b)
        i2 = self._vertex(c, n_c, uv_c, jw_c, morph_c)
        self.idx.extend((i0, i1, i2))

    def quad(self, a, b, c, d, quad: int, jw, morph=(0.0, 0.0, 0.0)):
        u0, v0 = QUAD_UV[quad]
        du = dv = 0.48
        self.tri(a, c, b, (u0, v0), (u0 + du, v0 + dv), (u0 + du, v0), jw, jw, jw,
                 morph, morph, morph)
        self.tri(a, d, c, (u0, v0), (u0, v0 + dv), (u0 + du, v0 + dv), jw, jw, jw,
                 morph, morph, morph)

    def cylinder(self, r0, r1, y0, y1, sides: int, tile: int,
                 jw0, jw1, morph_y0: float = 0.0, morph_y1: float = 0.0,
                 cx: float = 0.0, cz: float = 0.0):
        # Outward-facing CCW winding: (p00, p11, p10) and (p00, p01, p11).
        u0, v0 = QUAD_UV[tile]
        for i in range(sides):
            a0, a1 = 2 * math.pi * i / sides, 2 * math.pi * (i + 1) / sides
            p00 = (cx + r0 * math.cos(a0), y0, cz + r0 * math.sin(a0))
            p10 = (cx + r0 * math.cos(a1), y0, cz + r0 * math.sin(a1))
            p11 = (cx + r1 * math.cos(a1), y1, cz + r1 * math.sin(a1))
            p01 = (cx + r1 * math.cos(a0), y1, cz + r1 * math.sin(a0))
            ua, ub = u0 + 0.02 + 0.44 * i / sides, u0 + 0.02 + 0.44 * (i + 1) / sides
            va, vb = v0 + 0.02, v0 + 0.46
            m0 = (0.0, morph_y0, 0.0)
            m1 = (0.0, morph_y1, 0.0)
            # Smooth radial normals (cone slope) avoid flat facet striping.
            n0 = (math.cos(a0), (r0 - r1) / (y1 - y0), math.sin(a0))
            n1 = (math.cos(a1), (r0 - r1) / (y1 - y0), math.sin(a1))
            nn0 = math.sqrt(sum(v * v for v in n0))
            nn1 = math.sqrt(sum(v * v for v in n1))
            n0 = tuple(v / nn0 for v in n0)
            n1 = tuple(v / nn1 for v in n1)
            self.tri_norm(p00, p11, p10, (ua, va), (ub, vb), (ub, va),
                          jw0, jw1, jw0, n0, n1, n1, m0, m1, m0)
            self.tri_norm(p00, p01, p11, (ua, va), (ua, vb), (ub, vb),
                          jw0, jw1, jw1, n0, n0, n1, m0, m1, m1)

    def box(self, cx, cy, cz, sx, sy, sz, tile: int, jw, morph=(0.0, 0.0, 0.0)):
        # Outward-facing CCW winding on all six faces.
        x0, x1 = cx - sx / 2, cx + sx / 2
        y0, y1 = cy - sy / 2, cy + sy / 2
        z0, z1 = cz - sz / 2, cz + sz / 2
        v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        u0, v0 = QUAD_UV[tile]
        du = dv = 0.46
        for a, b, c, d in ((0, 1, 2, 3), (5, 4, 7, 6), (4, 0, 3, 7),
                           (1, 5, 6, 2), (3, 2, 6, 7), (4, 5, 1, 0)):
            self.tri(v[a], v[c], v[b], (u0, v0), (u0 + du, v0 + dv), (u0 + du, v0),
                     jw, jw, jw, morph, morph, morph)
            self.tri(v[a], v[d], v[c], (u0, v0), (u0, v0 + dv), (u0 + du, v0 + dv),
                     jw, jw, jw, morph, morph, morph)

    def sphere(self, cx, cy, cz, radius: float, majors: int, minors: int,
               tile: int, jw, morph=(0.0, 0.0, 0.0)):
        def p(t, s):
            return (cx + radius * math.sin(s) * math.cos(t),
                    cy + radius * math.cos(s),
                    cz + radius * math.sin(s) * math.sin(t))
        u0, v0 = QUAD_UV[tile]
        def norm(t, s):
            return (math.sin(s) * math.cos(t), math.cos(s), math.sin(s) * math.sin(t))
        for i in range(majors):
            t0, t1 = 2 * math.pi * i / majors, 2 * math.pi * (i + 1) / majors
            for j in range(minors):
                s0, s1 = math.pi * j / minors, math.pi * (j + 1) / minors
                a, b, c, d = p(t0, s0), p(t1, s0), p(t1, s1), p(t0, s1)
                na, nb, nc, nd = norm(t0, s0), norm(t1, s0), norm(t1, s1), norm(t0, s1)
                ua, ub = u0 + 0.02 + 0.44 * i / majors, u0 + 0.02 + 0.44 * (i + 1) / majors
                va, vb = v0 + 0.02 + 0.44 * j / minors, v0 + 0.02 + 0.44 * (j + 1) / minors
                if j > 0:
                    self.tri_norm(a, b, c, (ua, va), (ub, va), (ub, vb),
                                  jw, jw, jw, na, nb, nc, morph, morph, morph)
                if j + 1 < minors:
                    self.tri_norm(a, c, d, (ua, va), (ub, vb), (ua, vb),
                                  jw, jw, jw, na, nc, nd, morph, morph, morph)


def build_mesh() -> SkinnedMesh:
    m = SkinnedMesh()
    hips, spine, chest, neck, head = 0, 1, 2, 3, 4
    lsh, lel, rsh, rel = 5, 6, 7, 8
    lhip, lknee, rhip, rknee, lamp = 9, 10, 11, 12, 13

    # Tapered wool coat with three-zone smooth weight blending and breath morph.
    # Hem radius 0.34 encloses the upper thighs (outer edge 0.28) cleanly.
    m.cylinder(0.34, 0.40, 0.58, 1.18, 14, 0, [(hips, 1.0)], [(spine, 0.7), (hips, 0.3)])
    m.cylinder(0.40, 0.36, 1.18, 1.62, 14, 0,
               [(spine, 0.7), (hips, 0.3)], [(chest, 0.85), (spine, 0.15)],
               morph_y0=0.02, morph_y1=0.06)
    # Belt, coat shoulders and collar.
    m.cylinder(0.40, 0.40, 0.98, 1.06, 14, 3, [(spine, 0.85), (hips, 0.15)],
               [(spine, 0.85), (hips, 0.15)])
    m.box(0.0, 1.62, 0.0, 0.68, 0.18, 0.34, 0, [(chest, 0.7), (lsh, 0.15), (rsh, 0.15)],
          morph=(0.0, 0.06, 0.0))
    m.cylinder(0.16, 0.14, 1.68, 1.80, 10, 0, [(neck, 0.8), (chest, 0.2)],
               [(head, 0.7), (neck, 0.3)], morph_y0=0.04, morph_y1=0.06)

    # Head, captain cap and visor (head joint, breathing morph lifts them).
    head_morph = (0.0, 0.06, 0.01)
    m.sphere(0.0, 1.94, 0.0, 0.185, 12, 8, 1, [(head, 1.0)], morph=head_morph)
    m.cylinder(0.225, 0.225, 2.05, 2.17, 12, 0, [(head, 1.0)], [(head, 1.0)],
               morph_y0=0.06, morph_y1=0.06)
    m.box(0.0, 2.045, 0.20, 0.42, 0.035, 0.20, 0, [(head, 1.0)], morph=head_morph)
    # Brass badge on the cap.
    m.box(0.0, 2.11, 0.20, 0.08, 0.06, 0.02, 2, [(head, 1.0)], morph=head_morph)

    # Arms: upper arm and forearm with elbow weight blending.
    lsh_w, lel_w = [(lsh, 1.0)], [(lel, 1.0)]
    rsh_w, rel_w = [(rsh, 1.0)], [(rel, 1.0)]
    m.cylinder(0.11, 0.095, 1.42, 1.70, 8, 0, lel_w, lsh_w, cx=-0.42, cz=0.0)
    m.cylinder(0.095, 0.08, 1.16, 1.42, 8, 0, [(lel, 1.0)], [(lel, 0.8), (lsh, 0.2)], cx=-0.49)
    m.cylinder(0.11, 0.095, 1.42, 1.70, 8, 0, rel_w, rsh_w, cx=0.42, cz=0.0)
    m.cylinder(0.095, 0.08, 1.16, 1.42, 8, 0, [(rel, 1.0)], [(rel, 0.8), (rsh, 0.2)], cx=0.49)
    m.sphere(-0.49, 1.13, 0.0, 0.085, 6, 4, 1, [(lel, 1.0)])
    m.sphere(0.49, 1.13, 0.0, 0.085, 6, 4, 1, [(rel, 1.0)])

    # Legs: thigh/knee blend and shins down to waxed boots.
    m.cylinder(0.13, 0.11, 0.44, 0.86, 10, 0, [(lknee, 0.45), (lhip, 0.55)], [(lhip, 1.0)], cx=-0.15)
    m.cylinder(0.105, 0.09, 0.14, 0.44, 10, 0, [(lknee, 1.0)], [(lknee, 0.45), (lhip, 0.55)], cx=-0.15)
    m.cylinder(0.13, 0.11, 0.44, 0.86, 10, 0, [(rknee, 0.45), (rhip, 0.55)], [(rhip, 1.0)], cx=0.15)
    m.cylinder(0.105, 0.09, 0.14, 0.44, 10, 0, [(rknee, 1.0)], [(rknee, 0.45), (rhip, 0.55)], cx=0.15)
    m.box(-0.15, 0.09, 0.05, 0.20, 0.18, 0.32, 3, [(lknee, 1.0)])
    m.box(0.15, 0.09, 0.05, 0.20, 0.18, 0.32, 3, [(rknee, 1.0)])
    # Smooth joint caps close the knee/elbow seams during the walk cycle.
    m.sphere(-0.15, 0.44, 0.0, 0.105, 8, 6, 0, [(lknee, 0.6), (lhip, 0.4)])
    m.sphere(0.15, 0.44, 0.0, 0.105, 8, 6, 0, [(rknee, 0.6), (rhip, 0.4)])
    m.sphere(-0.49, 1.42, 0.0, 0.10, 8, 6, 0, [(lel, 0.6), (lsh, 0.4)])
    m.sphere(0.49, 1.42, 0.0, 0.10, 8, 6, 0, [(rel, 0.6), (rsh, 0.4)])

    # Brass hand lamp hanging from the right hand (lamp joint 13).
    lx, ly, lz = REST[lamp]
    lw = [(lamp, 1.0)]
    m.cylinder(0.075, 0.095, ly - 0.11, ly + 0.10, 10, 2, lw, lw, cx=lx, cz=lz)
    m.cylinder(0.095, 0.03, ly + 0.10, ly + 0.19, 10, 2, lw, lw, cx=lx, cz=lz)
    # Wick: small sphere mapped onto the emissive dot at the centre of tile 2.
    uv_wick = (WICK_UV[0], WICK_UV[1])
    m.sphere(lx, ly, lz, 0.045, 6, 4, 2, lw)
    return m


def fix_wick_uvs(m: SkinnedMesh) -> None:
    """Pin the lamp wick (near REST[13]) to the glowing texel in the brass tile."""
    lx, ly, lz = REST[13]
    for i in range(len(m.pos) // 3):
        px, py, pz = m.pos[i * 3:i * 3 + 3]
        if (px - lx) ** 2 + (py - ly) ** 2 + (pz - lz) ** 2 < 0.05 ** 2:
            m.uv[i * 2] = WICK_UV[0]
            m.uv[i * 2 + 1] = WICK_UV[1]


def quat_axis_angle(axis: tuple[float, float, float], angle: float) -> tuple[float, float, float, float]:
    h = angle * 0.5
    s = math.sin(h)
    n = math.sqrt(axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2) or 1.0
    return (axis[0] / n * s, axis[1] / n * s, axis[2] / n * s, math.cos(h))


def quat_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def walk_pose(t: float) -> list[tuple[float, float, float, float]]:
    """Looping 2.4 s walk/gesture pose as local joint rotations."""
    phase = 2.0 * math.pi * t / 1.2
    breath = 2.0 * math.pi * t / 2.4
    step = math.sin(phase)
    lift = math.sin(2.0 * phase)
    q: list[tuple[float, float, float, float]] = [(0.0, 0.0, 0.0, 1.0)] * JOINT_COUNT
    q[0] = quat_axis_angle((0, 1, 0), 0.08 * step)
    q[1] = quat_axis_angle((0, 1, 0), -0.07 * step)
    q[2] = quat_axis_angle((1, 0, 0), 0.03 + 0.02 * math.cos(breath))
    q[3] = quat_axis_angle((0, 1, 0), 0.05 * math.sin(breath))
    q[4] = quat_axis_angle((1, 0, 0), -0.04 + 0.03 * math.cos(breath))
    q[5] = quat_mul(quat_axis_angle((1, 0, 0), -0.28 * step), quat_axis_angle((0, 0, 1), 0.07))
    q[6] = quat_axis_angle((1, 0, 0), -0.24 - 0.10 * max(0.0, step))
    q[7] = quat_mul(quat_axis_angle((1, 0, 0), 0.22 * step), quat_axis_angle((0, 0, 1), -0.36))
    q[8] = quat_axis_angle((1, 0, 0), -0.55 - 0.08 * math.cos(breath))
    q[9] = quat_axis_angle((1, 0, 0), 0.44 * step)
    q[10] = quat_axis_angle((1, 0, 0), -0.50 * max(0.0, -step) - 0.08)
    q[11] = quat_axis_angle((1, 0, 0), -0.44 * step)
    q[12] = quat_axis_angle((1, 0, 0), -0.50 * max(0.0, step) - 0.08)
    q[13] = quat_axis_angle((0, 1, 0), 0.18 * math.sin(breath))
    _ = lift
    return q


def build() -> bytes:
    m = build_mesh()
    fix_wick_uvs(m)
    nverts = len(m.pos) // 3
    blob = bytearray()
    views = []

    def add(data: bytes, target: int | None = None) -> int:
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        blob.extend(data)
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            v["target"] = target
        views.append(v)
        return len(views) - 1

    def acc(view: int, count: int, ctype: int, kind: str, mn=None, mx=None) -> int:
        a = {"bufferView": view, "componentType": ctype, "count": count, "type": kind}
        if mn is not None:
            a["min"], a["max"] = mn, mx
        accessors.append(a)
        return len(accessors) - 1

    accessors: list[dict] = []
    v_pos = add(b"".join(struct.pack("<3f", *m.pos[i * 3:i * 3 + 3]) for i in range(nverts)), 34962)
    v_nrm = add(b"".join(struct.pack("<3f", *m.norm[i * 3:i * 3 + 3]) for i in range(nverts)), 34962)
    v_uv = add(b"".join(struct.pack("<2f", *m.uv[i * 2:i * 2 + 2]) for i in range(nverts)), 34962)
    v_jnt = add(b"".join(struct.pack("<4H", *m.joints[i * 4:i * 4 + 4]) for i in range(nverts)), 34962)
    v_wgt = add(b"".join(struct.pack("<4f", *m.weights[i * 4:i * 4 + 4]) for i in range(nverts)), 34962)
    v_mph = add(b"".join(struct.pack("<3f", *m.morph[i * 3:i * 3 + 3]) for i in range(nverts)), 34962)
    v_idx = add(b"".join(struct.pack("<H", i) for i in m.idx), 34963)
    a_pos = acc(v_pos, nverts, 5126, "VEC3",
                [min(m.pos[i::3]) for i in range(3)], [max(m.pos[i::3]) for i in range(3)])
    a_nrm = acc(v_nrm, nverts, 5126, "VEC3")
    a_uv = acc(v_uv, nverts, 5126, "VEC2")
    a_jnt = acc(v_jnt, nverts, 5123, "VEC4")
    a_wgt = acc(v_wgt, nverts, 5126, "VEC4")
    a_mph = acc(v_mph, nverts, 5126, "VEC3",
                [min(m.morph[i::3]) for i in range(3)], [max(m.morph[i::3]) for i in range(3)])
    a_idx = acc(v_idx, len(m.idx), 5123, "SCALAR")

    # Inverse bind matrices: inverse of each joint's rest world translation.
    ibm = []
    for wx, wy, wz in REST:
        ibm.extend((1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                    0.0, 0.0, 1.0, 0.0, -wx, -wy, -wz, 1.0))
    a_ibm = acc(add(b"".join(struct.pack("<16f", *ibm[k:k + 16]) for k in range(0, len(ibm), 16))),
                JOINT_COUNT, 5126, "MAT4")

    # Animatable clip: 9 keys over 2.4 s (key 8 == key 0 for seamless looping).
    times = [round(i * 0.3, 6) for i in range(9)]
    a_times = acc(add(b"".join(struct.pack("<f", t) for t in times)), len(times), 5126,
                  "SCALAR", [0.0], [2.4])
    samplers = []
    channels = []
    for j in range(JOINT_COUNT):
        vals = [c for t in times for c in walk_pose(t)[j]]
        a_val = acc(add(b"".join(struct.pack("<4f", *vals[k:k + 4]) for k in range(0, len(vals), 4))),
                    len(times), 5126, "VEC4")
        si = len(samplers)
        samplers.append({"input": a_times, "output": a_val, "interpolation": "LINEAR"})
        channels.append({"sampler": si, "target": {"node": j, "path": "rotation"}})
    # Hips translation (rest local translation + deterministic walking bob).
    tx = [(JOINTS[0][2][0] + 0.025 * math.sin(2.0 * math.pi * t / 1.2),
           JOINTS[0][2][1] + 0.035 * abs(math.sin(2.0 * math.pi * t / 1.2)),
           JOINTS[0][2][2]) for t in times]
    a_tx = acc(add(b"".join(struct.pack("<3f", *p) for p in tx)), len(times), 5126, "VEC3")
    si = len(samplers)
    samplers.append({"input": a_times, "output": a_tx, "interpolation": "LINEAR"})
    channels.append({"sampler": si, "target": {"node": 0, "path": "translation"}})
    # Morph target weights (breathing / salute accent).
    mw = [0.40 + 0.40 * math.sin(2.0 * math.pi * t / 2.4 - 0.4) for t in times]
    a_mw = acc(add(b"".join(struct.pack("<f", w) for w in mw)), len(times), 5126, "SCALAR")
    si = len(samplers)
    samplers.append({"input": a_times, "output": a_mw, "interpolation": "LINEAR"})
    channels.append({"sampler": si, "target": {"node": MESH_NODE, "path": "weights"}})

    images = atlas_pngs(128)
    img_views = [add(png) for png in images]
    nodes = [{"name": name, "translation": list(t)} for name, _, t in JOINTS]
    for j, (_, parent, _) in enumerate(JOINTS):
        if parent >= 0:
            nodes[parent].setdefault("children", []).append(j)
    # Attach the skinned mesh to the hips joint so it inherits root motion.
    nodes[0]["children"].append(MESH_NODE)
    nodes.append({"name": "keeper_guardian", "mesh": 0, "skin": 0})
    doc = {
        "asset": {"version": "2.0", "generator": "blood3d.showcase.generate_keeper"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": nodes,
        "skins": [{"inverseBindMatrices": a_ibm, "joints": list(range(JOINT_COUNT)), "skeleton": 0}],
        "meshes": [{
            "name": "keeper_guardian_mesh",
            "weights": [0.4],
            "primitives": [{
                "attributes": {
                    "POSITION": a_pos, "NORMAL": a_nrm, "TEXCOORD_0": a_uv,
                    "JOINTS_0": a_jnt, "WEIGHTS_0": a_wgt,
                },
                "targets": [{"POSITION": a_mph}],
                "indices": a_idx,
                "material": 0,
                "mode": 4,
            }],
        }],
        "materials": [{
            "name": "keeper_atlas_pbr",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicRoughnessTexture": {"index": 2},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": 1},
            "occlusionTexture": {"index": 2},
            "emissiveTexture": {"index": 3},
            "emissiveFactor": [0.0, 0.0, 0.0],
        }],
        "textures": [{"sampler": 0, "source": i} for i in range(4)],
        "samplers": [{"magFilter": 9729, "minFilter": 9987,
                      "wrapS": 10497, "wrapT": 10497}],
        "images": [{"bufferView": iv, "mimeType": "image/png"} for iv in img_views],
        "animations": [{
            "name": "KeeperWalk",
            "samplers": samplers,
            "channels": channels,
        }],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    raw_json = json.dumps(doc, separators=(",", ":"), sort_keys=True).encode("utf-8")
    json_bytes = raw_json + b" " * ((4 - len(raw_json) % 4) % 4)
    while len(blob) % 4:
        blob.append(0)
    total = 12 + 8 + len(json_bytes) + 8 + len(blob)
    return (struct.pack("<4sII", b"glTF", 2, total)
            + struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
            + struct.pack("<I4s", len(blob), b"BIN\x00") + bytes(blob))


if __name__ == "__main__":
    import hashlib
    from pathlib import Path

    out = Path(__file__).resolve().parent / "assets" / "keeper.glb"
    data = build()
    out.write_bytes(data)
    print(f"{out.name}: {len(data)} B sha256={hashlib.sha256(data).hexdigest()}")
