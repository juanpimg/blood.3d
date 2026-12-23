#!/bin/sh
# check.sh: CI entry for the parity partition gate (roadmap §3.7).
#
#   tools/parity/check.sh [--status FILE] [--manifest FILE] [--phase m0|release]
#
# `gen.sh` owns the rules, the P0/P1 seed and the P2/P3 triage; this script is
# the stable entry point that forwards to `gen.sh --check`.
#
# Exit 0 when the partition is exact, the states are legal, the inventory hash
# matches the manifest and docs/parity-inventory.md is current. Exit 1 with a
# `parity: ...` message otherwise. It never uses the network.
set -eu
exec "$(dirname "$0")/gen.sh" --check "$@"
