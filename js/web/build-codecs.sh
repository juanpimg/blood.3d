#!/bin/sh
# Builds the on-demand compressed-asset codecs for the web runtime:
#   js/web/dist/cherry3d-draco.wasm  (Google Draco 1.5.9 decoder, Apache-2.0)
#   js/web/dist/cherry3d-ktx2.wasm   (Basis Universal KTX2 transcoder from
#                                     KTX-Software 4.4.2, Apache-2.0)
#
# The wrappers live in js/web/codecs/; the C++ sources and wasi-sdk are
# downloaded to CHERRY3D_WEB_CODEC_DEPS (default /tmp/opencode/c3d-web-codecs)
# on first run. They are not committed and never linked into the base wasm.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DEPS="${CHERRY3D_WEB_CODEC_DEPS:-/tmp/opencode/c3d-web-codecs}"
mkdir -p "$DEPS" "$ROOT/js/web/dist"

WASI="$DEPS/wasi-sdk-35.0-x86_64-linux"
if [ ! -x "$WASI/bin/clang++" ]; then
    echo "build-codecs: downloading wasi-sdk-35"
    curl -fL --retry 2 --max-time 600 -o "$DEPS/wasi-sdk.tar.gz" \
        https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-35/wasi-sdk-35.0-x86_64-linux.tar.gz
    tar xzf "$DEPS/wasi-sdk.tar.gz" -C "$DEPS"
    rm -f "$DEPS/wasi-sdk.tar.gz"
fi

DRACO_SHA="5b84e0e212ccc7b03ace681760a65a66fe2481a5f54df65154cfc8f0cbb87148"
if [ ! -d "$DEPS/draco-1.5.9" ]; then
    echo "build-codecs: downloading Draco 1.5.9"
    curl -fL --retry 2 --max-time 300 -o "$DEPS/draco.tar.gz" \
        https://github.com/google/draco/archive/refs/tags/1.5.9.tar.gz
    got=$(sha256sum "$DEPS/draco.tar.gz" | cut -d' ' -f1)
    [ "$got" = "$DRACO_SHA" ] || { echo "draco sha mismatch: $got" >&2; exit 1; }
    tar xzf "$DEPS/draco.tar.gz" -C "$DEPS"
    rm -f "$DEPS/draco.tar.gz"
fi

KTX_SHA="a8781bad05f9624edbf910b7f258cd0a4ba7d3e63b49ecc0a0ab440bf6a0a245"
if [ ! -d "$DEPS/KTX-Software-4.4.2/external/basisu/transcoder" ]; then
    echo "build-codecs: downloading KTX-Software 4.4.2 (Basis Universal)"
    curl -fL --retry 2 --max-time 300 -o "$DEPS/ktx.tar.gz" \
        https://github.com/KhronosGroup/KTX-Software/archive/refs/tags/v4.4.2.tar.gz
    got=$(sha256sum "$DEPS/ktx.tar.gz" | cut -d' ' -f1)
    [ "$got" = "$KTX_SHA" ] || { echo "ktx sha mismatch: $got" >&2; exit 1; }
    tar xzf "$DEPS/ktx.tar.gz" -C "$DEPS" KTX-Software-4.4.2/external/basisu
    rm -f "$DEPS/ktx.tar.gz"
fi

if [ ! -f "$DEPS/draco-wasm/libdraco.a" ]; then
    echo "build-codecs: building Draco wasm static library"
    cmake -S "$DEPS/draco-1.5.9" -B "$DEPS/draco-wasm" \
        -DCMAKE_TOOLCHAIN_FILE="$WASI/share/cmake/wasi-sdk-p1.cmake" \
        -DCMAKE_BUILD_TYPE=Release -DDRACO_GLTF_BITSTREAM=ON \
        -DDRACO_TESTS=OFF -DDRACO_BUILD_EXECUTABLES=OFF -DDRACO_INSTALL=OFF \
        -DBUILD_SHARED_LIBS=OFF >/dev/null
    cmake --build "$DEPS/draco-wasm" -j 4 >/dev/null
fi

B="$DEPS/KTX-Software-4.4.2/external/basisu"
if [ ! -f "$DEPS/zstddeclib.o" ]; then
    echo "build-codecs: compiling zstd decoder"
    "$WASI/bin/clang" --target=wasm32-wasip1 -O3 -DNDEBUG -fno-strict-aliasing \
        -c "$B/zstd/zstddeclib.c" -o "$DEPS/zstddeclib.o"
fi

EXPORTS="-mexec-model=reactor -Wl,--export=c3d_alloc -Wl,--export=c3d_free -Wl,--export=c3d_decode -Wl,--export-memory -Wl,--strip-all"

echo "build-codecs: linking cherry3d-draco.wasm"
"$WASI/bin/clang++" --target=wasm32-wasip1 -O3 -DNDEBUG -fno-rtti -fno-strict-aliasing \
    -I"$DEPS/draco-1.5.9/src" -I"$DEPS/draco-wasm" \
    "$ROOT/js/web/codecs/draco_codec.cpp" "$DEPS/draco-wasm/libdraco.a" \
    -L"$WASI/share/wasi-sysroot/lib/wasm32-wasip1/eh" -lc++abi -lunwind \
    $EXPORTS -o "$ROOT/js/web/dist/cherry3d-draco.wasm"

echo "build-codecs: linking cherry3d-ktx2.wasm"
"$WASI/bin/clang++" --target=wasm32-wasip1 -O3 -DNDEBUG -fno-exceptions -fno-rtti \
    -fno-strict-aliasing -DBASISD_SUPPORT_KTX2=1 -DBASISD_SUPPORT_KTX2_ZSTD=1 \
    -DBASISD_SUPPORT_PVRTC1=0 -DBASISD_SUPPORT_PVRTC2=0 -DBASISD_SUPPORT_ATC=0 \
    -DBASISD_SUPPORT_FXT1=0 -DBASISD_SUPPORT_DXT1=0 -DBASISD_SUPPORT_DXT5A=0 \
    -DBASISD_SUPPORT_ETC2_EAC_RG11=0 \
    -I"$B/transcoder" -I"$B/zstd" \
    "$ROOT/js/web/codecs/ktx2_codec.cpp" "$B/transcoder/basisu_transcoder.cpp" \
    "$DEPS/zstddeclib.o" $EXPORTS -o "$ROOT/js/web/dist/cherry3d-ktx2.wasm"
