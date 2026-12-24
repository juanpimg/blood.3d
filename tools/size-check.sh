#!/bin/sh
# size-check: brotli size of one wasm artifact against one size-budget entry.
#
#   tools/size-check.sh [--enforce] [--id B-WASM-BASE] [--brotli SIZEFILE] [WASM]
#
# Without --id the entry is selected by matching `artifact` against WASM (exact
# relative path or basename); when several entries share an artifact the
# strictest (smallest) ceiling is enforced. With --id the measured file must
# match that entry's `artifact`, so a budget can never be checked against the
# wrong wasm. The default artifact is dist/wasm-smoke.wasm.
# A provisional entry only reports an overrun; --enforce or a calibrated or
# frozen entry blocks.
set -eu
cd "$(dirname "$0")/.."
enforce=0
id=""
brotli_file=""
while [ "$#" -gt 0 ]; do
    case "$1" in
        --enforce) enforce=1; shift ;;
        --brotli)
            [ "$#" -ge 2 ] || { echo "size-check: --brotli needs a file" >&2; exit 2; }
            brotli_file=$2
            shift 2
            ;;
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
row=$(python3 - "$id" "$wasm" <<'PY'
import json, os, sys

want, wasm = sys.argv[1], sys.argv[2]
entries = json.load(open("size-budget.json", encoding="utf-8"))["entries"]

def norm(p):
    p = p.replace("\\", "/")
    while p.startswith("./"):
        p = p[2:]
    return p

def matches(path, artifact):
    a, b = norm(path), norm(artifact)
    return a == b or os.path.basename(a) == os.path.basename(b)

if want:
    found = [e for e in entries if e.get("id") == want]
    if not found:
        print(f"size-check: no size-budget entry with id {want}", file=sys.stderr)
        sys.exit(1)
    entry = found[0]
    if not matches(wasm, entry["artifact"]):
        print(f"size-check: --id {want} expects artifact '{entry['artifact']}', got '{wasm}'",
              file=sys.stderr)
        sys.exit(1)
else:
    found = [e for e in entries if matches(wasm, e["artifact"])]
    if not found:
        print(f"size-check: no size-budget entry for artifact '{wasm}' (pass --id to select one)",
              file=sys.stderr)
        sys.exit(1)
    entry = min(found, key=lambda e: int(e["ceiling_bytes"]))

print(entry["ceiling_bytes"], entry["state"], entry["id"], entry.get("quality", 11))
PY
)
ceiling=${row%% *}
rest=${row#* }
state=${rest%% *}
rest=${rest#* }
entry_id=${rest%% *}
quality=${rest#* }
if [ -n "$brotli_file" ]; then
    [ -f "$brotli_file" ] || { echo "size-check: missing $brotli_file" >&2; exit 2; }
    actual=$(tr -d ' \n' < "$brotli_file")
else
    actual=$(brotli -q "$quality" -c "$wasm" | wc -c | tr -d ' ')
fi
echo "size: $entry_id brotli=$actual ceiling=$ceiling state=$state"
if [ "$actual" -gt "$ceiling" ]; then
    if [ "$enforce" -eq 1 ] || [ "$state" != "provisional" ]; then
        echo "size: $entry_id exceeds ceiling" >&2; exit 1
    fi
    echo "size: over ceiling but provisional, not blocking"
fi
