#!/usr/bin/env python3
"""Deterministic procedural assets for the «El taller del faro» showcase.

Generates two small GLB files with no external downloads:

* ``assets/fresnel_lantern.glb`` — brass lighthouse lantern with faceted
  Fresnel rings, radial ribs, iron pedestal, emissive amber core and an
  embedded 64x64 procedural brushed-brass PNG base-color texture.
* ``assets/keeper.glb`` — copy of the CC0-style procedural skinned/animated
  glTF fixture from ``pkg/blood3d/loaders/gltf/corpus/skinned.glb``.

Every byte is a function of fixed constants only; rerunning produces the exact
same SHA-256 digests recorded in ``films/showcase/AGENTS.md``.
"""
from __future__ import annotations

import hashlib
import math
import shutil
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
WORKSPACE = ROOT.parents[1]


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


def brushed_brass_png(size: int = 64) -> bytes:
    px = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            streak = ((x * 37 + y * 11) % 19) / 19.0
            band = 0.5 + 0.5 * math.sin((y + 0.6 * math.sin(x * 0.25)) * 0.45)
            r = int(135 + 68 * band + 18 * streak)
            g = int(96 + 58 * band + 14 * streak)
            b = int(38 + 30 * band + 8 * streak)
            at = (y * size + x) * 4
            px[at:at + 4] = bytes((min(r, 255), min(g, 255), min(b, 255), 255))
    return png_rgba(size, size, px)


class Mesh:
    def __init__(self) -> None:
        self.pos: list[float] = []
        self.norm: list[float] = []
        self.uv: list[float] = []
        self.idx: list[int] = []

    def tri(self, a, b, c, uv_a=(0.0, 0.0), uv_b=(1.0, 0.0), uv_c=(0.5, 1.0)):
        ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        n = (nx / ln, ny / ln, nz / ln)
        base = len(self.pos) // 3
        for p, uv in ((a, uv_a), (b, uv_b), (c, uv_c)):
            self.pos.extend(p)
            self.norm.extend(n)
            self.uv.extend(uv)
        self.idx.extend((base, base + 1, base + 2))

    def quad(self, a, b, c, d):
        self.tri(a, b, c, (0.0, 0.0), (1.0, 0.0), (1.0, 1.0))
        self.tri(a, c, d, (0.0, 0.0), (1.0, 1.0), (0.0, 1.0))

    def cylinder(self, r0: float, r1: float, y0: float, y1: float,
                 sides: int, uv_scale: float = 1.0):
        for i in range(sides):
            a0 = 2 * math.pi * i / sides
            a1 = 2 * math.pi * (i + 1) / sides
            p00 = (r0 * math.cos(a0), y0, r0 * math.sin(a0))
            p10 = (r0 * math.cos(a1), y0, r0 * math.sin(a1))
            p11 = (r1 * math.cos(a1), y1, r1 * math.sin(a1))
            p01 = (r1 * math.cos(a0), y1, r1 * math.sin(a0))
            u0, u1 = i / sides * uv_scale, (i + 1) / sides * uv_scale
            self.tri(p00, p10, p11, (u0, 0.0), (u1, 0.0), (u1, 1.0))
            self.tri(p00, p11, p01, (u0, 0.0), (u1, 1.0), (u0, 1.0))
            if r0 > 0.0001:
                self.tri((0.0, y0, 0.0), p10, p00)
            if r1 > 0.0001:
                self.tri((0.0, y1, 0.0), p01, p11)

    def torus(self, radius: float, tube: float, y: float,
              major: int = 24, minor: int = 8):
        for i in range(major):
            t0 = 2 * math.pi * i / major
            t1 = 2 * math.pi * (i + 1) / major
            for j in range(minor):
                s0 = 2 * math.pi * j / minor
                s1 = 2 * math.pi * (j + 1) / minor

                def p(t, s):
                    rr = radius + tube * math.cos(s)
                    return (rr * math.cos(t), y + tube * math.sin(s), rr * math.sin(t))

                self.quad(p(t0, s0), p(t1, s0), p(t1, s1), p(t0, s1))

    def sphere(self, cx, cy, cz, radius, majors: int = 10, minors: int = 6):
        def p(t, s):
            return (cx + radius * math.sin(s) * math.cos(t),
                    cy + radius * math.cos(s),
                    cz + radius * math.sin(s) * math.sin(t))
        for i in range(majors):
            t0 = 2 * math.pi * i / majors
            t1 = 2 * math.pi * (i + 1) / majors
            for j in range(minors):
                s0 = math.pi * j / minors
                s1 = math.pi * (j + 1) / minors
                a, b, c, d = p(t0, s0), p(t1, s0), p(t1, s1), p(t0, s1)
                if j > 0:
                    self.tri(a, b, c)
                if j + 1 < minors:
                    self.tri(a, c, d)

    def box(self, cx, cy, cz, sx, sy, sz):
        x0, x1 = cx - sx / 2, cx + sx / 2
        y0, y1 = cy - sy / 2, cy + sy / 2
        z0, z1 = cz - sz / 2, cz + sz / 2
        v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        for a, b, c, d in ((0, 1, 2, 3), (5, 4, 7, 6), (4, 0, 3, 7),
                           (1, 5, 6, 2), (3, 2, 6, 7), (4, 5, 1, 0)):
            self.quad(v[a], v[b], v[c], v[d])


def pack_glb(meshes, materials, images=None, samplers=None, textures=None,
             names=None):
    """Packs (Mesh, material_index) pairs and optional PNG textures into GLB."""
    bin_buf = bytearray()
    views = []
    accessors = []
    primitives = []

    def add_view(data: bytes, target: int):
        while len(bin_buf) % 4:
            bin_buf.append(0)
        offset = len(bin_buf)
        bin_buf.extend(data)
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target:
            view["target"] = target
        views.append(view)
        return len(views) - 1

    def add_accessor(view: int, count: int, ctype: int, kind: str,
                     mn=None, mx=None):
        acc = {"bufferView": view, "componentType": ctype, "count": count, "type": kind}
        if mn is not None:
            acc["min"] = mn
            acc["max"] = mx
        accessors.append(acc)
        return len(accessors) - 1

    for idx, (mesh, material) in enumerate(meshes):
        nv = len(mesh.pos) // 3
        pos = struct.pack("<%df" % len(mesh.pos), *mesh.pos)
        nrm = struct.pack("<%df" % len(mesh.norm), *mesh.norm)
        uv = struct.pack("<%df" % len(mesh.uv), *mesh.uv)
        idx_bytes = struct.pack("<%dH" % len(mesh.idx), *mesh.idx)
        mn = [min(mesh.pos[i::3]) for i in range(3)]
        mx = [max(mesh.pos[i::3]) for i in range(3)]
        pv = add_view(pos, 34962)
        nv_ = add_view(nrm, 34962)
        uv_ = add_view(uv, 34962)
        iv = add_view(idx_bytes, 34963)
        pa = add_accessor(pv, nv, 5126, "VEC3", mn, mx)
        na = add_accessor(nv_, nv, 5126, "VEC3")
        ua = add_accessor(uv_, nv, 5126, "VEC2")
        ia = add_accessor(iv, len(mesh.idx), 5123, "SCALAR")
        primitives.append({"attributes": {"POSITION": pa, "NORMAL": na,
                                          "TEXCOORD_0": ua},
                           "indices": ia, "material": material})

    for png in (images or []):
        add_view(png, 0)
    while len(bin_buf) % 4:
        bin_buf.append(0)

    doc = {
        "asset": {"version": "2.0", "generator": "blood3d.showcase.generate_assets"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(primitives)))}],
        "nodes": [{"mesh": i, "name": n} for i, n in enumerate(
            names or ["mesh_%d" % i for i in range(len(primitives))])],
        "meshes": [{"primitives": [p]} for p in primitives],
        "materials": materials,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    if textures is not None:
        doc["textures"] = textures
        doc["samplers"] = samplers
        doc["images"] = [{"bufferView": len(views) - len(images) + i,
                          "mimeType": "image/png"}
                         for i in range(len(images))]
    json_bytes = json_dumps_compact(doc).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    return (struct.pack("<4sII", b"glTF", 2, total)
            + struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
            + struct.pack("<I4s", len(bin_buf), b"BIN\x00") + bytes(bin_buf))


def build_lantern() -> bytes:
    brass = Mesh()
    iron = Mesh()
    glass = Mesh()
    core = Mesh()

    # Iron plinth and stepped collar.
    iron.cylinder(0.82, 0.92, 0.00, 0.16, 12)
    iron.cylinder(0.70, 0.78, 0.16, 0.34, 12)
    iron.cylinder(0.56, 0.66, 0.34, 0.46, 12)
    iron.cylinder(0.98, 0.98, 2.46, 2.58, 12)
    iron.cylinder(0.55, 0.92, 2.58, 2.82, 12)
    iron.cylinder(0.08, 0.22, 2.82, 3.08, 8)

    # Eight radial brass ribs and two ornamental hoops.
    for i in range(8):
        a = 2 * math.pi * i / 8
        brass.box(0.86 * math.cos(a), 1.46, 0.86 * math.sin(a), 0.09, 1.98, 0.09)
        brass.box(0.93 * math.cos(a), 0.48, 0.93 * math.sin(a), 0.12, 0.10, 0.12)
        brass.box(0.93 * math.cos(a), 2.44, 0.93 * math.sin(a), 0.12, 0.10, 0.12)
    brass.torus(0.87, 0.055, 0.50, 16, 5)
    brass.torus(0.87, 0.055, 2.42, 16, 5)
    brass.torus(0.72, 0.045, 1.46, 16, 5)

    # Faceted Fresnel lens rings (glass) around the amber core.
    for k in range(5):
        y = 0.74 + k * 0.36
        r = 0.60 + 0.18 * math.sin(math.pi * (k + 0.5) / 5)
        glass.torus(r, 0.085, y, 16, 5)

    # Emissive lantern flame core.
    core.cylinder(0.10, 0.28, 0.62, 1.20, 12)
    core.cylinder(0.28, 0.14, 1.20, 1.82, 12)
    core.cylinder(0.14, 0.02, 1.82, 2.06, 12)

    png = brushed_brass_png(64)
    return pack_glb(
        [(brass, 0), (iron, 1), (glass, 2), (core, 3)],
        [
            {"name": "brushed_brass", "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicFactor": 0.92, "roughnessFactor": 0.28}},
            {"name": "aged_iron", "pbrMetallicRoughness": {
                "baseColorFactor": [0.16, 0.17, 0.20, 1.0],
                "metallicFactor": 0.72, "roughnessFactor": 0.62}},
            {"name": "fresnel_glass", "alphaMode": "BLEND",
             "doubleSided": True, "emissiveFactor": [0.28, 0.13, 0.03],
             "pbrMetallicRoughness": {
                "baseColorFactor": [0.95, 0.58, 0.22, 0.34],
                "metallicFactor": 0.05, "roughnessFactor": 0.10}},
            {"name": "flame", "emissiveFactor": [1.0, 0.62, 0.18],
             "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 0.75, 0.35, 1.0],
                "metallicFactor": 0.0, "roughnessFactor": 0.35}},
        ],
        images=[png],
        samplers=[{"magFilter": 9729, "minFilter": 9987,
                   "wrapS": 10497, "wrapT": 10497}],
        textures=[{"sampler": 0, "source": 0}],
        names=("brass_ribs", "iron_plinth", "fresnel_glass", "flame_core"),
    )


def build_keeper() -> bytes:
    """Stylized lighthouse keeper figurine with coat, cap, arms and a hand lamp."""
    coat = Mesh()
    skin = Mesh()
    brass = Mesh()
    flame = Mesh()

    # Tapered dark wool coat and belt.
    coat.cylinder(0.26, 0.44, 0.36, 1.30, 12)
    coat.cylinder(0.46, 0.46, 0.30, 0.38, 12)
    # Boots and shoulders.
    coat.box(-0.16, 0.18, 0.0, 0.20, 0.36, 0.28)
    coat.box(0.16, 0.18, 0.0, 0.20, 0.36, 0.28)
    coat.box(0.0, 1.28, 0.0, 0.64, 0.22, 0.34)
    # Left arm down, right arm raised toward the lantern.
    coat.box(-0.40, 0.96, 0.02, 0.16, 0.62, 0.18)
    coat.box(0.40, 1.06, 0.14, 0.16, 0.56, 0.18)
    # Head and captain cap.
    skin.sphere(0.0, 1.56, 0.0, 0.19, 10, 6)
    coat.cylinder(0.23, 0.23, 1.68, 1.80, 12)
    coat.box(0.0, 1.68, 0.22, 0.44, 0.05, 0.24)
    # Small brass hand lamp with warm emissive wick.
    brass.cylinder(0.08, 0.10, 0.62, 0.86, 8)
    brass.cylinder(0.10, 0.04, 0.86, 0.96, 8)
    flame.sphere(0.0, 0.78, 0.0, 0.055, 6, 4)
    # Translate the hand lamp to the keeper's right hand.
    for m, ox, oy, oz in ((brass, 0.48, 0.74, 0.22), (flame, 0.48, 0.74, 0.22)):
        for i in range(0, len(m.pos), 3):
            m.pos[i] += ox
            m.pos[i + 1] += oy
            m.pos[i + 2] += oz

    return pack_glb(
        [(coat, 0), (skin, 1), (brass, 2), (flame, 3)],
        [
            {"name": "wool_coat", "pbrMetallicRoughness": {
                "baseColorFactor": [0.09, 0.13, 0.22, 1.0],
                "metallicFactor": 0.0, "roughnessFactor": 0.92}},
            {"name": "skin", "pbrMetallicRoughness": {
                "baseColorFactor": [0.72, 0.52, 0.40, 1.0],
                "metallicFactor": 0.0, "roughnessFactor": 0.75}},
            {"name": "brass_lamp", "pbrMetallicRoughness": {
                "baseColorFactor": [0.78, 0.56, 0.22, 1.0],
                "metallicFactor": 0.85, "roughnessFactor": 0.32}},
            {"name": "wick", "emissiveFactor": [1.0, 0.65, 0.22],
             "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 0.8, 0.4, 1.0],
                "metallicFactor": 0.0, "roughnessFactor": 0.3}},
        ],
        names=("keeper_coat", "keeper_head", "hand_lamp", "wick"),
    )


def json_dumps_compact(obj) -> str:
    import json
    return json.dumps(obj, separators=(",", ":"), sort_keys=True)


def synth_wav(duration_s: float = 8.0, rate: int = 44100) -> bytes:
    """Deterministic L11-style offline soundtrack: drone, bell chimes, sea air."""
    import array
    n = int(duration_s * rate)
    state = 20261225
    lp = 0.0
    pcm = array.array("h")
    for i in range(n):
        t = i / rate
        # LCG noise, one-pole low-passed into a slow sea/wind bed.
        state = (1103515245 * state + 12345) & 0x7FFFFFFF
        white = (state / 0x3FFFFFFF) - 1.0
        lp = lp * 0.996 + white * 0.004
        swell = 0.55 + 0.45 * math.sin(2 * math.pi * 0.125 * t - 0.5)
        drone = (0.24 * math.sin(2 * math.pi * 98.0 * t)
                 + 0.15 * math.sin(2 * math.pi * 146.83 * t + 0.3)
                 + 0.08 * math.sin(2 * math.pi * 196.0 * t + 0.7)) * swell
        bell = 0.0
        for hit, freq in ((0.25, 392.0), (2.60, 587.33), (5.40, 783.99)):
            dt = t - hit
            if 0.0 <= dt < 2.4:
                env = math.exp(-dt * 1.9) * min(1.0, dt * 80.0)
                bell += env * (0.18 * math.sin(2 * math.pi * freq * dt)
                               + 0.08 * math.sin(2 * math.pi * freq * 2.01 * dt)
                               + 0.03 * math.sin(2 * math.pi * freq * 3.98 * dt))
        fade_in = min(1.0, t / 0.35)
        fade_out = min(1.0, (duration_s - t) / 0.85)
        v = (drone + bell + 0.55 * lp) * fade_in * fade_out
        s = max(-1.0, min(1.0, v))
        pcm.append(int(round(s * 32767)))
    data = pcm.tobytes()
    header = struct.pack("<4sI4s4sIHHIIHH", b"RIFF", 36 + len(data), b"WAVE",
                         b"fmt ", 16, 1, 1, rate, rate * 2, 2, 16)
    header += struct.pack("<4sI", b"data", len(data))
    return header + data


def main() -> int:
    ASSETS.mkdir(parents=True, exist_ok=True)
    lantern = build_lantern()
    (ASSETS / "fresnel_lantern.glb").write_bytes(lantern)
    (ASSETS / "keeper.glb").write_bytes(build_keeper())
    (ASSETS / "workshop_theme.wav").write_bytes(synth_wav())
    for name in ("fresnel_lantern.glb", "keeper.glb", "workshop_theme.wav"):
        data = (ASSETS / name).read_bytes()
        print(f"{name}: {len(data)} B sha256={hashlib.sha256(data).hexdigest()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
