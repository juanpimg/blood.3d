#!/bin/sh
# ci.sh: the two CI lanes of M0, native and wasm. The GitHub workflow only
# calls this script, so a lane can be reproduced locally with the same result.
#
#   tools/ci.sh native   # check, tests, lint and every no-GPU gate + bench
#   tools/ci.sh wasm     # build wasm32-unknown-unknown and enforce the size gate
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
    tools/ai-gates.sh no-gpu
    # Negative parity fixtures: each must fail with its exact message.
    for fixture in duplicate missing p0-difference bad-tier-count; do
      case "$fixture" in
        duplicate) expected="parity: duplicate id: M-01" ;;
        missing) expected="parity: expected 313 rows, found 312" ;;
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
    # bench compare advisory: B-BENCH sin calibrar (ver bench/calibration.md)
    ;;
  wasm)
    "$BLOOD" build wasm_smoke.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
    tools/size-check.sh dist/wasm-smoke.wasm
    "$BLOOD" build blood3d.spikes.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
    "$BLOOD" build blood3d.scene.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-scene-probe.wasm
    ;;
  *) echo "usage: tools/ci.sh native|wasm" >&2; exit 2 ;;
esac
