#!/bin/sh
# check-budgets: compares measured CPU benchmarks against the frozen/calibrated
# .Dura ceilings in bench/budgets.blood. Runs as part of `ai-gates.sh bench`.
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
OUT=/tmp/opencode/bench-gate.json
"$BLOOD" bench --samples 20 --format=json > "$OUT"

python3 - "$OUT" <<'PY'
import json, re, sys

src = open("bench/budgets.blood", encoding="utf-8").read()
ceil = {}
for m in re.finditer(r'Budget \{ id: "(B-[A-Z0-9-]+)"(.*?)\},', src, re.S):
    body = m.group(2)
    p = re.search(r'primary: (\d+)u64', body)
    if p: ceil[m.group(1)] = int(p.group(1))

d = json.load(open(sys.argv[1], encoding="utf-8"))
stats = {b["name"].split(".")[-1]: b["stats"] for b in d["benchmarks"]}
checks = [
    ("B-SW-640", "bench_cpu_canonical_640", "p95_ns_per_iter", 1e-6),
    ("B-FRAME-CPU", "bench_frame_cpu_submission", "p95_ns_per_iter", 1e-6),
    ("B-SW-SHADOW", "bench_shadow_1024", "p95_ns_per_iter", 1e-6),
    ("B-BENCH", "bench_arena_insert_remove", "median_ns_per_iter", 1.0),
]
bad = 0
for bid, name, field, scale in checks:
    got = stats[name][field] * scale
    want = ceil[bid]
    if got > want:
        print(f"budget: {bid} exceeded ({got:.3f} > {want})", file=sys.stderr)
        bad = 1
    else:
        print(f"ok: {bid} {got:.3f} <= {want}")
for bid, name in [("B-ALLOC-HOT", "bench_raster_640x360_10k")]:
    s = stats[name]
    if s["allocs_per_iter"] > 0 or s["buffer_copies_per_iter"] > 0:
        print(f"budget: {bid} exceeded ({s['allocs_per_iter']} allocs, {s['buffer_copies_per_iter']} copies)",
              file=sys.stderr)
        bad = 1
    else:
        print(f"ok: {bid} 0 allocs, 0 copies")
sys.exit(1 if bad else 0)
PY
