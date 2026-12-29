#!/usr/bin/env python3
"""Builds two deterministic multi-primitive glTF 2.0 GLB fixtures (no network).

Used by `multi_prim_tests.blood` in `cherry3d.loaders.gltf`:

  - `multi_primitives.glb`: one node with TRS and a mesh with two primitives
    (red triangle, 3 vertices / 1 triangle; blue quad, 4 vertices / 2 triangles),
    each with its own PBR material.
  - `multi_skinned.glb`: one skinned node with TRS and a mesh with two
    primitives, both carrying JOINTS_0/WEIGHTS_0 and one morph target, plus a
    skin over two joints and an animation with a `weights` channel.

Regenerate both from the repository root:

    python3 pkg/cherry3d/loaders/gltf/corpus/gen_multi_prim.py
"""
import json
import struct
import sys
from pathlib import Path


def pad4(data):
    return data + b"\x00" * ((4 - len(data) % 4) % 4)


def glb(doc, blob):
    raw_json = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    json_bytes = raw_json + b" " * ((4 - len(raw_json) % 4) % 4)
    bin_bytes = pad4(blob)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = bytearray()
    out += struct.pack("<4sII", b"glTF", 2, total)
    out += struct.pack("<I4s", len(json_bytes), b"JSON")
    out += json_bytes
    out += struct.pack("<I4s", len(bin_bytes), b"BIN\x00")
    out += bin_bytes
    return bytes(out)


def pack(blob, views, data, target=None):
    off = len(blob)
    blob.extend(pad4(data))
    views.append({"buffer": 0, "byteOffset": off, "byteLength": len(data)})
    if target is not None:
        views[-1]["target"] = target
    return len(views) - 1


def floats(values):
    return b"".join(struct.pack("<f", float(v)) for v in values)


def vec3(values):
    return b"".join(struct.pack("<3f", *v) for v in values)


def vec4(values):
    return b"".join(struct.pack("<4f", *v) for v in values)


def u16(values):
    return b"".join(struct.pack("<H", v) for v in values)


def u16x4(values):
    return b"".join(struct.pack("<4H", *v) for v in values)


def mat4_translate(tx, ty, tz):
    return (
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        tx, ty, tz, 1.0,
    )


def triangle_prim():
    positions = [(0.0, 0.0, 0.0), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0)]
    normals = [(0.0, 0.0, 1.0)] * 3
    uvs = [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0)]
    indices = [0, 1, 2]
    return positions, normals, uvs, indices


def quad_prim():
    positions = [
        (2.0, 0.0, 0.0), (3.0, 0.0, 0.0),
        (2.0, 1.0, 0.0), (3.0, 1.0, 0.0),
    ]
    normals = [(0.0, 0.0, 1.0)] * 4
    uvs = [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (1.0, 1.0)]
    indices = [0, 1, 3, 0, 3, 2]
    return positions, normals, uvs, indices


def build_multi_primitives():
    blob = bytearray()
    views = []
    accessors = []

    def acc(data, component_type, count, kind, extra=None, target=None):
        v = pack(blob, views, data, target)
        a = {"bufferView": v, "componentType": component_type,
             "count": count, "type": kind}
        if extra:
            a.update(extra)
        accessors.append(a)
        return len(accessors) - 1

    p0, n0, uv0, i0 = triangle_prim()
    p1, n1, uv1, i1 = quad_prim()

    a = {}
    a["p0"] = acc(vec3(p0), 5126, 3, "VEC3",
                  {"min": [0.0, 0.0, 0.0], "max": [1.0, 1.0, 0.0]}, 34962)
    a["n0"] = acc(vec3(n0), 5126, 3, "VEC3", target=34962)
    a["uv0"] = acc(b"".join(struct.pack("<2f", *uv) for uv in uv0),
                   5126, 3, "VEC2", target=34962)
    a["i0"] = acc(u16(i0), 5123, 3, "SCALAR", target=34963)
    a["p1"] = acc(vec3(p1), 5126, 4, "VEC3",
                  {"min": [2.0, 0.0, 0.0], "max": [3.0, 1.0, 0.0]}, 34962)
    a["n1"] = acc(vec3(n1), 5126, 4, "VEC3", target=34962)
    a["uv1"] = acc(b"".join(struct.pack("<2f", *uv) for uv in uv1),
                   5126, 4, "VEC2", target=34962)
    a["i1"] = acc(u16(i1), 5123, 6, "SCALAR", target=34963)

    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{
            "name": "multi",
            "mesh": 0,
            "translation": [1.0, 2.0, 3.0],
            "rotation": [0.0, 0.0, 0.0, 1.0],
            "scale": [2.0, 2.0, 2.0],
        }],
        "materials": [
            {"name": "red", "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 0.0, 0.0, 1.0],
                "metallicFactor": 0.0, "roughnessFactor": 0.5}},
            {"name": "blue", "pbrMetallicRoughness": {
                "baseColorFactor": [0.0, 0.0, 1.0, 1.0],
                "metallicFactor": 0.25, "roughnessFactor": 0.25}},
        ],
        "meshes": [{
            "name": "two_parts",
            "primitives": [
                {"attributes": {"POSITION": a["p0"], "NORMAL": a["n0"],
                                "TEXCOORD_0": a["uv0"]},
                 "indices": a["i0"], "material": 0, "mode": 4},
                {"attributes": {"POSITION": a["p1"], "NORMAL": a["n1"],
                                "TEXCOORD_0": a["uv1"]},
                 "indices": a["i1"], "material": 1, "mode": 4},
            ],
        }],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": views,
        "accessors": accessors,
    }
    return glb(doc, bytes(blob))


def build_multi_skinned():
    blob = bytearray()
    views = []
    accessors = []

    def acc(data, component_type, count, kind, extra=None, target=None):
        v = pack(blob, views, data, target)
        a = {"bufferView": v, "componentType": component_type,
             "count": count, "type": kind}
        if extra:
            a.update(extra)
        accessors.append(a)
        return len(accessors) - 1

    # Two primitives: 3 vertices each, both skinned and morph-targeted.
    p0 = [(0.0, 0.0, 0.0), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0)]
    p1 = [(2.0, 0.0, 0.0), (3.0, 0.0, 0.0), (2.0, 1.0, 0.0)]
    positions = p0 + p1
    normals = [(0.0, 0.0, 1.0)] * 6
    joints = [(0, 1, 0, 0)] * 6
    weights = [(0.5, 0.5, 0.0, 0.0)] * 6
    # Both primitives share the 6-vertex POSITION/JOINTS/WEIGHTS accessors and
    # select disjoint index ranges; morph deltas therefore have 6 entries too.
    morph0 = [(0.0, 0.0, 0.25)] * 3 + [(0.0, 0.0, 0.0)] * 3
    morph1 = [(0.0, 0.0, 0.0)] * 3 + [(0.0, 0.0, 0.5)] * 3
    indices0, indices1 = [0, 1, 2], [3, 4, 5]

    a_pos = acc(vec3(positions), 5126, 6, "VEC3",
                {"min": [0.0, 0.0, 0.0], "max": [3.0, 1.0, 0.0]}, 34962)
    a_nrm = acc(vec3(normals), 5126, 6, "VEC3", target=34962)
    a_jnt = acc(u16x4(joints), 5123, 6, "VEC4", target=34962)
    a_wgt = acc(vec4(weights), 5126, 6, "VEC4", target=34962)
    a_morph0 = acc(vec3(morph0), 5126, 6, "VEC3",
                   {"min": [0.0, 0.0, 0.0], "max": [0.0, 0.0, 0.25]}, 34962)
    a_morph1 = acc(vec3(morph1), 5126, 6, "VEC3",
                   {"min": [0.0, 0.0, 0.0], "max": [0.0, 0.0, 0.5]}, 34962)
    a_i0 = acc(u16(indices0), 5123, 3, "SCALAR", target=34963)
    a_i1 = acc(u16(indices1), 5123, 3, "SCALAR", target=34963)
    ibm = [mat4_translate(0.0, 0.0, 0.0), mat4_translate(0.0, -1.0, 0.0)]
    a_ibm = acc(b"".join(struct.pack("<16f", *m) for m in ibm), 5126, 2, "MAT4")
    a_time = acc(floats([0.0, 1.0]), 5126, 2, "SCALAR",
                 {"min": [0.0], "max": [1.0]})
    a_mw = acc(floats([0.25, 0.75]), 5126, 2, "SCALAR")
    a_tr = acc(vec3([(0.0, 0.0, 0.0), (0.0, 1.0, 0.0)]), 5126, 2, "VEC3")

    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0, 1, 2]}],
        "nodes": [
            {"name": "root_joint", "children": [1]},
            {"name": "tip_joint", "translation": [0.0, 1.0, 0.0]},
            {"name": "skinned_multi", "mesh": 0, "skin": 0,
             "translation": [0.5, 0.0, 0.0]},
        ],
        "skins": [{"inverseBindMatrices": a_ibm, "joints": [0, 1], "skeleton": 0}],
        "meshes": [{
            "name": "two_skinned_parts",
            "weights": [0.25],
            "primitives": [
                {"attributes": {"POSITION": a_pos, "NORMAL": a_nrm,
                                "JOINTS_0": a_jnt, "WEIGHTS_0": a_wgt},
                 "targets": [{"POSITION": a_morph0}],
                 "indices": a_i0, "mode": 4},
                {"attributes": {"POSITION": a_pos, "NORMAL": a_nrm,
                                "JOINTS_0": a_jnt, "WEIGHTS_0": a_wgt},
                 "targets": [{"POSITION": a_morph1}],
                 "indices": a_i1, "mode": 4},
            ],
        }],
        "animations": [{
            "name": "multi_clip",
            "samplers": [
                {"input": a_time, "output": a_tr, "interpolation": "LINEAR"},
                {"input": a_time, "output": a_mw, "interpolation": "LINEAR"},
            ],
            "channels": [
                {"sampler": 0, "target": {"node": 1, "path": "translation"}},
                {"sampler": 1, "target": {"node": 2, "path": "weights"}},
            ],
        }],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": views,
        "accessors": accessors,
    }
    return glb(doc, bytes(blob))


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
    for name, data in [
        ("multi_primitives.glb", build_multi_primitives()),
        ("multi_skinned.glb", build_multi_skinned()),
    ]:
        path = out_dir / name
        path.write_bytes(data)
        print(f"{path}: {len(data)} bytes")


if __name__ == "__main__":
    main()
