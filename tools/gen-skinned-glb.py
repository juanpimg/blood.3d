#!/usr/bin/env python3
"""Builds a minimal reproducible animated/skinned/morph GLB 2.0 fixture.

The fixture is generated locally (no network, no hand-edited binary blobs) and
is used by M18a tests for `cherry3d.loaders.gltf` and CPU deformation:
  - 2 bones: root (0, 0, 0) and tip (0, 1, 0)
  - 1 quad/box-like prism with 6 vertices (POSITION, NORMAL, JOINTS_0, WEIGHTS_0)
  - 1 morph target on POSITION (lifts the top vertices by +0.5 on Y)
  - 1 skin referencing both joints with explicit inverseBindMatrices
  - 1 animation clip with LINEAR translation, STEP scale, CUBICSPLINE rotation
    and LINEAR morph weights

Usage: python3 tools/gen-skinned-glb.py OUT.glb
"""
import json
import struct
import sys


def pad4(b):
    return b + b"\x00" * ((4 - len(b) % 4) % 4)


def mat4_translate(tx, ty, tz):
    # Column-major glTF mat4
    return (
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        tx, ty, tz, 1.0,
    )


def build():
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

    # 6 vertices forming a 2-segment vertical ribbon (2 triangles per segment).
    positions = [
        (-0.5, 0.0, 0.0), (0.5, 0.0, 0.0),
        (-0.5, 1.0, 0.0), (0.5, 1.0, 0.0),
        (-0.5, 2.0, 0.0), (0.5, 2.0, 0.0),
    ]
    normals = [(0.0, 0.0, 1.0)] * 6
    joints = [
        (0, 0, 0, 0), (0, 0, 0, 0),
        (0, 1, 0, 0), (0, 1, 0, 0),
        (1, 0, 0, 0), (1, 0, 0, 0),
    ]
    weights = [
        (1.0, 0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0),
        (0.5, 0.5, 0.0, 0.0), (0.5, 0.5, 0.0, 0.0),
        (1.0, 0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0),
    ]
    morph_pos = [
        (0.0, 0.0, 0.0), (0.0, 0.0, 0.0),
        (0.0, 0.25, 0.0), (0.0, 0.25, 0.0),
        (0.0, 0.5, 0.0), (0.0, 0.5, 0.0),
    ]
    indices = [
        0, 1, 3, 0, 3, 2,
        2, 3, 5, 2, 5, 4,
    ]

    # Inverse bind matrices for joint 0 (at origin) and joint 1 (at y=1).
    ibm = [
        mat4_translate(0.0, 0.0, 0.0),
        mat4_translate(0.0, -1.0, 0.0),
    ]

    # Animation samplers
    times_lin = [0.0, 1.0]
    trans_vals = [(0.0, 1.0, 0.0), (1.0, 1.0, 0.0)]
    scale_vals = [(1.0, 1.0, 1.0), (1.5, 1.5, 1.5)]
    # CUBICSPLINE rotation: (in_tangent, value, out_tangent) per key (vec4)
    rot_cubic = [
        (0.0, 0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0), (0.0, 0.0, 0.0, 0.0),
        (0.0, 0.0, 0.0, 0.0), (0.0, 0.0, 0.70710677, 0.70710677), (0.0, 0.0, 0.0, 0.0),
    ]
    morph_vals = [0.0, 1.0]

    v_pos = add(b"".join(struct.pack("<3f", *p) for p in positions), 34962)
    v_nrm = add(b"".join(struct.pack("<3f", *n) for n in normals), 34962)
    v_jnt = add(b"".join(struct.pack("<4H", *j) for j in joints), 34962)
    v_wgt = add(b"".join(struct.pack("<4f", *w) for w in weights), 34962)
    v_mpos = add(b"".join(struct.pack("<3f", *p) for p in morph_pos), 34962)
    v_idx = add(b"".join(struct.pack("<H", i) for i in indices), 34963)
    v_ibm = add(b"".join(struct.pack("<16f", *m) for m in ibm))
    v_t = add(b"".join(struct.pack("<f", t) for t in times_lin))
    v_tr = add(b"".join(struct.pack("<3f", *p) for p in trans_vals))
    v_sc = add(b"".join(struct.pack("<3f", *s) for s in scale_vals))
    v_rot = add(b"".join(struct.pack("<4f", *q) for q in rot_cubic))
    v_mw = add(b"".join(struct.pack("<f", w) for w in morph_vals))

    accessors = [
        # 0: POSITION
        {"bufferView": v_pos, "componentType": 5126, "count": 6, "type": "VEC3",
         "min": [-0.5, 0.0, 0.0], "max": [0.5, 2.0, 0.0]},
        # 1: NORMAL
        {"bufferView": v_nrm, "componentType": 5126, "count": 6, "type": "VEC3"},
        # 2: JOINTS_0 (UNSIGNED_SHORT)
        {"bufferView": v_jnt, "componentType": 5123, "count": 6, "type": "VEC4"},
        # 3: WEIGHTS_0 (FLOAT)
        {"bufferView": v_wgt, "componentType": 5126, "count": 6, "type": "VEC4"},
        # 4: morph target POSITION delta
        {"bufferView": v_mpos, "componentType": 5126, "count": 6, "type": "VEC3",
         "min": [0.0, 0.0, 0.0], "max": [0.0, 0.5, 0.0]},
        # 5: indices
        {"bufferView": v_idx, "componentType": 5123, "count": len(indices), "type": "SCALAR"},
        # 6: inverseBindMatrices
        {"bufferView": v_ibm, "componentType": 5126, "count": 2, "type": "MAT4"},
        # 7: animation times
        {"bufferView": v_t, "componentType": 5126, "count": 2, "type": "SCALAR",
         "min": [0.0], "max": [1.0]},
        # 8: translation values
        {"bufferView": v_tr, "componentType": 5126, "count": 2, "type": "VEC3"},
        # 9: scale values
        {"bufferView": v_sc, "componentType": 5126, "count": 2, "type": "VEC3"},
        # 10: rotation cubic spline values (6 VEC4 = 2 keys * 3)
        {"bufferView": v_rot, "componentType": 5126, "count": 6, "type": "VEC4"},
        # 11: morph weights values
        {"bufferView": v_mw, "componentType": 5126, "count": 2, "type": "SCALAR"},
    ]

    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0, 2]}],
        "nodes": [
            {"name": "bone_root", "children": [1], "translation": [0.0, 0.0, 0.0]},
            {"name": "bone_tip", "translation": [0.0, 1.0, 0.0]},
            {"name": "ribbon", "mesh": 0, "skin": 0},
        ],
        "skins": [
            {"inverseBindMatrices": 6, "joints": [0, 1], "skeleton": 0},
        ],
        "meshes": [
            {
                "name": "ribbon_mesh",
                "weights": [0.25],
                "primitives": [{
                    "attributes": {
                        "POSITION": 0,
                        "NORMAL": 1,
                        "JOINTS_0": 2,
                        "WEIGHTS_0": 3,
                    },
                    "targets": [
                        {"POSITION": 4},
                    ],
                    "indices": 5,
                    "mode": 4,
                }],
            },
        ],
        "animations": [
            {
                "name": "bend",
                "samplers": [
                    {"input": 7, "output": 8, "interpolation": "LINEAR"},
                    {"input": 7, "output": 9, "interpolation": "STEP"},
                    {"input": 7, "output": 10, "interpolation": "CUBICSPLINE"},
                    {"input": 7, "output": 11, "interpolation": "LINEAR"},
                ],
                "channels": [
                    {"sampler": 0, "target": {"node": 1, "path": "translation"}},
                    {"sampler": 1, "target": {"node": 1, "path": "scale"}},
                    {"sampler": 2, "target": {"node": 1, "path": "rotation"}},
                    {"sampler": 3, "target": {"node": 2, "path": "weights"}},
                ],
            },
        ],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": views,
        "accessors": accessors,
    }

    raw_json = json.dumps(doc, separators=(",", ":")).encode()
    json_bytes = raw_json + b" " * ((4 - len(raw_json) % 4) % 4)
    bin_bytes = pad4(bytes(blob))
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = bytearray()
    out += struct.pack("<4sII", b"glTF", 2, total)
    out += struct.pack("<I4s", len(json_bytes), b"JSON")
    out += json_bytes
    out += struct.pack("<I4s", len(bin_bytes), b"BIN\x00")
    out += bin_bytes
    return bytes(out)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "pkg/cherry3d/loaders/gltf/corpus/skinned.glb"
    data = build()
    with open(out, "wb") as f:
        f.write(data)
    print(f"{out}: {len(data)} bytes")


if __name__ == "__main__":
    main()
