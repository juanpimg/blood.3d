#!/bin/sh
# check-structure: module size, folder fan-out and test naming gate
# (Ola 15 / Task A8).
#
#   tools/check-structure.sh [--root DIR] [--list]
#
# Production `.blood` files under pkg/, bench/ and tools/ (excluding
# *_tests.blood, *_tests_*.blood, examples/*, films/* and pkg/cherry3d/spikes)
# must stay at or below 750 LOC, and a directory at or below 25 such files.
# Test files must not be named *_tests_*.blood nor export `pub` items.
#
# tools/structure-allowlist.txt holds pre-existing exceptions as `path max`
# (max LOC for files, max file count for directories). The allowlist is a
# decreasing ratchet: an entry whose limit already meets the gate is stale and
# fails until it is removed or lowered, and the `# ratchet entries=N` ceiling
# must match the number of entries.
#
# --root selects another workspace root (used by tools/tests/check_structure_test.sh);
# --list prints current violations to stdout and exits 0.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
list=0
while [ "$#" -gt 0 ]; do
    case "$1" in
        --root)
            [ "$#" -ge 2 ] || { echo "check-structure: --root needs a DIR" >&2; exit 2; }
            [ -d "$2" ] || { echo "check-structure: no such directory: $2" >&2; exit 2; }
            root=$(CDPATH= cd -- "$2" && pwd)
            shift 2
            ;;
        --list) list=1; shift ;;
        *) echo "usage: tools/check-structure.sh [--root DIR] [--list]" >&2; exit 2 ;;
    esac
done
cd "$root"

MAX_LOC=750
MAX_FILES=25
allow=tools/structure-allowlist.txt
[ -f "$allow" ] || { echo "check-structure: missing $allow" >&2; exit 1; }

tmp="${TMPDIR:-/tmp}/check-structure.$$"
mkdir -p "$tmp"
trap 'rm -rf "$tmp"' EXIT INT TERM
: > "$tmp/violations"
: > "$tmp/allow"

# Parse allowlist: comments blank lines ignored; `path max` only.
awk -v file="$allow" '
    BEGIN { bad = 0 }
    /^[[:space:]]*(#|$)/ { next }
    {
        if (NF != 2 || $2 !~ /^[0-9]+$/) {
            printf "check-structure: %s:%d: malformed allowlist entry: %s\n", file, NR, $0 > "/dev/stderr"
            bad = 1
            next
        }
        if ($1 in seen) {
            printf "check-structure: %s:%d: duplicate allowlist entry: %s\n", file, NR, $1 > "/dev/stderr"
            bad = 1
            next
        }
        seen[$1] = 1
        print $1 "\t" $2
    }
    END { exit bad ? 1 : 0 }
' "$allow" > "$tmp/allow" || exit 1

ceiling=$(awk '
    /^[[:space:]]*#[[:space:]]*ratchet[[:space:]]+entries=/ {
        n = $0
        sub(/^.*entries=/, "", n)
        sub(/[^0-9].*$/, "", n)
        print n
        exit
    }
' "$allow")
if [ -z "$ceiling" ]; then
    echo "check-structure: $allow: missing '# ratchet entries=N' ceiling" >&2
    exit 1
fi

# Collect production files (sorted), excluding tests, examples, films and spikes.
dirs=""
for d in pkg bench tools; do
    [ -d "$d" ] && dirs="$dirs $d"
done
# shellcheck disable=SC2086
find $dirs -path '*/spikes' -prune -o -path '*/mcp/templates' -prune -o \
    -path '*/.blood' -prune -o -path '*/.git' -prune -o \
    -type f -name '*.blood' -print | LC_ALL=C sort > "$tmp/all"

awk -v max_loc="$MAX_LOC" -v max_files="$MAX_FILES" '
    /_tests\./ || /_tests_.*\.blood$/ { next }
    { print }
' "$tmp/all" > "$tmp/prod"

# 1. File LOC and directory fan-out.
awk -v max_loc="$MAX_LOC" '
    { file = $0; n = 0; while ((getline line < file) > 0) n++; close(file)
      if (n > max_loc) printf "%s:1: %d LOC (max %d)\n", file, n, max_loc
    }
' "$tmp/prod" >> "$tmp/violations"

awk -v max_files="$MAX_FILES" '
    {
        p = $0
        sub("/[^/]*$", "", p)  # string regex: BSD awk rejects / inside /[^/]/
        if (p == "") p = "."
        count[p]++
    }
    END {
        for (d in count)
            if (count[d] > max_files)
                printf "%s:1: %d production .blood files (max %d)\n", d, count[d], max_files
    }
' "$tmp/prod" | LC_ALL=C sort >> "$tmp/violations"

# 2. Forbidden *_tests_*.blood naming and `pub` items inside *_tests.blood.
awk '
    /_tests_.*\.blood$/ {
        printf "%s:1: forbidden *_tests_*.blood test filename\n", $0
        next
    }
    /_tests\.blood$/ {
        file = $0
        n = 0
        while ((getline line < file) > 0) {
            n++
            if (line ~ /^[[:space:]]*pub[[:space:]]+(linear[[:space:]]+)?(fn|struct|enum|const|trait|service|layer)([^A-Za-z0-9_]|$)/)
                printf "%s:%d: pub item in test file\n", file, n
        }
        close(file)
    }
' "$tmp/all" | LC_ALL=C sort >> "$tmp/violations"

LC_ALL=C sort -o "$tmp/violations" "$tmp/violations"

# 3. Allowlist ratchet: every violation must be allowed with headroom, every
#    entry must be exceeded by the current value (otherwise it is stale).
python3 - "$tmp/violations" "$tmp/allow" "$ceiling" "$allow" "$MAX_LOC" "$MAX_FILES" <<'PY' 2> "$tmp/errors"
import sys

viol_path, allow_path, ceiling_raw, allow_name, max_loc_raw, max_files_raw = sys.argv[1:7]
ceiling = int(ceiling_raw)
max_loc, max_files = int(max_loc_raw), int(max_files_raw)
errors = []

allowed = {}
with open(allow_path, encoding="utf-8") as fh:
    for line in fh:
        path, limit = line.rstrip("\n").split("\t")
        allowed[path] = int(limit)

if len(allowed) != ceiling:
    errors.append(
        "check-structure: %s: ratchet entries=%d does not match %d allowlist entries"
        % (allow_name, ceiling, len(allowed))
    )

# Measured value per path from the violation lines (`path:line: ...`).
measured = {}
test_pubs = {}
first_pub_line = {}
with open(viol_path, encoding="utf-8") as fh:
    for line in fh:
        loc = line.split(":", 2)
        path, detail = loc[0], loc[2]
        if "pub item in test file" in detail:
            test_pubs[path] = test_pubs.get(path, 0) + 1
            first_pub_line.setdefault(path, loc[1])
            continue
        if "LOC (max" in detail:
            value, gate_limit = int(detail.split(" LOC", 1)[0]), max_loc
        elif "production .blood files (max" in detail:
            value, gate_limit = int(detail.split(" production", 1)[0]), max_files
        else:
            errors.append("check-structure: " + line.rstrip("\n"))
            continue
        if path not in allowed:
            errors.append("check-structure: " + line.rstrip("\n") + " (not allowlisted)")
        elif value > allowed[path]:
            errors.append(
                "check-structure: %s: value %d exceeds allowlist max %d"
                % (path, value, allowed[path])
            )
        measured[path] = (value, gate_limit)

for path, count in sorted(test_pubs.items()):
    loc = "%s:%s" % (path, first_pub_line[path])
    if path not in allowed:
        errors.append("check-structure: %s: %d pub items in test file (not allowlisted)" % (loc, count))
    elif count > allowed[path]:
        errors.append(
            "check-structure: %s: %d pub items exceed allowlist max %d"
            % (loc, count, allowed[path])
        )
    measured[path] = (count, 0)

for path, limit in sorted(allowed.items()):
    if path not in measured:
        errors.append("check-structure: %s: stale allowlist entry (no violation)" % path)
    else:
        value, gate_limit = measured[path]
        if value <= gate_limit:
            errors.append(
                "check-structure: %s: stale allowlist entry (meets gate limit %d <= %d)"
                % (path, value, gate_limit)
            )
        elif limit > value:
            errors.append(
                "check-structure: %s: loose allowlist max %d (tighten to %d)"
                % (path, limit, value)
            )

for err in errors:
    print(err, file=sys.stderr)
PY

if [ "$list" -eq 1 ]; then
    cat "$tmp/violations"
    exit 0
fi

if [ -s "$tmp/errors" ]; then
    cat "$tmp/errors" >&2
    exit 1
fi
echo "ok: structure gate (<= $MAX_LOC LOC, <= $MAX_FILES files/dir, $ceiling ratchet entries)"
