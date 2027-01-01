#!/bin/sh
# Builds the generic cherry3d web runtime into dist/cherry3d-web.wasm.
# The .wasm is a build artifact and is not committed.
set -eu
cd "$(dirname "$0")/../.."
export PATH="$HOME/.blood/bin:$PATH"
export BLOOD_WASM_LD="$PWD/js/web/wasm-ld-undef.sh"
mkdir -p js/web/dist
cp js/web/workers.js js/web/dist/workers.js
cp js/web/load.js js/web/dist/load.js
for pair in \
    "examples/web-runtime:cherry3d-web.wasm" \
    "examples/web-core:cherry3d-core.wasm" \
    "examples/web-gltf-lite:cherry3d-gltf.wasm"; do
    pkg=${pair%%:*}
    out=${pair##*:}
    blood build "$pkg" --emit cdylib --target wasm32-unknown-unknown --release \
        -o "js/web/dist/$out"
done
if [ "${CHERRY3D_SKIP_CODECS:-0}" != "1" ]; then
    need=0
    for f in js/web/dist/cherry3d-draco.wasm js/web/dist/cherry3d-ktx2.wasm; do
        [ -f "$f" ] || need=1
    done
    for s in js/web/codecs/*.cpp js/web/build-codecs.sh; do
        for f in js/web/dist/cherry3d-draco.wasm js/web/dist/cherry3d-ktx2.wasm; do
            [ "$s" -nt "$f" ] && need=1
        done
    done
    [ "${CHERRY3D_REBUILD_CODECS:-0}" = "1" ] && need=1
    [ "$need" = "0" ] || sh js/web/build-codecs.sh
fi
