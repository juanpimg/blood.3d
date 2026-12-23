#!/bin/sh
# check-b3d: every emitted B3D code is registered and every registered code
# is emitted (roadmap §5.7: "todo código emitido está registrado y
# documentado").
#
#   tools/check-b3d.sh [--extra FILE]
#
# Codes are the four digits of `B3D-XXXX`. They are read from every tracked
# .blood source and from the registry in docs/errors.md. --extra adds one
# more source file (used by the negative tests).
set -eu
cd "$(dirname "$0")/.."
extra=""
if [ "${1:-}" = "--extra" ]; then
    [ "$#" -ge 2 ] || { echo "check-b3d: --extra needs a FILE" >&2; exit 2; }
    extra="$2"
    shift 2
fi
[ "$#" -eq 0 ] || { echo "usage: tools/check-b3d.sh [--extra FILE]" >&2; exit 2; }
if [ -n "$extra" ] && [ ! -f "$extra" ]; then
    echo "check-b3d: no such file: $extra" >&2
    exit 2
fi

registry=docs/errors.md
[ -f "$registry" ] || { echo "check-b3d: missing $registry" >&2; exit 1; }

files=$(find pkg examples bench -type f -name '*.blood' -not -path '*/.blood/*' | sort)
if [ -n "$extra" ]; then
    files="$files
$extra"
fi

used=$(printf '%s\n' "$files" \
    | xargs grep -ohE 'B3D-[0-9]{4}' 2>/dev/null \
    | sort -u || true)
registered=$(grep -ohE 'B3D-[0-9]{4}' "$registry" | sort -u || true)

status=0
for code in $used; do
    if ! printf '%s\n' "$registered" | grep -qx "$code"; then
        echo "unregistered B3D code: $code" >&2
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
count=$(printf '%s\n' "$registered" | grep -c . || true)
echo "ok: $count B3D codes registered and emitted"
