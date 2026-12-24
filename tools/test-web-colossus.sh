#!/bin/sh
# Smoke + stress test of El Coloso de Cristal on an iPhone-sized viewport (375x667).
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
WORK=/tmp/opencode/web-colossus-smoke
PROFILE=$(mktemp -d /tmp/opencode/bench/colossus-profile.XXXXXX)
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
mkdir -p "$WORK"
cp examples/web-colossus/index.html examples/web-colossus/host.js \
   examples/web-colossus/smoke.html examples/web-colossus/skinned.glb "$WORK/"
"$BLOOD" build examples/web-colossus --emit cdylib --release \
    --target wasm32-unknown-unknown -o "$WORK/web-colossus.wasm"
sed "s/8792/$PORT/" bench/browser/serve.py > "$WORK/serve.py"
python3 "$WORK/serve.py" >"$WORK/serve.log" 2>&1 &
SRV=$!
cleanup() {
    kill "$SRV" 2>/dev/null || true
    wait "$SRV" 2>/dev/null || true
    rm -rf "$PROFILE" "$WORK"
}
trap cleanup EXIT
sleep 1
rm -f "$WORK/result.json"
timeout 90 google-chrome-stable --headless=new --no-sandbox --disable-dev-shm-usage \
    --ignore-gpu-blocklist --use-gl=angle --use-angle=gl \
    --user-data-dir="$PROFILE" \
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
assert d.get("gl_error", -1) == 0, "WebGL error"
assert d.get("self_test", -1) == 0, "invariant self-test failed"
assert d.get("empty_lit_pixels", -1) < 50, "empty frame false positive (vignette/grain)"
assert d.get("lit_pixels", 0) > 500, "empty frame"
assert 1 <= d.get("draws", 0) <= 14, "draw call budget"
assert d.get("state_changed") is True, "touch input did not change state"
assert 1 <= d.get("boss_draws", 0) <= 14, "boss draw call budget"
assert d.get("boss_gl_error", -1) == 0, "boss GL error"
assert d.get("boss_hp", 0) > 0 and d.get("boss_leg_x", 0) != 0, "boss not active / IK not solved"
assert d.get("read_pixels_bytes", 0) == d["canvas"][0] * d["canvas"][1] * 4, "gl_read_pixels ABI"
inp = d.get("input", {})
assert inp.get("joy_x", 0) < -0.1, "joystick not mirrored to screen-right"
assert inp.get("aim_nx", 0) < -0.1, "aim not mirrored to screen-right"
assert inp.get("fire") == 1, "fire input missing"
assert inp.get("pointers") == 2, "multitouch input missing"
assert inp.get("dash_cd", 0) > 0, "dash edge lost"
assert d.get("wave", 0) >= 1, "wave did not start"
assert d["canvas"][0] <= 750, "DPR above 2 on iPhone viewport"
assert brotli <= 163840, "wasm size budget"
if sys.argv[3] == "--stress":
    assert d.get("stress_ms", 0) > 0 and d.get("stress_ms", 999) < 50, "frame time"
PY
