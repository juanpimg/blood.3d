#!/bin/sh
# fetch-codecs: reproducible, pinned fetch/build of the optional native codecs
# used by bindings.draco and bindings.basisu (linux-x64).
#
#   tools/fetch-codecs.sh
#
# Environment:
#   CHERRY3D_CODEC_DIR   destination directory (default /tmp/opencode/codecs)
#   CHERRY3D_DRACO_CODEC override path to draco_decoder
#   CHERRY3D_BASISU_CODEC override path to the KTX2 transcoder (`ktx`)
#
# Both archives come from official upstream releases and are checked against
# fixed SHA-256 digests before extraction. Draco's official CLI tools are built
# from the pinned source release with cmake; KTX-Software ships prebuilt Linux
# binaries including the Basis Universal transcoder and Zstd decompression.
set -eu

DIR="${CHERRY3D_CODEC_DIR:-/tmp/opencode/codecs}"
mkdir -p "$DIR"

DRACO_TGZ="draco-1.5.9.tar.gz"
DRACO_URL="https://github.com/google/draco/archive/refs/tags/1.5.9.tar.gz"
DRACO_SHA="5b84e0e212ccc7b03ace681760a65a66fe2481a5f54df65154cfc8f0cbb87148"

KTX_TBZ="KTX-Software-4.4.2-Linux-x86_64.tar.bz2"
KTX_URL="https://github.com/KhronosGroup/KTX-Software/releases/download/v4.4.2/KTX-Software-4.4.2-Linux-x86_64.tar.bz2"
KTX_SHA="a8781bad05f9624edbf910b7f258cd0a4ba7d3e63b49ecc0a0ab440bf6a0a245"

fetch() {
    name="$1" url="$2" sha="$3"
    if [ -f "$DIR/$name" ] && sha256sum "$DIR/$name" | grep -qi "^$sha"; then
        echo "fetch-codecs: cached $name"
    else
        echo "fetch-codecs: downloading $url"
        curl -fL --retry 2 --max-time 300 -o "$DIR/$name" "$url"
        got=$(sha256sum "$DIR/$name" | cut -d' ' -f1)
        if [ "$got" != "$sha" ]; then
            echo "fetch-codecs: SHA-256 mismatch for $name: got $got, want $sha" >&2
            exit 1
        fi
    fi
}

need_tool() {
    command -v "$1" >/dev/null 2>&1 || {
        echo "fetch-codecs: required tool '$1' not found" >&2
        exit 2
    }
}

need_tool curl
need_tool sha256sum
need_tool tar

fetch "$DRACO_TGZ" "$DRACO_URL" "$DRACO_SHA"
fetch "$KTX_TBZ" "$KTX_URL" "$KTX_SHA"

if [ ! -x "$DIR/draco_decoder" ] || [ ! -x "$DIR/draco_encoder" ]; then
    need_tool cmake
    need_tool make
    need_tool c++
    tar xzf "$DIR/$DRACO_TGZ" -C "$DIR"
    cmake -S "$DIR/draco-1.5.9" -B "$DIR/draco-build" \
        -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DDRACO_TESTS=OFF >/dev/null
    cmake --build "$DIR/draco-build" -j 4 --target draco_decoder draco_encoder >/dev/null
    cp "$DIR/draco-build/draco_decoder-1.5.9" "$DIR/draco_decoder"
    cp "$DIR/draco-build/draco_encoder-1.5.9" "$DIR/draco_encoder"
    chmod +x "$DIR/draco_decoder" "$DIR/draco_encoder"
fi

if [ ! -x "$DIR/ktx" ] || [ ! -x "$DIR/toktx" ]; then
    tar xjf "$DIR/$KTX_TBZ" -C "$DIR"
    for tool in ktx toktx ktxinfo ktx2check; do
        cp "$DIR/KTX-Software-4.4.2-Linux-x86_64/bin/$tool" "$DIR/$tool"
        chmod +x "$DIR/$tool"
    done
    cp -P "$DIR/KTX-Software-4.4.2-Linux-x86_64/lib/"libktx.so* "$DIR/" 2>/dev/null || true
fi

echo "fetch-codecs: ready in $DIR"
sha256sum "$DIR/draco_decoder" "$DIR/ktx" "$DIR/toktx"
