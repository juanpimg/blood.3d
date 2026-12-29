#!/bin/sh
# pictures_test: autonomous fixture test for tools/pictures.sh
# (Ola 15 / Task A9).
#
#   sh tools/tests/pictures_test.sh
#
# Builds a temporary workspace with two 2x2 RGBA PNG goldens and checks that:
# 1. --check exits 1 on a 1-LSB single-pixel diff and writes the JSON report
#    (max_abs_diff=1, changed_pixels=1, total_pixels=4) plus the x8 diff PNG;
# 2. --approve without --reason exits 2 and does not overwrite the golden;
# 3. --approve --reason updates only selected goldens and logs the reason;
# 4. --check exits 0 once the golden matches;
# 5. selecting a name ignores diffs in unselected goldens.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
pictures="$root/tools/pictures.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/pkg/cherry3d/testing/goldens" "$tmp/target/pictures/actual"

# Writes a 2x2 RGBA8 PNG; `bump` adds delta to the red channel of pixel (1,1).
python3 - "$tmp" <<'PY'
import pathlib, struct, sys, zlib

base = pathlib.Path(sys.argv[1])

def write_png(path, bump):
    px = [10, 20, 30, 255,  40, 50, 60, 255,
          70, 80, 90, 255,  200 + bump, 210, 220, 128]
    rows = b"".join(b"\0" + bytes(px[y * 8:(y + 1) * 8]) for y in range(2))
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 6, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(rows, 9))
           + chunk(b"IEND", b""))
    path.write_bytes(png)

goldens = base / "pkg/cherry3d/testing/goldens"
actual = base / "target/pictures/actual"
for name in ("alpha", "beta"):
    write_png(goldens / (name + ".png"), 0)
    write_png(actual / (name + ".png"), 0)
write_png(actual / "alpha.png", 1)
PY

# 1. --check reports the diff and exits 1.
status=0
"$pictures" --root "$tmp" --check alpha >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for a 1-LSB diff, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
python3 - "$tmp" <<'PY'
import json, pathlib, struct, sys, zlib
base = pathlib.Path(sys.argv[1])
report = json.loads((base / "target/pictures/alpha.json").read_text())
assert report["name"] == "alpha", report
assert report["max_abs_diff"] == 1, report
assert report["changed_pixels"] == 1, report
assert report["total_pixels"] == 4, report
assert isinstance(report["psnr_db"], (int, float)) and report["psnr_db"] > 0, report
assert set(report) == {"name", "max_abs_diff", "changed_pixels", "total_pixels", "psnr_db"}, report
# The diff PNG amplifies the single-channel delta by x8 (1 -> 8).
data = (base / "target/pictures/alpha.diff.png").read_bytes()
assert data.startswith(b"\x89PNG\r\n\x1a\n")
pos = 8
idat = b""
while pos < len(data):
    n = struct.unpack(">I", data[pos:pos + 4])[0]
    kind = data[pos + 4:pos + 8]
    if kind == b"IDAT":
        idat += data[pos + 8:pos + 8 + n]
    pos += 12 + n
raw = zlib.decompress(idat)
pixels = [raw[y * 9 + 1 + c] for y in range(2) for c in range(8)]
assert pixels == [0, 0, 0, 0, 0, 0, 0, 0,
                  0, 0, 0, 0, 8, 0, 0, 0], pixels
PY

# Goldens were not touched by --check.
cmp -s "$tmp/pkg/cherry3d/testing/goldens/alpha.png" "$tmp/target/pictures/actual/alpha.png" && {
    echo "FAIL: --check overwrote the golden" >&2
    exit 1
}

# 2. --approve without --reason exits 2 and does not overwrite.
status=0
"$pictures" --root "$tmp" --approve alpha >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 2 ]; then
    echo "FAIL: expected exit 2 for --approve without --reason, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
grep -Fq 'reason' "$tmp/out" || {
    echo "FAIL: error does not mention --reason" >&2
    cat "$tmp/out" >&2
    exit 1
}
cmp -s "$tmp/pkg/cherry3d/testing/goldens/alpha.png" "$tmp/target/pictures/actual/alpha.png" && {
    echo "FAIL: --approve without --reason overwrote the golden" >&2
    exit 1
}
[ ! -f "$tmp/target/pictures/approvals.log" ] || {
    echo "FAIL: --approve without --reason wrote approvals.log" >&2
    exit 1
}

# 3. --approve with --reason updates only the selected golden and logs it.
"$pictures" --root "$tmp" --approve --reason "sRGB encode corregido" alpha >"$tmp/out" 2>&1 || {
    echo "FAIL: --approve --reason failed" >&2
    cat "$tmp/out" >&2
    exit 1
}
cmp -s "$tmp/pkg/cherry3d/testing/goldens/alpha.png" "$tmp/target/pictures/actual/alpha.png" || {
    echo "FAIL: --approve did not update the selected golden" >&2
    exit 1
}
cmp -s "$tmp/pkg/cherry3d/testing/goldens/beta.png" "$tmp/target/pictures/actual/beta.png" || {
    echo "FAIL: --approve touched an unselected golden" >&2
    exit 1
}
grep -Fq 'alpha' "$tmp/target/pictures/approvals.log" || {
    echo "FAIL: approvals.log has no entry for alpha" >&2
    cat "$tmp/target/pictures/approvals.log" >&2
    exit 1
}
grep -Fq 'sRGB encode corregido' "$tmp/target/pictures/approvals.log" || {
    echo "FAIL: approvals.log has no reason" >&2
    cat "$tmp/target/pictures/approvals.log" >&2
    exit 1
}

# 4. --check is green after approval.
"$pictures" --root "$tmp" --check >"$tmp/out" 2>&1 || {
    echo "FAIL: --check failed after approval" >&2
    cat "$tmp/out" >&2
    exit 1
}

# 5. NAMES selection: only the requested golden is compared.
python3 - "$tmp" <<'PY'
import pathlib, struct, sys, zlib
base = pathlib.Path(sys.argv[1])
path = base / "target/pictures/actual/beta.png"
px = [10, 20, 30, 255,  40, 50, 60, 255,
      70, 80, 90, 255,  201, 210, 220, 128]
rows = b"".join(b"\0" + bytes(px[y * 8:(y + 1) * 8]) for y in range(2))
def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
path.write_bytes(b"\x89PNG\r\n\x1a\n"
                 + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 6, 0, 0, 0))
                 + chunk(b"IDAT", zlib.compress(rows, 9))
                 + chunk(b"IEND", b""))
PY
rm -f "$tmp/target/pictures/beta.json" "$tmp/target/pictures/beta.diff.png"
"$pictures" --root "$tmp" --check alpha >"$tmp/out" 2>&1 || {
    echo "FAIL: --check alpha failed with an unrelated diff in beta" >&2
    cat "$tmp/out" >&2
    exit 1
}
[ ! -f "$tmp/target/pictures/beta.json" ] || {
    echo "FAIL: --check alpha wrote a report for beta" >&2
    exit 1
}
status=0
"$pictures" --root "$tmp" --check beta >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for --check beta, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi

# 6. Unknown golden name is a usage error (exit 2).
status=0
"$pictures" --root "$tmp" --check nope >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 2 ]; then
    echo "FAIL: expected exit 2 for an unknown name, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi

# 7. Integration with the real golden test (no Chrome): approving a fixture
#    visual change must also refresh the frozen BLAKE3 constants so that
#    `blood test pkg/cherry3d/testing -k golden` is green again.
work="$tmp/workspace"
mkdir -p "$work/tools/mcp"
cat > "$work/workspace.blood" <<'EOF'
Workspace {
    members: ["pkg/**", "examples/*", "bench", "tools/mcp/sample-film"]
    toolchain: "0.0.23"
}
EOF
cp "$root/package.lock" "$work/package.lock"
cp "$root/tools/cherry3d" "$work/tools/cherry3d"
cp -R "$root/tools/mcp/sample-film" "$work/tools/mcp/sample-film"
for d in pkg examples bench; do
    cp -R "$root/$d" "$work/$d"
done
find "$work" -type d -name .blood -prune -exec rm -rf {} +
old_tri=$(cd "$work" && "$work/tools/cherry3d" pictures-hashes \
    | awk '$1 == "m3_triangle" { print $2 }')
python3 - "$work/pkg/cherry3d/testing/frame_golden.blood" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1])
t = p.read_text(encoding="utf-8")
old = "color: [0.9f32, 0.15f32, 0.1f32, 1.0f32],"
assert old in t
p.write_text(t.replace(old, "color: [0.8f32, 0.15f32, 0.1f32, 1.0f32],", 1),
             encoding="utf-8")
PY
if ! (cd "$work" && "$work/tools/cherry3d" pictures-actual "$work/target/pictures/actual") \
    >"$tmp/out" 2>&1; then
    echo "FAIL: cannot build actual fixture PNGs in integration workspace" >&2
    cat "$tmp/out" >&2
    exit 1
fi
status=0
"$pictures" --root "$work" --check m3_triangle >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for a changed real fixture, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
"$pictures" --root "$work" --approve --reason "revisión visual de fixture" m3_triangle \
    >"$tmp/out" 2>&1 || {
    echo "FAIL: --approve on a real fixture change failed" >&2
    cat "$tmp/out" >&2
    exit 1
}
grep -Fq "old_hash=${old_tri}" "$work/target/pictures/approvals.log" || {
    echo "FAIL: approvals.log has no old_hash entry" >&2
    cat "$work/target/pictures/approvals.log" >&2
    exit 1
}
grep -Fq 'new_hash=' "$work/target/pictures/approvals.log" || {
    echo "FAIL: approvals.log has no new_hash entry" >&2
    cat "$work/target/pictures/approvals.log" >&2
    exit 1
}
python3 - "$work" "$old_tri" <<'PY'
import pathlib, re, subprocess, sys
work, old_tri = pathlib.Path(sys.argv[1]), sys.argv[2]
src = (work / "pkg/cherry3d/testing/frame_golden.blood").read_text(encoding="utf-8")
def constant(name):
    m = re.search(r"pub const %s: \[u8; 32\] = \[(.*?)\]" % name, src, re.S)
    assert m, name
    return "".join(re.findall(r"0x([0-9A-Fa-f]{2})u8", m.group(1))).lower()
tri = constant("M3_TRIANGLE_HASH")
assert tri != old_tri, "frozen triangle hash was not updated"
hashes = dict(line.split() for line in subprocess.check_output(
    [str(work / "tools/cherry3d"), "pictures-hashes"], cwd=str(work),
    text=True).splitlines())
assert tri == hashes["m3_triangle"], (tri, hashes["m3_triangle"])
assert constant("M3_CUBE_HASH") == hashes["m3_cube"]
PY
blood_bin=${BLOOD:-$HOME/.blood/bin/blood}
for flags in "--dev" "--release" "--release --guard"; do
    # shellcheck disable=SC2086
    if ! (cd "$work" && "$blood_bin" test pkg/cherry3d/testing -k golden $flags) >"$tmp/out" 2>&1; then
        echo "FAIL: real golden gate failed after approval ($flags)" >&2
        cat "$tmp/out" >&2
        exit 1
    fi
done
"$pictures" --root "$work" --check m3_triangle >"$tmp/out" 2>&1 || {
    echo "FAIL: --check failed after real approval" >&2
    cat "$tmp/out" >&2
    exit 1
}

echo "ok: pictures fixture test (7 cases)"
