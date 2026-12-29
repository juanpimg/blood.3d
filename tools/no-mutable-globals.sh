#!/bin/sh
# no-mutable-globals: the core has no hidden mutable state (roadmap §1).
# Fails if a `static mut` / `global mut` declaration appears under
# pkg/cherry3d: services are explicit (`needs`), owners are visible and
# caches are declared.
#
#   tools/no-mutable-globals.sh [--extra FILE]
#
# --extra adds one more file to the scan (used by the negative tests).
set -eu
cd "$(dirname "$0")/.."
extra=""
if [ "${1:-}" = "--extra" ]; then
    [ "$#" -ge 2 ] || { echo "no-mutable-globals: --extra needs a FILE" >&2; exit 2; }
    extra="$2"
    shift 2
fi
[ "$#" -eq 0 ] || { echo "usage: tools/no-mutable-globals.sh [--extra FILE]" >&2; exit 2; }
if [ -n "$extra" ] && [ ! -f "$extra" ]; then
    echo "no-mutable-globals: no such file: $extra" >&2
    exit 2
fi

files=$(find pkg/cherry3d -type f -name '*.blood' -not -path '*/.blood/*' | sort)
if [ -n "$extra" ]; then
    files="$files
$extra"
fi

# grep -n keeps file:line: for the report; no match is the success path.
matches=$(printf '%s\n' "$files" \
    | xargs grep -InE '^[[:space:]]*(static|global)[[:space:]]+mut' 2>/dev/null \
    || true)
if [ -n "$matches" ]; then
    printf '%s\n' "$matches" >&2
    echo "no-mutable-globals: mutable global found in core packages" >&2
    exit 1
fi
echo "ok: no mutable globals in core packages"
