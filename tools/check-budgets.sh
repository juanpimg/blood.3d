#!/bin/sh
# check-budgets: compares measured values against the calibrated/frozen .Dura
# ceilings in bench/budgets.blood. Wired into `ai-gates.sh bench` and
# `tools/ci.sh native`.
#
# Covered here: every .Dura row with a deterministic, CPU-reproducible metric.
# The remaining .Dura rows are checked elsewhere or need a fixture/GPU:
#   B-WASM-*      -> tools/size-check.sh (tools/ci.sh wasm)
#   B-SW-MEM, B-ASSET-PEAK, B-READBACK  -> fixture/GPU-dependent
#   B-SIMD        -> no active SIMD path after the M5 revert (floor unmeasurable)
#   B-START       -> cold-start wall time is timing-sensitive on CI runners
#   B-TEST-TIME   -> measured by the full `blood test` lane
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM
"$BLOOD" bench --samples 20 --format=json > "$tmp/bench.json"

python3 - "$BLOOD" "$tmp" <<'PY'
import json, os, re, subprocess, sys

blood, tmp = sys.argv[1], sys.argv[2]
src = open("bench/budgets.blood", encoding="utf-8").read()
ceil = {}
for m in re.finditer(r'Budget \{ id: "(B-[A-Z0-9-]+)"(.*?)\},', src, re.S):
    p = re.search(r'primary: (\d+)u64', m.group(2))
    if p: ceil[m.group(1)] = int(p.group(1))

d = json.load(open(os.path.join(tmp, "bench.json"), encoding="utf-8"))
stats = {b["name"].split(".")[-1]: b["stats"] for b in d["benchmarks"]}
bad = 0

def check(bid, got, want, unit=""):
    global bad
    suffix = " " + unit if unit else ""
    if got > want:
        print(f"budget: {bid} exceeded ({got:.3f}{suffix} > {want}{suffix})", file=sys.stderr)
        bad = 1
    else:
        print(f"ok: {bid} {got:.3f}{suffix} <= {want}{suffix}")

for bid, name, field, scale, unit in [
    ("B-SW-640", "bench_cpu_canonical_640", "p95_ns_per_iter", 1e-6, "ms"),
    ("B-FRAME-CPU", "bench_frame_cpu_submission", "p95_ns_per_iter", 1e-6, "ms"),
    ("B-SW-SHADOW", "bench_shadow_1024", "p95_ns_per_iter", 1e-6, "ms"),
    ("B-BENCH", "bench_arena_insert_remove", "median_ns_per_iter", 1.0, "ns/frame"),
]:
    check(bid, stats[name][field] * scale, ceil[bid], unit)

s = stats["bench_raster_640x360_10k"]
if s["allocs_per_iter"] > 0 or s["buffer_copies_per_iter"] > 0:
    print(f"budget: B-ALLOC-HOT exceeded ({s['allocs_per_iter']} allocs, "
          f"{s['buffer_copies_per_iter']} copies)", file=sys.stderr)
    bad = 1
else:
    print("ok: B-ALLOC-HOT 0 allocs, 0 copies")

# gltf_bench.main emits three debug values: median decode ns over 20 iterations,
# BvhNode size in bytes, and the node count of the 1000-triangle (24000 B) fixture.
gltf_out = subprocess.check_output([blood, "run", "gltf_bench.main"],
                                   stderr=subprocess.STDOUT, text=True)
vals = [int(m.group(1)) for m in re.finditer(r':\s*(\d+)\s*$', gltf_out, re.M)]
if len(vals) < 3:
    print("budget: gltf_bench.main did not report decode time, BvhNode size and node count",
          file=sys.stderr)
    sys.exit(1)
decode_ns, bvh_node_bytes, bvh_nodes = vals[-3:]
check("B-ASSET-GLTF", decode_ns / 1e6, ceil["B-ASSET-GLTF"], "ms")
check("B-BVH-MEM", bvh_node_bytes * bvh_nodes / 24000 * 1000,
      ceil["B-BVH-MEM"], "permille")

# Shader source literals in the browser host (one program per #version 300 es).
host_js = open("bench/browser/gl-host.js", encoding="utf-8").read()
check("B-JS-GLUE", len(host_js.encode("utf-8")), ceil["B-JS-GLUE"], "B")
shaders = re.findall(r'`([^`]*#version 300 es[^`]*)`', host_js, re.S)
check("B-SHADER", sum(len(x.encode("utf-8")) for x in shaders) / 1024,
      ceil["B-SHADER"], "KiB")
check("B-VARIANTS", len(shaders), ceil["B-VARIANTS"], "variantes")

core_exe = os.path.join(tmp, "core-probe")
subprocess.check_call([blood, "build", "examples/core-probe", "--release", "-o", core_exe],
                      stdout=subprocess.DEVNULL)
check("B-NATIVE-CORE", os.path.getsize(core_exe) / 1024, ceil["B-NATIVE-CORE"], "KiB")

sys.exit(1 if bad else 0)
PY
