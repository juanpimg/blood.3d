#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
enforce=0
if [ "${1:-}" = "--enforce" ]; then enforce=1; shift; fi
wasm="${1:-dist/wasm-smoke.wasm}"
[ -f "$wasm" ] || { echo "size-check: missing $wasm (build it first)" >&2; exit 2; }
ceiling=$(python3 -c 'import json;d=json.load(open("size-budget.json"));print(d["entries"][0]["ceiling_bytes"])')
state=$(python3 -c 'import json;d=json.load(open("size-budget.json"));print(d["entries"][0]["state"])')
actual=$(brotli -q 11 -c "$wasm" | wc -c)
echo "size: B-WASM-BASE brotli=$actual ceiling=$ceiling state=$state"
if [ "$actual" -gt "$ceiling" ]; then
    if [ "$enforce" -eq 1 ] || [ "$state" != "provisional" ]; then
        echo "size: B-WASM-BASE exceeds ceiling" >&2; exit 1
    fi
    echo "size: over ceiling but provisional, not blocking"
fi
