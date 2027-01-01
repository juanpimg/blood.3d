# cherry3d

[![Blood](https://img.shields.io/badge/Blood-0.0.30-6f42c1)](workspace.blood)
[![Tests](https://img.shields.io/badge/tests-1733%20passing-brightgreen)](bench/calibration.md)
[![Paridad](https://img.shields.io/badge/parity-330%2F330-brightgreen)](docs/parity-status.json)
[![Presupuestos](https://img.shields.io/badge/budgets-51%20total%20%2B%209%20provisional-brightgreen)](bench/budgets.blood)
[![Licencia](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**v0.1.0 (pre-release)** · Demo web: <https://cherry3d-web.pages.dev/>

Biblioteca de gráficos 3D en tiempo real escrita en **Blood 0.0.30**, con
paridad funcional con three.js r188, diseñada para correr como
`wasm32-unknown-unknown` en el navegador y de forma nativa en Linux/macOS. Sin
GC, sin asignaciones en el camino caliente, determinismo bit-exacto y
presupuestos de memoria, tamaño y draw calls verificados por puertas locales.

Estado publicado: 56 paquetes, 1733 tests en verde, 330/330 familias de
paridad** cubiertas (43 del acta: 16 cerrados con test, 27 exclusiones), **51 presupuestos `B-*`** (31
congelados, 11 calibrados, 9 provisionales), **83 códigos `C3D`**, 34 layouts
congelados, 19 goldens PNG bit-exactos en `--dev`, `--release` y
`--release --guard`. «M28 · Release 1.0» es el nombre de un hito del roadmap,
**no una release publicada**; la primera versión pública es `0.1.0`
([`CHANGELOG.md`](CHANGELOG.md)).

## Inicio rápido

Si aún no tienes Blood, instálalo con el
[instalador oficial](https://github.com/anomalyco/blood/blob/v0.0.30/tools/install/install.sh)
(`sh install.sh --version 0.0.30`). Los tests de vídeo necesitan además `ffmpeg`
y `ffprobe` en `PATH`, y los ejemplos wasm, `wasm-ld` (paquete `lld`).

```sh
export PATH="$HOME/.blood/bin:$PATH"   # Blood 0.0.30, no está en PATH por defecto
blood toolchain install 0.0.30         # si tienes otra versión de Blood
blood pkg fetch                        # primera vez: dependencias de package.lock
blood check && blood test
tools/ai-gates.sh no-gpu               # verificación completa sin GPU
examples/run.sh --all-native           # ejemplos nativos de punta a punta
```

Renderizar la escena canónica a PNG, o construir el ejemplo wasm con WebGL2:

```sh
mkdir -p dist
blood run scene_render.main -- dist/scene-render.png 640 360
blood build examples/web-gltf --emit cdylib --release \
  --target wasm32-unknown-unknown -o dist/web-gltf.wasm
```

CLI de agente (`tools/cherry3d`) para descubrir la API, inspeccionar píxeles y
verificar películas sin renderizar:

```sh
tools/cherry3d help
tools/cherry3d catalog "shadow" --json --limit 3
tools/cherry3d params films/showcase --json
tools/cherry3d verify films/showcase --json
tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
tools/cherry3d qa <video> --json
```

## SDK web (`@cherry3d/web` 0.1.0)

`js/web` publica un tarball local (`npm pack`, `private: true`) con LICENSE,
NOTICE y `THIRD-PARTY-NOTICES.md`, el puente mínimo (`index.js`, 5119 B brotli
de un techo de 5120 B), la API opcional tipada (`api.js` + `api.d.ts`, 4035 B
brotli), el wasm completo (220 698 B brotli) y las variantes `core` (30 946 B)
y `gltf` (111 392 B) elegidas según lo que pide la página, códecs Draco/KTX2 bajo demanda y
shaders WGSL. Una llamada JS→wasm por frame, 0 wasm→JS.

```sh
sh js/web/build.sh
sh js/web/test/api-npm-check.sh        # pack + instalación + Chrome headless
```

Ver [`js/web/README.md`](js/web/README.md) y
[`docs/migration-threejs.md`](docs/migration-threejs.md).

## Qué incluye

| Área | Capacidades |
|---|---|
| **Núcleo** | `Handle`/`StrId` de 8 B, `Arena` generacional, `Names`, `mathdet`, `Clock`, geometría matemática determinista |
| **Escena** | grafo denso con generaciones, TRS/cámaras/luces, LOD, niebla, `ParticleSystem`, `Skin`/`Morph`/`Instance`, audio espacial |
| **Geometría y materiales** | 11 builders, curvas, extrusión, `#include`-free `ShaderLib`, `MaterialKind` cerrado, PBR metallic-roughness |
| **Render CPU** | clipping homogéneo, perspectiva-correcta, texturas, blending, sombras (PCF/VSM/CSM), `DrawItem` de 56 B / `RenderList` ≤ 128 B, 0 allocs/draw |
| **Render GPU** | `GpuResources`, `FrameRecording`, `GpuCommand`, `PassGraph`, WebGL2 y WebGPU reales desde wasm (`host.web.gl` / `host.web.wgpu`), draw dirigido por GPU |
| **Efectos del runtime web** | LOD por cuádrica, partículas GPU por transform feedback (hasta 1 M), SSR jerárquico, GI por sondas SH9, GTAO con bilateral, TAA YCoCg/Catmull-Rom, post HDR, luces puntuales/focales/cascadas con atlas de sombras y resolución dinámica (off por defecto) |
| **Assets** | glTF 2.0/GLB (jerarquía, texturas, skins, morphs, animaciones, sparse, meshopt, Draco/KTX2 bajo demanda), streaming por ventanas de 1 MiB, OBJ/MTL, PLY, STL, FBX, USD, 3MF, HDR/TGA/PPM/EXR/KTX2/DDS, exportadores |
| **Interacción y depuración** | picking con BVH SAH, 9 controles de cámara, `Stats`, `InspectorSnapshot`, helpers de línea |
| **Hosts y herramientas** | puentes wasm↔WebGL2/WebGPU, backend nativo headless, `AssetStore` LRU, `TaskScheduler`, arnés de benchmarks, comparativa, CLI `tools/cherry3d` y MCP de vídeo determinista (`docs/mcp.md`, `examples/native-cli/AGENTS.md`) |

## Rendimiento medido (y derrotas)

Mismo `grid.glb` (300 cubos, textura PNG embebida), misma cámara y **58 344
píxeles dibujados en ambos motores**, 640×360, 30 frames:

| Backend | cherry3d | three.js r188 | Draws |
|---|---:|---:|---:|
| **Intel Iris Xe (Mesa)** | **0,80 ms** | 1,50 ms | 1 vs 300 |
| **NVIDIA RTX 4060 (WebGPU)** | **0,10 ms** | — | 1 |
| SwiftShader WebGL2 | 0,60–0,70 ms | 3,60–3,80 ms | 1 vs 300 |

Cifras honestas del runtime web frente a three.js r188 (actas en
[`bench/comparison-threejs.md`](bench/comparison-threejs.md) y
[`bench/perf-log.jsonl`](bench/perf-log.jsonl)):

- **Carga con Draco/KTX2 (15 cargas alternas):** Avocado fría 232,30 vs 246,50 ms
  (0,94×), caliente 112,30 vs 142,10 ms (0,79×); CarConcept página 137,70 vs
  213,70 ms (0,64×); **FlightHelmet fría 1032,10 vs 981,00 ms (1,05×, derrota)**
  y caliente 525,10 vs 546,30 ms (0,96×).
- **SSAO (referencia independiente por trazado):** gana en 8/9 vistas
  (`corner · v0` MAE 0,1624 frente a 0,2394 de r188). **TAA estático queda
  detrás** en todas las vistas (`corner · v0` edge RMSE 8,233 frente a 2,862),
  por diferencias del PBR base; TAA es más rápido en 9/9 configuraciones.
- **50 000 objetos en WebGPU (NVIDIA Lovelace, 640×360):** el camino GPU-driven
  (compute + `drawIndexedIndirect`, con o sin Hi-Z, automático desde 16 000
  mallas) tarda **3,5–3,7 ms** frente a **28,0 ms** de `three.js` r188
  WebGPURenderer con `InstancedMesh` (97,9 ms con `Mesh` individuales), y
  **3,7 frente a 36,1 ms** en movimiento; el conjunto visible es idéntico y sin
  objetos perdidos. La cifra anterior de 1,1 ms de r188 era inválida (el banco
  pasaba arrays en lugar de materiales y no dibujaba instancias). A 200 000
  objetos: 3,8 vs 64,1 ms; a 1 048 576 objetos: 11,1 ms.
- **Móvil:** la última build **no está probada en iPhone** y el **giro del
  dispositivo no está probado**. Una build anterior (antes de SSAO/TAA, carga, WebGPU y efectos) sí se probó en un iPhone: 9/9 demos, comparativa (3 victorias, 1 empate) y 3 min de carga a 60 fps.

`dist/wasm-smoke.wasm`: 5744 B brotli. Todas las cifras, comandos y actas en
[`bench/comparison-threejs.md`](bench/comparison-threejs.md) y
[`bench/calibration.md`](bench/calibration.md).

## Mapa del repositorio

```text
AGENTS.md            contexto para agentes de IA y humanos (≤ 300 líneas)
README.md            portada, inicio rápido y estado
LICENSE / NOTICE / THIRD-PARTY-NOTICES.md   MIT y licencias de terceros
pkg/cherry3d/         56 paquetes (54 de biblioteca): core, scene, geometry, material, shader, render,
                      render.cpu, render.gpu, render.post, loaders, host.web,
                      host.native, animation, assets, controls, debug, pick, ...
pkg/bindings/        FFI opcional (basisu, draco)
examples/            19 apps nativas y wasm (ver examples/INDEX.md)
films/               3 películas deterministas y sus assets declarados
js/web/              SDK web, pruebas de navegador y tarball npm
bench/               presupuestos B-*, baselines, calibración, comparativa y arnés web
tools/               puertas locales, generadores, arnés de medición y MCP de vídeo
docs/                vigente (índice en docs/README.md): estado, roadmap,
                      arquitectura, paridad, errores C3D, llms.txt y llms-full/
docs/history/        actas cerradas, briefs, decisiones y planes/specs terminados
```

## Documentación

- [Índice de documentación](docs/README.md) (vigente / generado / histórico)
- [Estado vigente y deudas (v0.1.0)](docs/state.md) ·
  [Roadmap (29 hitos)](docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md)
- [Arquitectura](docs/architecture.md) · [Determinismo](docs/determinism.md) · [Rendimiento](docs/performance.md)
- [Catálogo de API](docs/catalog.tsv) · [Glosario](docs/GLOSSARY.md) · [Estilo](docs/style.md) · [Bitácora de experimentos](bench/perf-log.jsonl)
- [Paridad con three.js](docs/parity-inventory.md) · [Guía de migración](docs/migration-threejs.md)
- [Índice para IA](docs/llms.txt) y [API generada](docs/llms-full.txt)
- [Quickstart de agente](docs/agent-quickstart.md) · [Recetas de tareas](docs/ai-recipes.md) · [Contribuir](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Licencia

MIT. Ver [`LICENSE`](LICENSE), [`NOTICE`](NOTICE) y
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
