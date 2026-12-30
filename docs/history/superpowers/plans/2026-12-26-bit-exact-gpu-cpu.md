# Bit-exact CPU ↔ WebGL2 ↔ WebGPU (D2) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hacer que `cpu_raster`, WebGL2 y WebGPU produzcan **bytes RGBA8 idénticos (D2, 0 diferencias)** en el showcase look v9 (5 anclas y 900 frames), pasando antes por D1 (≤1 LSB, ≥99,9 % idénticos, PSNR ≥60 dB), sin romper C9, goldens, corpus, presupuestos ni hashes vigentes.

**Architecture:** Modo exacto opt-in con aritmética entera/fixed-point Q16.16 y LUTs compartidas. El CPU calcula la visibilidad exacta (G-buffer: triangle id, baricéntricas, profundidad) y emite un snapshot binario `C3DX` por frame; CPU y GPU ejecutan el mismo shading/post exacto sobre ese G-buffer (la GPU hace todo el shading/post; WebGL2 y WebGPU usan el mismo shader generado). Tras D2, una tarea opcional (B6) porta el rasterizador por tiles a GPU para eliminar la visibilidad CPU. El look v9, C9 y el render CPU normal no cambian: el modo exacto es opt-in hasta el acta final.

**Tech Stack:** Blood 0.0.23, `pkg/cherry3d/render/exact` (nuevo paquete), `render/cpu` (captura de G-buffer), `bench/browser` (WebGL2/WebGPU), MCP `gpu_harness`/`preview_frame`, `tools/check-bit-exact.sh`, `tools/gen-exact-shaders.sh`, `ffmpeg`/`ffprobe`.

**Spec:** `docs/history/superpowers/specs/2026-12-26-bit-exact-gpu-cpu.md`

## Global Constraints

- Toolchain Blood `0.0.23` pinneada; `export PATH="$HOME/.blood/bin:$PATH"`.
- Base no regresiva: 1501+ tests, goldens 19/19 ×3, MCP 53+, 328/328 paridad, 51 presupuestos, C9 v9 (GL mín. 32,897 dB/0,9706; WGPU 32,952/0,9781), render CPU v9 `c458aa20…`/`ccaa6ee8…`, carta C9 55,833 dB/0,999985/ΔE 0,0957.
- Modo exacto **opt-in** (`exact=1`/`--exact`): con default actual, píxeles/hashes de `films/showcase`, goldens y corpus no cambian.
- Aritmética exacta: **solo enteros/fixed-point Q16.16** en el camino exacto (sin `float`/`pow/log2/exp/sin/cos` de hardware, sin FMA/reasociación); redondeos explícitos; mismas tablas/LUTs en CPU/GLSL/WGSL.
- Una sola fuente de verdad: escena, geometría deformada, materiales, luces, cámara, IBL, sombra, overlays, G-buffer y tablas salen de Blood; el JS no reimplementa escena ni matemáticas.
- Copias de Bloodshot MIT con cabecera `// Adapted from bloodshot <ruta> (MIT, Anomaly, commit 6d06c60)` + fila en `THIRD-PARTY-NOTICES.md`.
- Todo `pub` con `///`; errores nuevos `C3D-XXXX` en `docs/errors.md`; sin globales mutables; tests `*_tests.blood` sin `pub`; `tools/check-structure.sh`/`check-lexicon.sh`/`check-dag.sh` verdes.
- Ahorro de tokens: coding a ciegas con métricas; máximo 2–3 frames finales y 1–2 lecturas de imagen por tarea; Chrome solo en pruebas GPU acotadas (1 Chrome, `free -h` >4 GiB, nunca `/tmp` para cachés grandes).
- No bajar techos congelados ni tolerancias/goldens sin acta; no falsear `ok`; no tocar `docs/ai-eval.md`/`tools/ai-eval.sha256`.

## Review Focus

- **Desbordamiento/negativos en Q16.16**: valores HDR, normales negativas, UV fuera de `[0,1]`, profundidad fuera de rango y redondeos a 0/255 deben saturar/clampar igual en CPU/GL/WGPU; un desbordamiento silencioso rompe D2 en un frame concreto.
- **G-buffer sin hit / bordes**: píxeles de fondo, triángulos en el borde del viewport, z-fighting y clipping deben tener el mismo `tri_id`/baricéntricas/depth en CPU y en el snapshot; un `tri_id` inválido debe dar color de fondo exacto, nunca basura.
- **Texturas y mips**: muestreo bilineal/trilinear entero con el mismo orden de taps y redondeo; UV en bordes y texturas 1×1/2048²; sin filtrado hardware.
- **Post y dither**: SSAO/bloom/FXAA/viñeta/grano/AgX/Bayer4 en el mismo orden y con las mismas LUTs; el grano depende del frame/seed exacto, no del reloj.
- **Determinismo de plataforma**: mismo frame 2× en el mismo backend y en orden de frames distinto debe dar los mismos bytes; WebGL2 y WebGPU deben coincidir entre sí y con CPU.

---

### Task 1: B0 — Contrato, métricas D1/D2 y gate

**Files:**
- Create: `examples/native-cli/bit_exact_cli.blood` (subcomando `bit-exact <a.rgba> <b.rgba> [--json]`), modificar `examples/native-cli/cli_args.blood` y `cli_tests.blood`
- Create: `tools/check-bit-exact.sh` + `tools/tests/check_bit_exact_test.sh`
- Create: `bench/bit-exact-baseline.json` (métricas actuales frame 405 GL/WGPU vs CPU)
- Modify: `tools/ai-gates.sh` (nuevo gate `exact` o integración documentada; actualizar `usage`/docs), `AGENTS.md`, `docs/state.md` (solo tras integrar)
- Test: `examples/native-cli/cli_tests.blood`, `tools/tests/check_bit_exact_test.sh`

**Interfaces:**
- Consumes: `examples/native-cli` dispatch existente; PNG/RGBA8 buffers.
- Produces:
  - `bit-exact <a.rgba> <b.rgba> [--json]` → `{max,mean,p99,identical_pct,psnr_db,ssim,d1_ok,d2_ok}`; `d1_ok = max<=1 && identical_pct>=99.9 && psnr_db>=60`; `d2_ok = max==0`; exit 0 si `--require-d1`/`--require-d2` se cumple, 1 si no, 2 uso.
  - `tools/check-bit-exact.sh [--frames 0,180,405,540,870] [--backend webgl2|webgpu|both] [--require d1|d2] [--json]` → ejecuta CPU/GL/WGPU (vía MCP `preview_frame` con `exact` cuando exista; en B0 usa el harness actual) y reporta diff stats por frame/backend; exit 0 solo si todos cumplen el nivel pedido; nunca imprime `ok` si falta un backend.
  - `bench/bit-exact-baseline.json` con la medición actual (frame 405: GL max 140/media 1,94/p99 9/id 31,30 %/PSNR 38,59; WGPU max 119/1,72/9/45,03 %/38,13).

- [ ] **Step 1: Test RED** en `cli_tests.blood`: dos buffers RGBA8 2×2 idénticos → `d2_ok=true,max=0,identical_pct=100`; un byte +1 → `max=1,d1_ok=true,d2_ok=false`; un byte +2 → `d1_ok=false`; `--require-d2` con diff 1 → exit 1. Test shell `check_bit_exact_test.sh` con fixtures: `--require d1` pasa con max 1 y falla con max 2; `--require d2` falla con max 1; falta backend → exit 1 sin `ok`.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `bit_exact_cli.blood` (reutiliza `image_cli`/`proof_cli` para leer RGBA/PNG; PSNR/SSIM mismas fórmulas; p99 por histograma de 256 cubos), `tools/check-bit-exact.sh` (orquesta MCP/CLI; en B0 mide el estado actual y guarda JSON), `bench/bit-exact-baseline.json`; documentar gate en `AGENTS.md`/`docs/agent-quickstart.md` sin cambiar aún los 8 gates existentes (si se añade `exact`, actualizar `usage` y docs/check-doc-commands).
- [ ] **Step 4: Run** tests, `tools/check-bit-exact.sh --frames 405 --backend both --json` (debe reportar baseline y exit 1 con `--require d2`), `blood check`, `blood lint`, `tools/check-docs.sh` (regenerar docs/catálogo y conteos si cambian) → PASS.
- [ ] **Step 5: Commit** `feat(exact): add D1/D2 diff metrics and bit-exact gate`.

### Task 2: B1 — Snapshot exacto de escena y G-buffer de visibilidad CPU

**Files:**
- Create: `pkg/cherry3d/render/exact/package.blood` (`name: "cherry3d.render.exact"`, deps `cherry3d.core`, `cherry3d.render`, `cherry3d.render.cpu`, `cherry3d.geometry`, `cherry3d.material`, `cherry3d.scene`, `cherry3d.resource`, `math`), `scene.blood`, `visibility.blood`, `AGENTS.md`
- Modify: `pkg/cherry3d/render/cpu/scene_render_v2.blood`/`scene_render_v2_gbuffer.blood`/`scene_render_v2_shading.blood` (campo opt-in `exact_capture: bool` en `RenderV2Input`, default `false`; actualizar todos los llamadores/tests de `RenderV2Input` — `films/showcase/scene.blood`, `examples/pt-showcase/scene_setup.blood`, `bench/benchmarks_showcase.blood`, tests de `render/cpu` — y `docs/layouts.md` solo si `RenderV2Input` está documentado; hook para capturar `tri_id`/bary/depth por píxel sin cambiar el render normal), `pkg/cherry3d/render/cpu/AGENTS.md`
- Modify: `tools/mcp/cherry3d_mcp_lib/gpu_harness.py`/`server_projects.py`/`server_rpc.py` (flag `exact: bool` en `preview_frame`/`render_farm`; servir snapshot/visibility por HTTP), tests `tools/mcp/test_cherry3d_mcp.py`
- Modify: `docs/package-meta.tsv`, `tools/gen-packages.sh` (nuevo paquete 50→51), docs generadas al integrar
- Test: `pkg/cherry3d/render/exact/exact_scene_tests.blood`, `pkg/cherry3d/render/exact/visibility_tests.blood`

**Interfaces:**
- Consumes: `RenderV2Input`/`render_scene_v2` y su G-buffer (`scene_render_v2_gbuffer.blood`), `EnvironmentMapView`, `ShadowMap`, `MaterialExtV2`, `RenderList`, overlays.
- Produces:
  - `pub struct ExactScene { pub width: u32, pub height: u32, pub frame: u32, pub vertices: Vec<f32>, pub indices: Vec<u32>, pub materials: Vec<ExactMaterial>, pub lights: Vec<ExactLight>, pub camera: ExactCamera, pub ibl: Vec<u8>, pub shadow: Vec<u8>, pub overlays: Vec<u8>, pub visibility: Vec<u8> }` (todos los campos en orden canónico; `ExactMaterial` incluye mapas como bytes/hashes y parámetros PBR; `ExactLight` tipo/dirección/color/intensidad/sombra; `ExactCamera` view/proj/inv_vp/viewport).
  - `pub fn encode_exact_scene(s: ExactScene) -> Vec<u8>` / `pub fn decode_exact_scene(bytes: [u8]) -> ExactScene fails { ExactError }` con magic `C3DX`, versión `1`, little-endian, longitudes u64, sin padding; `pub fn exact_scene_hash(s: ExactScene) -> [u8; 32]` (BLAKE3).
  - `pub struct ExactVisibility { pub width: u32, pub height: u32, pub tri_id: Vec<u32>, pub bary: Vec<u32>, pub depth: Vec<u32> }` (Q16.16; `tri_id=0xFFFF_FFFF` = fondo; `bary` 3×u32 por píxel; `depth` Q16.16); `pub fn encode_visibility`/`decode_visibility`; `pub fn capture_visibility_from_render(...)` que rellena el G-buffer exacto durante `render_scene_v2` cuando `RenderV2Input.exact_capture` está activo (sin cambiar píxeles del render normal).
  - MCP: `preview_frame`/`render_farm` aceptan `exact: true`; escriben `exact_scene_<frame>.bin` y `exact_vis_<frame>.bin` en cache y los sirven en `/exact/<token>/<frame>/scene.bin|vis.bin`; el harness los descarga; sin `exact` el comportamiento actual es byte-idéntico.
- [ ] **Step 1: Test RED** `exact_scene_tests.blood`: roundtrip encode/decode de una escena mínima (1 triángulo, 1 material, 1 luz, cámara, IBL/shadow/overlays vacíos) preserva todos los campos y `exact_scene_hash` es determinista 2×; magic/versión/truncado → variante de error exacta; `visibility_tests.blood`: captura de un triángulo que cubre 2×2 píxeles da `tri_id` esperado, bary que suman 65536 (±1), depth Q16.16; fondo `0xFFFF_FFFF`; determinismo 2×; `RenderV2Input` con `exact_capture=false` deja el framebuffer byte-idéntico al baseline. MCP test: `preview_frame` con `exact:true` devuelve `exact_scene_hash` y URLs; sin `exact` no cambia el payload.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `scene.blood`/`visibility.blood`, hook de captura en G-buffer CPU (sin tocar el camino normal), MCP flag/rutas, `package.blood`/meta; actualizar `docs/package-meta.tsv`/`docs/packages.md`/conteos (50→51 paquetes) y AGENTS; `tools/check-dag.sh`/`layers.tsv` si el paquete nuevo necesita capa.
- [ ] **Step 4: Run** tests nuevos, `blood check`, `blood lint`, `tools/check-structure.sh`, `tools/check-lexicon.sh`, `tools/check-dag.sh`, `tools/check-docs.sh`, goldens 19/19 ×3, corpus/showcase f405 `1a886cd9…` intacto, MCP 53+ → PASS.
- [ ] **Step 5: Commit** `feat(exact): deterministic scene snapshot and CPU visibility G-buffer`.

### Task 3: B2 — Matemática y LUTs exactas compartidas (Q16.16) + probes

**Files:**
- Create: `pkg/cherry3d/render/exact/math.blood` (operaciones Q16.16: `q_add/q_sub/q_mul/q_div/q_sqrt/q_rsqrt/q_dot/q_cross/q_norm/q_clamp/q_lerp/q_round`, con saturación y redondeo documentados), `tables.blood` (LUTs sRGB decode/encode, AgX, BRDF 16×16, IBL SH9/mips/LUT, Bayer4, hash de grano)
- Create: `tools/gen-exact-shaders.sh` (genera `bench/browser/exact-tables.js` + fragmentos GLSL/WGSL desde `tables.blood`/`math.blood`; `--check` para frescura), `tools/tests/gen_exact_shaders_test.sh`
- Create: `bench/browser/exact-probe.html` + `bench/browser/exact-probe.js` (ejecuta vectores de operaciones/LUTs en WebGL2 y WebGPU y devuelve hashes/bytes), `bench/exact-probe-vectors.json` (vectores generados por CPU)
- Modify: `tools/check-docs.sh` (frescura de tablas generadas), `pkg/cherry3d/render/exact/AGENTS.md`
- Test: `pkg/cherry3d/render/exact/math_tests.blood`, `tools/tests/gen_exact_shaders_test.sh`, `tools/check-exact-probe.sh` (o tool MCP `exact_probe`)

**Interfaces:**
- Consumes: `tables.blood` como única fuente de constantes; `std.mem`/BLAKE3 para hashes de vectores.
- Produces:
  - `pub const Q_ONE: i32 = 65536` (Q16.16); `pub fn q_mul(a: i32, b: i32) -> i32` (redondeo half-up simétrico documentado, saturación a `i32`), `q_div`, `q_sqrt`, `q_rsqrt`, `q_dot3`, `q_cross3`, `q_norm3`, `q_clamp`, `q_lerp`, `q_round_byte` (0..255); todas deterministas y sin float.
  - `pub fn lut_srgb_decode(b: u8) -> i32`, `lut_srgb_encode(q: i32) -> u8`, `lut_agx(q: i32) -> i32`, `lut_brdf(u: u32, v: u32) -> (i32, i32)`, `lut_bayer4(x: u32, y: u32) -> u8`, `lut_grain(frame: u32, x: u32, y: u32) -> i32`; tablas exportadas como arrays enteros.
  - `tools/gen-exact-shaders.sh --write|--check` genera `bench/browser/exact-tables.js` (constantes enteras + funciones GLSL/WGSL equivalentes) y falla si el fichero generado no coincide; `exact-probe` compara 1024+ vectores de cada operación/LUT CPU vs GL vs WGPU y devuelve `{ok, mismatches, first_mismatch}`; `tools/check-exact-probe.sh` exit 0 solo si `mismatches=0` en ambos backends.
- [ ] **Step 1: Test RED** `math_tests.blood`: casos conocidos de `q_mul/q_div/q_sqrt/q_rsqrt` con redondeo exacto (p. ej. `q_mul(65536, 32768)=32768`, `q_div(65536, 3)=21845`, `q_sqrt(65536*4)=131072`, saturación en overflow), `q_round_byte` bordes 0/127/128/255, LUTs monótonas y valores esperados (sRGB 0→0, 128→~55, 255→65536; AgX 0→0; Bayer4 16 valores únicos); `gen_exact_shaders_test.sh` falla si `exact-tables.js` no coincide con `--check`; probe fixture con un vector alterado reporta mismatch.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `math.blood`/`tables.blood`, generador y probe; documentar convenciones de redondeo/saturación en `AGENTS.md`; añadir `tools/check-exact-probe.sh` (1 Chrome a la vez, `free -h` >4 GiB; si no hay GPU, exit 2 claro, nunca `ok`).
- [ ] **Step 4: Run** tests, `tools/gen-exact-shaders.sh --check`, `tools/check-exact-probe.sh` (CPU vs GL/WGPU 0 mismatches), `blood check`, `blood lint`, `tools/check-docs.sh` → PASS.
- [ ] **Step 5: Commit** `feat(exact): shared Q16.16 math, LUT tables and bit-exact shader probes`.

### Task 4: B3 — Shading y post exactos en CPU desde el G-buffer

**Files:**
- Create: `pkg/cherry3d/render/exact/shade.blood` (`pub fn shade_exact(scene: ExactScene, vis: ExactVisibility, out: [u8])`, `pub fn render_exact_cpu(scene: ExactScene) -> Vec<u8>`), `shade_tests.blood`
- Modify: `pkg/cherry3d/render/exact/package.blood` (deps si hace falta), `AGENTS.md`
- Test: `pkg/cherry3d/render/exact/shade_tests.blood`

**Interfaces:**
- Consumes: `ExactScene`, `ExactVisibility`, `math.blood`/`tables.blood`, `ExactMaterial`/`ExactLight`/`ExactCamera`, IBL/shadow/overlays bytes.
- Produces: `pub fn shade_exact(scene: ExactScene, vis: ExactVisibility, out: [u8])` que para cada píxel: si `tri_id==FONDO` escribe color de fondo exacto; si no, interpola atributos con `bary` Q16.16, muestrea mapas con bilineal entero (mips fijos), evalúa PBR/IBL/sombra con LUTs Q16.16, aplica SSAO/bloom/FXAA/viñeta/grano/AgX/Bayer4 en el orden CPU v9 y escribe RGBA8; `render_exact_cpu(scene)` = `shade_exact(scene, decode_visibility(scene.visibility), out)`; 0 allocs en el bucle de píxeles (scratch reutilizado), determinista 2×.
- [ ] **Step 1: Test RED**: escena mínima 4×4 con un triángulo plano y material constante → color esperado exacto (calculado con LUTs); fondo exacto; dos triángulos con z distinto → gana el más cercano; textura 2×2 con UV conocidas → color bilineal exacto; sombra PCF con profundidad conocida → factor esperado; post con grano/AgX/Bayer4 → bytes esperados; determinismo 2×; `@budget(0 allocs)` en `shade_exact` si aplica.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `shade.blood` (portando la lógica de `render/cpu` a Q16.16/LUTs; sin tocar `render/cpu` normal); documentar que el look exacto puede diferir mínimamente de v9 y medir C9 vs v9 en los 5 anclas (debe seguir ≥30 dB/0,95; si no, ajustar LUTs/orden, no bajar umbral).
- [ ] **Step 4: Run** tests, `blood check`, `blood lint`, goldens 19/19 ×3, corpus/showcase f405 `1a886cd9…` intacto, `tools/check-structure.sh`/`lexicon`/`dag` → PASS.
- [ ] **Step 5: Commit** `feat(exact): deterministic Q16.16 CPU shading and post from visibility buffer`.

### Task 5: B4 — Shading y post exactos en GPU (WebGL2 y WebGPU) + D2 en 5 anclas

**Files:**
- Create: `bench/browser/exact-shaders.js` (generado por `tools/gen-exact-shaders.sh` desde `math/tables`; GLSL y WGSL con las mismas operaciones enteras/LUTs), `bench/browser/exact-render.js` (carga snapshot+visibilidad, sube buffers/texturas enteras, ejecuta pase full-screen de shading/post en WebGL2 y WebGPU, lee RGBA8)
- Modify: `bench/browser/showcase-gpu.js` (modo `?exact=1` usa `exact-render.js`; sin `exact` intacto), `tools/mcp/cherry3d_mcp_lib/gpu_harness.py` (pasa `exact` al URL), `tools/mcp/cherry3d_mcp_lib/server_projects.py`/`server_rpc.py` (flag `exact` en `preview_frame`/`render_farm`), tests MCP
- Modify: `tools/gen-exact-shaders.sh` (emite `exact-shaders.js`), `tools/check-docs.sh` (frescura)
- Test: `tools/check-bit-exact.sh` (5 anclas CPU/GL/WGPU), `tools/mcp/test_cherry3d_mcp.py`, `bench/browser/exact-probe` extendido a shading

**Interfaces:**
- Consumes: `ExactScene`/`ExactVisibility` servidos por MCP (`/exact/...`), `exact-tables.js`, `exact-shaders.js`.
- Produces: `exact-render.js` `renderExact(backend, sceneBytes, visBytes, width, height) -> Promise<Uint8Array>`; WebGL2/WebGPU usan exactamente las mismas operaciones Q16.16/LUTs que `shade.blood`; `showcase-gpu.js` con `exact=1` devuelve RGBA8 idéntico a `render_exact_cpu`; `preview_frame`/`render_farm` con `exact:true` usan esa ruta y reportan `exact:true` en stats; sin `exact` el comportamiento actual no cambia.
- [ ] **Step 1: Test RED**: `tools/check-bit-exact.sh --frames 0,180,405,540,870 --backend both --require d2` falla inicialmente (módulo exacto no existe); test MCP `preview_frame exact:true` devuelve `exact:true` y `exact_scene_hash`; probe de shading con un píxel/material conocido compara CPU vs GL vs WGPU y falla si hay 1 byte de diferencia.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `exact-shaders.js`/`exact-render.js` (pase full-screen; sin filtrado hardware: texturas como `usampler2D`/`texture_2d<u32>` o buffers enteros; sin `pow/log2`; sin FMA; salida RGBA8), wiring `showcase-gpu.js`/MCP; iterar con métricas por etapa (G-buffer hash, HDR hash, post hash, RGBA8) hasta **D2 en los 5 anclas en ambos backends** (0 bytes distintos; si no se logra, reportar D1 y la etapa divergente, sin falsear).
- [ ] **Step 4: Run** `tools/check-bit-exact.sh --frames 0,180,405,540,870 --backend both --require d2 --json` → PASS; `blood check`, `blood lint`, MCP 53+, goldens 19/19 ×3, `--check-shaders`, techos JS (`gl-host.js` ≤20 480, `wgpu-host.js` ≤24 576; `exact-*` sin techo congelado pero medir tamaño) → PASS.
- [ ] **Step 5: Commit** `feat(exact): bit-exact Q16.16 GPU shading and post for WebGL2/WebGPU`.

### Task 6: B5 — D2 en 900 frames, gate, rendimiento y acta

**Files:**
- Modify: `tools/check-bit-exact.sh` (modo `--frames all`/`--video` verifica 900 frames y `video_sha256`), `tools/ai-gates.sh` (gate `exact` documentado), `tools/ci.sh` (si aplica), `AGENTS.md`, `docs/state.md`, `bench/calibration.md`, `bench/perf-log.jsonl`, `README.md`, `skills/cherry3d/SKILL.md`, `docs/agent-quickstart.md`, `docs/ai-recipes.md`, docs generadas
- Create/Update: `bench/bit-exact-baseline.json` (métricas finales), evidencia en `/home/jp/opencode-exact/`
- Test: `tools/tests/check_bit_exact_test.sh` (fixture 900/`--video`), gates completas

**Interfaces:**
- Consumes: B4 exact mode; `render_farm`/`verify_artifact`; `ffmpeg`/`ffprobe`.
- Produces: renders exactos CPU/GL/WGPU de 900 frames con **mismo `video_sha256`** y `verify_artifact ok=true` bit-exacto; `tools/check-bit-exact.sh --video` compara hashes de frames decodificados y falla si difieren; gate `exact` en `tools/ai-gates.sh` (documentado; en máquina sin GPU devuelve error claro, nunca `ok`); métricas de rendimiento exact mode (s/frame CPU/GL/WGPU) y acta en `bench/calibration.md`; `docs/state.md` actualizado (D2 logrado, deudas restantes, cómo ejecutar).
- [ ] **Step 1: Test RED**: `check_bit_exact_test.sh` con dos vídeos fixture de 2 frames idénticos → `--video` pasa; con un frame distinto → falla; `tools/ai-gates.sh exact --json` sin GPU → exit != 0 con mensaje claro (no `ok`).
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Renderizar** 900 frames en modo exacto CPU/GL/WGPU (1 Chrome a la vez, workers 1–2, `free -h` >4 GiB, salidas en `/home/jp/opencode-exact/`, nunca `/tmp`), `verify_artifact`, `ffprobe`, comparar `video_sha256`; medir tiempos y registrar en `bench/perf-log.jsonl` (hipótesis/decisión/métricas/paridad D2).
- [ ] **Step 4: Run** `tools/check-bit-exact.sh --video --require d2 --json` → PASS; `tools/ai-gates.sh <8 gates> --json`, `ci.sh native/wasm`, MCP 53+, budgets 51, parity 328, spikes 12, context/repo/deps/check-docs, `sha256sum -c tools/ai-eval.sha256` → PASS; actualizar docs/actas/conteos (51 paquetes si `render.exact` se registra; tests reales) y regenerar docs.
- [ ] **Step 5: Commit** `docs: wave 16 bit-exact D2 acta, state and gate` (más commits de features ya hechos).

### Task 7: B6 — Rasterización GPU completa (opcional, tras D2)

**Files:**
- Create: `pkg/cherry3d/render/exact/raster.blood` (tile binning CPU determinista: 16×16 tiles, listas de triángulos por tile, edge functions enteras, top-left, z-buffer Q16.16), `bench/browser/exact-raster.js` (WebGPU compute/WebGL2 fragment que ejecuta el rasterizador por tiles con las mismas edge functions), tests `raster_tests.blood`
- Modify: `exact-render.js`/`showcase-gpu.js` (modo `exact=1&raster=gpu` usa raster GPU; default M1 sigue con visibilidad CPU), `docs/state.md`/`bench/calibration.md` al integrar

**Interfaces:**
- Consumes: `ExactScene` (vértices/índices ya transformados), `math.blood` Q16.16.
- Produces: `pub fn exact_tile_bins(scene: ExactScene, tile: u32) -> ExactTileBins`; raster GPU produce `ExactVisibility` idéntico al CPU (hash BLAKE3 igual) para escenas canónicas y showcase; D2 se conserva; medir rendimiento y documentar si sustituye a la visibilidad CPU o queda opt-in.
- [ ] **Step 1: Test RED**: `raster_tests.blood` con triángulo/cubo/overlap/z-fight/clip: `exact_tile_bins` determinista y edge functions coinciden con el raster CPU (mismos `tri_id`/bary/depth); fixture de un triángulo fuera de viewport no genera bins.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** raster CPU de tiles + shader GPU; comparar `ExactVisibility` hash CPU vs GL/WGPU; si no es bit-exacto en algún caso, no activar por defecto y reportar; medir coste.
- [ ] **Step 4: Run** tests, `tools/check-bit-exact.sh --frames 0,180,405,540,870 --backend both --require d2` (con `raster=gpu`), goldens/corpus/showcase intactos, gates → PASS.
- [ ] **Step 5: Commit** `feat(exact): optional GPU tile rasterizer preserving D2`.

### Integración final

- [ ] `tools/ai-gates.sh` 8/8 + `exact` gate; `ci.sh native/wasm`; MCP 53+; budgets 51; parity 328/328; goldens 19/19 ×3; `check-docs`/`check-context`/`no-mutable-globals`/structure/lexicon/DAG/copy-notices/perf-log/pictures; `docs/state.md`/`bench/calibration.md`/`bench/perf-log.jsonl` actualizados; push a `main` con acta.
