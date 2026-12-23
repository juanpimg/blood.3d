#!/bin/sh
# gen.sh: seeds, regenerates and validates the parity partition.
#
#   tools/parity/gen.sh [--three-src DIR] [--write]
#   tools/parity/gen.sh --check [--status FILE] [--manifest FILE] [--phase m0|release]
#
# Without --write it validates docs/parity-status.json against
# docs/parity-manifest.json and fails when the inventory hash or
# docs/parity-inventory.md is stale. With --write it seeds the status file when
# it does not exist yet, regenerates the inventory and updates
# inventory_sha256 in the manifest.
#
# The P0/P1 seed below is the partition fixed by the M0 plan, one row per
# family: `id|tier|three_subject|milestone|owner`. P2/P3 families live in
# tools/parity/p23.tsv (`id<TAB>tier<TAB>three_subject<TAB>owner`). The union
# must be exactly the 318 rows of the status file.
#
# --three-src verifies that the three.js checkout is at the pinned commit and
# that its file counts match the manifest. It never clones anything.
#
# JSON is read and written with python3; the rest is POSIX sh.
set -eu
cd "$(dirname "$0")/../.."

MANIFEST=docs/parity-manifest.json
STATUS=docs/parity-status.json
INVENTORY=docs/parity-inventory.md
P23=tools/parity/p23.tsv
PHASE=m0
mode=check
three_src=

usage() {
    echo "usage: tools/parity/gen.sh [--three-src DIR] [--write]" >&2
    echo "       tools/parity/gen.sh --check [--status FILE] [--manifest FILE] [--phase m0|release]" >&2
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --write) mode=write ;;
        --check) mode=check ;;
        --three-src|--status|--manifest|--phase)
            opt=$1
            [ "$#" -ge 2 ] || { usage; exit 2; }
            shift
            case "$opt" in
                --three-src) three_src=$1 ;;
                --status) STATUS=$1 ;;
                --manifest) MANIFEST=$1 ;;
                --phase) PHASE=$1 ;;
            esac
            ;;
        *) usage; exit 2 ;;
    esac
    shift
done

case "$PHASE" in
    m0|release) ;;
    *) echo "parity: unknown phase: $PHASE (expected m0 or release)" >&2; exit 2 ;;
esac

[ -f "$MANIFEST" ] || { echo "parity: missing manifest: $MANIFEST" >&2; exit 2; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

if [ -n "$three_src" ]; then
    [ -d "$three_src/src" ] || { echo "parity: not a three.js checkout: $three_src" >&2; exit 2; }
    pinned=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["three_commit"])' "$MANIFEST")
    head=$(git -C "$three_src" rev-parse HEAD 2>/dev/null) || {
        echo "parity: $three_src is not a git checkout" >&2
        exit 2
    }
    if [ "$head" != "$pinned" ]; then
        echo "parity: three.js checkout is at $head, manifest pins $pinned" >&2
        exit 1
    fi
    git -C "$three_src" ls-tree -r --name-only HEAD > "$tmp/three-tree.txt"
    python3 - "$tmp/three-tree.txt" "$MANIFEST" <<'PY'
import json, sys

tree_path, manifest_path = sys.argv[1], sys.argv[2]
counts = json.load(open(manifest_path, encoding="utf-8"))["counts"]
paths = [line.rstrip("\n") for line in open(tree_path, encoding="utf-8")]


def count(prefix, suffix=""):
    return sum(1 for path in paths if path.startswith(prefix) and path.endswith(suffix))


checks = [
    ("src/", "src_files", count("src/")),
    ("src/*.js", "src_js_files", count("src/", ".js")),
    ("examples/jsm/", "examples_jsm_files", count("examples/jsm/")),
    ("examples/jsm/*.js", "examples_jsm_js_files", count("examples/jsm/", ".js")),
]
bad = 0
for label, key, found in checks:
    if found != counts[key]:
        print(f"parity: three.js {label} has {found} files, manifest pins {counts[key]}", file=sys.stderr)
        bad = 1
if not bad:
    print(f"ok: three.js checkout matches r188 ({counts['src_files']} src, {counts['examples_jsm_files']} examples/jsm)")
sys.exit(1 if bad else 0)
PY
fi

cat > "$tmp/p01.tsv" <<'SEEDS'
M-01|P0|Vector2/3/4|M2|blood3d.core
M-02|P0|Matrix2/3/4|M2|blood3d.core
M-03|P0|Quaternion|M2|blood3d.core
M-04|P0|Euler|M2|blood3d.core
M-05|P0|Color, ColorManagement|M2|blood3d.core
M-06|P0|Box3, Sphere, Plane, Ray, Frustum|M2|blood3d.core
M-10|P0|MathUtils|M2|blood3d.core
M-12|P0|BufferAttribute|M2|blood3d.geometry
M-14|P0|InstancedBufferAttribute, InstancedInterleavedBuffer|M2|blood3d.geometry
M-16|P0|BufferGeometry|M2|blood3d.geometry
M-17|P0|Object3D, EventDispatcher, Layers|M1|blood3d.scene
M-18|P0|Raycaster|M6|blood3d.scene
M-19|P0|RenderTarget, RenderTarget3D|M8|blood3d.resource
M-20|P0|Uniform, UniformsGroup|M2|blood3d.render
M-21|P0|Clock|M2|blood3d.core
M-26|P0|PMREMGenerator|M9|blood3d.render
O-01|P0|Object3D|M1|blood3d.scene
O-02|P0|Group|M1|blood3d.scene
O-03|P0|Mesh|M1|blood3d.scene
O-04|P0|InstancedMesh|M10|blood3d.scene
O-06|P0|Line, LineSegments|M4|blood3d.scene
O-08|P0|Points|M4|blood3d.scene
O-13|P0|Scene|M1|blood3d.scene
O-15|P0|Matrices, frustum culling, render order|M1|blood3d.scene
C-01|P0|Camera|M2|blood3d.scene
C-02|P0|PerspectiveCamera|M2|blood3d.scene
C-03|P0|OrthographicCamera|M2|blood3d.scene
G-01|P0|BufferGeometry utilities|M2|blood3d.geometry
G-02|P0|BoxGeometry|M2|blood3d.geometry
G-03|P0|PlaneGeometry|M2|blood3d.geometry
G-04|P0|SphereGeometry|M2|blood3d.geometry
G-05|P0|CylinderGeometry|M2|blood3d.geometry
G-16|P0|InstancedBufferGeometry|M2|blood3d.geometry
Mat-01|P0|Material|M2|blood3d.material
Mat-02|P0|MeshBasicMaterial|M4|blood3d.material
Mat-03|P0|MeshStandardMaterial|M9|blood3d.material
Mat-08|P0|MeshDepthMaterial|M2|blood3d.material
Mat-12|P0|LineBasicMaterial|M4|blood3d.material
Mat-14|P0|PointsMaterial|M4|blood3d.material
Mat-16|P0|ShaderMaterial|M4|blood3d.material
T-01|P0|Texture|M2|blood3d.resource
T-03|P0|DataTexture|M16|blood3d.resource
T-05|P0|CubeTexture|M9|blood3d.resource
L-01|P0|Light|M2|blood3d.scene
L-02|P0|AmbientLight|M2|blood3d.scene
L-03|P0|DirectionalLight|M2|blood3d.scene
L-04|P0|PointLight|M2|blood3d.scene
L-05|P0|SpotLight|M2|blood3d.scene
L-09|P0|LightShadow|M5|blood3d.render
L-10|P0|Shadow maps: Basic, PCF, PCFSoft|M5|blood3d.render
R-01|P0|Renderer core: context, size, clear, render, sort, cull|M3|blood3d.render
R-02|P0|WebGL2 backend|M7|blood3d.host.web.gl
R-04|P0|Capabilities and extensions|M7|blood3d.render.gpu
R-05|P0|Program cache and defines|M7|blood3d.render.gpu
R-06|P0|Attributes, VAO and binding states|M7|blood3d.render.gpu
R-07|P0|Texture management|M7|blood3d.render.gpu
R-08|P0|Uniforms and uniform buffers|M7|blood3d.render.gpu
R-09|P0|Render lists and render objects|M4|blood3d.render
R-10|P0|Color management and output color space|M7|blood3d.render
R-12|P0|Shadow map pass|M5|blood3d.render
R-13|P0|Transparency order and alpha modes|M4|blood3d.render
R-14|P0|Render targets: 2D, MSAA, mips, cube, array, 3D|M8|blood3d.render.gpu
R-15|P0|setAnimationLoop / animation loop|M7|blood3d.host
S-01|P0|ShaderMaterial|M4|blood3d.shader
S-02|P0|ShaderLib|M7|blood3d.shader
S-03|P0|UniformsLib|M7|blood3d.shader
LD-01|P0|FileLoader, Loader, LoadingManager, Cache|M15|blood3d.loaders
LD-02|P0|Image and texture loaders|M16|blood3d.loaders.textures
LD-03|P0|GLTFLoader|M17|blood3d.loaders.gltf
Ct-01|P0|OrbitControls|M12|blood3d.controls
H-01|P0|GridHelper, AxesHelper|M4|blood3d.debug
M-07|P1|InterleavedBuffer, InterleavedBufferAttribute|M2|blood3d.geometry
M-13|P1|GLBufferAttribute|M2|blood3d.geometry
M-22|P1|Timer|M2|blood3d.core
M-23|P1|Curve, CurvePath|M2|blood3d.core
M-24|P1|Shape, ShapePath, Path|M2|blood3d.core
M-29|P1|CatmullRomCurve3|M2|blood3d.core
G-06|P1|TorusGeometry|M2|blood3d.geometry
G-07|P1|TorusKnotGeometry|M2|blood3d.geometry
G-08|P1|CapsuleGeometry|M2|blood3d.geometry
G-09|P1|CircleGeometry|M2|blood3d.geometry
G-10|P1|ConeGeometry|M2|blood3d.geometry
G-11|P1|RingGeometry|M2|blood3d.geometry
U-03|P1|BufferGeometryUtils|M2|blood3d.geometry
U-14|P1|ShapeUtils|M2|blood3d.geometry
Mat-17|P1|RawShaderMaterial|M7|blood3d.material
R-03|P1|WebGPU backend|M7|blood3d.render.gpu
R-11|P1|EffectComposer|M8|blood3d.render.post
R-23|P1|Pass and ShaderPass plumbing|M8|blood3d.render.post
P-01|P1|RenderPass|M8|blood3d.render.post
P-02|P1|ShaderPass|M8|blood3d.render.post
P-04|P1|CopyPass|M8|blood3d.render.post
P-06|P1|FXAAPass|M8|blood3d.render.post
P-16|P1|BloomPass|M8|blood3d.render.post
P-19|P1|OutputPass|M8|blood3d.render.post
Mat-18|P1|MeshNormalMaterial|M9|blood3d.material
Mat-19|P1|MeshMatcapMaterial|M9|blood3d.material
Mat-20|P1|ShadowMaterial|M9|blood3d.material
Mat-21|P1|MeshDistanceMaterial|M10|blood3d.material
Mat-05|P1|MeshPhongMaterial|M9|blood3d.material
Mat-06|P1|MeshLambertMaterial|M9|blood3d.material
Mat-07|P1|MeshToonMaterial|M9|blood3d.material
AO-14|P1|Ambient occlusion map (aoMap)|M9|blood3d.material
U-06|P1|ColorUtils|M9|blood3d.core
O-07|P1|SkinnedMesh|M10|blood3d.scene
O-09|P1|Skeleton|M10|blood3d.scene
O-10|P1|Bone|M10|blood3d.scene
O-11|P1|LOD|M10|blood3d.scene
O-14|P1|Sprite|M10|blood3d.scene
L-06|P1|HemisphereLight|M10|blood3d.scene
Mat-15|P1|SpriteMaterial|M10|blood3d.material
Ct-02|P1|MapControls|M12|blood3d.controls
Ct-03|P1|TrackballControls|M12|blood3d.controls
Ct-04|P1|DragControls|M12|blood3d.controls
Ct-06|P1|PointerLockControls|M12|blood3d.controls
Ct-07|P1|FirstPersonControls|M12|blood3d.controls
Ct-08|P1|FlyControls|M12|blood3d.controls
H-02|P1|ArrowHelper|M14|blood3d.debug
H-03|P1|BoxHelper|M14|blood3d.debug
H-05|P1|CameraHelper|M14|blood3d.debug
M-28|P1|DataUtils, ImageUtils|M16|blood3d.core
T-02|P1|CanvasTexture|M16|blood3d.resource
T-06|P1|VideoTexture|M16|blood3d.resource
T-07|P1|CompressedTexture|M16|blood3d.resource
LD-05|P1|EXRLoader|M16|blood3d.loaders.textures
LD-10|P1|RGBELoader|M16|blood3d.loaders.textures
M-11|P1|AnimationUtils|M18|blood3d.animation
A-01|P1|AnimationMixer|M18|blood3d.animation
A-02|P1|AnimationClip|M18|blood3d.animation
A-03|P1|AnimationAction|M18|blood3d.animation
A-04|P1|KeyframeTrack|M18|blood3d.animation
A-05|P1|PropertyBinding|M18|blood3d.animation
A-07|P1|AnimationObjectGroup|M18|blood3d.animation
A-10|P1|SkeletonUtils|M18|blood3d.animation
A-11|P1|AnimationClipCreator|M18|blood3d.animation
LD-04|P1|DRACOLoader|M19|blood3d.loaders.formats
E-01|P1|GLTFExporter|M20|blood3d.loaders.formats
E-02|P1|OBJExporter|M20|blood3d.loaders.formats
E-03|P1|USDZExporter|M20|blood3d.loaders.formats
LD-06|P1|PLYLoader|M21|blood3d.loaders.formats
LD-07|P1|STLLoader|M21|blood3d.loaders.formats
LD-08|P1|OBJLoader, MTLLoader|M21|blood3d.loaders.obj
LD-09|P1|FBXLoader|M21|blood3d.loaders.formats
M-25|P1|Earcut|C1-07|blood3d.geometry
O-05|P1|BatchedMesh|C1-11|blood3d.scene
C-05|P1|CubeCamera|C1-08|blood3d.scene
G-12|P1|ShapeGeometry|C1-07|blood3d.geometry
G-14|P1|ExtrudeGeometry|C1-07|blood3d.geometry
G-17|P1|EdgesGeometry|C1-07|blood3d.geometry
Mat-04|P1|MeshPhysicalMaterial|C1-01|blood3d.material
Mat-13|P1|LineDashedMaterial|C1-02|blood3d.material
T-04|P1|Data3DTexture, DataArrayTexture|C1-03|blood3d.resource
R-16|P1|Clipping planes|C1-03|blood3d.render
R-17|P1|Compute and GPGPU|C1-04|blood3d.render.gpu
S-04|P1|Shader chunks|C1-05|blood3d.shader
S-05|P1|Node system and TSL|C1-05|blood3d.shader
S-06|P1|TSL to WGSL escape|C1-05|blood3d.shader
P-07|P1|UnrealBloomPass|C1-06|blood3d.render.post
P-09|P1|SSAOPass|C1-06|blood3d.render.post
P-15|P1|OutlinePass|C1-06|blood3d.render.post
LD-16|P1|Additional loader format|C1-09|blood3d.loaders.formats
U-05|P1|TextureUtils|C1-03|blood3d.resource
AO-21|P1|AO and environment extras|C1-10|blood3d.material.procedural
SEEDS

python3 - "$MANIFEST" "$STATUS" "$P23" "$tmp/p01.tsv" "$PHASE" "$mode" "$INVENTORY" <<'PY'
import hashlib
import json
import os
import re
import sys
from collections import Counter

manifest_path, status_path, p23_path, p01_path, phase, mode, inventory_path = sys.argv[1:8]

STATES = ("covered", "post-1.0", "optional-package", "intentional-difference", "delegated", "pending")
FIELDS = ("id", "tier", "three_subject", "state", "milestone", "test_id", "example_id", "decision_id", "owner")
TIERS = ("P0", "P1", "P2", "P3")


def fail(message):
    print(message, file=sys.stderr)
    sys.exit(1)


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def seed_p01(path):
    rows = []
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        if not line:
            continue
        fid, tier, subject, milestone, owner = line.split("|")
        rows.append({
            "id": fid, "tier": tier, "three_subject": subject,
            "state": "pending", "milestone": milestone, "test_id": "",
            "example_id": "", "decision_id": "", "owner": owner,
        })
    return rows


def seed_p23(path):
    rows = []
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        if not line:
            continue
        fid, tier, subject, owner = line.split("\t")
        rows.append({
            "id": fid, "tier": tier, "three_subject": subject,
            "state": "pending", "milestone": "", "test_id": "",
            "example_id": "", "decision_id": "", "owner": owner,
        })
    return rows


def normalise(row):
    return {
        field: "" if row.get(field) is None else str(row.get(field, ""))
        for field in FIELDS
    }


def write_status(path, rows):
    rows = sorted(rows, key=lambda row: row["id"])
    with open(path, "w", encoding="utf-8") as f:
        f.write("[\n")
        for i, row in enumerate(rows):
            f.write("  " + json.dumps(normalise(row), ensure_ascii=False))
            f.write(",\n" if i < len(rows) - 1 else "\n")
        f.write("]\n")


def canonical(rows):
    lines = [
        "\t".join(row[field] for field in ("id", "tier", "state", "milestone", "decision_id", "owner"))
        for row in sorted(rows, key=lambda row: row["id"])
    ]
    return "\n".join(lines) + "\n"


def render_inventory(manifest, rows, digest):
    counts = manifest["counts"]
    out = [
        "# Inventario de paridad",
        "",
        "Generado por `tools/parity/gen.sh --write` desde `docs/parity-manifest.json`",
        "y `docs/parity-status.json`. No editar a mano.",
        "",
        f"three.js {manifest['three_version']} (tag `{manifest['three_tag']}`, commit `{manifest['three_commit']}`).",
        f"Ficheros: `src/` {counts['src_files']} ({counts['src_js_files']} `.js`), "
        f"`examples/jsm/` {counts['examples_jsm_files']} ({counts['examples_jsm_js_files']} `.js`).",
        f"Familias: {counts['total']} (P0 {counts['P0']} · P1 {counts['P1']} · P2 {counts['P2']} · P3 {counts['P3']}).",
        f"Inventario sha256: `{digest}`.",
        "",
    ]
    for tier in TIERS:
        tier_rows = sorted((row for row in rows if row["tier"] == tier), key=lambda row: row["id"])
        out.append(f"## {tier} ({len(tier_rows)})")
        out.append("")
        out.append("| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |")
        out.append("|---|---|---|---|---|---|---|---|")
        for row in tier_rows:
            cells = [row[field] or "—" for field in
                     ("id", "three_subject", "state", "milestone", "test_id",
                      "example_id", "decision_id", "owner")]
            out.append("| " + " | ".join(cells) + " |")
        out.append("")
    return "\n".join(out)


manifest = read_json(manifest_path)
counts = manifest["counts"]
p01 = seed_p01(p01_path)
p23 = seed_p23(p23_path)

seed_ids = [row["id"] for row in p01 + p23]
if len(set(seed_ids)) != len(seed_ids):
    fail("parity: duplicate id in the seed partition")

if mode == "write" and not os.path.exists(status_path):
    rows = p01 + p23
    write_status(status_path, rows)
    print(f"ok: wrote {status_path}")
else:
    if not os.path.exists(status_path):
        fail(f"parity: missing status file: {status_path}")
    data = read_json(status_path)
    if isinstance(data, dict):
        data = data["rows"]
    rows = [normalise(row) for row in data]

# 1. One row per family, 318 rows in total.
seen = set()
for row in rows:
    if row["id"] in seen:
        fail(f"parity: duplicate id: {row['id']}")
    seen.add(row["id"])
for row in rows:
    if row["tier"] not in TIERS:
        fail(f"parity: unknown tier: {row['tier']} ({row['id']})")
if len(rows) != counts["total"]:
    fail(f"parity: expected {counts['total']} rows, found {len(rows)}")

# 2. Tier counts match the manifest.
tiers = Counter(row["tier"] for row in rows)
for tier in TIERS:
    if tiers[tier] != counts[tier]:
        fail(f"parity: tier count mismatch: {tier} expected {counts[tier]}, found {tiers[tier]}")

# 3. The P0/P1 id sets are exactly the seeds; P2/P3 come from p23.tsv.
def check_set(tier, expected, label):
    got = {row["id"] for row in rows if row["tier"] == tier}
    for fid in sorted(got - expected):
        fail(f"parity: unknown {label} id: {fid}")
    for fid in sorted(expected - got):
        fail(f"parity: missing {label} id: {fid}")


for tier in ("P0", "P1"):
    check_set(tier, {row["id"] for row in p01 if row["tier"] == tier}, tier)
for tier in ("P2", "P3"):
    check_set(tier, {row["id"] for row in p23 if row["tier"] == tier}, tier)

# 4. States allowed per tier and phase.
allowed = {
    "P0": {"covered", "pending"},
    "P1": {"covered", "post-1.0", "pending"},
}
for row in rows:
    state = row["state"]
    if state not in STATES:
        fail(f"parity: {row['tier']} row {row['id']} may not be {state}")
    if row["tier"] in allowed and state not in allowed[row["tier"]]:
        fail(f"parity: {row['tier']} row {row['id']} may not be {state}")
    if row["tier"] in ("P2", "P3") and phase == "release" and state == "pending":
        fail(f"parity: {row['tier']} row {row['id']} may not be pending")

# 5. Non-empty subject and owner; post-1.0 rows point at a C1 entry.
for row in rows:
    if not row["three_subject"].strip():
        fail(f"parity: row {row['id']} has an empty three_subject")
    if not row["owner"].strip():
        fail(f"parity: row {row['id']} has an empty owner")
    if row["state"] == "post-1.0" and not re.fullmatch(r"C1-\d{2}", row["milestone"].strip()):
        fail(f"parity: row {row['id']} is post-1.0 without a C1-xx milestone")

# 6. The inventory hash pins the canonical status lines.
digest = hashlib.sha256(canonical(rows).encode("utf-8")).hexdigest()
if mode == "write":
    if manifest.get("inventory_sha256") != digest:
        manifest["inventory_sha256"] = digest
        write_json(manifest_path, manifest)
        print(f"ok: updated {manifest_path} inventory_sha256={digest}")
else:
    if manifest.get("inventory_sha256") != digest:
        fail(f"parity: inventory hash mismatch: manifest {manifest.get('inventory_sha256')} != computed {digest}")

# 7. The committed inventory is exactly what the manifest and status produce.
inventory = render_inventory(manifest, rows, digest)
if mode == "write":
    with open(inventory_path, "w", encoding="utf-8") as f:
        f.write(inventory)
    print(f"ok: wrote {inventory_path}")
else:
    default = status_path == "docs/parity-status.json" and manifest_path == "docs/parity-manifest.json"
    if default:
        current = open(inventory_path, encoding="utf-8").read() if os.path.exists(inventory_path) else ""
        if current != inventory:
            fail(f"parity: {inventory_path} is stale (run tools/parity/gen.sh --write)")
    print(f"ok: parity partition ({counts['total']} families: {counts['P0']}/{counts['P1']}/{counts['P2']}/{counts['P3']})")
PY
