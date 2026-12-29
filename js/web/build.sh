#!/bin/sh
# Builds the generic cherry3d web runtime into dist/cherry3d-web.wasm.
# The .wasm is a build artifact and is not committed.
set -eu
cd "$(dirname "$0")/../.."
export PATH="$HOME/.blood/bin:$PATH"
export BLOOD_WASM_LD="$PWD/js/web/wasm-ld-undef.sh"
mkdir -p js/web/dist
blood build examples/web-runtime --emit cdylib --target wasm32-unknown-unknown --release \
    -o js/web/dist/cherry3d-web.wasm
