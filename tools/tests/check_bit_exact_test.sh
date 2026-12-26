#!/bin/sh
# check_bit_exact_test: autonomous fixture test for tools/check-bit-exact.sh
#
#   sh tools/tests/check_bit_exact_test.sh
#
# Checks that the gate:
# 1. passes `--require d1` on a 1-LSB difference;
# 2. fails `--require d1` on a 2-LSB difference;
# 3. fails `--require d2` on a 1-LSB difference and passes on identical frames;
# 4. never prints `ok` when a backend/reference is missing (exit 3).
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
checker="$root/tools/check-bit-exact.sh"
tmp=$(mktemp -d /home/jp/opencode-bit-exact-test.XXXXXX)
trap 'rm -rf "$tmp"' EXIT

python3 - "$tmp" << 'PY'
import sys
from pathlib import Path
d = Path(sys.argv[1])
base = bytes([40, 50, 60, 255] * 400)
(d / "a.rgba").write_bytes(base)
(d / "d1.rgba").write_bytes(bytes([41]) + base[1:])
(d / "d2.rgba").write_bytes(bytes([42]) + base[1:])
PY

if ! "$checker" --cpu "$tmp/a.rgba" --gl "$tmp/d1.rgba" --require d1 --json >"$tmp/out" 2>&1; then
    echo "FAIL: expected --require d1 to pass on 1 LSB" >&2; cat "$tmp/out" >&2; exit 1
fi
grep -Fq '"max":1' "$tmp/out" || { echo "FAIL: expected max 1" >&2; exit 1; }

status=0
"$checker" --cpu "$tmp/a.rgba" --gl "$tmp/d2.rgba" --require d1 --json >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for --require d1 on 2 LSB, got $status" >&2; cat "$tmp/out" >&2; exit 1
fi

status=0
"$checker" --cpu "$tmp/a.rgba" --gl "$tmp/d1.rgba" --require d2 --json >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for --require d2 on 1 LSB, got $status" >&2; cat "$tmp/out" >&2; exit 1
fi

if ! "$checker" --cpu "$tmp/a.rgba" --gl "$tmp/a.rgba" --require d2 --json >"$tmp/out" 2>&1; then
    echo "FAIL: expected --require d2 to pass on identical frames" >&2; cat "$tmp/out" >&2; exit 1
fi

status=0
"$checker" --frames 405 --backend both --cpu-dir "$tmp/missing" --require d2 >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 3 ] || grep -Fq 'ok:' "$tmp/out"; then
    echo "FAIL: expected exit 3 and no 'ok' with missing backend/reference" >&2; cat "$tmp/out" >&2; exit 1
fi

echo "ok: check-bit-exact fixture tests"
