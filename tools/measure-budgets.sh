#!/bin/sh
# Reproduces every CPU-measurable B-* budget on the current checkout.
# GPU-only and fixture-less rows are listed in bench/calibration.md and are
# intentionally not run here (no GPU adapter in this environment).
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"

echo "=== bench (30 samples) ==="
"$BLOOD" bench --samples 30 --format=json > /tmp/opencode/bench-cpu.json
python3 - <<'PY'
import json
d = json.load(open('/tmp/opencode/bench-cpu.json'))
for b in d['benchmarks']:
    s = b['stats']
    print('%-38s p50=%.4f ms p95=%.4f ms allocs=%s' % (
        b['name'].split('.')[-1], s['median_ns_per_iter'] / 1e6,
        s['p95_ns_per_iter'] / 1e6, s['allocs_per_iter']))
PY

echo "=== glTF decode and BVH layout ==="
"$BLOOD" run gltf_bench.main

echo "=== wasm brotli ==="
for ex in wasm-smoke web-probe web-scene web-shadow web-gltf web-colossus; do
    if [ "$ex" = "wasm-smoke" ]; then
        "$BLOOD" build "examples/$ex" --release --target wasm32-unknown-unknown \
            -o "/tmp/opencode/$ex.wasm" >/dev/null
    else
        "$BLOOD" build "examples/$ex" --emit cdylib --release \
            --target wasm32-unknown-unknown -o "/tmp/opencode/$ex.wasm" >/dev/null
    fi
    printf "%-14s %s B brotli\n" "$ex" "$(brotli -q 11 -c "/tmp/opencode/$ex.wasm" | wc -c)"
done

echo "=== native startup, core size and JS glue ==="
start=$(date +%s%N)
"$BLOOD" run core_probe.main
end=$(date +%s%N)
echo "B-START wall_ms=$(( (end - start) / 1000000 ))"
"$BLOOD" build examples/core-probe --release -o /tmp/opencode/core-probe-exe >/dev/null
echo "B-NATIVE-CORE $(stat -c%s /tmp/opencode/core-probe-exe) B"
echo "B-JS-GLUE $(stat -c%s bench/browser/gl-host.js) B"
