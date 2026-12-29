#!/bin/sh
# ci.sh: the two CI lanes, native and wasm. The GitHub workflow only calls
# this script, so a lane can be reproduced locally with the same result.
#
#   tools/ci.sh native   # check, tests, lint, every no-GPU gate + bench budgets
#   tools/ci.sh wasm     # build wasm32-unknown-unknown and enforce every frozen size budget
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
mkdir -p dist bench/out
# A fresh clone has no verified package.lock dependencies: `blood check` refuses
# to run until they are fetched. No-op when they are already cached.
"$BLOOD" pkg fetch

wait_all() {
    status=0
    for pid in $1; do
        wait "$pid" || status=1
    done
    [ "$status" -eq 0 ]
}

case "${1:-}" in
  native)
    "$BLOOD" check
    "$BLOOD" test
    "$BLOOD" lint
    # check-repo.sh already ran `blood check`; ai-gates.sh no-gpu already runs
    # `blood test` (skipped here to keep a single invocation of each).
    tools/check-repo.sh --skip-check
    tools/deps-check.sh
    tools/gen-packages.sh --check
    tools/parity/check.sh
    tools/m0-closure-check.sh
    tools/spikes-check.sh
    tools/ai-gates.sh no-gpu --skip-test
    # Negative parity fixtures: derived on the fly from docs/parity-status.json
    # with the four exact defects; nothing ~400 KiB is versioned (gen-fixtures.py).
    fixtures=$(mktemp -d)
    trap 'rm -rf "$fixtures"' EXIT INT TERM
    python3 tools/parity/gen-fixtures.py "$fixtures"
    read -r parity_total parity_p2 <<EOF
$(python3 -c 'import json,collections; r=json.load(open("docs/parity-status.json")); print(len(r), collections.Counter(x["tier"] for x in r)["P2"])')
EOF
    for fixture in duplicate missing p0-difference bad-tier-count; do
      case "$fixture" in
        duplicate) expected="parity: duplicate id: M-01" ;;
        missing) expected="parity: expected $parity_total rows, found $((parity_total - 1))" ;;
        p0-difference) expected="parity: P0 row M-01 may not be intentional-difference" ;;
        bad-tier-count) expected="parity: tier count mismatch: P2 expected $parity_p2, found $((parity_p2 - 1))" ;;
      esac
      if out=$(tools/parity/check.sh --status "$fixtures/$fixture.json" 2>&1); then
        echo "parity fixture $fixture: expected a failure, got success" >&2
        exit 1
      fi
      case "$out" in
        *"$expected"*) ;;
        *) echo "parity fixture $fixture: expected '$expected', got '$out'" >&2; exit 1 ;;
      esac
    done
    # The wasm artifacts also run natively: that is the only functional check
    # possible while wasm execution is open (Q-12).
    "$BLOOD" run wasm_smoke.main
    "$BLOOD" run cherry3d.spikes.wasm_probe.main
    # One bench invocation feeds bench/out, the normalized baseline in
    # bench/baselines/ci.json (no accumulated NDJSON lines, ips-invariant ck)
    # and every CPU-measurable B-* ceiling via check-budgets.sh --bench-json.
    # Use the documented protocol's 300 samples: with 20, p95 is the second
    # highest sample and one preemption spike trips the noise band.
    # The self-compare can only fail on measurement noise (spread above
    # `noise_permille`), so a noisy shared runner gets up to three measurements;
    # the threshold itself is unchanged and three noisy runs still fail.
    "$BLOOD" run cherry3d.bench.main -- --budgets
    attempt=1
    while :; do
        "$BLOOD" bench --samples 300 --json > bench/out/bench.json
        python3 tools/bench-baseline.py bench/out/bench.json -o bench/baselines/ci.json
        if "$BLOOD" run cherry3d.bench.main -- --compare bench/baselines/ci.json bench/baselines/ci.json; then
            break
        fi
        [ "$attempt" -lt 3 ] || { echo "ci: bench still noisy after $attempt measurements" >&2; exit 1; }
        attempt=$((attempt + 1))
        echo "ci: noisy bench, measuring again ($attempt/3)" >&2
    done
    # Perceptual QA (PSNR/SSIM/CIE76 ΔE, 8x8 windows) and the six frozen corpus
    # BLAKE3 goldens; `check-budgets.sh` enforces the 51 budgets including the
    # six Tren 2 rows and the corpus hash cross-check.
    "$BLOOD" test pkg/cherry3d/testing -k perceptual
    tools/check-budgets.sh --bench-json bench/out/bench.json
    # MCP de vídeo determinista (protocolo, política, render/verify de extremo a extremo)
    python3 -m unittest discover -s tools/mcp -p "test_*.py"
    ;;
  wasm)
    # Build every unique artifact named by a frozen entry in size-budget.json
    # plus the compile-only probes. Blood's compiler cache has a single
    # owner per source, so builds stay sequential; brotli is parallelised below.
    "$BLOOD" build wasm_smoke.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
    for ex in web-probe web-scene web-gltf web-shadow; do
        "$BLOOD" build "examples/$ex" --emit cdylib --release \
            --target wasm32-unknown-unknown -o "dist/$ex.wasm"
    done
    "$BLOOD" build cherry3d.spikes.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
    "$BLOOD" build cherry3d.scene.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-scene-probe.wasm
    "$BLOOD" build examples/web-wgpu --emit cdylib --release \
        --target wasm32-unknown-unknown -o dist/web-wgpu.wasm

    # brotli -q 11 once per unique artifact (7 size rows share 5 wasm files).
    sizes=$(mktemp -d)
    rows=$(mktemp)
    pids=""
    for artifact in dist/wasm-smoke.wasm dist/web-probe.wasm dist/web-scene.wasm \
                    dist/web-gltf.wasm dist/web-shadow.wasm; do
        ( brotli -q 11 -c "$artifact" | wc -c | tr -d ' ' \
            > "$sizes/$(basename "$artifact").br" ) &
        pids="$pids $!"
    done
    wait_all "$pids"
    trap 'rm -rf "$sizes"; rm -f "$rows"' EXIT INT TERM
    python3 - "$rows" <<'PY'
import json, sys
entries = json.load(open("size-budget.json", encoding="utf-8"))["entries"]
with open(sys.argv[1], "w", encoding="utf-8") as out:
    for e in entries:
        print(e["id"], e["artifact"], file=out)
PY
    while read -r id artifact; do
        tools/size-check.sh --id "$id" --brotli "$sizes/$(basename "$artifact").br" "$artifact"
    done < "$rows"
    ;;
  *) echo "usage: tools/ci.sh native|wasm" >&2; exit 2 ;;
esac
