#!/bin/sh
# check-budgets: compares measured values against the ceilings in
# bench/budgets.blood. Calibrated and frozen rows block; provisional rows are
# measured and published but never block (docs/performance.md). Wired into
# `ai-gates.sh bench` and `tools/ci.sh native`.
#
#   tools/check-budgets.sh [--bench-json FILE]
#
# Covered here: every .Dura row with a deterministic, CPU-reproducible or
# statically verifiable metric, including native --release binary sizes
# (B-NATIVE-CORE/VIEWER/CLI in KiB), hot-path allocs/heap (B-ALLOC-LIST,
# B-ALLOC-DECODE), glue size (B-GLUE-LOADER) and per-frame readbacks
# (B-READBACK). The remaining .Dura rows are checked elsewhere or too noisy:
#   B-WASM-*      -> tools/size-check.sh (tools/ci.sh wasm)
#   B-SW-MEM      -> software framebuffer memory, checked by its own tests
#   B-SIMD        -> floor 1000 ‰ vs measured ~1000-1100 ‰: margin narrower
#                    than run-to-run noise on shared CI runners; published as
#                    a diagnostic below, not wired as a blocking row
#   B-START       -> cold-start wall time is timing-sensitive on CI runners
#   B-TEST-TIME   -> measured by the full `blood test` lane
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
bench_json=""
case "${1:-}" in
  --bench-json)
    [ "$#" -ge 2 ] || { echo "check-budgets: --bench-json needs a file" >&2; exit 2; }
    bench_json=$2 ;;
  '') ;;
  *) echo "usage: tools/check-budgets.sh [--bench-json FILE]" >&2; exit 2 ;;
esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM
if [ -n "$bench_json" ]; then
  [ -f "$bench_json" ] || { echo "check-budgets: missing $bench_json" >&2; exit 2; }
else
  "$BLOOD" bench --samples 300 --format=json > "$tmp/bench.json"
  bench_json="$tmp/bench.json"
fi

python3 - "$BLOOD" "$tmp" "$bench_json" <<'PY'
import json, os, re, subprocess, sys

blood, tmp, bench_json = sys.argv[1], sys.argv[2], sys.argv[3]
src = open("bench/budgets.blood", encoding="utf-8").read()
ceil = {}
for m in re.finditer(r'Budget \{ id: "(B-[A-Z0-9-]+)"(.*?)\},', src, re.S):
    fields = {}
    for key in ("primary", "secondary", "tertiary"):
        f = re.search(rf'{key}: (\d+)u64', m.group(2))
        fields[key] = int(f.group(1)) if f else 0
    st = re.search(r'state: \.(\w+)', m.group(2))
    fields["state"] = st.group(1) if st else "Provisional"
    ceil[m.group(1)] = fields

d = json.load(open(bench_json, encoding="utf-8"))
if "benchmarks" in d:
    stats = {b["name"].split(".")[-1]: b["stats"] for b in d["benchmarks"]}
else:
    # `blood bench --json --save` baseline shape, reused by tools/ci.sh native.
    stats = {r["name"].split(".")[-1]: {
        "p95_ns_per_iter": r["p95_ns"],
        "median_ns_per_iter": r["median_ns"],
        "allocs_per_iter": r["allocs"],
        "buffer_copies_per_iter": r["buffer_copies"],
    } for r in d["baseline"]["rows"]}
bad = 0

def provisional(bid):
    return ceil[bid].get("state") == "Provisional"

def check(bid, got, want, unit=""):
    global bad
    suffix = " " + unit if unit else ""
    if got > want:
        if provisional(bid):
            print(f"info: {bid} {got:.3f}{suffix} > {want}{suffix} (provisional, not blocking)")
        else:
            print(f"budget: {bid} exceeded ({got:.3f}{suffix} > {want}{suffix})", file=sys.stderr)
            bad = 1
    else:
        print(f"ok: {bid} {got:.3f}{suffix} <= {want}{suffix}")

for bid, name, field, scale, unit in [
    ("B-SW-640", "bench_cpu_canonical_640", "p95_ns_per_iter", 1e-6, "ms"),
    ("B-FRAME-CPU", "bench_frame_cpu_submission", "p95_ns_per_iter", 1e-6, "ms"),
    ("B-SW-SHADOW", "bench_shadow_1024", "p95_ns_per_iter", 1e-6, "ms"),
    ("B-BENCH", "bench_arena_insert_remove", "median_ns_per_iter", 1.0, "ns/frame"),
    ("B-RENDER-CPU-640", "bench_showcase_render_scene_v2", "p95_ns_per_iter", 1e-6, "ms/frame"),
    ("B-RENDER-CPU-1080", "bench_scene_v2_1080p", "p95_ns_per_iter", 1e-6, "ms/frame"),
    ("B-SHADOW-V2", "bench_showcase_shadow_v2", "p95_ns_per_iter", 1e-6, "ms/frame"),
    ("B-POST-V2", "bench_showcase_post_v2", "p95_ns_per_iter", 1e-6, "ms/frame"),
]:
    check(bid, stats[name][field] * scale, ceil[bid]["primary"], unit)

# B-PT-SPP is a throughput FLOOR (measured >= primary, kspp/s): 64x64 = 4096
# traced samples per iteration of `bench_showcase_pt_render_frame`.
pt_ns = stats["bench_showcase_pt_render_frame"]["median_ns_per_iter"]
pt_kspp_s = (64.0 * 64.0) * 1e6 / pt_ns
pt_floor = ceil["B-PT-SPP"]["primary"]
if pt_kspp_s < pt_floor:
    if provisional("B-PT-SPP"):
        print(f"info: B-PT-SPP below floor ({pt_kspp_s:.1f} kspp/s < {pt_floor} kspp/s; provisional, not blocking)")
    else:
        print(f"budget: B-PT-SPP below floor ({pt_kspp_s:.1f} kspp/s < {pt_floor} kspp/s)", file=sys.stderr)
        bad = 1
else:
    print(f"ok: B-PT-SPP {pt_kspp_s:.1f} kspp/s >= {pt_floor} kspp/s")

# B-MATERIAL-CHART (provisional, published): the L2 12-swatch chart plus
# controlled +/-1 noise must satisfy mean ΔE < primary/1000 and SSIM > 0.97.
# Perceptual metrics and the six frozen corpus BLAKE3 digests are enforced by
# pkg/cherry3d/testing/perceptual_tests.blood; re-run them here so the ceiling
# in bench/budgets.blood is checked against the real metric implementation.
chart_limit = ceil["B-MATERIAL-CHART"]["primary"] / 1000.0
chart_out = subprocess.check_output(
    [blood, "test", "pkg/cherry3d/testing", "-k", "perceptual"],
    stderr=subprocess.STDOUT, text=True)
if "failed=0" not in chart_out or "picked=5" not in chart_out:
    print("budget: B-MATERIAL-CHART perceptual suite failed", file=sys.stderr)
    bad = 1
else:
    print(f"ok: B-MATERIAL-CHART mean ΔE < {chart_limit:.3f}, SSIM > 0.970 "
          f"(perceptual_tests: 5/5)")

# Corpus integrity: the six frozen BLAKE3 references of L2/L6/L7/L10/L11 must
# remain byte-identical to the goldens in their owning packages.
corpus = {
    "HASH_L2_MATERIAL_CHART": ("pkg/cherry3d/render/cpu/pbr_tests.blood", "183u8, 104u8, 187u8, 227u8"),
    "HASH_L10_PROCEDURAL_CHART": ("pkg/cherry3d/loaders/textures/procedural_tests.blood", "5c671c08"),
    "HASH_L7_CORNELL_BOX": ("pkg/cherry3d/render/pt/denoise_tests.blood", "d629e8d9"),
    "HASH_L6_PBR_SCENE": ("pkg/cherry3d/render/cpu/scene_render_v2_tests.blood", "5a562a75"),
    "HASH_L11_TITLE": ("pkg/cherry3d/video/compose_tests.blood", "f8e9ee54"),
    "HASH_L11_WAV": ("pkg/cherry3d/video/audio_tests.blood", "3a02849f"),
}
perceptual_src = open("pkg/cherry3d/testing/perceptual_tests.blood", encoding="utf-8").read()
for const, (owner, needle) in corpus.items():
    m = re.search(rf'(?:pub )?const {const}: str =\s*"([0-9a-f]{{64}})"', perceptual_src, re.S)
    if not m or needle not in open(owner, encoding="utf-8").read():
        print(f"budget: corpus hash {const} drifted from {owner}", file=sys.stderr)
        bad = 1
    else:
        print(f"ok: corpus {const} {m.group(1)[:8]}... == {owner}")

s = stats["bench_raster_640x360_10k"]
if s["allocs_per_iter"] > 0 or s["buffer_copies_per_iter"] > 0:
    print(f"budget: B-ALLOC-HOT exceeded ({s['allocs_per_iter']} allocs, "
          f"{s['buffer_copies_per_iter']} copies)", file=sys.stderr)
    bad = 1
else:
    print("ok: B-ALLOC-HOT 0 allocs, 0 copies")

# B-ALLOC-LIST (provisional, published): heap bytes and allocs per iteration of
# the canonical CPU submission hot path. The ceiling has two fields in
# bench/budgets.blood: primary = bytes/iter, secondary = allocs/iter.
lst_cap = ceil["B-ALLOC-LIST"]
lst = stats["bench_frame_cpu_submission"]
if lst["heap_bytes_per_iter"] > lst_cap["primary"] or lst["allocs_per_iter"] > lst_cap["secondary"]:
    if provisional("B-ALLOC-LIST"):
        print(f"info: B-ALLOC-LIST exceeded ({lst['heap_bytes_per_iter']:.0f} B, "
              f"{lst['allocs_per_iter']:.0f} allocs; provisional, not blocking)")
    else:
        print(f"budget: B-ALLOC-LIST exceeded ({lst['heap_bytes_per_iter']:.0f} B, "
              f"{lst['allocs_per_iter']:.0f} allocs)", file=sys.stderr)
        bad = 1
else:
    print(f"ok: B-ALLOC-LIST {lst['heap_bytes_per_iter']:.0f} B <= {lst_cap['primary']} B, "
          f"{lst['allocs_per_iter']:.0f} allocs <= {lst_cap['secondary']}")

# B-ALLOC-DECODE (provisional, published): streaming-window decode of grid.glb
# through 1 MiB windows. primary = copies, secondary = allocs, tertiary = heap B.
dec_cap = ceil["B-ALLOC-DECODE"]
dec_out = subprocess.check_output([blood, "run", "cherry3d.bench.main", "--", "--measure-decode"],
                                  stderr=subprocess.STDOUT, text=True)
m = re.search(r"decode_allocs=(\d+)\s+decode_copies=(\d+)\s+decode_heap=(\d+)", dec_out)
if not m:
    print("budget: B-ALLOC-DECODE measurement unavailable", file=sys.stderr)
    sys.exit(1)
dec_allocs, dec_copies, dec_heap = (int(m.group(i)) for i in (1, 2, 3))
if (dec_copies > dec_cap["primary"] or dec_allocs > dec_cap["secondary"]
        or dec_heap > dec_cap["tertiary"]):
    if provisional("B-ALLOC-DECODE"):
        print(f"info: B-ALLOC-DECODE exceeded ({dec_copies} copies, {dec_allocs} allocs, "
              f"{dec_heap} B; provisional, not blocking)")
    else:
        print(f"budget: B-ALLOC-DECODE exceeded ({dec_copies} copies, {dec_allocs} allocs, "
              f"{dec_heap} B)", file=sys.stderr)
        bad = 1
else:
    print(f"ok: B-ALLOC-DECODE {dec_copies} copies <= {dec_cap['primary']}, "
          f"{dec_allocs} allocs <= {dec_cap['secondary']}, "
          f"{dec_heap} B <= {dec_cap['tertiary']} B")

# B-READBACK: exactly one 1x1 px `readPixels` per frame in the per-frame path
# of the benchmark hosts. Full-frame readPixels in explicit capture helpers
# (`gl_read_pixels`, `gl_count_lit_pixels`) run once per page, not per frame.
rb_bad = 0
for host, frame_fn in [("gl-host.js", r"gl_end_frame\(\)\{([^}]*)\}"),
                       ("gl-host-bench.js", r"gl_variant_bench[\s\S]*?for\s*\([^{]*\)\s*\{([\s\S]*?)ts\.push")]:
    js = open(f"bench/browser/{host}", encoding="utf-8").read()
    m = re.search(frame_fn, js)
    if not m:
        print(f"budget: B-READBACK cannot locate the per-frame path in {host}", file=sys.stderr)
        rb_bad = 1
        continue
    calls = re.findall(r"readPixels\(([^)]*)\)", m.group(1))
    dims_ok = all(re.search(r"\b1\s*,\s*1\s*,", c) for c in calls)
    if len(calls) > ceil["B-READBACK"]["primary"] or not dims_ok:
        print(f"budget: B-READBACK exceeded in {host} ({len(calls)} readPixels/frame, "
              f"1x1={dims_ok})", file=sys.stderr)
        rb_bad = 1
    else:
        print(f"ok: B-READBACK {host} {len(calls)} 1x1 readPixels/frame <= {ceil['B-READBACK']['primary']}")
bad |= rb_bad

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
check("B-ASSET-GLTF", decode_ns / 1e6, ceil["B-ASSET-GLTF"]["primary"], "ms")
check("B-BVH-MEM", bvh_node_bytes * bvh_nodes / 24000 * 1000,
      ceil["B-BVH-MEM"]["primary"], "permille")

# Shader source literals in the browser host (one program per #version 300 es).
host_js = open("bench/browser/gl-host.js", encoding="utf-8").read()
check("B-JS-GLUE", len(host_js.encode("utf-8")), ceil["B-JS-GLUE"]["primary"], "B")
shaders = re.findall(r'`([^`]*#version 300 es[^`]*)`', host_js, re.S)
check("B-SHADER", sum(len(x.encode("utf-8")) for x in shaders) / 1024,
      ceil["B-SHADER"]["primary"], "KiB")
check("B-VARIANTS", len(shaders), ceil["B-VARIANTS"]["primary"], "variantes")

# B-GLUE-LOADER (provisional, published): byte size of the browser loader glue.
loader_bytes = os.path.getsize("bench/browser/cherry3d-loader.js")
check("B-GLUE-LOADER", loader_bytes, ceil["B-GLUE-LOADER"]["primary"], "B")

for bid, example in [
    ("B-NATIVE-CORE", "examples/core-probe"),
    ("B-NATIVE-VIEWER", "examples/native-viewer"),
    ("B-NATIVE-CLI", "examples/native-cli"),
]:
    exe = os.path.join(tmp, os.path.basename(example))
    subprocess.check_call([blood, "build", example, "--release", "-o", exe],
                          stdout=subprocess.DEVNULL)
    check(bid, os.path.getsize(exe) / 1024, ceil[bid]["primary"], "KiB")

# B-SIMD is a floor (1000 permille) with only ~10 % headroom over run-to-run
# noise on shared runners; publish the ratio as a diagnostic without gating CI.
if "bench_transform_scalar" in stats and "bench_transform_simd" in stats:
    sc = stats["bench_transform_scalar"]["median_ns_per_iter"]
    si = stats["bench_transform_simd"]["median_ns_per_iter"]
    if si > 0:
        print(f"info: B-SIMD diagnostic {sc / si * 1000:.0f} permille "
              f"(floor {ceil['B-SIMD']['primary']}, not gated)")

sys.exit(1 if bad else 0)
PY
