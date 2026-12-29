#!/bin/sh
# check-c3d: every emitted C3D code is registered and every registered code
# is emitted (roadmap §5.7: "todo código emitido está registrado y
# documentado").
#
#   tools/check-c3d.sh [--extra FILE]
#
# Codes are the four digits of `C3D-XXXX`. They are read from every tracked
# .blood source and from the registry in docs/errors.md. --extra adds one
# more source file (used by the negative tests).
set -eu
cd "$(dirname "$0")/.."
extra=""
if [ "${1:-}" = "--extra" ]; then
    [ "$#" -ge 2 ] || { echo "check-c3d: --extra needs a FILE" >&2; exit 2; }
    extra="$2"
    shift 2
fi
[ "$#" -eq 0 ] || { echo "usage: tools/check-c3d.sh [--extra FILE]" >&2; exit 2; }
if [ -n "$extra" ] && [ ! -f "$extra" ]; then
    echo "check-c3d: no such file: $extra" >&2
    exit 2
fi

registry=docs/errors.md
[ -f "$registry" ] || { echo "check-c3d: missing $registry" >&2; exit 1; }

files=$(tools/blood-sources.sh)
if [ -n "$extra" ]; then
    files="$files
$extra"
fi

used=$(printf '%s\n' "$files" \
    | xargs grep -ohE 'C3D-[0-9]{4}' 2>/dev/null \
    | sort -u || true)
registered=$(grep -ohE 'C3D-[0-9]{4}' "$registry" | sort -u || true)

status=0
for code in $used; do
    if ! printf '%s\n' "$registered" | grep -qx "$code"; then
        echo "unregistered C3D code: $code" >&2
        status=1
    fi
done
for code in $registered; do
    if ! printf '%s\n' "$used" | grep -qx "$code"; then
        echo "registered but never emitted: $code" >&2
        status=1
    fi
done
[ "$status" -eq 0 ] || exit 1
dups=$(python3 - <<'PY2'
import glob, re
seen = {}
for path in (["pkg/cherry3d/loaders/gltf/hardening_tests.blood"] if False else []):
    pass
import subprocess
files = subprocess.check_output(["tools/blood-sources.sh"], text=True).splitlines()
for path in files:
    in_id = False
    for line in open(path, encoding="utf-8", errors="ignore"):
        if "c3d_id(" in line: in_id = True
        elif in_id and line.startswith("pub fn "): in_id = False
        if in_id:
            m = re.search(r'=> "(C3D-[0-9]{4})"', line)
            if m: seen.setdefault(m.group(1), set()).add(path)
# A code must not be returned by more than one distinct c3d_id body.
bodies = {}
for path in files:
    src = open(path, encoding="utf-8", errors="ignore").read()
    for body in re.findall(r'pub fn [A-Za-z0-9_.]+\.c3d_id\([^)]*\) -> str \{.*?\n\}', src, re.S):
        for code in re.findall(r'=> "(C3D-[0-9]{4})"', body):
            bodies.setdefault(code, []).append(path + ":" + body.splitlines()[0])
for code, locs in sorted(bodies.items()):
    if len(set(locs)) > 1:
        print(code)
PY2
)
if [ -n "$dups" ]; then
    echo "duplicate c3d_id arm:" >&2
    printf '%s\n' "$dups" >&2
    exit 1
fi
count=$(printf '%s\n' "$registered" | grep -c . || true)
echo "ok: $count C3D codes registered and emitted, no duplicate arms"
