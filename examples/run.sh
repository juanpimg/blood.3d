#!/bin/sh
# Runner único para ejemplos nativos y wasm32 de blood.3d (M14/M23).
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"

list() {
    echo "Nativos: core-probe data-smoke geometry-gallery scene-render gltf-bench asset-peak native-viewer native-cli"
    echo "Wasm32: wasm-smoke web-probe web-scene web-many web-instanced web-shadow web-gltf web-colossus"
}

run_one() {
    name=$1
    mkdir -p dist
    case "$name" in
        core-probe) "$BLOOD" run core_probe.main ;;
        gltf-bench) "$BLOOD" run gltf_bench.main ;;
        asset-peak) "$BLOOD" run asset_peak.main -- pkg/blood3d/loaders/gltf/corpus/grid.glb ;;
        native-viewer) "$BLOOD" run native_viewer.main -- --out dist/native-viewer.png ;;
        native-cli) "$BLOOD" run native_cli.main -- info ;;
        data-smoke) "$BLOOD" run data_smoke.main ;;
        geometry-gallery) "$BLOOD" run geometry_gallery.main ;;
        scene-render) "$BLOOD" run scene_render.main -- dist/scene-render.png 320 180 ;;
        wasm-smoke)
            "$BLOOD" run wasm_smoke.main
            "$BLOOD" build wasm_smoke.main --release --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
            ;;
        web-probe) "$BLOOD" build web_probe.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-probe.wasm ;;
        web-scene) "$BLOOD" build web_scene.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-scene.wasm ;;
        web-many) "$BLOOD" build web_many.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-many.wasm ;;
        web-instanced) "$BLOOD" build web_instanced.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-instanced.wasm ;;
        web-shadow) "$BLOOD" build web_shadow.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-shadow.wasm ;;
        web-gltf) "$BLOOD" build web_gltf.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-gltf.wasm ;;
        web-colossus) "$BLOOD" build examples/web-colossus --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-colossus.wasm ;;
        *) echo "ejemplo desconocido: $name" >&2; list >&2; exit 2 ;;
    esac
}

case "${1:-}" in
    --list|-l) list ;;
    --all-native)
        for ex in core-probe data-smoke geometry-gallery scene-render gltf-bench asset-peak native-viewer native-cli; do
            echo "=== $ex ==="
            run_one "$ex"
        done
        ;;
    "") echo "usage: examples/run.sh <name>|--list|--all-native" >&2; exit 2 ;;
    *) run_one "$1" ;;
esac
