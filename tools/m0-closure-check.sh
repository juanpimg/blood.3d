#!/bin/sh
# m0-closure-check: the M0 closure table is complete and honest (roadmap §6).
#
#   tools/m0-closure-check.sh
#
# docs/history/m0-closure.md must have one row per M0 criterion with
# `Status ∈ { pass, deviation }`; a deviation must carry a non-empty Note.
set -eu
cd "$(dirname "$0")/.."
[ -f docs/history/m0-closure.md ] || { echo "closure: missing docs/history/m0-closure.md" >&2; exit 1; }
criteria="tests arena goldens bench docs gates parity spikes deps packages budgets wasm ai-context wasm-tests"
for c in $criteria; do
    line=$(grep -F "| $c |" docs/history/m0-closure.md || true)
    [ -n "$line" ] || { echo "closure: missing criterion $c" >&2; exit 1; }
    status=$(printf '%s\n' "$line" | awk -F'|' '{gsub(/ /,"",$5); print $5}')
    note=$(printf '%s\n' "$line" | awk -F'|' '{print $6}')
    case "$status" in
      pass) ;;
      deviation) [ -n "$(printf '%s' "$note" | tr -d ' ')" ] || {
          echo "closure: $c is a deviation without a note" >&2; exit 1; } ;;
      *) echo "closure: $c has invalid status '$status'" >&2; exit 1 ;;
    esac
done
echo "ok: M0 closure (14 criteria)"
