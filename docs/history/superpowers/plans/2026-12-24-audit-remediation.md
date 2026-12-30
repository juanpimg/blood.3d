# Plan de remediación de auditoría · cherry3d

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar los cinco frentes abiertos que dejaron los cuatro auditores (memoria de assets, replay GPU desconectado, honestidad de gates, optimizaciones del camino caliente y huecos de PBR/efectos), con evidencia medible y puertas que comprueben lo que afirman.

**Architecture:** Se mantiene la frontera núcleo/hosts/bindings: todo lo que toca FFI, DOM o GPU vive en `host.*`/`examples/*`; `cherry3d.core` solo nombra `std` y `mathdet`. La corrección de cada tarea se demuestra primero con un test que falla; los cambios de techo o estado de presupuesto siempre llevan medición publicada en `bench/calibration.md`. Los lotes ya corregidos en `5a5b1a3` no se repiten (ver apéndice).

**Tech Stack:** Blood 0.0.19 pinneada (`workspace.blood`), `blood check/test/lint/bench`, `tools/ai-gates.sh`, Chrome 159 headless con GPU real (`--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu --enable-features=Vulkan`) y SwiftShader para el carril de referencia.

**Spec:** `docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md` y `AGENTS.md`; informes de auditoría en las sesiones `ses_d57ffccfcffesMOzqj5Yj6pO2c` (loaders), `ses_d580007f4ffe4FeDxrOVyDPFAa` (núcleo/CPU), `ses_d57ffe7abffeJD6mgXn9ToenDa` (GPU/hosts) y `ses_d57ffaa20ffe0bcCuekrdfOCeo` (calidad/gates).

## Global Constraints

- Toolchain **Blood 0.0.19**; no actualizar versión ni `package.lock` sin PR que lo explique.
- Ningún global mutable ni singleton oculto en el núcleo; servicios explícitos (`needs`) y dueños visibles.
- Determinismo: sin reloj real ni RNG del sistema en lógica, sin FMA ni reasociación; `mathdet` es la única fuente de trascendentes en `cherry3d.core`.
- Frontera de dependencias: solo `host/*`, `bindings/*`, `loaders.io` y apps nombran FFI, `std.sys` o `ui`.
- Todo `pub` lleva `///`; todo error nuevo registra código `C3D-XXXX` en `docs/errors.md` con su test.
- Presupuestos: `provisional` → `calibrado` → `congelado`; cambiar techo o estado exige medición y acta en `bench/calibration.md`.
- Naming: `snake_case` ficheros/funciones, `UpperCamel` tipos, tests en `*_tests.blood`, prosa en español, código en inglés.
- TDD: test que falla → implementación mínima → `blood check` + tests del paquete → commit por tarea. **No ejecutar `tools/ai-gates.sh no-gpu` por tarea**; una sola pasada al cerrar el plan.
- Subagentes: modelo `opencode-go/hy4-flash` (fijado en `.opencode/opencode.json`), un dueño por tarea, sin dos agentes en `main`.

## Review Focus

| Entrada / condición | Comportamiento esperado | Test que lo pinna |
|---|---|---|
| GLB malicioso con `count` gigante u offset `u64` que envuelve | `GltfError.AccessorOutOfRange`, sin trap ni reserva previa | `pkg/cherry3d/loaders/gltf/hardening_tests.blood` (ya 3 tests; ampliar a sparse e índices) |
| Nodo con escala no unitaria o movido tras `PickIndex.rebuild` | distancia mundial correcta y fase ancha actualizada | `pkg/cherry3d/pick/pick_tests.blood` · `pick regression: scaled node...` + test de movimiento |
| Dos clips con distinto orden de tracks / `dt = 1e30` | mezcla por `(path, índice)` y `time ∈ [0, duration]` | `pkg/cherry3d/animation/runtime_tests.blood` (Tarea 10) |
| Cambio de pipeline sin cambio de geometría en `replay_commands` | `gl.useProgram` se ejecuta antes del draw | `pkg/cherry3d/host.web/gl/replay_tests.blood` (Tarea 6) |
| GLB de 256 MiB con atributo `POSITION` de 22 M vértices | pico ≤ 1 250 ‰ del BIN, 0 copias completas | `examples/asset-peak` + `B-ASSET-PEAK` (Tarea 2) |

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `pkg/cherry3d/loaders/gltf/accessor.blood` | Validación checked de accessors, sparse y lectura directa desde BIN |
| `pkg/cherry3d/loaders/gltf/decode.blood` | Jerarquía, primitivas, materiales PBR, imágenes, ciclos |
| `pkg/cherry3d/loaders/gltf/glb.blood` | Validación de cabecera y chunks GLB |
| `pkg/cherry3d/render/cpu/scene_render.blood`, `shadow.blood` | `validate_run`, recorte de luz y profundidad perspectiva-correcta |
| `pkg/cherry3d/render/list.blood`, `cpu/clip.blood`, `cpu/vertex.blood` | Hot path: radix sort, `ClipPolygon`, layout de atributos |
| `pkg/cherry3d/pick/pick.blood`, `index.blood` | Corrección de distancia y fase ancha (ya arreglado; añadir cobertura) |
| `pkg/cherry3d/host.web/gl/replay.blood`, `bench/browser/gl-host.js` | Unificación de IDs Blood→JS, ejecución de `GpuCommand`, VAOs y ciclo de vida |
| `bench/browser/webgpu-replay.html`, `bench/browser/measure-gpu-budgets.sh` | Ejecución WebGPU real y medición de las 16 filas GPU-only |
| `tools/parity/gen.sh`, `tools/check-c3d.sh`, `tools/ai-gates.sh`, `tools/check-docs.sh` | Gates que verifican cobertura real, códigos C3D disjuntos, techos `.Dura` y conflictos |
| `pkg/cherry3d/animation/runtime.blood`, `clip.blood`, `controls/orbit.blood` | Mezcla por path, wrap extremo, delta de órbita (parcialmente arreglado) |

---

### Task 1: Endurecimiento completo del loader glTF

**Files:**
- Modify: `pkg/cherry3d/loaders/gltf/accessor.blood`, `decode.blood`, `glb.blood`, `raw.blood`
- Test: `pkg/cherry3d/loaders/gltf/hardening_tests.blood`, `glb_tests.blood`

**Interfaces:**
- Consumes: `RawDoc`, `RawAccessor`, `RawView`, `GltfError` (`C3D-0040..0044`).
- Produces: `read_floats`, `read_indices_of`, `read_joints`, `read_weights` con validación checked y `sparse` en todos los tipos; `decode` rechaza ciclos, longitudes de atributo dispares, `mode != 4`, `material` fuera de rango e índice de textura fuera de rango.

- [ ] **Step 1: Write failing tests** en `hardening_tests.blood`: (a) accessor `sparse` sobre `indices` con `sp.count` desbordado → `C3D-0043`; (b) `RawDoc` con `parents` cíclico → `GltfError`; (c) tres primitivas con `NORMAL` de `count` distinto a `POSITION` → `GltfError`; (d) `sampler.output` fuera de rango → `C3D-0043`; (e) `GLB` con `total` del header distinto al tamaño real o chunks JSON duplicados → `C3D-0040`.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/loaders/gltf -k "hardening"` → FAIL.
- [ ] **Step 3: Implement** validación antes de toda indexación/reserva; aritmética saturada en `wanted`; `byteStride` ∈ `[width, 252]` múltiplo de 4; alineación de `byteOffset`; `min`/`max` obligatorios en `POSITION`; `apply_sparse` para `u8`/`u16`/`u32`; detección de ciclos por `done` incompleto.
- [ ] **Step 4: Run** `blood test pkg/cherry3d/loaders/gltf` → PASS (0 refused).
- [ ] **Step 5: Commit** `m17: strict glTF validation and checked accessor arithmetic`.

---

### Task 2: Pipeline de asset sin copias completas (`B-ASSET-PEAK`)

**Files:**
- Modify: `pkg/cherry3d/loaders/gltf/accessor.blood`, `decode.blood`, `examples/asset-peak/main.blood`, `bench/budgets.blood`, `bench/calibration.md`
- Test: `pkg/cherry3d/loaders/gltf/multi_sparse_tests.blood`, `examples/asset-peak`

**Interfaces:**
- Consumes: `bin: [u8]` del chunk BIN (vista, sin copia).
- Produces: `Primitive.vertices` entrelazado写在 una sola pasada desde `bin`, sin `Vec<f32>` intermedios por atributo; `ImageBytes.bytes` como vista/offset cuando el host lo permita; `B-ASSET-PEAK` de vuelta a 1 250 ‰.

- [ ] **Step 1: Write failing test/measure** Crear `tools/gen-big-glb.py` que emita `/tmp/opencode/big.glb`: GLB 2.0 válido con un único `POSITION` de `22_369_621` vértices (`268_435_452` B = 256 MiB, `componentType=5126`, `type=VEC3`, `min=[-0.5,-0.5,-0.5]`, `max=[0.5,0.5,0.5]`), `buffers`/`bufferViews` coherentes. Medir `python3` + `/tmp/opencode/asset-peak /tmp/opencode/big.glb` con `resource.getrusage(RUSAGE_CHILDREN).ru_maxrss` → pico actual 1 571,7 MiB (6 139 ‰).
- [ ] **Step 2: Verify it fails** frente al objetivo ≤ 1 250 ‰.
- [ ] **Step 3: Implement** `write_interleaved_from_bin(raw, prim, bin, mut out: Vec<f32>)`: lee `f32_at` directamente de `bin` por vértice y escribe los 8 floats (posición, normal, UV); eliminar `read_primitive_at`'s `Vec<f32>` temporales; en `asset_peak.main` usar `std.sys.Fs.read_regular_bounded` con mmap/carga por trozos si 0.0.19 lo expone, si no documentar el límite del runtime.
- [ ] **Step 4: Run** `blood test pkg/cherry3d/loaders/gltf` → PASS, y medir pico → ≤ 320 MiB (1 250 ‰) o publicar la cifra real y el motivo exacto si el runtime impone una copia.
- [ ] **Step 5: Commit** `m15: single-pass glTF attribute interleave; reduce peak RSS` con fila nueva en `bench/calibration.md`.

---

### Task 3: Corrección restante del rasterizador CPU y sombras

**Files:**
- Modify: `pkg/cherry3d/render/cpu/scene_render.blood`, `shadow.blood`, `scene.blood`
- Test: `pkg/cherry3d/render/cpu/shadow_tests.blood`, `scene_tests.blood`

**Interfaces:**
- Consumes: `RenderList`, `DrawItem`, `ShadowMap`.
- Produces: `render_list_at` valida el run de cada ítem (salta con `stats.skipped += 1` en vez de trap); `ShadowMap.project` recorta `cw <= 0`; `raster_triangle_depth` interpola `z/w` con peso `1/w` (perspectiva-correcta).

- [ ] **Step 1: Write failing tests**: (a) `DrawItem` con `index_start + index_count > indices.len()` → `stats.skipped == 1` sin trap; (b) triángulo que cruza `cw = 0` de una luz perspectiva → sin cobertura espuria; (c) profundidad de dos vértices a distancias distintas de una luz perspectiva → valor cercano al esperado con corrección `1/w`.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/render/cpu -k "shadow"` y el nuevo test → FAIL.
- [ ] **Step 3: Implement** `validate_run` dentro de `render_list_at`; clip homogéneo en clip-space de luz antes de `project`; peso `1/w` en la interpolación de `cz/cw`.
- [ ] **Step 4: Run** `blood test pkg/cherry3d/render/cpu` + `blood test pkg/cherry3d/testing -k golden --release` → PASS.
- [ ] **Step 5: Commit** `m5: validate draw runs and fix perspective shadow depth`.

---

### Task 4: Optimización del camino caliente CPU

**Files:**
- Modify: `pkg/cherry3d/render/list.blood`, `cpu/clip.blood`, `cpu/vertex.blood`, `scene/graph.blood`
- Test: `pkg/cherry3d/render/list_tests.blood`, `pkg/cherry3d/render/cpu/alloc_tests.blood`

**Interfaces:**
- Consumes: `RenderList`, `ClipPolygon`, `VertexLayout`.
- Produces: histograma y `scratch` retenidos y rellenados con `std.slice.fill` (0 pushes por sort); `clip_against(mut poly: view ClipPolygon, ...)` sin copias de 728 B por plano; offsets/formats de atributos resueltos una vez por draw; `RenderList.reserve` usa `n - cap`.

- [ ] **Step 1: Write failing test** con `@budget(max_heap_allocs: 0, max_buffer_copies: 0)` sobre `render_list` de 2 ítems y sobre `sort` repetido 10 veces.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/render -k "sort"` → FAIL (393 k pushes detectados).
- [ ] **Step 3: Implement** los cuatro cambios; mantener el orden determinista de `DrawItem`.
- [ ] **Step 4: Run** `blood test pkg/cherry3d/render pkg/cherry3d/render/cpu` y `blood bench -k canonical_640 --samples 30` → PASS, p50 ≤ 16 ms y 0 allocs/draw.
- [ ] **Step 5: Commit** `m4: remove radix-sort and clipping copies from the hot path`.

---

### Task 5: Cobertura de picking y estabilidad de grafos

**Files:**
- Modify: `pkg/cherry3d/pick/pick.blood`, `index.blood`
- Test: `pkg/cherry3d/pick/pick_tests.blood`

**Interfaces:**
- Consumes: `PickIndex`, `SceneGraph`, `TriangleSoup`.
- Produces: `pick` con distancia mundial correcta bajo escala y rotación, y fase ancha sobre AABB actualizado (ya implementado en `5a5b1a3`; esta tarea cierra la cobertura y la documentación de `index.blood`/`pick/AGENTS.md`).

- [ ] **Step 1: Write failing tests**: (a) nodo escalado 2× en Y y rotado 45° → `distance` y `point` iguales a la referencia analítica; (b) mover un nodo tras `rebuild` sin cambio estructural → el rayo hacia la nueva posición sí devuelve hit.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/pick -k "regression"` → FAIL si falta cobertura.
- [ ] **Step 3: Implement** ajustes necesarios y corregir el doc comment de `index.blood` para que describa el AABB recalculado.
- [ ] **Step 4: Run** `blood test pkg/cherry3d/pick` → PASS.
- [ ] **Step 5: Commit** `m6: pick coverage for non-uniform scale and post-rebuild moves`.

---

### Task 6: Unificación del replay `GpuCommand` con el host WebGL2

**Files:**
- Modify: `pkg/cherry3d/host.web/gl/replay.blood`, `pkg/cherry3d/render/gpu/resources.blood`, `bench/browser/gl-host.js`
- Test: `pkg/cherry3d/host.web/gl/replay_tests.blood` (crear), `bench/browser/replay-smoke.html` (crear)

**Interfaces:**
- Consumes: `GpuResources` (IDs lógicos 0-based), `GpuCommand`, `extern service Gl`.
- Produces: `Gl.map_resource(id)` / tabla de mapeo Blood→JS 1-based; `GpuCommand.BindInstances` (o extensión de `BindGeometry`) que sube y enlaza el buffer de instancias con divisor; `replay_commands` ejecuta `gl.useProgram` en `BindPipeline` (ya corregido); `destroy_session` libera texturas, FBOs, VAOs, shaders y cachés (ya corregido).

- [ ] **Step 1: Write failing tests** en `replay_tests.blood` + `replay-smoke.html`: (a) dos `DrawIndexed` con distinto `BindPipeline` y misma geometría → el segundo usa el programa nuevo; (b) `instances = 300` → 300 cubos con matrices correctas, `lit_pixels > 0` y equal-frame frente al camino cacheado.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/host.web/gl` + Chrome headless sobre `replay-smoke.html` → FAIL.
- [ ] **Step 3: Implement** el mapeo de IDs, el comando de instancias y la sincronización de `GpuResources` con `Gl.create_*`.
- [ ] **Step 4: Run** tests + `bench/browser/compare-current.sh` → PASS.
- [ ] **Step 5: Commit** `m11: connect GpuResources and GpuCommand replay to the real WebGL2 host`.

---

### Task 7: Rendimiento y robustez del host GL

**Files:**
- Modify: `bench/browser/gl-host.js`, `examples/web-scene/main.blood`, `bench/browser/cherry3d-shadow.html`
- Test: `bench/browser/gl-host-tests.html` (crear)

**Interfaces:**
- Consumes: `sessions`, `progs`, `arrays`, `textures`, `locCache` (ya implementado).
- Produces: VAOs por layout (aislan `vertexAttribDivisor` entre draws instanciados y no instanciados); `gl_begin_depth_pass`/`gl_end_depth_pass` guardan y restauran `depthMask`, cull, blend y `activeTexture`; `gl_deleteShader` tras `linkProgram`; `web-scene` separa init de frame; `probe()` eliminada.

- [ ] **Step 1: Write failing test** en `gl-host-tests.html`: draw instanciado seguido de draw no instanciado en la misma sesión → `lit_pixels` y matriz iguales a los de una sesión limpia; dos texturas simultáneas → ambos IDs distintos y muestreados correctamente.
- [ ] **Step 2: Run** Chrome headless → FAIL.
- [ ] **Step 3: Implement** VAOs y restauración de estado; separar init/frame en `web-scene`; eliminar `probe()`.
- [ ] **Step 4: Run** `bench/browser/compare-current.sh` → PASS sin regresión de p50.
- [ ] **Step 5: Commit** `m11: isolate GL attribute state with VAOs and split init from frame`.

---

### Task 8: Ejecución WebGPU real y cierre de las 16 filas GPU-only

**Files:**
- Create: `bench/browser/webgpu-replay.html`, `bench/browser/measure-gpu-budgets.sh`
- Modify: `pkg/cherry3d/render/gpu/webgpu.blood`, `bench/calibration.md`, `bench/budgets.blood`, `bench/budget_tests.blood`, `docs/history/release-1.0.md`

**Interfaces:**
- Consumes: `WebGpuSubmission` (`commands`, `passes`, `draws`, `instances`) y `grid.glb`.
- Produces: replay WGSL de `INSTANCED_VS/FS` sobre WebGPU real en Iris Xe; mediciones de `B-FRAME-GPU-WEBGPU`, `B-DRAW-WEBGPU`, `B-FRAME-GPU-FULL`, `B-GPU-MEM-*`, `B-RSS-*`, `B-PIPELINES`, `B-PASSES`, `B-DRAW-*`, `B-PIPELINE-COLD`; promoción a `Calibrado`/`Congelado` con acta; validación completa de `(index_start + index_count)` e `instances` en `WebGpuBackend.encode` y `WebGpuSubmission.matches` en orden exacto.

- [ ] **Step 1: Write failing test** en `webgpu_tests.blood`: `encode` con `index_start + index_count` que desborda `max_buffer_size`, y `matches` con comandos reordenados → ambos FAIL.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/render/gpu -k "R-03"` → FAIL.
- [ ] **Step 3: Implement** validación y replays; medir las 16 filas con las banderas de GPU real; publicar cada cifra en `bench/calibration.md` y actualizar estados + `budget_tests.blood`.
- [ ] **Step 4: Run** `blood test pkg/cherry3d/render/gpu` + `tools/ai-gates.sh no-gpu` (una sola vez al cierre) → PASS.
- [ ] **Step 5: Commit** `m7: execute WebGPU replay on real adapter and close the GPU budgets`.

---

### Task 9: Gates que verifican lo que afirman

**Files:**
- Modify: `tools/parity/gen.sh`, `tools/check-c3d.sh`, `tools/ai-gates.sh`, `tools/check-docs.sh`, `docs/history/release-1.0.md`, `docs/history/m0-closure.md`, `bench/AGENTS.md`

**Interfaces:**
- Consumes: `docs/parity-status.json`, `docs/errors.md`, `bench/budgets.blood`, `size-budget.json`.
- Produces: `gen.sh --check` verifica que cada `test_id` exista y declare el test que nombra la familia (o rebaja a `pending` los stubs); `check-c3d.sh` exige unicidad de `causa → código` y solo lee cadenas en posición de `c3d_id`/`fail`; `ai-gates.sh bench` ejecuta `blood run cherry3d.bench.main -- --budgets` y bloquea las filas `.Dura` `Calibrado`/`Congelado`; `check-docs.sh` falla si hay marcadores de conflicto Git y valida correspondencia `size-budget.json` ↔ `budgets.blood`.

- [ ] **Step 1: Write failing checks**: añadir un `test_id` inexistente a una copia de `parity-status.json` → `gen.sh --check` debe fallar; duplicar un `C3D` en un archivo temporal → `check-c3d.sh` debe fallar; insertar `<<<<<<< HEAD` en un `AGENTS.md` temporal → `check-docs.sh` debe fallar.
- [ ] **Step 2: Run** los tres comandos sobre las copias → FAIL actualmente.
- [ ] **Step 3: Implement** las comprobaciones; sincronizar `docs/history/release-1.0.md` (punto 9 y recuentos), `docs/history/m0-closure.md` y `bench/AGENTS.md`; rebajar a `pending` o ampliar los `test_id` stubs detectados (`P2-controls-transform`, `P2-animation-ccdik`, `Ct-02..Ct-08`).
- [ ] **Step 4: Run** `tools/ai-gates.sh check lint docs parity --json` y `tools/parity/check.sh` → PASS.
- [ ] **Step 5: Commit** `chore: make parity, C3D, budget and conflict gates enforce their claims`.

---

### Task 10: Animación, controles y PBR restante

**Files:**
- Modify: `pkg/cherry3d/animation/runtime.blood`, `clip.blood`, `pkg/cherry3d/loaders/gltf/decode.blood`, `types.blood`
- Test: `pkg/cherry3d/animation/runtime_tests.blood`, `pkg/cherry3d/loaders/gltf/glb_tests.blood`

**Interfaces:**
- Consumes: `PoseMixer`, `Mixer`, `RawMaterial`.
- Produces: `PoseMixer.sample_blended` empareja por `(path, índice dentro de path)` y omite pistas vacías; `Mixer.advance` y PingPong reducen módulo en `f64` para `dt` extremo; `decode` resuelve `textures[tr.index].source` y mapea `alphaMode`/`alphaCutoff`/`doubleSided`/`emissiveFactor` a `cherry3d.material.Material`.

- [ ] **Step 1: Write failing tests**: (a) dos clips con tracks en orden inverso → mezcla de mismos `path`, no translación+rotación; (b) `Mixer.advance(m, 1e30, 1.0)` → `0 <= time < 1`; (c) GLB con `textures[0].source = 1` y `alphaMode = "BLEND"` → `base_texture == 1` y material en modo BLEND.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/animation pkg/cherry3d/loaders/gltf` → FAIL.
- [ ] **Step 3: Implement** los tres cambios sin romper determinismo.
- [ ] **Step 4: Run** ambos paquetes → PASS.
- [ ] **Step 5: Commit** `m18/m17: path-safe pose blending, extreme-dt wrap and PBR material fidelity`.

---

## Apéndice · Ya corregido en `5a5b1a3` (no repetir)

- `glTF`: OOB antes de bounds check en `sampler.output`, `span_of`/`check_span_fit` sin desbordamiento, `byteStride`, `read_image` propagando `GltfError`, 3 tests de hardening.
- `CPU`: `draw_line`/`draw_point` con `row_origin`, AABB de 8 esquinas, LCG `wrapping`, `core/curves` usa `mathdet`.
- `Pick`: `distance = t_best` bajo escala y AABB mundial actualizado, con test de regresión.
- `GPU/host`: `INSTANCED_FS` vuelve a muestrear `base_map` (85,4 % de píxeles dentro de 24/255 vs three.js), `layout(location)` de `VERT_LIT`/`VERT_SHADOW` alineados, caché de `getUniformLocation`, handles de textura 1-based, `destroy_session` completo, `replay_commands` aplica `BindPipeline`, `compare-current.sh` usa GPU real.
- `Controles/puertas`: `exp_neg` con `std.f32.exp`, guard finito en `.Drag`, `size-budget.json` con 7 filas, marcadores de conflicto eliminados, `examples/run.sh` sincronizado, recuentos de `docs/history/release-1.0.md`.

## Cierre del plan (una sola pasada)

1. `tools/gen-packages.sh --write` y `tools/gen-docs.sh --write`.
2. `tools/ai-gates.sh no-gpu` (una sola vez; 794+ tests, goldens `--dev`/`--release`/`--guard`, docs gates, sin globales mutables).
3. `tools/parity/check.sh`, `tools/size-check.sh dist/wasm-smoke.wasm`, `examples/run.sh --all-native`.
4. `bench/browser/compare-current.sh` sobre GPU real + `tools/measure-budgets.sh` y `tools/measure-gpu-budgets.sh`; publicar acta en `bench/calibration.md` y `bench/comparison-threejs.md`.
5. Commit final y push a `origin/main`.
