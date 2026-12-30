# Ola 16 · Fidelidad cinematográfica — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Elevar la fidelidad de imagen de cherry3d con cámara física (DOF y obturador/motion blur deterministas), gradado cinematográfico, placas EXR lineales, materiales OpenPBR/SSS/hair opt-in y, opcionalmente, un backend Metal/RT en macOS — todo opt-in, compatible wasm y sin romper hashes actuales.

**Architecture:** Las capacidades nuevas viven en `pkg/cherry3d/render/post`, `pkg/cherry3d/render/cpu`, `pkg/cherry3d/video` y `pkg/cherry3d/loaders/formats`, con structs `Options`/`Settings` nuevos (sin tocar layouts congelados existentes: `RenderOptionsV2` 64 B, `PostSettings`, `Material` 100 B, `MaterialExtV2` 84 B, `DrawItem` 56 B). La integración en `films/showcase` y el render final se hacen en una tarea final tras aprobar previews; el backend Metal/RT es un servicio nativo opcional macOS que nunca entra en wasm ni en las puertas no-gpu.

**Tech Stack:** Blood 0.0.23, raster CPU determinista, post compositor v2, path tracer CPU, `pkg/materials`/`pkg/color` upstream si pasan wasm, `ffmpeg`/EXR IO, Metal/ObjC solo en `host.native` macOS.

**Spec:** `docs/history/superpowers/specs/2026-12-26-bloodshot-adoption.md`

## Global Constraints

- Base no regresiva: 1466 tests (o superior), goldens 19/19 ×3, 328/328 paridad, 51 presupuestos, C9 v9 y hashes vigentes (`c458aa20…`/`ccaa6ee8…` para el corto CPU) salvo acta de nueva receta.
- Toda feature nueva es **opt-in**: con defaults actuales, el render de `films/showcase` y los goldens/corpus existentes deben dar los mismos bytes.
- Determinismo bit-exacto: sin reloj real, sin RNG del sistema, sin estado entre frames; `--dev`, `--release`, `--release --guard`; 0 allocs en hot paths donde aplique (`@budget` en tests).
- wasm: cualquier dependencia nueva `.Blood` se comprueba con `tools/ci.sh wasm` y `size-budget.json`; si un paquete no compila a wasm, la feature que lo use queda fuera del bundle web y se documenta.
- Copias de Bloodshot con cabecera MIT (`// Adapted from bloodshot <ruta> (MIT, Anomaly, commit 6d06c60)`) + fila en `THIRD-PARTY-NOTICES.md`; `tools/check-copy-notices.sh`.
- Layouts congelados intactos; si una API nueva cambia `size_of` documentado, actualizar `docs/layouts.md` con medición y test `std.mem.size_of`.
- Ahorro de tokens: coding a ciegas con métricas; máximo 2–3 frames finales y 1–2 lecturas de imagen por tarea.

## Review Focus

- **DOF con fondos sin profundidad**: píxeles sin hit de depth (cielo/backdrop) deben quedar enfocados en el infinito o fuera del blur, nunca con NaN/negro.
- **Motion blur con cortes de escena**: un corte duro no debe mezclar dos planos; el obturador se acota al shot (`ShotWindow`), nunca atraviesa un cut.
- **EXR malformado o comprimido raro**: `decode_exr` debe rechazar con error tipado (no panic/alloc gigante) y no romper el bundle wasm si se excluye del mismo.
- **Material no soportado**: OpenPBR/hair/SSS en un backend sin soporte debe degradar de forma explícita y determinista (error tipado o variante documentada), no ignorar parámetros en silencio.
- **Metal/RT ausente**: en Linux/wasm la opción `--backend metal` debe devolver `HostBackendUnavailable` (patrón ya existente), nunca colgarse ni fingir frame.

---

### Task B1: DOF determinista (cámara física)

**Files:**
- Create: `pkg/cherry3d/render/post/lens.blood`
- Modify: `pkg/cherry3d/render/post/composer_v2.blood` (aplicar DOF cuando `PostSettings.dof` y `lens.enabled`), `pkg/cherry3d/render/cpu/scene_render_v2*.blood` (pasar depth/focus), `pkg/cherry3d/video/pipeline_v2_plan.blood` (`FilmSpecV2`/`resolve_plan_v2` nuevos campos opt-in `dof_focus`, `dof_f_number`, `dof_focal_mm`, `dof_blades`), `pkg/cherry3d/video/pipeline_v2_frame.blood` (wire), `pkg/cherry3d/render/cpu/scene_render_v2_tests.blood`, `pkg/cherry3d/video/pipeline_v2_tests.blood`
- Test: `pkg/cherry3d/render/post/lens_tests.blood`, `pkg/cherry3d/render/cpu/dof_tests.blood`
- Docs/AGENTS: `pkg/cherry3d/render/cpu/AGENTS.md`, `pkg/cherry3d/video/AGENTS.md`

**Interfaces:**
- Consumes: depth buffer / `v2_clip_triangle` depth, `PostSettings.dof: bool`, HDR buffer.
- Produces: `pub struct LensSettings { pub enabled: bool, pub focus_distance: f32, pub f_number: f32, pub focal_length_mm: f32, pub blades: u32, pub max_blur_px: f32 }` con `LensSettings.default()` (`enabled=false`, `f_number=2.8`, `focal_length_mm=50`, `blades=7`, `max_blur_px=32`) y `validate()`; `pub fn circle_of_confusion_px(lens: LensSettings, depth: f32, width: u32) -> f32` (tamaño en píxeles dependiente del foco, acotado a `max_blur_px`, 0 en `focus_distance`); `pub fn apply_dof(mut hdr: HdrBuffer, depth: [f32], lens: LensSettings, width: u32, height: u32)` con bokeh determinista de 64 taps en orden fijo (Hann/ángulo áureo), separable/directo según coste, 0 allocs.

- [ ] **Step 1: Test RED** en `lens_tests.blood`: `circle_of_confusion_px` en foco == 0, crece monótono con `|depth−focus|`, `f_number` menor ⇒ blur mayor, clamp a `max_blur_px`; `apply_dof` sobre HDR 8×8 con un píxel brillante en un plano desenfocado debe repartir energía (sin NaN, suma conservada ±1e-3) y con foco exacto dejar bytes idénticos; determinismo 2 ejecuciones idéntico. En `dof_tests.blood`: escena con dos quads a distinta profundidad, color distinto; con `dof.enabled=true` el quad enfocado conserva color y el lejano se mezcla; con `enabled=false` bytes idénticos al baseline; `@budget(0 allocs)` en el hot path si aplica.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/render/post -k lens` y `pkg/cherry3d/render/cpu -k dof` → FAIL.
- [ ] **Step 3: Implementar** `lens.blood` + integración opt-in sin cambiar layouts congelados (nuevos campos solo en `FilmSpecV2`/`LensSettings`, no en `RenderOptionsV2`); si hay que ampliar `RenderV2Input`, actualizar todos los llamadores y `docs/layouts.md` solo si ese struct está documentado. Documentar fórmulas y convención de unidades.
- [ ] **Step 4: Run** tests nuevos + `blood test pkg/cherry3d/render/cpu pkg/cherry3d/render/post pkg/cherry3d/video`, goldens 19/19 ×3, `blood check`, lint 0, corpus/showcase f405 `1a886cd9…` intacto → PASS.
- [ ] **Step 5: Commit** `feat(render): deterministic physical depth of field (opt-in)`.

### Task B2: Shutter / motion blur determinista

**Files:**
- Create: `pkg/cherry3d/video/shutter.blood`
- Modify: `pkg/cherry3d/video/pipeline_v2_plan.blood` (`FilmSpecV2`/`VideoPlanV2`: `shutter_angle_deg`, `shutter_samples`), `pkg/cherry3d/video/pipeline_v2_frame.blood` (acumulación Hann en RGBA32F lineal por subinstante), `pkg/cherry3d/video/pipeline_v2_tests.blood`, tests nuevos
- Test: `pkg/cherry3d/video/shutter_tests.blood`
- Docs/AGENTS: `pkg/cherry3d/video/AGENTS.md`, `docs/determinism.md`

**Interfaces:**
- Consumes: `frame: (f32, mut VideoFrameCtxV2) -> u8`, `time_s` del frame, HDR/`Rgba8` target, `ShotWindow`/`shots` del film si existe.
- Produces: `pub struct ShutterSettings { pub angle_deg: f32, pub samples: u32 }` (`angle_deg=0`/`samples=1` ⇒ sin blur, byte-idéntico al baseline), `validate()` (`angle_deg in 0..=360`, `samples in 1..=16`); `pub fn accumulate_shutter(...)` que evalúa el frame en `samples` subinstantes dentro de `[t − angle/2, t + angle/2]` (pesos Hann normalizados, suma en RGBA32F lineal, un solo encode OETF al final); **acota los subinstantes al shot actual** para no mezclar cuts; si un subinstante devuelve error, propaga error tipado sin escribir frame parcial.

- [ ] **Step 1: Test RED** en `shutter_tests.blood`: función de prueba que devuelve color lineal `t` (p. ej. rojo = t normalizado) en 1×1/4×4: con `angle=180,samples=8` el resultado es la media Hann esperada (calculada a mano en el test); con `samples=1` coincide bit a bit con el frame base; con dos shots separados por cut en t=0.5 s, un frame en t=0.5±ε con `angle=180` no mezcla colores de ambos shots; `samples=17` ⇒ `validate=false`; determinismo 2 ejecuciones.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/video -k shutter` → FAIL.
- [ ] **Step 3: Implementar** `shutter.blood` + wiring opt-in en `execute_v2`/plan (defaults angle 0/samples 1 ⇒ camino actual sin cambios); documentar en `determinism.md` orden de taps y pesos.
- [ ] **Step 4: Run** tests nuevos, `blood test pkg/cherry3d/video`, `blood check`, goldens 19/19 ×3, `sample-film` hashes intactos, `films/showcase` previews intactos con defaults → PASS.
- [ ] **Step 5: Commit** `feat(video): deterministic shutter motion blur with shot-bounded Hann taps`.

### Task B3: Grading cinematográfico (film stocks, halation, dispersión)

**Files:**
- Create: `pkg/cherry3d/render/post/cinema_grade.blood`
- Modify: `pkg/cherry3d/render/post/composer_v2.blood` (pase opt-in tras el tonemap actual cuando `FilmGrade.enabled`), `pkg/cherry3d/render/options.blood`? (NO ampliar `PostSettings`/`RenderOptionsV2` congelados: usar `FilmGrade` en `FilmSpecV2`/nuevo `GradeSettings` en el compositor), `pkg/cherry3d/video/pipeline_v2_plan.blood`/`pipeline_v2_frame.blood`, tests
- Test: `pkg/cherry3d/render/post/cinema_grade_tests.blood`, `pkg/cherry3d/video/pipeline_v2_tests.blood`
- Docs: `docs/determinism.md`, `pkg/cherry3d/render/cpu/AGENTS.md`

**Interfaces:**
- Consumes: HDR lineal tras bloom/tonemap existente; tablas de color propias; `pkg/color` upstream si pasa wasm (no obligatorio).
- Produces: `pub struct FilmGrade { pub enabled: bool, pub stock: FilmStock, pub halation: f32, pub dispersion: f32, pub bloom: f32, pub vignette: f32, pub grain: f32 }` con `FilmStock` enum (`Neutral`, `Agx`, `CineWarm`, `EditorialPrint`, `AppleDark` — nombres `UpperCamel`, sin `*V2`) y `FilmGrade.none()`; pase de halation (blur de luminancia > umbral teñido rojo-naranja), dispersión radial (offsets R/B deterministas por muestra fija, no chromatic aberration lineal simple), viñeta y grano con roll-off existente; sin allocs calientes (reutiliza scratch); **defaults actuales = no-op byte-idéntico**.

- [ ] **Step 1: Test RED**: `FilmGrade.none()` y `stock=Neutral` con enabled=true no cambian bytes; `CineWarm` altera mates de forma monótona y determinista; halation sobre HDR con un punto blanco 1×1 crea un halo rojizo en vecinos (compruébalo por ratio R>B) sin NaN; dispersión no desplaza el centro; `@budget(0 allocs)` en el pase; test de `FilmSpecV2` decode/validación (valores fuera de rango rechazados con error tipado).
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `cinema_grade.blood` + wiring opt-in; si se copian curvas/LUTs de Bloodshot (`src/shading/grade/cinema.blood`, `src/core/color/*`), añadir cabecera MIT y fila en `THIRD-PARTY-NOTICES.md`.
- [ ] **Step 4: Run** tests, goldens 19/19 ×3, `blood test pkg/cherry3d/render/post pkg/cherry3d/video`, `blood check`, lint 0, showcase defaults intactos → PASS.
- [ ] **Step 5: Commit** `feat(post): opt-in cinema film grade with halation and dispersion`.

### Task B4: Placas EXR lineales (lectura/escritura y composición)

**Files:**
- Create: `pkg/cherry3d/loaders/formats/exr.blood` (lectura/escritura EXR mínimo: scanline, half/float 16/32, canales RGB/RGBA, sin compresión o ZIP/RLE básico; rechazar compresión desconocida con error tipado)
- Modify: `pkg/cherry3d/loaders/formats/package.blood`, tests; `pkg/cherry3d/render/pt/exr.blood` (reutilizar encode si reduce duplicación; mantener golden/hash PT), `pkg/cherry3d/video/film.json`/`FilmSpecV2` si se declara `plates` (opcional en esta tarea: exponer API pública `decode_exr`/`encode_exr` + `Composite` en post)
- Test: `pkg/cherry3d/loaders/formats/exr_tests.blood`
- Docs: `docs/formats.md` o `pkg/cherry3d/loaders/formats/AGENTS.md`

**Interfaces:**
- Consumes: `Vec<u8>`/bytes, `HdrBuffer`/`[f32; 4]` buffers.
- Produces: `pub fn decode_exr(bytes: [u8]) -> Result<ExrImage, ExrError> fails { }`? Seguir estilo Blood: `pub fn decode_exr(bytes: [u8]) -> ExrImage fails { ExrError }` con `@derive(Copy, Eq, Show)` error enum con variantes `BadMagic`, `UnsupportedVersion`, `UnsupportedCompression`, `Truncated`, `TooLarge`; `ExrImage { width: u32, height: u32, pixels: Vec<f32> }` (RGBA lineal); `pub fn encode_exr(img: ExrImage) -> Vec<u8>` (float32 o half determinista); `pub fn composite_plate(mut hdr: HdrBuffer, plate: ExrImage, x: i32, y: i32, opacity: f32)` con clamping/alpha recto o asociado documentado.

- [ ] **Step 1: Test RED**: roundtrip `encode_exr(decode_exr(...))` de 2×2 valores conocidos (0, 0.5, 1, >1 HDR) == imagen original (tolerancia 0 para float32); bytes truncados/magic malo/compresión rara → variante de error exacta; `composite_plate` coloca píxeles en offset, fuera de rango recorta sin panic; test de límites (width/height máximos) sin OOM (rechaza).
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `exr.blood`; si se copia código de utilidades EXR de Bloodshot, cabecera MIT + notices; comprobar `tools/ci.sh wasm` (si el paquete no compila a wasm, no añadirlo a bundles web y documentarlo).
- [ ] **Step 4: Run** tests, `blood test pkg/cherry3d/render/pt` (golden `d629e8d9…` intacto), `blood check`, lint 0, `tools/ci.sh wasm` → PASS.
- [ ] **Step 5: Commit** `feat(formats): deterministic linear EXR decode/encode and plate compositing`.

### Task B5: Adaptador OpenPBR + SSS/dispersión/hair opt-in

**Files:**
- Create: `pkg/cherry3d/material/openpbr.blood` (`OpenPbrInput`, `OpenPbrExtras`, `OpenPbrStore`, `openpbr_to_material`, `openpbr_extras`, `openpbr_store_set`; **no** cambia `Material` 100 B ni `MaterialExtV2` 84 B: los parámetros nuevos van en un `OpenPbrStore` lateral indexado por material id), `pkg/cherry3d/material/package.blood`, `pkg/cherry3d/render/cpu/pbr.blood`/`scene_render_v2_shading.blood`/`scene_render_v2.blood` (`RenderV2Input.openpbr: Option<view OpenPbrStore>`, default `.None` ⇒ 0 cambios de render), `pkg/cherry3d/render/pt/**` (soporte PT de SSS/dispersión si se implementa), tests y todos los llamadores de `RenderV2Input` (`films/showcase/scene.blood`, `examples/pt-showcase/scene_setup.blood`, `bench/benchmarks_showcase.blood`, tests de `render/cpu`)
- Test: `pkg/cherry3d/material/openpbr_tests.blood`, `pkg/cherry3d/render/cpu/openpbr_tests.blood`
- Docs: `docs/materials.md` (nuevo), AGENTS de material/render, `docs/layouts.md` solo si `RenderV2Input` se documenta allí

**Interfaces:**
- Consumes: `pkg/materials` upstream si se declara `.Blood` (comprobar API con `blood map --sig materials` y wasm) o recetas OpenPBR adaptadas de Bloodshot `src/shading/materials/*` (MIT, con notices).
- Produces: `pub struct OpenPbrInput { pub base_color: [f32; 3], pub metallic: f32, pub roughness: f32, pub base_ior: f32, pub specular: f32, pub clearcoat: f32, pub coat_roughness: f32, pub coat_ior: f32, pub subsurface: f32, pub subsurface_color: [f32; 3], pub transmission: f32, pub dispersion: f32, pub sheen: f32, pub hair: f32, … }` con defaults OpenPBR; `pub fn openpbr_to_material(input: OpenPbrInput) -> Material` (campos existentes) y `openpbr_extras(input) -> MaterialExtras` (nuevos parámetros opt-in); SSS/dispersión implementados al menos en path tracer CPU (difusión subsurface aproximada o Random Walk determinista con muestras fijas) y hair como anisotropía aproximada documentada si no se hace BSDF completo; tests numéricos de conservación de energía/energía blanca y determinismo.

- [ ] **Step 1: Test RED**: `OpenPbrInput.default()` mapea a `Material` con defaults esperados; clearcoat/transmission/ior alteran el resultado del shading (píxel de esfera/plano fixture) de forma determinista; SSS en PT sobre esfera con piel/cera produce color subsuperficial (canal rojo/verde esperado) sin NaN; dispersión separa mínimamente R/B en transmisión; `@budget` 0 allocs en hot path; parámetros fuera de rango (`roughness<0`, `ior<1`, `coat>1`) ⇒ error tipado o clamp documentado (test).
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** adaptador y consumo opt-in; medir wasm (si `pkg/materials` engorda el bundle, mantenerlo fuera del bundle base y documentar acta/budget). Sin cambios en defaults del render actual.
- [ ] **Step 4: Run** tests, goldens 19/19 ×3, `blood test pkg/cherry3d/material pkg/cherry3d/render/cpu pkg/cherry3d/render/pt`, `blood check`, `tools/ci.sh wasm`, `tools/check-budgets.sh` → PASS.
- [ ] **Step 5: Commit** `feat(material): OpenPBR adapter and opt-in SSS/dispersion/hair parameters`.

### Task B6: Backend Metal/RT opcional en macOS (host.native)

**Files:**
- Create: `pkg/cherry3d/host.native/metal_rt.blood` (servicio FFI opcional, solo macOS; stub/rechazo tipado en Linux/otros)
- Create: `pkg/cherry3d/host.native/mac/metal_rt.m` (adaptado de Bloodshot `src/mac/pathtrace_mac.m`/`metal_shared.h`, solo las piezas mínimas de path tracing compute; cabecera MIT + notices) y `c_sources` condicional macOS en `pkg/cherry3d/host.native/package.blood` (mismo patrón que `src/package.blood` de Bloodshot; en Linux/wasm no se compila ningún `.m` y `metal_rt.blood` devuelve `Unavailable`)
- Create: `pkg/cherry3d/testing/metal_rt_tests.blood` (skip explícito en Linux: sin GPU/Metal debe devolver `HostBackendUnavailable` y el test lo afirma; en macOS ejecuta un frame mínimo y compara hash/ métricas vs PT CPU con umbral C9-like)
- Modify: `pkg/cherry3d/video/render_backends.blood` (backend `MetalRt` opt-in solo si `HostBackendUnavailable` no), `docs/gpu-contract.md`/AGENTS

**Interfaces:**
- Consumes: `Host` service nativo, `backend: BackendId` (no cambiar ordinals existentes; añadir variante al final con test de layout/contrato si el enum es público), `PtScene`/`render_frame_cpu_pt` para comparación.
- Produces: `pub fn metal_rt_available() -> bool`; `pub fn render_frame_metal_rt(scene, camera, params, out: HdrBuffer) fails { BackendError }`; en Linux/wasm `metal_rt_available() == false` y render devuelve `HostBackendUnavailable`; en macOS una escena Cornell mínima coincide con CPU PT dentro de tolerancia declarada (PSNR/SSIM documentados; no bit-exacto por hardware, se reporta como perceptual y nunca se falsea `ok`).

- [ ] **Step 1: Test RED** Linux: `metal_rt_available()` false y `render_frame_metal_rt` → `HostBackendUnavailable`; contrato de backend enum sin romper tests. (macOS test condicionado con `if metal_rt_available()` y reporte honesto si se ejecuta en máquina Apple.)
- [ ] **Step 2: Run** tests → FAIL en Linux por símbolo inexistente.
- [ ] **Step 3: Implementar** esqueleto Blood + stub `Unavailable` primero (GREEN Linux), luego port macOS mínimo (copiado/adaptado MIT) con script de build documentado; no bloquear CI Linux por la parte Metal; no añadir binarios/grandes artefactos al repo.
- [ ] **Step 4: Run** tests Linux, `blood check`, `tools/ci.sh native`, `tools/ci.sh wasm`, goldens 19/19 ×3, budgets sin cambios; documentar qué no se pudo verificar sin macOS.
- [ ] **Step 5: Commit** `feat(host): optional Metal path-tracing backend for macOS`.

### Task B7: Integración en el corto y nuevo render aprobado

**Files:**
- Modify: `films/showcase/scene.blood`/`film.json`/`AGENTS.md` (opt-in DOF/motion blur/film grade tras previews aprobadas), `bench/calibration.md`, `docs/state.md`, docs generadas
- Create/Update evidencia en `/home/jp/opencode-showcase-v16/` (previews f405/f540/f870, métricas clipping/contraste/tiempo) y render final de 900 frames si el look cambia.

**Interfaces:**
- Consumes: B1–B3 (DOF/shutter/grade), pipeline de render CPU y `verify_artifact`.
- Produces: nueva receta/hashes `pixel_blake3` y `video_sha256` documentados; previews con métricas (contraste, clipping, tiempo/frame) y comparación honesta vs v9; si se habilita DOF/motion blur, medir coste por frame y registrar acta (posible nuevo presupuesto provisional, sin subir congelados).

- [ ] **Step 1: Previews a ciegas** con DOF/shutter/grade off (confirmar hashes v9 intactos) y on (medir luminancia/clipping/contraste/tiempo; generar solo 2–3 frames clave y leer ≤2 al final).
- [ ] **Step 2: Evaluar** si la mejora justifica nueva receta; documentar decisión y coste; no degradar C9 (re-medir 5 anclas GPU↔CPU si cambia la escena, mismo protocolo 14B).
- [ ] **Step 3: Si se aprueba**, render final 900 frames `ssaa:2` con 6 workers `nice 10`, timeout 300 s, `verify_artifact` bit-exacto, ffprobe, QA mínimo; actualizar acta/estado con hashes reales; si no, dejar features disponibles opt-in y documentar por qué no se usan en el corto.
- [ ] **Step 4: Run** gates completas en reposo, commits atómicos y push.
- [ ] **Step 5: Commit** `docs: wave 16 cinematic fidelity acta and state` (y commits de features B1–B6 ya hechos).

### Integración de Fase 2

- [ ] `tools/ai-gates.sh` 8/8, `ci.sh native`/`wasm`, MCP 46+, budgets 51+, parity 328/328+, goldens 19/19 ×3, `check-docs`, `check-context`, `no-mutable-globals`; `docs/state.md`/`bench/calibration.md` actualizados; push.
