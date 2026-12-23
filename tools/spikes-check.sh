#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
green=0; fallback=0; rows=0
for row in $(awk -F'|' '/^\| [0-9]+ /{gsub(/ /,"",$2); print $2}' docs/spikes.md); do
    rows=$((rows + 1))
    status=$(awk -F'|' -v n="$row" '$2 ~ (" " n " ") {gsub(/ /,"",$5); print $5}' docs/spikes.md)
    file=$(ls pkg/blood3d/spikes/spike_$(printf '%02d' "$row")_*_tests.blood 2>/dev/null || true)
    case "$status" in
      green)
        [ -n "$file" ] || { echo "spikes: $row is green but has no test file" >&2; exit 1; }
        "$BLOOD" test "$file" >/dev/null || { echo "spikes: $row is green but fails" >&2; exit 1; }
        green=$((green + 1)) ;;
      fallback)
        fallback=$((fallback + 1)) ;;
      *)
        echo "spikes: $row has invalid status '$status'" >&2; exit 1 ;;
    esac
done
[ "$rows" -eq 12 ] || { echo "spikes: expected 12 rows, found $rows" >&2; exit 1; }
echo "ok: 12 spikes ($green green, $fallback fallback)"
