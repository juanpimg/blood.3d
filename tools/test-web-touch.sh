#!/bin/sh
# Smoke test of examples/web-touch on an iPhone-sized viewport (375x667).
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
WORK=/tmp/opencode/web-touch-smoke
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
mkdir -p "$WORK"
cp examples/web-touch/index.html examples/web-touch/host.js examples/web-touch/smoke.html "$WORK/"
"$BLOOD" build examples/web-touch --emit cdylib --release \
    --target wasm32-unknown-unknown -o "$WORK/web-touch.wasm"
sed "s/8792/$PORT/" bench/browser/serve.py > "$WORK/serve.py"
cd "$WORK" && python3 serve.py >"$WORK/serve.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
sleep 1
rm -f "$WORK/result.json"
timeout 90 google-chrome-stable --headless=new --no-sandbox --disable-dev-shm-usage \
    --ignore-gpu-blocklist --use-gl=angle --use-angle=gl \
    --user-data-dir="/tmp/opencode/bench/touch-smoke-$$" \
    --window-size=375,667 "http://127.0.0.1:$PORT/smoke.html" >/dev/null 2>&1 || true
python3 - "$WORK/result.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
print(json.dumps(d, ensure_ascii=False))
assert d.get("errors", []) == [], d.get("errors")
assert d.get("lit_pixels", 0) > 0, "empty frame"
assert d.get("draws", 0) >= 1, "no draw calls"
assert d.get("state_changed") is True, "touch input did not change state"
assert d["canvas"][0] <= 750, "DPR above 2 on iPhone viewport"
assert d["wave"] >= 1 and d["hp"] >= 0
PY
