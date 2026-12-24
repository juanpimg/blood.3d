#!/bin/sh
# Measures the GPU-only B-* budgets on a real adapter (Intel Iris Xe / NVIDIA).
# Uses Chrome flags that enable hardware WebGL2 + WebGPU in headless mode.
# three.js r188 is fetched to /tmp only; no three.js code lives in the repo.
set -eu
cd "$(dirname "$0")/.."
WORK=/tmp/opencode/bench-gpu
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
FLAGS="--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu --enable-features=Vulkan"
mkdir -p "$WORK/utils"
cp bench/browser/*.html bench/browser/*.js bench/browser/grid.glb bench/browser/serve.py "$WORK/"
# The three.js comparison page only exists in historical commit ecad852. On a
# shallow checkout that commit is absent, so skip the page with a clear message.
pages="blood-gltf.html webgpu-replay.html"
if git cat-file -e 'ecad852^{commit}' 2>/dev/null \
        && git show ecad852:bench/browser/three-gltf.html > "$WORK/three-gltf.html" 2>/dev/null; then
    pages="blood-gltf.html three-gltf.html webgpu-replay.html"
else
    rm -f "$WORK/three-gltf.html"
    echo "measure-gpu-budgets: skipping three-gltf.html (commit ecad852 unavailable; fetch full history or add the asset to bench/browser/)" >&2
fi
for f in build/three.module.min.js build/three.core.js examples/jsm/loaders/GLTFLoader.js; do
    base=$(basename "$f")
    [ -s "$WORK/$base" ] || curl -fsSL "https://cdn.jsdelivr.net/npm/three@0.188.0/$f" -o "$WORK/$base"
done
for f in BufferGeometryUtils.js SkeletonUtils.js; do
    [ -s "$WORK/utils/$f" ] || curl -fsSL "https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/utils/$f" -o "$WORK/utils/$f"
done
cd "$WORK" && exec env BENCH_PORT=$PORT python3 serve.py >"$WORK/serve.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
sleep 1
for page in $pages; do
    rm -f "$WORK/result.json"
    timeout 90 google-chrome-stable --headless=new --no-sandbox --disable-dev-shm-usage \
        $FLAGS --user-data-dir="/tmp/opencode/bench/gpu-budget-$page-$$" \
        --window-size=640,360 "http://127.0.0.1:$PORT/$page" >/dev/null 2>&1 || true
    printf '%s: ' "$page"
    python3 -c "import json; d=json.load(open('$WORK/result.json')); print(json.dumps({k: d[k] for k in ('lit_pixels','p50_ms','p95_ms','draw_calls','pipeline_cold_ms','gpu_bytes','gpu_adapter') if k in d}))"
done
