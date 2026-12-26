#!/bin/sh
# check-copy-notices: provenance gate for code adapted from Bloodshot.
#
#   tools/check-copy-notices.sh [--root DIR]
#
# Every `Adapted from bloodshot <ruta>` header under pkg/, examples/, bench/
# and tools/ (ignoring *.md) must have a row naming `<ruta>` in
# THIRD-PARTY-NOTICES.md, which must also reproduce the upstream MIT license
# (Copyright (c) 2026 Anomaly). --root selects another workspace root
# (used by tools/tests/check_copy_notices_test.sh).
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
if [ "${1:-}" = "--root" ]; then
    [ "$#" -ge 2 ] || { echo "check-copy-notices: --root needs a DIR" >&2; exit 2; }
    [ -d "$2" ] || { echo "check-copy-notices: no such directory: $2" >&2; exit 2; }
    root=$(CDPATH= cd -- "$2" && pwd)
    shift 2
fi
[ "$#" -eq 0 ] || { echo "usage: tools/check-copy-notices.sh [--root DIR]" >&2; exit 2; }
cd "$root"

notices=THIRD-PARTY-NOTICES.md
[ -f "$notices" ] || { echo "check-copy-notices: missing $notices" >&2; exit 1; }

fail=0
for phrase in 'MIT License' 'Copyright (c) 2026 Anomaly' \
              'Permission is hereby granted, free of charge' \
              'THE SOFTWARE IS PROVIDED "AS IS"'; do
    if ! grep -Fq -- "$phrase" "$notices"; then
        echo "check-copy-notices: missing upstream MIT notice text: $phrase" >&2
        fail=1
    fi
done

dirs=""
for d in pkg examples bench tools; do
    if [ -d "$d" ]; then
        dirs="$dirs $d"
    fi
done
matches=""
if [ -n "$dirs" ]; then
    scan_status=0
    matches=$(grep -RInE --exclude='*.md' '^[[:space:]]*//[[:space:]]*Adapted from bloodshot[[:space:]]' $dirs 2>/dev/null) || scan_status=$?
    if [ "$scan_status" -gt 1 ]; then
        echo "check-copy-notices: scan failed (grep status $scan_status)" >&2
        exit 1
    fi
fi

rows=$(mktemp)
trap 'rm -f "$rows"' EXIT HUP INT TERM
# Column 2 of the notice table (`| <local> | <upstream> | <commit> |`):
# match the exact upstream path, never a substring of another row.
awk -F '|' '/^[[:space:]]*\|/ {
    col = $3
    gsub(/^[[:space:]]+|[[:space:]]+$/, "", col)
    if (col != "" && col != "---" && col != "fichero bloodshot") print col
}' "$notices" > "$rows"

count=0
while IFS= read -r match; do
    [ -n "$match" ] || continue
    count=$((count + 1))
    file=${match%%:*}
    rest=${match#*:}
    lineno=${rest%%:*}
    content=${rest#*:}
    orig=$(printf '%s\n' "$content" \
        | sed -n 's/.*Adapted from bloodshot[[:space:]]\{1,\}\([^[:space:]]*\).*/\1/p')
    if [ -z "$orig" ]; then
        echo "check-copy-notices: $file:$lineno: malformed adaptation header" >&2
        fail=1
        continue
    fi
    if ! grep -Fxq -- "$orig" "$rows"; then
        echo "check-copy-notices: $file:$lineno: Adapted from bloodshot $orig has no row in $notices" >&2
        fail=1
    fi
done <<EOF
$matches
EOF

[ "$fail" -eq 0 ] || exit 1
echo "ok: $count adapted bloodshot headers have notice rows; MIT license present"
