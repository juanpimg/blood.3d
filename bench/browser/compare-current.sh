#!/bin/sh
# Reproduces the pixel-equal blood.3d vs three.js r188 glTF comparison without
# vendoring any three.js code into the repository.
#
# Run from the workspace root:
#   bench/browser/compare-current.sh
#
# Downloads the pinned r188 modules into a fresh temporary directory, builds
# examples/web-gltf from the current checkout, serves the harness on
# 127.0.0.1:8795 and runs Chrome headless over both pages. The /r?data= report
# lands in $WORK/result.json for each page; $WORK and the Chrome profiles are
# removed on exit.
set -eu
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
WORK=$(mktemp -d /tmp/opencode/bench-current.XXXXXX)
SRV=
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
THREE_VER=0.188.0
PORT=8795
GPU_FLAGS="--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu --enable-features=Vulkan"
URL="https://cdn.jsdelivr.net/npm/three@${THREE_VER}"

cleanup() {
    kill "$SRV" 2>/dev/null || true
    wait "$SRV" 2>/dev/null || true
    rm -rf "$WORK"
}
trap cleanup EXIT

mkdir -p "$WORK/utils"
cp bench/browser/*.html bench/browser/*.js bench/browser/grid.glb bench/browser/serve.py "$WORK/"
cp examples/web-gltf/main.blood "$WORK/" 2>/dev/null || true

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
# are kept in main (alcance A). GPU_FLAGS selects the real adapter on Linux;
# set GPU_FLAGS="--enable-unsafe-swiftshader" to force software.
git show ecad852:bench/browser/three-gltf.html > "$WORK/three-gltf.html"
cp bench/browser/serve.py "$WORK/serve.py"
python3 - "$WORK/serve.py" "$PORT" <<'PY2'
import sys
p, port = sys.argv[1], sys.argv[2]
s = open(p).read().replace("8792", port)
open(p, "w").write(s)
PY2

"$BLOOD" build examples/web-gltf --emit cdylib --release \
    --target wasm32-unknown-unknown -o "$WORK/web-gltf.wasm"

python3 "$WORK/serve.py" >"$WORK/serve.log" 2>&1 &
SRV=$!
sleep 1

for page in blood-gltf.html three-gltf.html; do
    rm -f "$WORK/result.json"
    timeout 110 google-chrome-stable --headless=new --no-sandbox \
        --disable-dev-shm-usage $GPU_FLAGS \
        --user-data-dir="$WORK/profile-$page" \
        --window-size=640,360 "http://127.0.0.1:$PORT/$page" >/dev/null 2>&1
    printf '%s: ' "$page"
    python3 -c "import json; d=json.load(open('$WORK/result.json')); print('lit=%d p50=%.2f p95=%.2f draws=%d' % (d['lit_pixels'], d['p50_ms'], d['p95_ms'], d['draw_calls']))"
done
