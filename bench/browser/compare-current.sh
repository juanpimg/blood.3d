#!/bin/sh
# Reproduces the pixel-equal cherry3d vs three.js r188 glTF comparison without
# vendoring any three.js code into the repository.
#
# Run from the workspace root:
#   bench/browser/compare-current.sh
#
# Downloads the pinned r188 modules into a fresh temporary directory, reuses
# dist/web-gltf.wasm when present (or builds examples/web-gltf from the current
# checkout), serves the harness on a free local port and runs Chrome headless
# over both pages. The /r?data= report lands in $WORK/result.json for each page
# and is validated for freshness and lit_pixels > 0.
set -eu
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
mkdir -p /tmp/opencode
WORK=$(mktemp -d /tmp/opencode/bench-current.XXXXXX)
SRV=
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
THREE_VER=0.188.0
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
GPU_FLAGS="--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu --enable-features=Vulkan"
URL="https://cdn.jsdelivr.net/npm/three@${THREE_VER}"
CHROME="${CHROME:-google-chrome-stable}"

cleanup() {
    kill "$SRV" 2>/dev/null || true
    wait "$SRV" 2>/dev/null || true
    rm -rf "$WORK"
}
trap cleanup EXIT

mkdir -p "$WORK/utils"
cp bench/browser/*.html bench/browser/*.js bench/browser/grid.glb bench/browser/serve.py "$WORK/"

for f in build/three.module.min.js build/three.core.js \
         examples/jsm/loaders/GLTFLoader.js \
         examples/jsm/utils/BufferGeometryUtils.js \
         examples/jsm/utils/SkeletonUtils.js; do
    base=$(basename "$f")
    case "$f" in
        examples/jsm/utils/*) dest="$WORK/utils/$base" ;;
        *) dest="$WORK/$base" ;;
    esac
    [ -s "$dest" ] || curl -fsSL "$URL/$f" -o "$dest"
done

# three-gltf.html lives in git history: no vendored three.js benchmark files
# are kept in main (alcance A). On a shallow checkout that commit is absent, so
# skip that page with a clear message instead of failing the whole harness.
# GPU_FLAGS selects the real adapter on Linux; set GPU_FLAGS="--enable-unsafe-swiftshader"
# to force software.
pages="cherry3d-gltf.html"
if git cat-file -e 'ecad852^{commit}' 2>/dev/null \
        && git show ecad852:bench/browser/three-gltf.html > "$WORK/three-gltf.html" 2>/dev/null; then
    pages="cherry3d-gltf.html three-gltf.html"
else
    rm -f "$WORK/three-gltf.html"
    echo "compare-current: skipping three-gltf.html (commit ecad852 unavailable; fetch full history or add the asset to bench/browser/)" >&2
fi

# Reuse an existing wasm artifact from the wasm CI lane when available.
if [ -s dist/web-gltf.wasm ]; then
    cp dist/web-gltf.wasm "$WORK/web-gltf.wasm"
else
    "$BLOOD" build examples/web-gltf --emit cdylib --release \
        --target wasm32-unknown-unknown -o "$WORK/web-gltf.wasm"
fi

python3 - "$WORK/serve.py" "$PORT" <<'PY2'
import sys
p, port = sys.argv[1], sys.argv[2]
s = open(p).read().replace("8792", port)
open(p, "w").write(s)
PY2

python3 "$WORK/serve.py" >"$WORK/serve.log" 2>&1 &
SRV=$!
# Poll readiness instead of a blind sleep: fail fast if the server exited.
python3 - "$PORT" "$SRV" <<'PY2'
import os, socket, sys, time
port, pid = int(sys.argv[1]), int(sys.argv[2])
deadline = time.monotonic() + 15.0
while time.monotonic() < deadline:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.2):
            sys.exit(0)
    except OSError:
        try:
            os.kill(pid, 0)
        except OSError:
            sys.exit("compare-current: local server exited before becoming ready")
        time.sleep(0.05)
sys.exit("compare-current: local server did not become ready in 15 s")
PY2

for page in $pages; do
    rm -f "$WORK/result.json"
    start=$(date +%s)
    timeout 110 "$CHROME" --headless=new --no-sandbox \
        --disable-dev-shm-usage $GPU_FLAGS \
        --user-data-dir="$WORK/profile-$page" \
        --window-size=640,360 "http://127.0.0.1:$PORT/$page" >/dev/null 2>&1 || true
    printf '%s: ' "$page"
    python3 - "$WORK/result.json" "$start" "$page" <<'PY2'
import json, os, sys
path, start, page = sys.argv[1], float(sys.argv[2]), sys.argv[3]
if not os.path.isfile(path):
    sys.exit(f"compare-current: {page} did not produce result.json")
if os.path.getmtime(path) < start - 1.0:
    sys.exit(f"compare-current: {page} produced a stale result.json")
d = json.load(open(path, encoding="utf-8"))
if "error" in d:
    sys.exit(f"compare-current: {page} reported an error: {d['error']}")
for key in ("lit_pixels", "p50_ms", "p95_ms", "draw_calls"):
    if key not in d:
        sys.exit(f"compare-current: {page} result.json is missing {key}")
if not (d["lit_pixels"] > 0):
    sys.exit(f"compare-current: {page} lit_pixels={d['lit_pixels']} (expected > 0)")
print("lit=%d p50=%.2f p95=%.2f draws=%d" % (
    d["lit_pixels"], d["p50_ms"], d["p95_ms"], d["draw_calls"]))
PY2
done
