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

mkdir -p "$tmp/pkg/blood3d/testing/goldens" "$tmp/target/pictures/actual"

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

goldens = base / "pkg/blood3d/testing/goldens"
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
cmp -s "$tmp/pkg/blood3d/testing/goldens/alpha.png" "$tmp/target/pictures/actual/alpha.png" && {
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
cmp -s "$tmp/pkg/blood3d/testing/goldens/alpha.png" "$tmp/target/pictures/actual/alpha.png" && {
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
cmp -s "$tmp/pkg/blood3d/testing/goldens/alpha.png" "$tmp/target/pictures/actual/alpha.png" || {
    echo "FAIL: --approve did not update the selected golden" >&2
    exit 1
}
cmp -s "$tmp/pkg/blood3d/testing/goldens/beta.png" "$tmp/target/pictures/actual/beta.png" || {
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

echo "ok: pictures fixture test (6 cases)"
