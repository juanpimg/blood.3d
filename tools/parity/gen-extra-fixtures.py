#!/usr/bin/env python3
"""Deterministic small fixtures shared by Blood tests and three.js r188 reference checks.

Run from the repository root: python3 tools/parity/gen-extra-fixtures.py
"""
import gzip
import json
import os
import struct
import zlib

OUT = "pkg/cherry3d/loaders/formats/extra/fixtures"
os.makedirs(OUT, exist_ok=True)


def write(name, data):
    if isinstance(data, str):
        data = data.encode("utf-8")
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(data)


# XYZ: comment, 3 points without color, 2 points with RGB.
write("points.xyz", """# helix sample
0 0 0
1 0 0
0 1 0
1 2 3 255 0 0
4 5 6 0 128 255
""")


def lzf_compress(data):
    """Minimal LZF compressor emitting literal and back-reference blocks."""
    out = bytearray()
    i = 0
    n = len(data)
    while i < n:
        # Greedy longest match within the previous 8 KiB window (min length 3).
        best_len = 0
        best_off = 0
        lo = max(0, i - 8192)
        for j in range(lo, i):
            l = 0
            while i + l < n and data[j + l] == data[i + l] and l < 264:
                l += 1
            if l >= 3 and l > best_len:
                best_len = l
                best_off = i - j - 1
                if l >= 264:
                    break
        if best_len >= 3:
            copy_len = min(best_len, 264)
            if copy_len <= 8:
                out.append(((copy_len - 2) << 5) | ((best_off >> 8) & 0x1f))
            else:
                out.append((7 << 5) | ((best_off >> 8) & 0x1f))
                out.append(copy_len - 2 - 7)
            out.append(best_off & 0xff)
            i += copy_len
        else:
            chunk = data[i:i + 32]
            out.append(len(chunk) - 1)
            out.extend(chunk)
            i += len(chunk)
    return bytes(out)


# PCD ASCII: x,y,z,rgb,normal_x,normal_y,normal_z,intensity (3 points).
pcd_ascii = """# .PCD v0.7 - Point Cloud Data file format
VERSION 0.7
FIELDS x y z rgb normal_x normal_y normal_z intensity
SIZE 4 4 4 4 4 4 4 4
TYPE F F F U F F F F
COUNT 1 1 1 1 1 1 1 1
WIDTH 3
HEIGHT 1
VIEWPOINT 0 0 0 1 0 0 0
POINTS 3
DATA ascii
0 0 0 16711680 0 0 1 0.25
1 0 0 65280 0 0 1 0.5
0 1 0 255 0 0 1 0.75
"""
write("cloud.pcd", pcd_ascii)

# PCD binary (little endian): x y z F4 + intensity F4, 3 rows.
rows = [(0.0, 0.0, 0.0, 0.25), (1.0, 0.0, 0.0, 0.5), (0.0, 1.0, 0.0, 0.75)]
bin_data = b"".join(struct.pack("<ffff", *r) for r in rows)
pcd_bin_header = """VERSION 0.7
FIELDS x y z intensity
SIZE 4 4 4 4
TYPE F F F F
COUNT 1 1 1 1
WIDTH 3
HEIGHT 1
VIEWPOINT 0 0 0 1 0 0 0
POINTS 3
DATA binary
""".encode("utf-8")
write("cloud_bin.pcd", pcd_bin_header + bin_data)

# PCD binary_compressed: structure-of-arrays with LZF.
field_bytes = []
for col in range(4):
    field_bytes.append(b"".join(struct.pack("<f", r[col]) for r in rows))
raw_soa = b"".join(field_bytes)
comp = lzf_compress(raw_soa)
pcd_lzf_header = """VERSION 0.7
FIELDS x y z intensity
SIZE 4 4 4 4
TYPE F F F F
COUNT 1 1 1 1
WIDTH 3
HEIGHT 1
VIEWPOINT 0 0 0 1 0 0 0
POINTS 3
DATA binary_compressed
""".encode("utf-8")
write("cloud_lzf.pcd", pcd_lzf_header + struct.pack("<II", len(comp), len(raw_soa)) + comp)

# PDB: water + carbon with CONECT bond.
write("molecule.pdb", """REMARK   small molecule
ATOM      1  O   HOH A   1       0.000   0.000   0.000  1.00  0.00           O
ATOM      2  C   MET A   2       1.000   0.000   0.000  1.00  0.00           C
HETATM    3  N   NH3 A   3       0.000   1.000   0.000  1.00  0.00           N
CONECT    1    2    3
CONECT    2    1
END
""")

# VTK legacy ASCII POLYDATA.
write("poly.vtk", """# vtk DataFile Version 2.0
triangle and strip
ASCII
DATASET POLYDATA
POINTS 4 float
0 0 0
1 0 0
1 1 0
0 1 0
POLYGONS 1 4
3 0 1 2
TRIANGLE_STRIPS 1 5
4 0 1 2 3
POINT_DATA 4
NORMALS Normals float
0 0 1
0 0 1
0 0 1
0 0 1
COLOR_SCALARS Colors 3
1 0 0
0 1 0
0 0 1
1 1 0
""")

# VTK legacy big-endian binary POLYDATA.
vtk_bin_hdr = (b"# vtk DataFile Version 2.0\nbinary triangle\nBINARY\n"
               + b"# padding for three.js r188 250-byte binary header probe\n" * 5
               + b"DATASET POLYDATA\nPOINTS 3 float\n")
vtk_bin_body = (struct.pack(">9f", 0, 0, 0, 1, 0, 0, 0, 1, 0)
                + b"POLYGONS 1 4\n" + struct.pack(">4i", 3, 0, 1, 2))
write("poly_bin.vtk", vtk_bin_hdr + vtk_bin_body)

# NRRD raw 2x2x2 float volume.
nrrd_raw_header = """NRRD0004
# Complete NRRD file format specification at:
type: float
dimension: 3
sizes: 2 2 2
encoding: raw
space: left-posterior-superior
spacings: 1 2 3
# padding for 4-byte aligned payload
"""
# r188 uses `_data.buffer`, which requires the header + blank line to be 4-byte aligned.
nrrd_raw_header += "\n" * ((4 - (len(nrrd_raw_header) + 1) % 4) % 4)
nrrd_raw_header += "\n"
write("vol.nrrd", nrrd_raw_header.encode("utf-8") + struct.pack("<8f", *[float(i) for i in range(8)]))
nrrd_gz_header = nrrd_raw_header.replace("encoding: raw", "encoding: gzip")
write("vol_gz.nrrd", nrrd_gz_header.encode("utf-8") + gzip.compress(struct.pack("<8f", *[float(i) for i in range(8)])))
nrrd_ascii_header = nrrd_raw_header.replace("encoding: raw", "encoding: ascii")
write("vol_ascii.nrrd", nrrd_ascii_header.encode("utf-8") + b" ".join(str(float(i)).encode() for i in range(8)))
nrrd_hex_header = nrrd_raw_header.replace("encoding: raw", "encoding: hex").replace("type: float", "type: uint")
write("vol_hex.nrrd", nrrd_hex_header.encode("utf-8")
      + b" ".join(("%08x" % i).encode() for i in range(8)))

# LDraw: one subfile reference with a translation matrix, one triangle, one quad, one line.
write("sub.dat", """0 subs
3 16 0 0 0 1 0 0 0 1 0
""")
write("part.ldr", """0 LDraw sample
1 4 10 0 0 1 0 0 0 1 0 0 0 1 sub.dat
3 2 0 0 0 1 0 0 0 1 0
4 3 0 0 0 1 0 0 1 1 0 0 1 0
2 24 0 0 0 1 0 0
""")

# VRML 2.0 subset: Transform + Shape + IndexedFaceSet + Material.
write("cube.wrl", """#VRML V2.0 utf8
Transform {
  translation 5 0 0
  children [
    Shape {
      appearance Appearance { material Material { diffuseColor 0.8 0.2 0.2 } }
      geometry IndexedFaceSet {
        coord Coordinate { point [ 0 0 0, 1 0 0, 1 1 0, 0 1 0 ] }
        coordIndex [ 0, 1, 2, 3, -1 ]
      }
    }
  ]
}
""")

# KMZ: ZIP containing doc.kml (href=model.dae) and a minimal Collada .dae (stored + deflate variants).
dae = b"""<?xml version="1.0"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema">
 <library_geometries>
  <geometry id="g"><mesh>
   <source id="p"><float_array id="pa" count="9">0 0 0 1 0 0 0 1 0</float_array>
    <technique_common><accessor source="#pa" count="3" stride="3">
     <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
    </accessor></technique_common></source>
   <vertices id="v"><input semantic="POSITION" source="#p"/></vertices>
   <triangles count="1"><input semantic="VERTEX" source="#v" offset="0"/>
    <p>0 1 2</p></triangles>
  </mesh></geometry>
 </library_geometries>
</COLLADA>
"""
kml = b"""<?xml version="1.0"?><kml><Document><Placemark><Model><Link><href>model.dae</href></Link></Model></Placemark></Document></kml>"""


def zip_stored(entries):
    out = bytearray()
    central = bytearray()
    off = 0
    for name, data in entries:
        nb = name.encode("utf-8")
        crc = zlib.crc32(data) & 0xffffffff
        out += struct.pack("<IHHHHHIIIHH", 0x04034b50, 20, 0, 0, 0, 0, crc, len(data), len(data), len(nb), 0)
        out += nb + data
        central += struct.pack("<IHHHHHHIIIHHHHHII", 0x02014b50, 20, 20, 0, 0, 0, 0, crc, len(data), len(data), len(nb), 0, 0, 0, 0, 0, off)
        central += nb
        off = len(out)
    cd = bytes(central)
    out += cd
    out += struct.pack("<IHHHHIIH", 0x06054b50, 0, 0, len(entries), len(entries), len(cd), off, 0)
    return bytes(out)


write("box_stored.kmz", zip_stored([("doc.kml", kml), ("model.dae", dae)]))


def zip_deflate(entries):
    out = bytearray()
    central = bytearray()
    off = 0
    for name, data in entries:
        nb = name.encode("utf-8")
        co = zlib.compress(data, 6)[2:-4]  # raw deflate
        crc = zlib.crc32(data) & 0xffffffff
        out += struct.pack("<IHHHHHIIIHH", 0x04034b50, 20, 0, 8, 0, 0, crc, len(co), len(data), len(nb), 0)
        out += nb + co
        central += struct.pack("<IHHHHHHIIIHHHHHII", 0x02014b50, 20, 20, 0, 8, 0, 0, crc, len(co), len(data), len(nb), 0, 0, 0, 0, 0, off)
        central += nb
        off = len(out)
    cd = bytes(central)
    out += cd
    out += struct.pack("<IHHHHIIH", 0x06054b50, 0, 0, len(entries), len(entries), len(cd), off, 0)
    return bytes(out)


write("box_deflate.kmz", zip_deflate([("doc.kml", kml), ("model.dae", dae)]))

# BVH: root + one child joint, End Site, 2 frames.
write("walk.bvh", """HIERARCHY
ROOT Hips
{
  OFFSET 0 0 0
  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
  JOINT Chest
  {
    OFFSET 0 10 0
    CHANNELS 3 Zrotation Xrotation Yrotation
    End Site
    {
      OFFSET 0 5 0
    }
  }
}
MOTION
Frames: 2
Frame Time: 0.0333333
0 10 0 0 0 0 0 0 0
1 12 0 90 0 0 45 0 0
""")

# MDD: 2 frames, 4 vertices, big-endian.
mdd = struct.pack(">II", 2, 4)
mdd += struct.pack(">f", 0.0) + struct.pack(">f", 0.1)
for f in range(2):
    for v in range(4):
        mdd += struct.pack(">fff", v + f, 0.0, f)
write("cube.mdd", mdd)

# three.js ObjectLoader scene JSON (r188 format).
scene_json = {
    "metadata": {"version": 4.5, "type": "Object"},
    "geometries": [
        {
            "uuid": "g-tri",
            "type": "BufferGeometry",
            "data": {
                "attributes": {
                    "position": {"itemSize": 3, "type": "Float32Array", "array": [0, 0, 0, 1, 0, 0, 0, 1, 0]},
                    "normal": {"itemSize": 3, "type": "Float32Array", "array": [0, 0, 1, 0, 0, 1, 0, 0, 1]},
                },
                "index": {"type": "Uint16Array", "array": [0, 1, 2]},
            },
        }
    ],
    "materials": [
        {
            "uuid": "m-std",
            "type": "MeshStandardMaterial",
            "color": 65280,
            "roughness": 0.4,
            "metalness": 0.25,
            "transparent": False,
            "opacity": 1.0,
        }
    ],
    "object": {
        "uuid": "o-root",
        "type": "Group",
        "name": "root",
        "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        "children": [
            {
                "uuid": "o-mesh",
                "type": "Mesh",
                "name": "tri",
                "geometry": "g-tri",
                "material": "m-std",
                "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1],
            },
            {
                "uuid": "o-cam",
                "type": "PerspectiveCamera",
                "name": "cam",
                "fov": 60,
                "aspect": 1.5,
                "near": 0.1,
                "far": 100,
                "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1],
            },
            {
                "uuid": "o-light",
                "type": "DirectionalLight",
                "name": "sun",
                "color": 16777215,
                "intensity": 2.0,
                "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
            },
        ],
    },
}
write("scene.json", json.dumps(scene_json, indent=2) + "\n")

# Minimal TrueType font with 3 glyphs (.notdef, A, B) built with fontTools.
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder([".notdef", "A", "B"])
fb.setupCharacterMap({65: "A", 66: "B"})
glyphs = {}
pen = TTGlyphPen(None)
pen.moveTo((100, 0)); pen.lineTo((400, 0)); pen.lineTo((250, 700)); pen.closePath()
glyphs["A"] = pen.glyph()
pen = TTGlyphPen(None)
pen.moveTo((100, 0)); pen.lineTo((400, 0)); pen.qCurveTo((450, 350), (400, 700))
pen.lineTo((100, 700)); pen.closePath()
glyphs["B"] = pen.glyph()
pen = TTGlyphPen(None)
pen.moveTo((50, 0)); pen.lineTo((500, 0)); pen.lineTo((500, 700)); pen.lineTo((50, 700)); pen.closePath()
glyphs[".notdef"] = pen.glyph()
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({".notdef": (550, 50), "A": (550, 100), "B": (550, 100)})
fb.setupHorizontalHeader(ascent=800, descent=-200)
fb.setupNameTable({"familyName": "Tiny", "styleName": "Regular",
                   "fullName": "Tiny Regular", "uniqueFontIdentifier": "Tiny-1"})
fb.setupOS2()
fb.setupPost()
fb.setupMaxp()
fb.font["head"].xMin, fb.font["head"].yMin, fb.font["head"].xMax, fb.font["head"].yMax = 50, 0, 500, 700
fb.font["head"].created = 0
fb.font["head"].modified = 0
with open(os.path.join(OUT, "tiny.ttf"), "wb") as f:
    fb.save(f)

# Same font with cmap format 12 (Windows Unicode full repertoire).
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
fb.setupNameTable({"familyName": "Tiny12", "styleName": "Regular",
                   "fullName": "Tiny12 Regular", "uniqueFontIdentifier": "Tiny12-1"})
fb.font["cmap"].tables = [CmapSubtable.newSubtable(12)]
fb.font["cmap"].tables[0].platformID = 3
fb.font["cmap"].tables[0].platEncID = 10
fb.font["cmap"].tables[0].language = 0
fb.font["cmap"].tables[0].cmap = {65: "A", 66: "B"}
with open(os.path.join(OUT, "tiny12.ttf"), "wb") as f:
    fb.save(f)

print("ok: wrote", len(os.listdir(OUT)), "fixtures in", OUT)
