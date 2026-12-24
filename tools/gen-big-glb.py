#!/usr/bin/env python3
"""Generates the 256 MiB B-ASSET-PEAK fixture (/tmp/opencode/big.glb).

Spec-valid GLB 2.0 with one primitive:

  * POSITION: 22_369_621 VEC3 float32 = 268_435_452 bytes = 256 MiB exactly
  * min [-0.5, -0.5, -0.5], max [0.5, 0.5, 0.5]
  * a 3-element SCALAR u16 index accessor (indices need not cover all vertices)
  * mode 4 (TRIANGLES), one node, one mesh, one buffer, two bufferViews

Usage: python3 tools/gen-big-glb.py [OUT.glb]
"""
import json
import struct
import sys

VERTEX_COUNT = 22_369_621
POS_BYTES = VERTEX_COUNT * 12  # 268_435_452 = 256 MiB
# One 12-byte vertex record repeated; every component stays in [-0.5, 0.5].
VERTEX = struct.pack("<3f", -0.5, 0.0, 0.5)
INDEX_BYTES = 6  # 3 * u16, padded to 4 bytes -> 8
BIN_LEN = POS_BYTES + 8


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/opencode/big.glb"
    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{
            "primitives": [{
                "attributes": {"POSITION": 0},
                "indices": 1,
                "mode": 4,
            }],
        }],
        "buffers": [{"byteLength": BIN_LEN}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": POS_BYTES, "target": 34962},
            {"buffer": 0, "byteOffset": POS_BYTES, "byteLength": 6, "target": 34963},
        ],
        "accessors": [
            {
                "bufferView": 0, "componentType": 5126, "count": VERTEX_COUNT,
                "type": "VEC3", "min": [-0.5, -0.5, -0.5], "max": [0.5, 0.5, 0.5],
            },
            {
                "bufferView": 1, "componentType": 5123, "count": 3, "type": "SCALAR",
            },
        ],
    }
    raw_json = json.dumps(doc, separators=(",", ":")).encode()
    json_bytes = raw_json + b" " * ((4 - len(raw_json) % 4) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + BIN_LEN

    chunk = VERTEX * (65536 // 12)
    with open(out, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(json_bytes), b"JSON"))
        f.write(json_bytes)
        f.write(struct.pack("<I4s", BIN_LEN, b"BIN\x00"))
        remaining = POS_BYTES
        while remaining >= len(chunk):
            f.write(chunk)
            remaining -= len(chunk)
        if remaining:
            f.write(VERTEX * (remaining // 12))
        f.write(struct.pack("<3H", 0, 1, 2))
        f.write(b"\x00\x00")
    print(f"{out}: {total} bytes, {VERTEX_COUNT} vertices, {POS_BYTES} B POSITION")


if __name__ == "__main__":
    main()
