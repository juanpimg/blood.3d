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
case "${1:-}" in
  native)
    "$BLOOD" check
    "$BLOOD" test
    "$BLOOD" lint
    tools/check-repo.sh
    tools/deps-check.sh
    tools/gen-packages.sh --check
    tools/parity/check.sh
    tools/m0-closure-check.sh
    tools/spikes-check.sh
    tools/ai-gates.sh no-gpu
    # Negative parity fixtures: each must fail with its exact message.
    for fixture in duplicate missing p0-difference bad-tier-count; do
      case "$fixture" in
        duplicate) expected="parity: duplicate id: M-01" ;;
        missing) expected="parity: expected 318 rows, found 317" ;;
        p0-difference) expected="parity: P0 row M-01 may not be intentional-difference" ;;
        bad-tier-count) expected="parity: tier count mismatch: P2 expected 97, found 96" ;;
      esac
      if out=$(tools/parity/check.sh --status "tools/parity/fixtures/$fixture.json" 2>&1); then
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
    "$BLOOD" run blood3d.spikes.wasm_probe.main
    "$BLOOD" bench --json --save bench/baselines/ci.json > bench/out/bench.json
    # Bench hierarchy + reproducible ceilings, including B-BENCH (.Calibrado
    # in bench/budgets.blood); see tools/check-budgets.sh and bench/calibration.md.
    tools/ai-gates.sh bench
    ;;
  wasm)
    # Build every unique artifact named by a frozen entry in size-budget.json.
    for artifact in dist/wasm-smoke.wasm dist/web-probe.wasm dist/web-scene.wasm \
                    dist/web-gltf.wasm dist/web-shadow.wasm; do
      case "$artifact" in
        dist/wasm-smoke.wasm)
          "$BLOOD" build wasm_smoke.main --release \
              --target wasm32-unknown-unknown -o "$artifact" ;;
        dist/web-*)
          ex="examples/$(basename "$artifact" .wasm)"
          "$BLOOD" build "$ex" --emit cdylib --release \
              --target wasm32-unknown-unknown -o "$artifact" ;;
        *) echo "ci.sh wasm: no build recipe for $artifact" >&2; exit 1 ;;
      esac
    done
    # Additional wasm compile-only probes (not in size-budget.json).
    "$BLOOD" build blood3d.spikes.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
    "$BLOOD" build blood3d.scene.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-scene-probe.wasm
    # Enforce every frozen entry against its declared artifact (B-WASM-BASE,
    # B-WASM-HELLO, B-WASM-CORE, B-WASM-GLTF, B-WASM-GLTF-EXT, B-WASM-P1,
    # B-WASM-PLAYGROUND).
    rows=$(mktemp)
    trap 'rm -f "$rows"' EXIT INT TERM
    python3 - "$rows" <<'PY'
import json, sys
entries = json.load(open("size-budget.json", encoding="utf-8"))["entries"]
with open(sys.argv[1], "w", encoding="utf-8") as out:
    for e in entries:
        print(e["id"], e["artifact"], file=out)
PY
    while read -r id artifact; do
      tools/size-check.sh --id "$id" "$artifact"
    done < "$rows"
    ;;
  *) echo "usage: tools/ci.sh native|wasm" >&2; exit 2 ;;
esac
