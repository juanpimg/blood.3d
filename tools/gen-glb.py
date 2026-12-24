#!/usr/bin/env python3
"""Builds the glTF corpus used by the loader tests and the browser comparison.

Everything is generated here so the corpus is reproducible with no network and
no binary blob in the repository: run this script and you get `grid.glb`.

`grid.glb` is a GLB 2.0 with:
  - one shared cube mesh (POSITION, NORMAL, TEXCOORD_0, indices)
  - `count` nodes in a grid, each a child of the root, with a translation
  - one PBR material with a baseColorFactor
  - one `KHR_lights_punctual` directional light
  - an embedded buffer, no external files

Usage: python3 tools/gen-glb.py OUT.glb [count] [cols]
"""
import json
import struct
import sys
import zlib

CUBE_POS = [
    (-0.5, -0.5, -0.5), (0.5, -0.5, -0.5), (0.5, 0.5, -0.5), (-0.5, 0.5, -0.5),
    (-0.5, -0.5, 0.5), (0.5, -0.5, 0.5), (0.5, 0.5, 0.5), (-0.5, 0.5, 0.5),
]
CUBE_NRM = [
    (0, 0, -1), (0, 0, -1), (0, 0, -1), (0, 0, -1),
    (0, 0, 1), (0, 0, 1), (0, 0, 1), (0, 0, 1),
]
CUBE_UV = [
    (0, 0), (1, 0), (1, 1), (0, 1),
    (0, 0), (1, 0), (1, 1), (0, 1),
]
CUBE_IDX = [
    0, 1, 2, 0, 2, 3,   # back
    4, 6, 5, 4, 7, 6,   # front
    0, 4, 5, 0, 5, 1,   # bottom
    3, 2, 6, 3, 6, 7,   # top
    1, 5, 6, 1, 6, 2,   # right
    0, 3, 7, 0, 7, 4,   # left
]


def png_checker(size=64, cells=8, a=(232, 196, 140), b=(178, 138, 92)):
    """A minimal RGB PNG: IHDR, one IDAT and IEND, no external deps."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF))

    raw = bytearray()
    cell = max(1, size // cells)
    for y in range(size):
        raw.append(0)  # filter: none
        for x in range(size):
            c = b if (((x // cell) + (y // cell)) % 2) else a
            raw += bytes(c)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def pad4(b):
    return b + b"\x00" * ((4 - len(b) % 4) % 4)


def build(count, cols, step=1.6):
    blob = bytearray()
    views = []

    def add(data, target=None):
        off = len(blob)
        blob.extend(pad4(data))
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            v["target"] = target
        views.append(v)
        return len(views) - 1

    pos = b"".join(struct.pack("<3f", *p) for p in CUBE_POS)
    nrm = b"".join(struct.pack("<3f", *n) for n in CUBE_NRM)
    uv = b"".join(struct.pack("<2f", *t) for t in CUBE_UV)
    idx = b"".join(struct.pack("<H", i) for i in CUBE_IDX)

    v_pos = add(pos, 34962)
    v_nrm = add(nrm, 34962)
    v_uv = add(uv, 34962)
    v_idx = add(idx, 34963)

    png = png_checker()
    v_png = add(png)

    accessors = [
        # `min` and `max` are REQUIRED for POSITION: without them three.js
        # cannot compute bounds and frames the camera inside the mesh.
        {"bufferView": v_pos, "componentType": 5126, "count": len(CUBE_POS), "type": "VEC3",
         "min": [-0.5, -0.5, -0.5], "max": [0.5, 0.5, 0.5]},
        {"bufferView": v_nrm, "componentType": 5126, "count": len(CUBE_NRM), "type": "VEC3"},
        {"bufferView": v_uv, "componentType": 5126, "count": len(CUBE_UV), "type": "VEC2"},
        {"bufferView": v_idx, "componentType": 5123, "count": len(CUBE_IDX), "type": "SCALAR"},
    ]

    half_w = (cols - 1) * 0.5
    rows = (count + cols - 1) // cols
    half_h = (rows - 1) * 0.5
    nodes = []
    for i in range(count):
        cx, cz = i % cols, i // cols
        nodes.append({
            "mesh": 0,
            "translation": [
                round((cx - half_w) * step, 4),
                round(0.4 if cz % 2 == 0 else 1.0, 4),
                round((cz - half_h) * step, 4),
            ],
        })
    # A nested group with its own transform: proves the loader composes
    # parent * local and not just the local TRS.
    group = len(nodes)
    nodes.append({"children": [0], "translation": [10.0, 0.0, 0.0],
                  "scale": [2.0, 2.0, 2.0]})
    nodes.append({"children": [group, *range(1, count)]})
    root = len(nodes) - 1

    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [root]}],
                "nodes": nodes,
        "meshes": [{
            "primitives": [{
                "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                "indices": 3,
                "material": 0,
                "mode": 4,
            }],
        }],
        "materials": [{
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.85, 0.45, 0.2, 1.0],
                "metallicFactor": 0.0,
                "roughnessFactor": 0.6,
                "baseColorTexture": {"index": 0},
            },
        }],
        "images": [{"bufferView": v_png, "mimeType": "image/png"}],
        "samplers": [{"magFilter": 9728, "minFilter": 9728}],
        "textures": [{"source": 0, "sampler": 0}],
        "extensions": {
            "KHR_lights_punctual": {
                "lights": [{
                    "type": "directional",
                    "color": [1.0, 1.0, 1.0],
                    "intensity": 1.0
                }],
            },
        },
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": views,
        "accessors": accessors
    }

    raw_json = json.dumps(doc, separators=(",", ":")).encode()
    # GLB pads the JSON chunk with spaces and the BIN chunk with zeros.
    json_bytes = raw_json + b" " * ((4 - len(raw_json) % 4) % 4)
    bin_bytes = pad4(bytes(blob))
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = bytearray()
    out += struct.pack("<4sII", b"glTF", 2, total)
    out += struct.pack("<I4s", len(json_bytes), b"JSON")
    out += json_bytes
    out += struct.pack("<I4s", len(bin_bytes), b"BIN\x00")
    out += bin_bytes
    return bytes(out), len(accessors), len(nodes)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "grid.glb"
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 300
    cols = int(sys.argv[3]) if len(sys.argv) > 3 else 20
    data, nacc, nnodes = build(count, cols)
    with open(out, "wb") as f:
        f.write(data)
    print(f"{out}: {len(data)} bytes, {count} meshes, {nnodes} nodes, {nacc} accessors")


if __name__ == "__main__":
    main()
