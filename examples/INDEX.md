# Índice de ejemplos · blood.3d

16 aplicaciones ejecutables del workspace. Lista el catálogo con
`./examples/run.sh --list`, ejecuta todos los nativos con
`./examples/run.sh --all-native` o uno concreto con `./examples/run.sh <nombre>`.

## Nativos

| Ejemplo | Qué demuestra | Comando |
|---|---|---|
| `core-probe` | camino mínimo M0–M4: framebuffer, malla, material, cámara | `blood run core_probe.main` |
| `data-smoke` | recursos, geometría, materiales, cámara y luz | `blood run data_smoke.main` |
| `geometry-gallery` | todos los builders y utilidades de geometría | `blood run geometry_gallery.main` |
| `scene-render` | render CPU completo a PNG (lit + sombra) | `blood run scene_render.main -- dist/scene-render.png 640 360` |
| `gltf-bench` | p50 de decode de `grid.glb` y layout del BVH | `blood run gltf_bench.main` |
| `asset-peak` | pico de memoria del loader con streaming por ventanas | `blood run asset_peak.main -- pkg/blood3d/loaders/gltf/corpus/grid.glb` |
| `native-viewer` | visor headless nativo con `NativeBackend` | `blood run native_viewer.main -- --out dist/frame.png` |
| `native-cli` | CLI headless (`info`, `render`, `bench`) | `blood run native_cli.main -- info` |

## Wasm32 / navegador

| Ejemplo | Qué demuestra | Compilación (`--target wasm32-unknown-unknown`) |
|---|---|---|
| `wasm-smoke` | núcleo mínimo y gate de tamaño | `blood build examples/wasm-smoke --release -o dist/wasm-smoke.wasm` |
| `web-probe` | puente wasm↔JS | `blood build examples/web-probe --emit cdylib --release -o dist/web-probe.wasm` |
| `web-scene` | WebGL2 con init/frame separados | `blood build examples/web-scene --emit cdylib --release -o dist/web-scene.wasm` |
| `web-many` | 745 draws sueltos | `blood build examples/web-many --emit cdylib --release -o dist/web-many.wasm` |
| `web-instanced` | 900 objetos en 1 draw | `blood build examples/web-instanced --emit cdylib --release -o dist/web-instanced.wasm` |
| `web-shadow` | textura + shadow map 1024 | `blood build examples/web-shadow --emit cdylib --release -o dist/web-shadow.wasm` |
| `web-gltf` | glTF texturizado y export de imagen al host | `blood build examples/web-gltf --emit cdylib --release -o dist/web-gltf.wasm` |
| `web-colossus` | juego 3D táctil WebGL2 (sombras, post, IK, BVH, glTF, audio) | `blood build examples/web-colossus --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-colossus.wasm` |

## Arnés de comparación y presupuestos

```sh
bench/browser/compare-current.sh   # blood.3d vs three.js r188 en GPU real
tools/measure-gpu-budgets.sh       # mediciones de los presupuestos GPU-only
tools/measure-budgets.sh           # mediciones de presupuestos CPU y tamaño
tools/test-web-colossus.sh         # smoke y estrés de El Coloso en viewport 375x667
```

No se vendorean ficheros de three.js en el repo: el arnés los descarga a
`/tmp` con la revisión fijada `ef8cc643` (r188).
