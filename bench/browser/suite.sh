#!/bin/sh
# Batería ejecutable de un solo comando: cherry3d (Blood 0.0.30 / wasm / WebGL2)
# frente a three.js r188 en Chrome headless con GPU real (--use-angle=gl).
#
#   bench/browser/suite.sh                 # 5 cargas x 5 lotes por escenario
#   SUITE_ONLY=instanced bench/browser/suite.sh
#   WASM_DIR=dist THREE_DIR=/ruta/three bench/browser/suite.sh
#
# No se commitea ni .wasm ni three.js: se compilan/copian a un directorio
# temporal bajo /tmp/opencode y se borran al terminar. Los resultados crudos
# se guardan en bench/browser/out/threejs-suite/raw.json.
set -eu
export PATH="$HOME/.blood/bin:$PATH"
[ -z "${NPM_DIR:-}" ] || export PATH="$NPM_DIR:$PATH"
HERE=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$HERE/../.." && pwd)
THREE_VER=0.188.0
THREE_URL="https://cdn.jsdelivr.net/npm/three@${THREE_VER}"
CHROME="${CHROME:-google-chrome-stable}"
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
OUT="$HERE/out/threejs-suite"
mkdir -p /tmp/opencode "$OUT"
WORK=$(mktemp -d /tmp/opencode/c3d-suite.XXXXXX)
SRV=
CHROME_PID=
cleanup() {
    if [ -n "$CHROME_PID" ]; then kill -TERM -- "-$CHROME_PID" 2>/dev/null || kill -TERM "$CHROME_PID" 2>/dev/null || true; fi
    if [ -n "$SRV" ]; then kill "$SRV" 2>/dev/null || true; wait "$SRV" 2>/dev/null || true; fi
    rm -rf "$WORK"
}
trap cleanup EXIT

cp "$HERE"/suite-threejs.html "$HERE"/suite.js "$HERE"/suite-common.js \
   "$HERE"/suite-cherry.js "$HERE"/suite-threejs.js "$HERE"/suite-server.py \
   "$HERE"/suite-pbr-gen.py "$HERE"/gl-host.js "$HERE"/gl-host-bench.js \
   "$HERE"/shaders.js "$HERE"/grid.glb "$HERE"/cherry3d-material-chart.html "$HERE"/material-chart.html \
   "$WORK/"
python3 "$WORK/suite-pbr-gen.py" "$WORK/suite-pbr-impl.js"
GLB_NAME=grid.glb
if [ -n "${SUITE_GLB:-}" ]; then
    cp "$SUITE_GLB" "$WORK/bench.glb"
    GLB_NAME=bench.glb
fi

# 1) Módulos wasm: reutiliza WASM_DIR si se da, si no compila desde el checkout.
for ex in web-many web-instanced web-shadow web-gltf; do
    if [ -n "${WASM_DIR:-}" ] && [ -s "$WASM_DIR/$ex.wasm" ]; then
        cp "$WASM_DIR/$ex.wasm" "$WORK/$ex.wasm"
    else
        echo "suite: building $ex.wasm"
        (cd "$ROOT" && "$BLOOD" build "examples/$ex" --emit cdylib --release \
            --target wasm32-unknown-unknown -o "$WORK/$ex.wasm")
    fi
done

# 2) three.js r188 sin vendorear: de THREE_DIR o descargado a WORK.
mkdir -p "$WORK/build" "$WORK/examples/jsm/loaders" "$WORK/examples/jsm/utils"
for f in build/three.module.min.js build/three.core.js \
         examples/jsm/loaders/GLTFLoader.js \
         examples/jsm/utils/BufferGeometryUtils.js \
         examples/jsm/utils/SkeletonUtils.js; do
    dest="$WORK/$f"
    if [ -n "${THREE_DIR:-}" ] && [ -s "$THREE_DIR/$f" ]; then
        cp "$THREE_DIR/$f" "$dest"
    else
        curl -fsSL "$THREE_URL/$f" -o "$dest"
    fi
done

# 3) Tamaños brotli (calidad 11) de lo que cada escena necesita descargar.
node - "$WORK" "$GLB_NAME" <<'JS'
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const work = process.argv[2], glbName = process.argv[3];
const brotli = (p) => zlib.brotliCompressSync(fs.readFileSync(path.join(work, p)), {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const file = (p) => ({ brotli_bytes: brotli(p), raw_bytes: fs.statSync(path.join(work, p)).size });
const common = ['gl-host.js', 'gl-host-bench.js', 'shaders.js'].map(file).reduce((a, b) => a + b.brotli_bytes, 0);
const threeCore = file('build/three.module.min.js').brotli_bytes + file('build/three.core.js').brotli_bytes;
const threeGltf = threeCore + file('examples/jsm/loaders/GLTFLoader.js').brotli_bytes +
  file('examples/jsm/utils/BufferGeometryUtils.js').brotli_bytes +
  file('examples/jsm/utils/SkeletonUtils.js').brotli_bytes;
const wasm = {};
for (const e of ['web-many', 'web-instanced', 'web-shadow', 'web-gltf']) wasm[e + '.wasm'] = file(e + '.wasm');
const out = {
  shared_host_brotli_bytes: common,
  three_core_brotli_bytes: threeCore,
  three_gltf_brotli_bytes: threeGltf,
  wasm,
  per_scene_brotli_bytes: {
    many: common + wasm['web-many.wasm'].brotli_bytes,
    instanced: common + wasm['web-instanced.wasm'].brotli_bytes,
    shadow: common + wasm['web-shadow.wasm'].brotli_bytes,
    gltf: common + wasm['web-gltf.wasm'].brotli_bytes,
    pbr: common + brotli('suite-pbr-impl.js'),
  },
  three_per_scene_brotli_bytes: {
    many: threeCore, instanced: threeCore, shadow: threeCore,
    gltf: threeGltf, pbr: threeCore,
  },
  asset_glb: glbName,
  asset_grid_glb_brotli_bytes: brotli(glbName),
};
fs.writeFileSync(path.join(work, 'suite-sizes.json'), JSON.stringify(out, null, 2));
console.log('suite: brotli wasm', Object.fromEntries(Object.entries(wasm).map(([k, v]) => [k, v.brotli_bytes])));
JS

PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
BENCH_PORT="$PORT" python3 "$WORK/suite-server.py" >"$WORK/serve.log" 2>&1 &
SRV=$!
python3 - "$PORT" "$SRV" <<'PY'
import os, socket, sys, time
port, pid = int(sys.argv[1]), int(sys.argv[2])
deadline = time.monotonic() + 15.0
while time.monotonic() < deadline:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.2):
            sys.exit(0)
    except OSError:
        try: os.kill(pid, 0)
        except OSError: sys.exit("suite: local server exited")
        time.sleep(0.05)
sys.exit("suite: local server did not start")
PY

URL="http://127.0.0.1:$PORT/suite-threejs.html?loads=${SUITE_LOADS:-5}&rounds=${SUITE_ROUNDS:-5}&warmup=${SUITE_WARMUP:-800}&glb=$GLB_NAME"
if [ -n "${SUITE_ONLY:-}" ]; then URL="$URL&only=$SUITE_ONLY"; fi
echo "suite: $URL"
setsid "$CHROME" --headless=new --no-sandbox --disable-dev-shm-usage \
    --use-angle=gl --ignore-gpu-blocklist --enable-precise-memory-info \
    --user-data-dir="$WORK/profile" --window-size=640,360 \
    "$URL" >"$WORK/chrome.log" 2>&1 &
CHROME_PID=$!

python3 - "$WORK/done.flag" "$CHROME_PID" <<'PY'
import os, sys, time
flag, pid = sys.argv[1], int(sys.argv[2])
deadline = time.monotonic() + 900.0
while time.monotonic() < deadline:
    if os.path.exists(flag):
        sys.exit(0)
    try: os.kill(pid, 0)
    except OSError: sys.exit("suite: Chrome exited before finishing")
    time.sleep(0.25)
sys.exit("suite: timeout waiting for suite to finish")
PY

if [ ! -s "$WORK/suite-result.json" ]; then
    echo "suite: no result.json; Chrome log tail:" >&2
    tail -20 "$WORK/chrome.log" >&2
    exit 1
fi
cp "$WORK/suite-result.json" "$OUT/raw.json"
python3 - "$OUT/raw.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
if 'fatal' in d:
    sys.exit("suite: fatal: " + d['fatal'])
print('suite: adapter =', (d.get('adapter') or {}).get('renderer'))
print('suite: three = r' + str(d.get('three_revision')))
for s in d['scenarios']:
    c, t = s.get('cherry_ms', {}).get('median_of_load_medians'), s.get('three_ms', {}).get('median_of_load_medians')
    px = s.get('pixels', [{}])[0].get('exact_ratio')
    print(f"  {s['id']:30s} c={c} t={t} ratio={s.get('ratio')} win={s.get('winner')} px={px} draws={s.get('draws')}")
PY
echo "suite: raw -> $OUT/raw.json"
