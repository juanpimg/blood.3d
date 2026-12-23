#!/bin/sh
# size-check: brotli size of one wasm artifact against one size-budget entry.
#
#   tools/size-check.sh [--enforce] [--id B-WASM-BASE] [WASM]
#
# The default id is the first entry of size-budget.json and the default
# artifact is dist/wasm-smoke.wasm, so the no-argument behaviour is unchanged.
# A provisional entry only reports an overrun; --enforce or a calibrated or
# frozen entry blocks.
set -eu
cd "$(dirname "$0")/.."
enforce=0
id=""
while [ "$#" -gt 0 ]; do
    case "$1" in
        --enforce) enforce=1; shift ;;
        --id)
            [ "$#" -ge 2 ] || { echo "size-check: --id needs a value" >&2; exit 2; }
            id=$2
            shift 2
            ;;
        --) shift; break ;;
        -*) echo "size-check: unknown option $1" >&2; exit 2 ;;
        *) break ;;
    esac
done
wasm="${1:-dist/wasm-smoke.wasm}"
[ -f "$wasm" ] || { echo "size-check: missing $wasm (build it first)" >&2; exit 2; }
row=$(python3 - "$id" <<'PY'
import json
import sys

want = sys.argv[1]
entries = json.load(open("size-budget.json"))["entries"]
if want:
    matches = [entry for entry in entries if entry.get("id") == want]
    if not matches:
        print(f"size-check: no size-budget entry with id {want}", file=sys.stderr)
        sys.exit(1)
    entry = matches[0]
else:
    entry = entries[0]
print(entry["ceiling_bytes"], entry["state"], entry["id"])
PY
)
ceiling=${row%% *}
rest=${row#* }
state=${rest%% *}
entry_id=${rest#* }
actual=$(brotli -q 11 -c "$wasm" | wc -c)
echo "size: $entry_id brotli=$actual ceiling=$ceiling state=$state"
if [ "$actual" -gt "$ceiling" ]; then
    if [ "$enforce" -eq 1 ] || [ "$state" != "provisional" ]; then
        echo "size: $entry_id exceeds ceiling" >&2; exit 1
    fi
    echo "size: over ceiling but provisional, not blocking"
fi
