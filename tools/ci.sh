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
    tools/ai-gates.sh no-gpu
    "$BLOOD" bench --json --save bench/baselines/ci.json > bench/out/bench.json
    if [ -f bench/baselines/m0.json ]; then
      "$BLOOD" bench --compare bench/baselines/m0.json --json > bench/out/compare.json \
        || echo "bench: regression advisory (B-BENCH is provisional)" >&2
    fi
    ;;
  wasm)
    "$BLOOD" build wasm_smoke.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
    tools/size-check.sh dist/wasm-smoke.wasm
    "$BLOOD" build blood3d.spikes.wasm_probe.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
    ;;
  *) echo "usage: tools/ci.sh native|wasm" >&2; exit 2 ;;
esac
