#!/bin/sh
# Measures the GPU-only B-* budgets on a real adapter (Intel Iris Xe / NVIDIA).
# Uses Chrome flags that enable hardware WebGL2 + WebGPU in headless mode.
# three.js r188 is fetched to /tmp only; no three.js code lives in the repo.
set -eu
cd "$(dirname "$0")/.."
WORK=/tmp/opencode/bench-gpu
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
FLAGS="--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu --enable-features=Vulkan"
CHROME="${CHROME:-google-chrome-stable}"
mkdir -p "$WORK/utils"
cp bench/browser/*.html bench/browser/*.js bench/browser/grid.glb bench/browser/serve.py "$WORK/"
# The three.js comparison page only exists in historical commit ecad852. On a
# shallow checkout that commit is absent, so skip the page with a clear message.
pages="cherry3d-gltf.html cherry3d-shadow.html cherry3d-many.html cherry3d-instanced.html cherry3d-bench.html webgpu-replay.html"
if git cat-file -e 'ecad852^{commit}' 2>/dev/null \
        && git show ecad852:bench/browser/three-gltf.html > "$WORK/three-gltf.html" 2>/dev/null; then
    pages="cherry3d-gltf.html three-gltf.html cherry3d-shadow.html cherry3d-many.html cherry3d-instanced.html cherry3d-bench.html webgpu-replay.html"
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
python3 - "$WORK/serve.py" "$PORT" <<'PY2'
import sys
p, port = sys.argv[1], sys.argv[2]
s = open(p).read().replace("8792", port)
open(p, "w").write(s)
PY2
cd "$WORK" && exec env BENCH_PORT=$PORT python3 serve.py >"$WORK/serve.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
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
            sys.exit("measure-gpu-budgets: local server exited before becoming ready")
        time.sleep(0.05)
sys.exit("measure-gpu-budgets: local server did not become ready in 15 s")
PY2

status=0
for page in $pages; do
    rm -f "$WORK/result.json"
    start=$(date +%s)
    timeout 90 "$CHROME" --headless=new --no-sandbox --disable-dev-shm-usage \
        $FLAGS --user-data-dir="/tmp/opencode/bench/gpu-budget-$page-$$" \
        --window-size=640,360 "http://127.0.0.1:$PORT/$page" >/dev/null 2>&1 || true
    printf '%s: ' "$page"
    if ! python3 - "$WORK/result.json" "$start" "$page" <<'PY2'
import json, os, sys
path, start, page = sys.argv[1], float(sys.argv[2]), sys.argv[3]
if not os.path.isfile(path):
    sys.exit(f"FAIL {page}: no result.json")
if os.path.getmtime(path) < start - 1.0:
    sys.exit(f"FAIL {page}: stale result.json")
d = json.load(open(path, encoding="utf-8"))
if "error" in d:
    sys.exit(f"FAIL {page}: {d['error']}")
# WebGPU canvas readback fails in this headless driver (mapAsync -> device
# lost), so coverage for webgpu-replay.html comes from the identical WebGL2
# grid.glb render; every other page must report lit_pixels > 0.
adapter = next((d.get(k) for k in ("gpu_adapter", "adapter", "gpu")), None)
required = ["p50_ms", "p95_ms"]
if page == "webgpu-replay.html":
    required += ["pipeline_cold_ms", "gpu_bytes", "gpu_adapter"]
else:
    required += ["lit_pixels", "draw_calls"]
missing = [k for k in required if k not in d]
if missing:
    sys.exit(f"FAIL {page}: missing keys {missing}")
if not adapter or adapter == "unknown":
    sys.exit(f"FAIL {page}: missing adapter (gpu_adapter/adapter/gpu)")
if page != "webgpu-replay.html" and not (d["lit_pixels"] > 0):
    sys.exit(f"FAIL {page}: lit_pixels={d['lit_pixels']} (expected > 0)")
keys = ("lit_pixels", "p50_ms", "p95_ms", "draw_calls", "pipeline_cold_ms",
        "gpu_bytes", "gpu_adapter", "gpu")
print(json.dumps({k: d[k] for k in keys if k in d}))
PY2
    then
        status=1
    fi
done
exit "$status"
