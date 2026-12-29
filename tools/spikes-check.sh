#!/bin/sh
# spikes-check: verifies the 12-row spike table in docs/spikes.md. All green
# spike test files run in a single `blood test` invocation; on failure the
# per-row loop runs again to report the exact failing spike.
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
check_rows() {
    green=0; fallback=0; rows=0; green_files=""
    for row in $(awk -F'|' '/^\| [0-9]+ /{gsub(/ /,"",$2); print $2}' docs/spikes.md); do
        rows=$((rows + 1))
        status=$(awk -F'|' -v n="$row" '$2 ~ (" " n " ") {gsub(/ /,"",$5); print $5}' docs/spikes.md)
        file=$(ls pkg/cherry3d/spikes/spike_$(printf '%02d' "$row")_*_tests.blood 2>/dev/null || true)
        case "$status" in
          green)
            [ -n "$file" ] || { echo "spikes: $row is green but has no test file" >&2; return 1; }
            if [ "${batch:-0}" -eq 1 ]; then
                green_files="$green_files $file"
            else
                "$BLOOD" test "$file" >/dev/null || { echo "spikes: $row is green but fails" >&2; return 1; }
            fi
            green=$((green + 1)) ;;
          fallback)
            fallback=$((fallback + 1)) ;;
          *)
            echo "spikes: $row has invalid status '$status'" >&2; return 1 ;;
        esac
    done
    [ "$rows" -eq 12 ] || { echo "spikes: expected 12 rows, found $rows" >&2; return 1; }
    if [ "${batch:-0}" -eq 1 ]; then
        # shellcheck disable=SC2086
        "$BLOOD" test $green_files >/dev/null || return 1
    fi
    echo "ok: 12 spikes ($green green, $fallback fallback)"
}
batch=1
if ! check_rows; then
    batch=0
    check_rows
fi
