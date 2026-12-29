#!/bin/sh
# pictures: diff and approval workflow for visual goldens (Ola 15 / Task A9).
#
#   tools/pictures.sh [--check|--approve] [--reason "<motivo>"] [--root DIR] [NAMES...]
#
# --check (default) compares the committed PNG goldens against the current
# fixture output, writes target/pictures/<name>.json plus an x8 absolute-diff
# PNG when pixels differ, and exits 1 on any diff. --approve requires a
# non-empty --reason, prints max_abs_diff/changed_pixels before updating only
# the selected goldens, recomputes the frozen BLAKE3 constants for the two M3
# fixtures when approved, and appends the decision (including old->new hashes)
# to target/pictures/approvals.log. Both paths verify the real golden test
# suite; tolerances and the Golden comparator are never modified.
#
# PNG decoding and diff encoding use Python stdlib (zlib/struct) as a
# transitional bridge until Fase 3 migrates the image tooling to native Blood;
# the actual fixture PNGs come from cherry3d.testing via the native CLI.
set -eu

usage() {
    echo "usage: tools/pictures.sh [--check|--approve] [--reason \"<motivo>\"] [--root DIR] [NAMES...]" >&2
    exit "${usage_code:-2}"
}

mode=check
reason=""
root=""
names=""
while [ "$#" -gt 0 ]; do
    case "$1" in
        --check) mode=check ;;
        --approve) mode=approve ;;
        --reason)
            [ "$#" -ge 2 ] || usage
            reason=$2
            shift
            ;;
        --reason=*) reason=${1#--reason=} ;;
        --root)
            [ "$#" -ge 2 ] || usage
            root=$2
            shift
            ;;
        --root=*) root=${1#--root=} ;;
        -h|--help) usage_code=0; usage ;;
        --*) echo "pictures: unknown flag '$1'" >&2; usage ;;
        *) names="$names $1" ;;
    esac
    shift
done

fixture=0
if [ -n "$root" ]; then
    root=$(CDPATH= cd -- "$root" && pwd) || {
        echo "pictures: --root is not a directory: $root" >&2
        exit 2
    }
    fixture=1
else
    dir=$(CDPATH= cd -- "$(pwd)" && pwd)
    while :; do
        if [ -f "$dir/workspace.blood" ]; then
            root=$dir
            break
        fi
        parent=$(dirname "$dir")
        [ "$parent" != "$dir" ] || break
        dir=$parent
    done
    if [ -z "$root" ] || [ ! -f "$root/tools/cherry3d" ]; then
        echo "pictures: not inside a cherry.3d workspace (no workspace.blood in any parent directory)" >&2
        exit 2
    fi
fi

if [ "$mode" = "approve" ]; then
    case "$reason" in
        *[![:space:]]*) ;;
        *) echo "pictures: --approve requires a non-empty --reason" >&2; exit 2 ;;
    esac
fi

goldens="$root/pkg/cherry3d/testing/goldens"
out="$root/target/pictures"
actual="$out/actual"
mkdir -p "$actual"

if [ "$fixture" -eq 0 ]; then
    # Build the current fixture frames with the repository's own generator
    # (cherry3d.testing.build_fixture + dump_framebuffer) before comparing.
    if ! (cd "$root" && "$root/tools/cherry3d" pictures-actual "$actual") >&2; then
        echo "pictures: cannot build actual fixture PNGs" >&2
        exit 2
    fi
fi

[ -d "$goldens" ] || { echo "pictures: no goldens directory: $goldens" >&2; exit 2; }

if [ -n "$names" ]; then
    selected=$names
else
    selected=""
    for png in "$goldens"/*.png; do
        [ -f "$png" ] || continue
        base=$(basename "$png" .png)
        selected="$selected $base"
    done
fi
[ -n "$selected" ] || { echo "pictures: no golden PNGs found in $goldens" >&2; exit 2; }

diff_status=0
set -- "$root" "$goldens" "$actual" "$out" "$mode" "$reason"
for name in $selected; do set -- "$@" "$name"; done
python3 - "$@" <<'PY' || diff_status=$?
import datetime, json, math, pathlib, re, shutil, struct, subprocess, sys, zlib

root = pathlib.Path(sys.argv[1])
goldens, actual, out = map(pathlib.Path, sys.argv[2:5])
mode, reason = sys.argv[5], sys.argv[6]
names = sys.argv[7:]
BITS = {0: 0, 2: 3, 4: 2, 6: 4}
FROZEN = {"m3_triangle": "M3_TRIANGLE_HASH", "m3_cube": "M3_CUBE_HASH"}


def fail(msg):
    print("pictures: " + msg, file=sys.stderr)
    sys.exit(2)


def decode_png(path):
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        fail("not a PNG: %s" % path)
    pos = 8
    idat = bytearray()
    w = h = depth = ctype = interlace = None
    while pos < len(data):
        if pos + 12 > len(data):
            fail("truncated PNG: %s" % path)
        n = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + n]
        crc = struct.unpack(">I", data[pos + 8 + n:pos + 12 + n])[0]
        if zlib.crc32(kind + chunk) != crc:
            fail("bad PNG CRC: %s" % path)
        if kind == b"IHDR":
            w, h, depth, ctype, comp, filt, interlace = struct.unpack(">IIBBBBB", chunk)
        elif kind == b"IDAT":
            idat += chunk
        elif kind == b"IEND":
            break
        pos += 12 + n
    if depth != 8 or ctype not in BITS or interlace != 0 or not w or not h:
        fail("unsupported PNG format (need 8-bit non-interlaced RGB/RGBA): %s" % path)
    raw = zlib.decompress(bytes(idat))
    bpp = BITS[ctype]
    stride = w * bpp
    if len(raw) != h * (stride + 1):
        fail("bad PNG pixel plane: %s" % path)
    out_px = bytearray(w * h * 4)
    prev = bytearray(stride)
    for y in range(h):
        row = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        kind = raw[y * (stride + 1)]
        for i in range(stride):
            a = row[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if kind == 1:
                row[i] = (row[i] + a) & 255
            elif kind == 2:
                row[i] = (row[i] + b) & 255
            elif kind == 3:
                row[i] = (row[i] + ((a + b) >> 1)) & 255
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pred = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                row[i] = (row[i] + pred) & 255
            elif kind != 0:
                fail("unsupported PNG filter %d: %s" % (kind, path))
        for x in range(w):
            src = x * bpp
            dst = (y * w + x) * 4
            out_px[dst] = row[src]
            out_px[dst + 1] = row[src + 1]
            out_px[dst + 2] = row[src + 2]
            out_px[dst + 3] = row[src + 3] if bpp == 4 else 255
        prev = row
    return w, h, out_px


def encode_png(path, w, h, px):
    rows = b"".join(b"\0" + bytes(px[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data)))
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b""))


if mode == "approve" and not reason.strip():
    fail("--approve requires a non-empty --reason")

diffs = []
for name in names:
    expected = goldens / (name + ".png")
    current = actual / (name + ".png")
    if not expected.is_file():
        fail("unknown golden: %s" % name)
    if not current.is_file():
        fail("missing actual PNG for %s: %s" % (name, current))
    ew, eh, ep = decode_png(expected)
    aw, ah, ap = decode_png(current)
    if (ew, eh) != (aw, ah):
        fail("size mismatch for %s: %dx%d vs %dx%d" % (name, ew, eh, aw, ah))
    total = ew * eh
    max_abs = 0
    changed = 0
    mse_sum = 0.0
    amplified = bytearray(len(ep))
    for i in range(0, len(ep), 4):
        pixel_changed = 0
        for c in range(4):
            d = abs(ep[i + c] - ap[i + c])
            if d:
                pixel_changed = 1
            if d > max_abs:
                max_abs = d
            amplified[i + c] = min(255, d * 8)
            if c < 3:
                dr = ep[i + c] - ap[i + c]
                mse_sum += dr * dr
        changed += pixel_changed
    mse = mse_sum / (total * 3)
    psnr = None if mse == 0 else round(10.0 * math.log10(65025.0 / mse), 6)
    report = {
        "name": name,
        "max_abs_diff": max_abs,
        "changed_pixels": changed,
        "total_pixels": total,
        "psnr_db": psnr,
    }
    (out / (name + ".json")).write_text(json.dumps(report, separators=(",", ":")) + "\n")
    if changed:
        encode_png(out / (name + ".diff.png"), ew, eh, amplified)
        diffs.append((name, max_abs, changed))
    print("name=%s max_abs_diff=%d changed_pixels=%d total_pixels=%d psnr_db=%s"
          % (name, max_abs, changed, total, "inf" if psnr is None else psnr))

def frozen_fixture_hashes():
    """BLAKE3 color-plane hashes computed by the native fixture generator."""
    proc = subprocess.run([str(root / "tools" / "cherry3d"), "pictures-hashes"],
                          cwd=str(root), capture_output=True, text=True)
    if proc.returncode != 0:
        fail("cannot recompute frozen golden hashes: "
             + (proc.stderr or proc.stdout).strip())
    hashes = {}
    for line in proc.stdout.splitlines():
        parts = line.split()
        if len(parts) == 2:
            hashes[parts[0]] = parts[1].lower()
    for name in FROZEN:
        h = hashes.get(name, "")
        if len(h) != 64 or any(c not in "0123456789abcdef" for c in h):
            fail("invalid BLAKE3 hash for %s: %r" % (name, h))
    return hashes


def update_frozen_constants(approved, hashes):
    """Update M3_TRIANGLE_HASH/M3_CUBE_HASH; return old->new log suffixes."""
    source = root / "pkg/cherry3d/testing/frame_golden.blood"
    text = source.read_text(encoding="utf-8")
    updates = {}
    for name in approved:
        const_name = FROZEN.get(name)
        if not const_name:
            continue
        pattern = re.compile(
            r"(pub const %s: \[u8; 32\] = \[\n)(.*?)(\n\])" % const_name, re.S)
        match = pattern.search(text)
        if not match:
            fail("cannot find frozen constant %s in %s" % (const_name, source))
        old_bytes = re.findall(r"0x([0-9A-Fa-f]{2})u8", match.group(2))
        if len(old_bytes) != 32:
            fail("malformed frozen constant %s in %s" % (const_name, source))
        old_hex = "".join(b.lower() for b in old_bytes)
        new_hex = hashes[name]
        bs = [int(new_hex[i:i + 2], 16) for i in range(0, 64, 2)]
        lines = ["    " + ", ".join("0x%02Xu8" % b for b in bs[i:i + 8]) + ","
                 for i in range(0, 32, 8)]
        text = text[:match.start(2)] + "\n".join(lines) + text[match.end(2):]
        updates[name] = "\told_hash=%s\tnew_hash=%s" % (old_hex, new_hex)
    if updates:
        source.write_text(text, encoding="utf-8")
    return updates


if mode == "approve":
    if diffs:
        approved = [name for name, _, _ in diffs]
        frozen_source = root / "pkg/cherry3d/testing/frame_golden.blood"
        updates = (update_frozen_constants(approved, frozen_fixture_hashes())
                   if any(n in FROZEN for n in approved) and frozen_source.is_file()
                   else {})
        ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        with (out / "approvals.log").open("a") as log:
            for name, max_abs, changed in diffs:
                shutil.copyfile(actual / (name + ".png"), goldens / (name + ".png"))
                log.write("%s\t%s\tmax_abs_diff=%d\tchanged_pixels=%d\treason=%s%s\n"
                          % (ts, name, max_abs, changed,
                             reason.replace("\t", " ").replace("\n", " "),
                             updates.get(name, "")))
        print("pictures: approved %d golden(s)%s" % (
            len(diffs), "; %d frozen hash(es) updated" % len(updates) if updates else ""))
    else:
        print("pictures: no diff to approve")
    sys.exit(0)

sys.exit(1 if diffs else 0)
PY

[ "$diff_status" -ne 2 ] || exit 2
# The reports are on disk even when the golden tests fail, so the diff can be
# inspected before deciding between a code fix and an approved update.
if [ "$fixture" -eq 0 ]; then
    blood_bin=${BLOOD:-$HOME/.blood/bin/blood}
    if [ "$mode" = "approve" ]; then
        # An approval is only complete when the real golden gate is green in
        # all three modes (including the frozen BLAKE3 constants).
        for variant in dev release guard; do
            case "$variant" in
                dev) set -- --dev ;;
                release) set -- --release ;;
                guard) set -- --release --guard ;;
            esac
            if ! (cd "$root" && "$blood_bin" test pkg/cherry3d/testing -k golden "$@") >&2; then
                echo "pictures: golden tests failed after approval ($variant)" >&2
                exit 1
            fi
        done
    elif [ "$mode" = "check" ]; then
        if ! (cd "$root" && "$blood_bin" test pkg/cherry3d/testing -k golden) >&2; then
            echo "pictures: golden tests failed" >&2
            exit 1
        fi
    fi
fi
exit "$diff_status"
