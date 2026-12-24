#!/bin/sh
# Smoke + stress test of El Coloso de Cristal on an iPhone-sized viewport (375x667).
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
WORK=/tmp/opencode/web-colossus-smoke
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
mkdir -p "$WORK"
cp examples/web-colossus/index.html examples/web-colossus/host.js \
   examples/web-colossus/smoke.html examples/web-colossus/skinned.glb "$WORK/"
"$BLOOD" build examples/web-colossus --emit cdylib --release \
    --target wasm32-unknown-unknown -o "$WORK/web-colossus.wasm"
sed "s/8792/$PORT/" bench/browser/serve.py > "$WORK/serve.py"
cd "$WORK" && python3 serve.py >"$WORK/serve.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
sleep 1
rm -f "$WORK/result.json"
timeout 90 google-chrome-stable --headless=new --no-sandbox --disable-dev-shm-usage \
    --ignore-gpu-blocklist --use-gl=angle --use-angle=gl \
    --user-data-dir="/tmp/opencode/bench/colossus-$$" \
    --enable-logging=stderr --window-size=375,667 \
    "http://127.0.0.1:$PORT/smoke.html" >"$WORK/chrome.log" 2>&1 || true
grep -i "CONSOLE" "$WORK/chrome.log" | grep -viE "portal|qt\.|deprecated" | head -3 || true
python3 - "$WORK/result.json" "$WORK/web-colossus.wasm" "${1:-}" <<'PY'
import json, os, subprocess, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
brotli = int(subprocess.check_output(f"brotli -q 11 -c {sys.argv[2]} | wc -c", shell=True))
print(json.dumps(d, ensure_ascii=False))
print(f"wasm raw={os.path.getsize(sys.argv[2])} B brotli={brotli} B")
assert d.get("errors", []) == [], d.get("errors")
assert d.get("lit_pixels", 0) > 0, "empty frame"
assert 1 <= d.get("draws", 0) <= 14, "draw call budget"
assert d.get("state_changed") is True, "touch input did not change state"
assert d.get("wave", 0) >= 1, "wave did not start"
assert d["canvas"][0] <= 750, "DPR above 2 on iPhone viewport"
assert brotli <= 163840, "wasm size budget"
if sys.argv[3] == "--stress":
    assert d.get("stress_ms", 0) > 0 and d.get("stress_ms", 999) < 50, "frame time"
PY
