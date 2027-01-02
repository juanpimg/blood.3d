# Estado vigente · cherry3d

> **Estado vigente (30 dic 2026, v0.1.0 pre-release).** Foto actual del checkout
> para agentes de IA, no acta histórica: las mediciones por ola están en
> [`bench/calibration.md`](../bench/calibration.md) y las comparativas web en
> [`bench/comparison-threejs.md`](../bench/comparison-threejs.md). El plan
> (29 hitos) está en
> [`superpowers/plans/2026-12-23-cherry3d-roadmap.md`](superpowers/plans/2026-12-23-cherry3d-roadmap.md).
> «M28 · Release 1.0» es el nombre de un hito, **no una versión publicada**: la
> primera versión pública es `0.1.0` ([`CHANGELOG.md`](../CHANGELOG.md)). Demo:
> <https://cherry3d-web.pages.dev/>.

## Base verificable

- **Toolchain:** Blood `0.0.30` pinneada (`workspace.blood`), en
  `~/.blood/bin/blood` (`export PATH="$HOME/.blood/bin:$PATH"`).
- **Versión:** `0.1.0` en `js/web/package.json` y los `package.blood`;
  `@cherry3d/web` sigue `private: true` y se distribuye por `npm pack`.
- **Paquetes:** 54 paquetes en `pkg/` y `examples/` (incluido
  `examples/web-runtime`) + 3 películas en `films/` (66 filas en
  `docs/packages.md`, 19 apps).
- **Tests:** **1727/1727**, goldens PNG (19 tests golden) bit-exactos en
  `--dev`/`--release`/`--release --guard`, `blood lint` 0 findings; MCP de
  vídeo 53/53 tests (51 de contrato + 2 de layout modular), sin Chrome real.
- **Puertas:** 8 subórdenes en `tools/ai-gates.sh` (`check lint test goldens
  size bench docs no-gpu`); verificación sin GPU: `tools/ai-gates.sh no-gpu`.
  Los disparadores automáticos de GitHub Actions están desactivados
  (`.github/workflows/ci.yml` solo `workflow_dispatch`): las puertas se
  ejecutan en local. Gates de disciplina: `tools/check-structure.sh`,
  `tools/check-lexicon.sh`, `tools/check-dag.sh`,
  `tools/check-copy-notices.sh`, `tools/check-perf-log.sh`,
  `tools/pictures.sh --check` (en `docs`/`goldens`).
- **Herramientas de agente:** `tools/cherry3d` (`help`, `info`, `catalog`,
  `params`/`--set`, `verify`, `pick`, `measure`, `stills`, `proof`, `qa`,
  `pictures-actual`), `docs/catalog.tsv` (4186 entradas),
  `bench/perf-log.jsonl` (33 entradas), `docs/GLOSSARY.md`, `docs/style.md`.
- **Presupuestos y paridad:** 51 `B-*` (31 congelados, 11 calibrados, 9
  provisionales) sin cambios de techo; 330/330 familias frente a three.js r188
  (43 del acta: 16 cerrados con test y 27 exclusiones en `docs/parity-gaps.json`); **84 códigos `C3D`**;
  34 layouts; `docs/llms.txt` 26 621 B (techo 32 KiB).
- **Tamaños medidos:** `js/web/index.js` 5110 B brotli (techo 5120),
  `js/web/api.js` 8390 B brotli, `js/web/dist/cherry3d-web.wasm` 223 151 B
  brotli (completo), `cherry3d-core.wasm` 31 016 B y `cherry3d-gltf.wasm`
  108 867 B (variantes elegidas automáticamente por la página; descarga
  mínima 36 126 B y con glTF 121 868 B), `dist/wasm-smoke.wasm` 5744 B brotli.

## v0.1.0 · integración del 30 dic 2026

Ramas fusionadas en `main` sin push ni tags: paquete/API npm (`@cherry3d/web`),
carga Draco/KTX2 con pool compartido y solapamiento, resolución dinámica y
arreglo de canvas iOS, LOD, partículas GPU, SSR, GI con sondas SH9,
SSAO/TAA (GTAO + YCoCg/Catmull-Rom), luces puntuales/focales/cascadas y draw
dirigido por GPU en WebGPU, envoltura `sdk_dynres`, causa del hash de
determinismo del PT showcase y limpieza de actas a `docs/history/`.

- **Verificación:** `blood check`, `blood lint` (0), `blood test` (1727/1727),
  `tools/ai-gates.sh no-gpu`/`docs`/`size`, `tools/check-repo.sh`,
  `sh js/web/test/api-npm-check.sh` (26→29 ficheros en `npm pack`, con
  LICENSE/NOTICE/THIRD-PARTY-NOTICES.md) y los
  `js/web/test/*browser-test.mjs` del arnés local.
- **Compresión y carga (15 cargas alternas, `bench/comparison-threejs.md`):**
  Avocado fría 232,30 vs 246,50 ms de r188 (0,94×), caliente 112,30 vs 142,10
  (0,79×); CarConcept página 137,70 vs 213,70 (0,64×), caliente 252,60 vs
  248,40 (1,02×, empate <5 %); FlightHelmet caliente 525,10 vs 546,30 (0,96×),
  **fría 1032,10 vs 981,00 ms (1,05×, derrota declarada)**. Con todos los
  flags a 0 la imagen es bit a bit idéntica a la ruta previa.
- **Calidad (`bench/comparison-threejs.md`):** SSAO frente al AO por trazado
  independiente gana en 8/9 vistas (p. ej. `corner · v0` MAE 0,1624 frente a
  0,2394 de r188); **TAA estático queda detrás** en todas las vistas (`corner ·
  v0` edge RMSE 8,233 frente a 2,862) por la diferencia del PBR base, aunque
  TAA es más rápido en 9/9 configuraciones.
- **WebGPU (50 000 objetos, NVIDIA Lovelace, 640×360):** compute culling +
  `drawIndexedIndirect` (con o sin Hi-Z temporal, activado automáticamente desde
  16 000 mallas) da conjunto visible idéntico sin objetos perdidos y **3,5–3,7 ms
  frente a 28,0 ms de `three.js` r188 WebGPURenderer con `InstancedMesh`**
  (97,9 ms con `Mesh` individuales); en movimiento, 3,7 frente a 36,1 ms.
  La comparación anterior de 1,1 ms era inválida: el banco pasaba arrays de
  color como materiales a `InstancedMesh` y r188 no dibujaba ninguna instancia.
  A 200 000 objetos: 3,8 vs 64,1 ms (estáticos) y 3,7 vs 98,9 ms (en movimiento);
  a 1 048 576 objetos, 11,1 ms estáticos y 11,2 ms en movimiento.
  `store_order`/`store_morton` empaquetan el id en 26 bits
  (`MAX_STORE_MESHES = 1048576`).
- **Móvil:** controlador de resolución dinámica determinista en Blood (EMA,
  histéresis 14,5–24 ms, pasos del 10 %, suelo 60 %, cooldown 30 frames; off
  por defecto y nunca activo en la comparativa). La última build **no está
  probada en iPhone** y el **giro del dispositivo no está probado**.
  Una build anterior (antes de SSAO/TAA, carga, WebGPU y efectos) sí se probó en un iPhone: 9/9 demos, comparativa (3 victorias, 1 empate) y 3 min de carga a 60 fps.

## Integración web-1 (29 dic 2026 · `integration/web-1`)

- **Ramas integradas (sin squash):** `chore/blood-0.0.26` (pin a Blood 0.0.26
  y eliminación de clones de migración con `move`/préstamos), `bench/threejs-suite`
  (batería reproducible cherry3d vs three.js r188, carga glTF en frío de 20
  cargas y optimizaciones de sombras PCF, instancing y carga GLB) y
  `feat/web-gltf-pbr` (runtime wasm genérico `examples/web-runtime`, puente
  `js/web` sin JS de aplicación, glTF/PBR con mapas, alpha, doble cara, IBL
  HDR, PCF, samplers/anisotropía, animación, skinning y morphs). Código nuevo
  adaptado a 0.0.26, docs generadas (`llms*`, catálogo, packages) regeneradas
  con `tools/gen-*.sh` y contadores actualizados (54 paquetes, 1598 tests).
- **Verificación:** `blood check`, `blood lint` (0), `blood test` (1598/1598),
  `tools/ai-gates.sh no-gpu` y `docs`, `tools/check-repo.sh`, builds wasm de
  los 8 `examples/web-*`, `js/web/test/browser-test.mjs` y
  `gltf-browser-test.mjs` en verde.
- **Medición (máquina en reposo, loadavg < 2 al arrancar):** `bench/browser/suite.sh`
  completa ×2, carga glTF en frío (20 cargas por motor, `grid.glb` y
  `/tmp/opencode/large.glb`) con cifras sin/con arranque de módulos, y Fox /
  DamagedHelmet del runtime; resultados y tabla en
  [`bench/comparison-threejs.md`](../bench/comparison-threejs.md).
- **Deuda PT resuelta (30 dic 2026):** `examples/pt-showcase/verify-determinism.sh`
  vuelve a pasar en Blood 0.0.28 con `fnv64=13692206702135032400`
  (`sha256=79f882a7…`). El hash anterior (`16806433731208360467`,
  `sha256=af98f277…`) era de Blood 0.0.23: el cambio de exactitud de
  `std.f32.sin`/`cos` en 0.0.24 (#6561) lo desplazó, sin pérdida de
  determinismo. Acta completa en «Deudas conocidas»; el chequeo está cableado
  en `tools/ai-gates.sh` (`goldens`, `no-gpu`).

## Ola 16 (27–28 dic 2026 · verificación GPU + paridad + ratchet)

- **C9 v9 · render GPU de 900 frames en WebGL2 y WebGPU (verificado):**
  `render_farm` 1080×1920 × 900 frames, `quality: final`, `post: neutral`,
  `frame_count=900`, `gpu_error: null`, `policy: gpu-perceptual`,
  `verify_artifact ok: true`, `mismatches: []` en ambos backends.
  - **WebGL2** (2 workers): `video_sha256=e8010948a5a842d128d69ac4a8cf4e6ef109b5dff27e7508f806746c3f78cbf9`.
    Anclas vs goldens CPU v9: f0 **33,86 dB / 0,9942**, f180 **38,28 / 0,9994**,
    f405 **38,29 / 0,9995**, f540 **34,57 / 0,9989**, f870 **32,86 / 0,9983**
    (mín **32,86 dB / 0,9942**).
  - **WebGPU** (1 worker): `video_sha256=519180f4613ed24bf86910a828ac3d75cca44be7a7d9cfba51f298007e149cf6`.
    Anclas: f0 **36,47 dB / 0,9960**, f180 **38,93 / 0,9988**, f405 **38,13 / 0,9990**,
    f540 **33,68 / 0,9980**, f870 **32,95 / 0,9982** (mín **32,95 dB / 0,9960**).
  Ambos superan C9 (≥30 dB / ≥0,95 SSIM) en los 5 anclas.
- **PT GPU verificado en Chrome 159 (WebGPU):** `bench/browser/pt-gpu.html`
  ejecuta el compute shader y reporta `GPU PT done, SPP=4` sin errores.
- **D2 exacto re-verificado en ambos backends:** `tools/check-bit-exact.sh
  --frames 0,180,405,540,870 --backend both --require d2 --exact` → max 0,
  100 % idénticos, SSIM 1.0 (5 anclas × WebGL2 + WebGPU).
- **Paridad:** `TeapotGeometry` (Utah teapot, 32 patches Bézier, portado de
  three.js), `FrustumArray` (multi-view culling), `parse_lwo` (LightWave LWO2)
  `parse_collada` (Collada), los helpers de `GaussianSplatUtils`
  (`gs_sigmoid`, `gs_sh0_to_linear`, `gs_write_covariance`, `gs_pack_sh_band`)
  y `sort_instance_order`/`reorder_instances` (SceneUtils) implementados con
  tests.
- **Ratchet:** structure 10→3 entradas (0 archivos >750 LOC, 0 directorios >25
  ficheros); lexicon testpub 24→4.
- **M1 · tablas/math exactas compartidas:** `tools/gen-exact-shaders.sh` genera
  `bench/browser/exact-tables.js` (LUT sRGB + Q16.16 en JS/GLSL ES 3.00/WGSL,
  `q16_mul` con emulación 64-bit en 32-bit) desde `tables.blood`/`math.blood`;
  `math.blood` añade `q16_dot3`, `q16_bary3`, `q16_rsqrt`, `q16_normalize3` y
  `q16_lambert`; PBR `q16_rcp`/`q16_div`, `q16_f0`, `q16_fresnel`,
  `q16_ggx_d`, `q16_smith_g1`, `q16_pbr_direct` (Cook-Torrance + Lambert) y
  `q16_sh9_eval`, post `q16_sqrt`/`q16_luma`/`q16_film_grain`/`q16_vignette`/
  `q16_agx_apply` (LUTs AgX/pow2.2), texturas `q16_bilinear4`/`q16_sample_rgba8`
  (bilineal Q16.16 repeat), sombras `q16_shadow_pcf4` (PCF 4 taps + bias), IBL
  `q16_cube_face_uv`/`q16_ibl_mip`/`q16_ibl_sample` (cubemap + LOD GGX), split-sum
  `q16_reflect3`/`q16_brdf_lut_sample`/`q16_ibl_specular`, indirecto
  `q16_pbr_indirect`/`q16_pbr_combine`, grade `q16_exposure_balance`/
  `q16_agx_graded`, luz puntual `q16_point_light`, normal mapping `q16_cross3`/
  `q16_tbn_tangent`/`q16_tbn_bitangent`/`q16_normal_map` y `q16_apply_orm`, etapas
  `q16_blend_over`/`q16_ssao_factor`/`q16_bright_pass`/`q16_bloom_combine`/
  `q16_fxaa_cross` (overlay/SSAO/bloom/FXAA); `shade.blood` compone `exact_shade_lambert`
  `exact_shade_pbr` (directo PBR + sombra por píxel + ambiente SH9) y
  `exact_shade_pbr_textured` (UV interpoladas + textura base RGBA8 bilineal
  repeat) y `exact_shade_pbr_ibl` (directo con sombra + indirecto difuso +
  especular IBL cubemap/BRDF LUT + emisivo) y `exact_shade_pbr_mapped`
  (tangentes + TBN + normal map + ORM) sobre `ExactVisibility`; `wire.blood` (`exact_shade_table`) extrae
  normales, base, metallic, roughness, UVs, posiciones y tangentes por
  triángulo desde el
  `RenderList`/stores real y se conecta con la visibilidad
  capturada por `render_scene_v2_exact` (test determinista). `bench/browser/exact-probe.html` compara CPU/WebGL2/WebGPU
  bit a bit (8 ops × 64 vectores + plano HDR 16×16 con dither Bayer4 + 16 ops
  de shading/post × 64 vectores incl. `shade_pixel`, `pbr_pixel`, `sh9_pixel`,
  `pbr_full_pixel`, `grain_pixel`, `vignette_pixel`, `agx_pixel`, `tex_pixel`,
  `shadow_pixel`, `ibl_pixel`, `mip_pixel`, `overlay_pixel`, `ssao_pixel`,
  `bloom_pixel`, `fxaa_pixel`, `reflect_pixel`, `brdf_pixel`, `ibl_spec_pixel`,
  `indirect_pixel`, `combine_pixel`, `grade_pixel`, `point_pixel`,
  `normal_map_pixel` y `orm_pixel`) + plano real
  16×16 (`bench/browser/exact-scene-fixture.js` vía `tools/cherry3d
  exact-fixture`: visibilidad capturada + `exact_shade_table` +
  `exact_shade_pbr_mapped` con tangentes/normal/ORM + post
  FXAA/SSAO/bloom/overlay/grano/viñeta/AgX graduado + encode, en dos pases
  GPU: HDR Q16.16 y post): **CPU Blood == CPU JS == WebGL2 == WebGPU, 0
  mismatches** (Chrome 159). Módulo reutilizable
  `bench/browser/exact-render.js` (`renderExactGL2`/`renderExactWGPU`) usado por
  `exact-probe.html`, `exact-scene.html` y la ruta `exact=1` de
  `showcase-gpu.js` (verificada: bytes idénticos a Blood en WebGL2 y WebGPU).
  `tools/tests/gen_exact_shaders_test.sh` y `check-docs.sh` vigilan frescura.
- **MCP GPU harness:** el timeout de `ready` ahora respeta `compile_timeout_s`
  (antes capado a 90 s); el arnés WebGPU arranca en headless con
  `--ozone-platform=x11 --disable-vulkan-surface` + Dawn features.

## Ola 15 (Phase 1 · adopción de herramientas de agente, `bloodshot-adoption`)

Instrumentación para agentes (A1–A9), sin cambios de render ni de techos de
presupuesto; acta completa en `bench/calibration.md` («Acta · Ola 15»).

- **CLI `tools/cherry3d`:** wrapper que resuelve la raíz del workspace y delega
  en `native_cli.main` (`stills` vía `tools/mcp/cherry3d_stills.py`); añade
  `catalog` (`docs/catalog.tsv`, 3358 entradas generadas por
  `tools/gen-catalog.sh`), `pick`/`measure` de PNG, `params`/`--set`/`verify`
  de película sin renderizar, `--call` one-shot del MCP, `proof` de vídeo
  decodificado y `qa` (flash/loop/clipping en streaming).
- **Gates y procesos:** `tools/check-copy-notices.sh` + `THIRD-PARTY-NOTICES.md`;
  `tools/check-structure.sh` (≤750 LOC, ≤25 `.blood`/directorio),
  `tools/check-lexicon.sh` (`docs/GLOSSARY.md`, `docs/style.md`, sin `let mut`)
  y `tools/check-dag.sh` (`tools/layers.tsv`, capas 0..4, 50 paquetes / 171
  aristas); `bench/perf-log.jsonl` + `tools/check-perf-log.sh`;
  `tools/pictures.sh --check|--approve` para diff/aprobación de los 19 goldens.
  Seis splits literales llevaron todos los módulos nuevos por debajo de 750 LOC.
- **Ratchet documentado:** `tools/{structure,lexicon}-allowlist.txt` conservan
  3 ficheros de producción >750 LOC (764/841/799), 2 directorios >25 ficheros
  (`render/cpu` 43, `scene` 26), 5 ficheros de test con `pub` (24 instancias),
  3 símbolos y 6 variantes `None`; los allowlists solo pueden decrecer.
- **Verificación en reposo:** **1501/1501** tests, MCP **53/53**, **8/8**
  `ai-gates.sh --json`, `ci.sh native`/`wasm`, 51 presupuestos, 330/330 paridad (328/328 en la foto histórica de la Ola 14),
  12 spikes, `sha256sum -c tools/ai-eval.sha256`, `tools/pictures.sh --check`.
  Goldens 19/19 ×3, corpus, C9 v9 y render final v9 `c458aa20…`/`ccaa6ee8…`
  intactos. **Deudas abiertas:** las de la Ola 14 más las excepciones del
  ratchet A8.

## Ola 14 (integrada en `main`: 14A / 14B / 14C)

- **14A · Render final CPU v9 (`films/showcase`):** 900 frames 1080×1920,
  `ssaa:2`, `cpu_raster` bit-exacto, 6 workers `nice 10`, timeout 300 s desde el
  1.er intento; 4497,0 s (74,95 min), 5,00 s/frame (900 renderizados / 0
  reutilizados). `recipe_hash=ccaa6ee849b750d7e33a956e5ea4bf8ac44f47b09e913a97a3e52a64aaf57045`,
  `video_sha256=c458aa208e570595748f46c2d0efcfc438457d5f46910e421ffb0a7648fa8e3a`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  12 699 076 B (12,11 MiB). `verify_artifact ok=true` `[0,450,899]`
  `mismatches=[]` policy `bit-exact`; `ffprobe` h264 1080×1920 30/1, 900 frames,
  30,000000 s + AAC 44100 mono 30 s. QA: zorro de cuerpo suave sin facetas,
  suelo sin moteado, pared uniforme sin gradiente/bandas (f870 `hp_x_sd`=0,40),
  casco exterior sólido, zorro completo, contraste/luz adecuados, títulos
  legibles, sin recortes/acne/banding; **defecto menor honesto**: finos
  destellos/blancos de 1–2 px en arista dorsal, oreja y base de la cola del
  zorro en f405 (costuras mesh low-poly) y límite de color dorsal poligonal
  heredado de `Fox.glb`. Evidencia `evidence/render-v14/`; MP4
  ignorado en `films/showcase/out/showcase30.mp4`. **Render final vigente**;
  `ab2a6963…`/`aaf92982…` y anteriores pasan a históricos (invalidados por v9).
- **14B · C9 v9 revalidado en WebGL2 y WebGPU (5 anclas, sin render GPU 900
  frames):** `showcase-gpu.js` (121 145 B; `backdropMap` uniforme v9
  0,0070/0,0085/0,0120 con Bayer4+SDEC, `computeSmoothNormals` 60° / weld
  1e-4 f32) y `showcase-shaders.js` (32 033 B; roll-off de grano
  `(luma+0,02)/(luma+0,20)` GLSL/WGSL). Goldens CPU v9 en
  `evidence/gpu-qa/v14/cpu_golden/`,
  `recipe_hash=90ced5ded84b3311c8d39bf83ac8da4f04f396592571d3e6df5ca616c699b443`,
  anclas `128cfa85…`/`8e0a66fb…`/`1a886cd9…`/`bf5674ba…`/`71cbf44b…`.
  **C9 SÍ alcanzado** en f0/f180/f405/f540/f870 en ambos backends: GL
  33,912/0,970559, 38,604/0,996254, 38,590/0,995958, 34,667/0,985538,
  32,897/0,977917 (mín **32,897 dB / 0,9706**); WGPU 36,470/0,983773,
  38,933/0,996550, 38,129/0,995537, 33,681/0,982146, 32,952/0,978086
  (mín **32,952 dB / 0,9781**). Diff GL−CPU máx 93–140 LSB, media 1,45–3,41,
  p99 9–23, %id 29,55–43,48; WGPU−CPU máx 103–124, media 1,11–2,73, p99 9–23,
  %id 44,23–69,27. **D1 (≤1 LSB, ≥99,9 % id, ≥60 dB) y D2 (0 bytes) no
  alcanzados**: `log2/pow` `mathdet` f64 vs f32 shader, filtrado hardware
  cubemap, G-buffer f16 y rasterizado. Render GPU 900 frames **abortado por
  cambio de alcance** (opcional para C9; 615 frames GL cacheados, MP4 parcial
  no entregable); carta C9 three.js r188 intacta 55,833 dB / 0,999985 /
  ΔE 0,0957. Evidencia `evidence/gpu-qa/v14/`.
- **14C · Cierre de 10 familias P2 de paridad:** Obb/Capsule,
  ImprovedNoise/simplex/Halton, colormaps/HSV/P3, SurfaceSampler,
  Hilbert/Gosper, compresión octaédrica, camera sort, box-line/loft,
  FlakesTexture, ProjectorLight (+17 ficheros, +10 tests → **1466/1466**).
  Paridad **318/318 → 328/328** (71/92/107/58), citados 717→734, huecos
  **69 → 52**; inventario sha `d0e0761d…`. Límites: sin DOM/canvas/
  `Math.random`; flakes sembrado no bit-exacto r188; `frame_corners` Z[-1,1];
  SurfaceSampler sin atributos; ProjectorLight no integrado en el rasterizador;
  simplex sin 4D.
- **Puertas Ola 14 en reposo:** 8/8 `ai-gates.sh --json`, `ci.sh native`/`wasm`,
  MCP 46/46, 51 presupuestos, 330/330 paridad (328/328 en la foto histórica de la Ola 14), 12 spikes,
  `sha256sum -c tools/ai-eval.sha256`, `--check-shaders`, `gen-docs.sh --check`
  y `gen-packages.sh --check`. **1466/1466 tests**. Sin Chrome ni renders.
- **Deudas abiertas:** D1/D2 GPU (modo exacto CPU-autoritativo logrado; shading
  GPU propio M1/M2 pendiente), destellos menores del zorro en f405,
  27 exclusiones de paridad documentadas, T1–T6 sin medir, IBL PT residual.
  Render GPU 900 frames sobre v9: **WebGL2 y WebGPU verificados en Ola 16**.

## Ola 13 (integrada en `main`: 13A / 13B / 13C)

- **13B · Look v9 del showcase (`cpu_raster`):** `ImportOptions.smooth_normal_angle_deg`
  (60° solo para el zorro; soldadura por posición `1e-4` y promedio por área,
  sin cambiar silueta ni `bbox`), roll-off de grano `(luma+0,02)/(luma+0,20)`
  en `film_grain_pass` y fondo uniforme `0,0070/0,0085/0,0120` lineal sRGB
  (`CACHE_TAG="showcase-v9-02"`). Media ±0,7, `sd` +0,3..+0,4, `clipHi ≤ 0,055 %`,
  `clipLo` f405 → 0 %; `hp_sd` suelo −22..−28 % y pared −40..−45 %. Previews
  `recipe_hash=195cac7baf59a27834f68702e0624251df66eae488072ecfc4be4a6293ee2f01`
  (`ssaa:1`) / `ea63da6b04b201c0e6d168854ccbaa0e2e269b02a8f6746a25fe090f4ad170e0`
  (sin override), `pixel_blake3` f0/f180/f405/f540/f870 `128cfa85…` /
  `8e0a66fb…` / `1a886cd9…` / `bf5674ba…` / `71cbf44b…`
  (`evidence/showcase-v13/v9b/`). **Invalida el render 9B**;
  `video_sha256` de v9 pendiente (Ola 14). +3 tests.
- **13C · PT de producción:** `pt_scene_enable_stochastic_env` (CDF luminancia×
  sólido angular en `PtIbl`, NEE con oclusión real + MIS contra escape BSDF,
  multi-bounce; sustituye SH9/split-sum/AO analítico), BVH, denoiser y hot path
  optimizados. Fidelidad vs ref 64 spp: 2 spp 22,90→23,91 dB / 0,9027→0,9380;
  4 spp 24,16→26,09 / 0,9163→0,9554; 8 spp 25,24→28,75 / 0,9267→0,9714.
  Rendimiento 235–250 → **413–429 kspp/s (~1,74×)**; rayo miss/sombra
  1384 → 148 ms/200k (9,3×), denoise 954 → 536 ms. Póster 1080×1920 32 spp
  157,67 s / 420,85 kspp/s, `fnv64=1606782513555139390`,
  `sha256=4de1c775eb5801082ad79bdaf44e948b3d215885e876b1db309021ea5b234078`;
  demo `films/showcase-pt` 360×640 60 frames 3 spp ~105 s,
  `recipe_hash=7ee77cd0…`,
  `video_sha256=ee3bb46dd55d44cbc83713db9b39f1cf353670cc34ba33ef089a299a6643fc47`,
  `verify_artifact` bit-exacto; `verify-determinism.sh` `fnv64=16806433731208360467` /
  `sha256=af98f277…`; golden Cornell `d629e8d9…` intacto. +4 tests.
- **13A · Exactitud GPU (arnés):** `showcase-gpu.js` (117 870 B),
  `showcase-shaders.js` (31 808 B) y nuevo `showcase-sdec.js` (1 488 B):
  semilla FBM mármol `0x9E3779B9`, mapas f32 lineal exactos `SRGB_DECODE_BITS`,
  pila post RGBA32F en orden CPU, OETF sRGB doble exacta, mips IBL CPU 32/32/16
  y depth ZO hardware SSAO. **C9 sigue 10/10 OK sobre look 8B** (mín. 32,419 dB /
  0,968055 SSIM); carta three.js r188 intacta 55,833 dB / 0,999985 / ΔE 0,0957.
  **D1 (≤1 LSB, ≥99,9 % idénticos, ≥60 dB) y D2 (0 bytes) no alcanzados**;
  GL↔WGPU empeora (f0 45,36→35,54 dB; f870 47,53→42,86 dB). Causas restantes:
  `log2/pow` hardware vs `mathdet`, G-buffer f16 CPU, `cubeSampleBilinear`,
  siluetas (máx 100–140 LSB) y AgX en bajo fade. Tabla completa y evidencia
  `evidence/gpu-qa/v13/` en
  [`bench/calibration.md`](../bench/calibration.md) (Acta · Ola 13).
- **Puertas Ola 13 en reposo:** 8/8 `ai-gates.sh --json`, `ci.sh native`/`wasm`,
  MCP 46/46, 51 presupuestos, 318/318 paridad, 12 spikes,
  `sha256sum -c tools/ai-eval.sha256`, `--check-shaders`, `gen-docs.sh --check`
  y `gen-packages.sh --check`. **1456/1456 tests**. Sin Chrome ni renders.

## Ola 12 (integrada en `main`: 12A) · **C9 CERRADO (look 8B)**

- **12A GPU C9 cerrado en WebGL2 y WebGPU:** solo arnés
  (`bench/browser/showcase-gpu.js` 108 347 B, `showcase-shaders.js` 29 868 B,
  nuevo `showcase-decal.js` 87 569 B con `contact_marble_128.bin` exacto; debe
  viajar junto al arnés, servido automáticamente por el MCP sin cambios; shaders
  de producción intactos). Causas corregidas: (1) decal de contacto (albedo
  sintético sin mármol×tinta CPU y ORM/AO 1×1 subido como 128² en GL → textura
  negra), (2) `readGlb` forzaba `dur ≥ 1` para Walk (0,7083 s) y desfasaba el
  clip Z → paleta Fox, (3) normales skinned `inverse(mat3(model))·(mat3(sk)·n)`
  GLSL, `inverse` exacta WGSL y Y-flip de `raw_shadow`, (4) cubemap IBL WGSL:
  `writeTexture` con `bytesPerRow` acolchado a 256 dejaba mips 1/2 a cero →
  subida sin padding y downsample en float.
- **PSNR (dB) / SSIM antes (11A) → después (12A), goldens CPU 8B:** WebGL2 f0
  32,84/0,962 → **34,93/0,977**, f180 18,62/0,724 → **36,97/0,995**, f405
  21,16/0,783 → **34,94/0,990**, f540 24,54/0,851 → **32,36/0,976**, f870
  27,47/0,920 → **33,74/0,981**; WebGPU f0 21,91/0,639 → **34,86/0,976**,
  f180 15,82/0,612 → **37,73/0,996**, f405 17,97/0,644 → **34,60/0,989**,
  f540 20,13/0,720 → **32,26/0,974**, f870 22,11/0,814 → **33,76/0,981**.
  Umbral intacto ≥ 30 dB y ≥ 0,95 SSIM en los 5 frames de ambos backends;
  mínimo 32,26 dB / 0,9742.
- **Evidencia 900 frames GPU reales:** `v12_webgl2.mp4` y `v12_webgpu.mp4`
  (900 frames, 30,000000 s, h264 1080×1920 + AAC, `gpu_error: null`),
  `verify_artifact ok: true` policy `gpu-perceptual` **0 mismatches** en
  `[0, 450, 899]`, `ffprobe` 900 frames; las 5 anclas extraídas del farm
  reproducen las métricas (`c9_900_*.json`). Copias locales ignoradas por git
  en `films/showcase/out/showcase30_gpu_webgl2.mp4` y
  `showcase30_gpu_webgpu.mp4`. Carta C9 three.js r188 intacta 55,833 dB /
  0,999985 / ΔE 0,0957 (no repetida). Limitación residual: ~0,005 RMSE lineal
  en IBL especular por downsample de mips `32/32/16 → 32/16/8`. Evidencia
  `evidence/gpu-qa/v12/`; acta en
  [`bench/calibration.md`](../bench/calibration.md) (Ola 12).
- **Puertas Ola 12 en reposo:** 8/8 `ai-gates.sh --json`, `ci.sh native`/`wasm`,
  MCP 46/46, 51 presupuestos, 318/318 paridad, 12 spikes,
  `sha256sum -c tools/ai-eval.sha256`. Render CPU final, póster y demo PT
  intactos.

## Ola 11 (integrada en `main`: 11A / 11B)

- **11A GPU C9 (no cerrado):** `bench/browser/showcase-gpu.js` vuelve a la base
  exacta CPU-model (8A) + deltas 8B con post `neutral` (una sola OETF sRGB),
  `showcase-shaders.js` (**29 442 B**) y `showcase-ibl.js` (**298 122 B**,
  `SHOWCASE_IBL_B64` embebido del `ibl.bin` de 223 452 B bajo `.cherry3d/`,
  ignorado por git: se commitea el blob generado para que el arnés funcione
  offline sin rutas externas ni rederivación no bit-exacta). Fixes:
  `postU.w=h` en WGPU, doble OETF sRGB en post, `inverse(mat3(world))` para
  normales/tangentes, `worldShade` desde depth ZO, `raw_shadow`, `perLightEm` y
  `metallicFactor ?? 0`. Diagnóstico HDR lineal: fondo RMSE 0,001 y 8 puntos del
  casco < 0,0016; en f180 queda 12,1 % del suelo (RMSE 0,0193, sombra/contacto
  pedestal) y 0,2 % del casco (RMSE 0,568, specular). **Fuga de estado WGPU
  resuelta:** f180 aislado 15,82 dB / 0,6118 ≈ secuencial 15,99 / 0,6178
  (antes 16,49/0,605 → 13,53/0,243); persiste ~3× menos radiancia en fondo
  WGPU (SH9 reempaquetado, mips `[32,16,8]`). PSNR (dB) / SSIM **antes (10A) →
  después (11A)**: WebGL2 f0 18,525/0,380 → **32,84/0,962 (C9 OK en f0)**,
  f180 17,017/0,627 → **18,62/0,724**, f405 18,201/0,611 → **21,16/0,783**,
  f540 20,987/0,692 → **24,54/0,851**, f870 24,265/0,847 → **27,47/0,920**;
  WebGPU f0 20,411/0,570 → **21,91/0,639**, f180 13,531/0,243 →
  **15,82/0,612**, f405 16,971/0,543 → **17,97/0,644**, f540 20,329/0,677 →
  **20,13/0,720**, f870 22,880/0,806 → **22,11/0,814**. **C9 NO cerrado**
  globalmente (≥ 30 dB y SSIM ≥ 0,95 en los 5 frames en ambos backends), sin
  900 frames GPU ni `ok` falseado; residual dominante: solape sombra/albedo del
  suelo (~12 % en f180) y radiancia de fondo WGPU / chroma-post WGSL. Carta C9
  intacta 55,833 dB / 0,999985 / ΔE 0,0957. Evidencia
  `evidence/gpu-qa/v11/`. `gl-host.js` 18 996 B, `wgpu-host.js`
  24 516 B.
- **11B correcciones de auditoría docs:** cifras y enlaces de `README.md`,
  `AGENTS.md`, `bench/ai_readiness.md`, `bench/comparison-threejs.md`,
  `docs/agent-quickstart.md`, `docs/ai-recipes.md`, `docs/architecture.md`,
  `docs/layouts.md` y `docs/state.md` (detalle en
  [`bench/calibration.md`](../bench/calibration.md), acta Ola 11).
- **Puertas Ola 11 en reposo:** 8/8 `ai-gates.sh --json`, `ci.sh native`/`wasm`,
  MCP 46/46, 51 presupuestos, 318/318 paridad, 12 spikes,
  `sha256sum -c tools/ai-eval.sha256`. Render final CPU, póster y demo PT
  intactos.

## Ola 10 (integrada en `main`: 10A / 10B / 10C)

- **10B PT · hero/póster/demo (regresión crítica corregida):** `helmet_setup`
  toma `mut imp_helmet` y aplica el transform del héroe sobre la escena del
  llamador; desde el split `008a1e9` el casco quedaba enterrado en el origen
  bajo el pedestal. Color display de una sola OETF sRGB sin curva
  display→display por defecto (`frozen_showcase_look` solo A/B `look=frozen`),
  exposición `0,88 → 1,70`, IBL `48² × 5 mips GGX × 48 muestras` con
  `background_scale=0,52`, AO de contacto `pt_scene_enable_ao` (≤ 4 rayos
  coseno, `0` por defecto) y denoise parametrizable
  (`pt_denoise_progress_with`/`pt_render_frame_parallel_with_denoise`,
  `firefly_k=3`). A/B 180×320 vs ref 32 spp: denoise 24,98 → 25,72 dB / SSIM
  0,9260 → 0,9374; AO +0,33 dB / +0,0062 con +14 % de coste; contraste std
  29,1 → 38,8 (`clipHi 0,07 %`, `clipLo 0,00 %`). **+2 tests PT (47/47).**
  Póster final 1080×1920 24 spp, 8 workers, 252,4 s, 197,14 kspp/s,
  `hash_fnv64=4895883300356620843`,
  `sha256=078cdd6440a7cd78bcff7746d4c5dc7c40ccc4141f69d84a4de71789408f03fc`;
  `verify-determinism.sh` (muestra `180x320 4spp`, no el póster) 2 corridas
  `fnv64=9364724853974261587`, `sha256=71dc1544…`. Demo 360×640, 60 frames,
  30 fps, 2 spp, 4 workers MCP, 35,2 s, `video_sha256=1c7b7b36…`,
  `recipe_hash=befd91ab…`, `verify_artifact ok=true` bit-exacto `[f0,f30,f59]`,
  `ffprobe` h264 yuv420p 360×640 30/1 60 frames 2,000 s 652 670 B, frame 30
  `pixel_blake3=328c9052…`; golden Cornell `d629e8d9…` intacto. Limitaciones:
  fondo superior ~28 % plano, facetas low-poly del zorro, moteado a 2 spp,
  suelo suavizado por denoiser, IBL analítica.
- **10C materiales v2 (`Mat-18`..`Mat-21`):** integrados en `render_scene_v2`
  mediante despacho compile-time antes de la rama PBR: `Normal` (flat shading),
  `Matcap` (`material.matcap(color)`, `matcap_uv` + tint/fallback), `Shadow`
  (`material.shadow_material(color, opacity)`, visibilidad `ShadowMap`/CSM,
  `Blend.Normal`/`Cull.None`/sin depth write) y `Distance`
  (`material.distance(ref, near, far)`, `DistanceMaterial.encode_depth`, mask
  alpha). Enum cerrado: 8 canónicos (`count()==8`, tabla congelada intacta) +
  3 variantes compile-time (`all_count()==11`); layouts `Material` 100 B,
  `MaterialExtV2` 84 B, `DrawItem` 56 B intactos. **+9 tests (1449/1449)**,
  paridad 318/318 (69 huecos), corpus y showcase f405 `8c9467c4…` intactos.
  Límites: G-buffer de una capa (Shadow sin composición multicapa), matcap
  escala 0,49 sin `viewDir`/normal maps, distance gris lineal `[0,1]` sin
  `packDepthToRGBA`.
- **10A GPU C9 (no cerrado):** `bench/browser/showcase-gpu.js` corrige el
  default glTF `metallic: pbr.metallicFactor ?? 0` (1 línea; Blood importa
  `metal=0`). Diagnóstico medido (`evidence/gpu-qa/v10/`): los goldens
  CPU usan `post: neutral` = **una sola OETF sRGB del HDR lineal** (sin
  AgX/exposición 1,12/WB/viñeta 0,46/bloom/SSAO/FXAA/grano), mientras 8A
  aplicaba AgX+WB encima deprimiendo medios ~10×; `raw_shadow=depth*2-1`
  anulaba la key light, `perLightEm` duplicaba `pbr_emissive` (casco +7,9
  lineal), y el HDR lineal CPU es ~4–7× el del shader exacto (escalar ×4 solo
  15,21 dB / 0,491 en f180). Fuga de estado WGPU acotada al casco (f180 aislado
  16,49 dB / 0,605 vs 13,53 / 0,243 tras f0). Métricas sin cambio vs 9A:
  WebGL2 f0 18,525/0,380, f180 17,017/0,627, f405 18,201/0,611, f540
  20,987/0,692, f870 24,265/0,847; WebGPU 20,411/0,570, 13,531/0,243,
  16,971/0,543, 20,329/0,677, 22,880/0,806. **C9 NO cerrado**, sin 900 frames
  GPU ni `ok` falseado; carta C9 intacta 55,833 dB / 0,999985 / ΔE 0,0957.
  Próximos pasos: arnés con post neutral + OETF única, corregir
  radiancia/normales/IBL y la fuga WGPU.
- **Puertas Ola 10 en reposo:** 8/8 `ai-gates.sh --json`, `ci.sh native`/`wasm`,
  MCP 46/46, 51 presupuestos, 318/318 paridad, 12 spikes; **B-SW-640 15,303 ms
  ≤ 33 ms**, **B-PT-SPP 710,1 kspp/s ≥ 700 kspp/s** sin reintento. Render
  final CPU vigente `ab2a6963…`/`aaf92982…` **sin cambios** (ni 10A, 10B ni
  10C tocan el render CPU del corto).

## Ola 9 (integrada en `main`: 9A / 9B / 9C)

- **9A arnés GPU v7 + deltas de look 8B (decisión: revertir 8A exacto):**
  `bench/browser/showcase-gpu.js` y `bench/browser/wgpu-host.js` vuelven al
  arnés de shaders de producción v7 con los deltas de 8B (key/fill/rim
  3,20/0,06/1,35, exp 1,12, viñeta 0,46, `be=1`, ambient WGPU v7); se elimina
  `bench/browser/showcase-shaders.js` (código muerto sin referencias). Tamaños:
  `gl-host.js` **18 996 B**, `wgpu-host.js` **24 516 B ≤ 24 576 B**. Motivo:
  los shaders exactos CPU-model de 8A renderizaban el casco/suelo iluminados
  ~10× oscuros frente al golden CPU pese a reproducir el algoritmo. Medición
  PSNR (dB) / SSIM global **antes (8A exacto) → después (v7 + 8B)** sobre
  goldens CPU post-8B (`cpu_raster`, `post:neutral`, `ssaa:1`,
  `recipe_hash=91a580ca…`; `pixel_blake3` f0/f180/f405/f540/f870
  `a4c7ad14…`/`019571be…`/`8c9467c4…`/`8d051e03…`/`b59cb116…`, idénticos a
  las anclas 8B):
  WebGL2 f0 17,79/0,083 → **18,53/0,380**; f180 10,86/0,017 →
  **17,02/0,627**; f405 10,93/−0,015 → **18,20/0,611**; f540 12,29/−0,050 →
  **20,99/0,692**; f870 12,84/−0,054 → **24,27/0,847**. WebGPU f0 17,43/0,047
  → **20,41/0,570**; f180 10,78/−0,014 → **13,53/0,243**; f405 11,19/0,083 →
  **16,97/0,543**; f540 12,15/0,003 → **20,33/0,677**; f870 12,67/0,005 →
  **22,88/0,806**. **C9 NO cerrado** (umbral intacto ≥ 30 dB y SSIM ≥ 0,95,
  sin render GPU de 900 frames ni `ok` falseado): divergencia estructural de
  especular/normales en DamaskHelmet (RMSE casco 25,4–48,9 GL / 31,2–80,7 WGPU)
  y suelo f180 (57,8/59,0); fondo casi paridad (2–7 salvo f405 13,9/25,9);
  los shaders de producción difieren del BRDF/SH9/IBL CPU. Carta C9 PBR frente
  a three.js r188 intacta: **55,833 dB / 0,999985 / ΔE 0,0957** (`ok=true`).
  Evidencia `evidence/gpu-qa/v9/` (`sbs_v9_f180.png`, `report.json`,
  `status.json`, `final_*_metrics.json`). Validado: `blood check`, host
  web/wgpu 27/27, 1438/1438 tests, goldens 19/19 ×3, lint 0, MCP 46/46,
  `--check-shaders`.
- **9B render final del corto con look 8B (final vigente actual):** copia
  congelada `5c79879`, `films/showcase` 900 frames 1080×1920, `ssaa: 2`,
  `quality final`, `post neutral`, `cpu_raster`, 6 workers (`nice -n 10`),
  timeout 300 s desde el primer intento, **3780,1 s (63,0 min)**, **4,20
  s/frame** de pared (**25,20 worker-s/frame**), 900 renderizados / 0
  reutilizados. `recipe_hash=aaf9298214928d267780cd97da26ccf3e7b6aa285f59aeb87a0fab47bb48eb19`
  (`ssaa: 2`), `video_sha256=ab2a6963d410757af0bdd145e84dce4fdad82be749e2a025905058db2790b452`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  **13 604 614 B (13,0 MiB)**, 3,63 Mb/s. `verify_artifact ok=true`,
  `[0,450,899]`, `mismatches:[]`, `bit-exact`, `tolerance:null`; `ffprobe`
  h264 1080×1920 30/1 900 frames 30,000000 s + AAC 44100 Hz mono 30 s.
  Evidencia `evidence/render-v9/{render,verify,ffprobe,manifest}.json`
  y `qa/{storyboard,key_f0405_t13.5s,key_f0870_t29.0s}.png`; MP4 ignorado en
  `films/showcase/out/showcase30.mp4` (no commiteado).
- **9C split `render/cpu`:** `scene_render_v2.blood` 1 182 → **448 LOC** +
  `scene_render_v2_gbuffer.blood` (**496**) + `scene_render_v2_shading.blood`
  (**242**); `texture.blood` 1 068 → **463 LOC** + `texture_views.blood`
  (**117**), `texture_codec.blood` (**187**), `texture_etc.blood` (**256**),
  `texture_ktx2.blood` (**50**). API, `pub`, firmas y doc comments `///`
  idénticos, cuerpo literal; `pkg/cherry3d/render/cpu/AGENTS.md` actualizado y
  docs generadas regeneradas (`docs/llms-full/cherry3d.render.cpu.md`,
  `docs/llms-full.txt`). Corpus intactos
  (`HASH_L6_PBR_SCENE=5a562a75…`, `HASH_L2_MATERIAL_CHART=b768bbe3…`,
  `HASH_L10_PROCEDURAL_CHART=5c671c08…`); showcase f405
  `pixel_blake3=8c9467c4b78d58705efe67e4469de954f21ea542b59c2a0602578a155c9ce2e0`.
  `blood check`, 1438/1438 tests, `render/cpu` 317/317, goldens 19/19 ×3,
  lint 0.

## Ola 8 (integrada en `main`: 8A / 8B / 8C / 8D)

- **8A base exacta CPU-model en GPU (pre-8B; revertida en 9A):**
  `bench/browser/showcase-shaders.js` nuevo (PBR GLSL/WGSL y post exacto CPU:
  SSAO r2/0,75, PCF spiral 16-tap con sesgo de pendiente y suelo 0,08, SH9
  convolucionada, BRDF LUT f32 nearest, emisivo por luz, AgX+WB+sRGB) y
  `bench/browser/showcase-gpu.js` (cubemap GGX 3 niveles CPU, FBO/post propios
  en ambos backends, sin tocar shaders de producción; `gl-host.js` 18 996 B,
  `wgpu-host.js` 24 516 B). **Regresión medida** frente a v7 con los goldens
  pre-8B `5828a1fa…`: WebGL2 PSNR
  17,82/10,67/10,97/12,22/12,78 dB y SSIM 0,140/0,009/0,030/−0,046/−0,039;
  WebGPU 17,47/10,67/11,22/12,09/12,67 dB y SSIM 0,104/−0,003/0,118/0,009/0,005
  (v7 era hasta 24,07 dB / 0,852 en GL y 22,08 dB / 0,794 en WGPU). Ambos
  backends coinciden entre sí y el fondo está casi en paridad (RMSE ~10 en
  f180), pero la radiancia directa/especular queda 3–5× baja con divergencia
  estructural de normales/specular y cadena de mips GGX CPU (dos niveles 32²)
  frente al halving de mips exigido por GL/WGPU (`prefilter(0.5)` → 16²).
  **C9 NO cerrado**, sin render GPU de 900 frames; umbral intacto ≥ 30 dB y
  SSIM ≥ 0,95. Esos goldens quedan **obsoletos por 8B**. La carta C9 PBR frente
  a three.js r188 sigue intacta: **55,833 dB / 0,999985 / ΔE 0,0957**
  (`ok=true`). Evidencia `evidence/gpu-qa/v8/`. **9A revirtió esta
  base al arnés v7 + 8B y eliminó `showcase-shaders.js` por código muerto.**
- **8B look del showcase (fixes visuales):** bandas diagonales de la pared
  (backdrop lineal→sRGB + Bayer4 diferido a la única cuantización
  `encode_hdr_to_fb`), parche rectangular del suelo en f405 (decals PBR opacos
  → textura sRGB mármol×radial + disco de 24 segmentos), contraste
  (key/fill/rim 3,20/0,06/1,35, ambient ÷4, exp 1,12, viñeta 0,46, suelo
  0,017/0,020/0,027; `sd` f180/f405/f540/f870 33,6/30,7/25,8/25,6 →
  34,6/32,6/27,0/26,7; contraste local f405 2,39 → 2,48; clipHi ≤ 0,029 %) y
  zorro completo en f405 (`target.x=-0,12`, x [3,926] → [110,981]; f540/f870
  intactos). 3 tests nuevos (dither sin `srgb_output` preserva la fracción
  sub-código; Bayer4 rompe bandas planas determinista; gradiente oscuro sRGB
  vs bytes lineares). **Receta documentada por 8B
  `e177b088aadca8ee99ffa83062f50e25aaaa801178fc733de4122b9c42f45db0`**
  (`CACHE_TAG=showcase-v8-01`, **contextual/histórico, no vigente**; ver
  reconciliación abajo), hashes CPU `ssaa:1 post neutral` f0/f180/f405/
  f540/f870: `a4c7ad14…` / `019571be…` / `8c9467c4…` / `8d051e03…` /
  `b59cb116…` (evidencia `evidence/showcase-v8/final/`).
- **8C color PT (deuda de doble sRGB resuelta):** `pt_rgba8_from_hdr` y
  `pt_frame_to_rgba8` aplican una sola OETF sRGB (0,5 → 188);
  `films/showcase-pt` sin compensación; `examples/pt-showcase` usa
  `frozen_showcase_look` explícito (curva display→display solo RGB) para
  conservar el look congelado bit a bit. Bit-exacto: póster
  `sha256=4ccb2b2bb…`/`fnv64=2428148059911948417`, showcase-pt f0
  `f8fe472d…`/`b57b2301…` (`recipe_hash=7e3fc960…` por cambio de escena),
  golden Cornell `d629e8d9…`. +6 tests. La deuda PT doble sRGB queda eliminada;
  el look display→display explícito del ejemplo es intencional y no deuda.
- **8D split pipeline v2:** `pkg/cherry3d/video/pipeline_v2.blood` 1 159 → 265
  LOC + `pipeline_v2_plan.blood` (453), `pipeline_v2_manifest.blood` (203),
  `pipeline_v2_frame.blood` (241); 26 `pub`/firmas/doc comments idénticos;
  preview f0 de `sample-film` `pixel_blake3=ee6f708f…` /
  `video_sha256=bf3fb503…` idénticos (`recipe_hash=b8772560…`).

## Estado del corto (vigente)

- **Look vigente: v9 (13B); render final CPU de 900 frames completado en Ola 14**
  (`video_sha256=c458aa20…` / `recipe_hash=ccaa6ee8…`, 4497,0 s, 5,00 s/frame,
  `verify_artifact ok=true` bit-exacto, detalle en Ola 14 arriba). El render
  9B (`ab2a6963…` / `aaf92982…`, look 8B) y los anteriores quedan históricos.
- **PT vigente (13C):** póster 1080×1920 32 spp
  `sha256=4de1c775eb5801082ad79bdaf44e948b3d215885e876b1db309021ea5b234078` /
  `fnv64=1606782513555139390`; demo `films/showcase-pt`
  `recipe_hash=7ee77cd0…` /
  `video_sha256=ee3bb46dd55d44cbc83713db9b39f1cf353670cc34ba33ef089a299a6643fc47`,
  `verify_artifact` bit-exacto. El póster `078cdd64…` y la demo `1c7b7b36…` de
  10B quedan históricos.
- **Reconciliación de hashes de receta:** el `e177b088…` documentado por 8B se
  calculó con `CACHE_TAG=showcase-v8-01`/contexto distinto y queda
  **histórico/contextual**; en `5c79879` los hashes reales del mismo look 8B son
  `e36ae9ba…` (`ssaa:1`) y `aaf92982…` (`ssaa:2`), y los goldens CPU de 9A
  sobre la copia aislada registran `91a580ca…` (`ssaa:1`, `post:neutral`), otra
  instantánea/contexto con los mismos píxeles: las 5 anclas `pixel_blake3`
  CPU `ssaa:1` f0/f180/f405/f540/f870 (`a4c7ad14…`/`019571be…`/`8c9467c4…`/
  `8d051e03…`/`b59cb116…`) coinciden **bit-exacto** entre 8B, 9A y el
  `ssaa:1` de `5c79879` (9B renderiza con `ssaa:2`).
- **QA visual del corto final (9B):** casco exterior opaco y sólido; sin
  bandas diagonales duras en pared ni parche rectangular en suelo f405; zorro
  completo con cola dentro de cuadro en f405 y f540; contraste/luz más ricos,
  sin recortes, acne ni banding evidente; títulos y créditos legibles.
  **Defectos menores residuales:** facetas low-poly propias del zorro, leve
  moteado suave del suelo y gradiente diagonal muy tenue en pared f870 (difuso,
  no las bandas de 7B).
- **C9 (CERRADO en 12A/13A para look 8B, ver Olas 12 y 13 arriba):** frente a los goldens post-8B
  (`post: neutral`, OETF única), los 5 frames superan ≥ 30 dB y ≥ 0,95 SSIM en
  WebGL2 (32,36–36,97 dB / 0,9757–0,9947) y WebGPU (32,26–37,74 dB /
  0,9742–0,9956), confirmado sobre renders GPU de 900 frames con
  `verify_artifact ok: true` (`gpu-perceptual`, 0 mismatches). Resueltos en
  11A–12A: post neutral, IBL exacto embebido, radiancia HDR lineal,
  `inverse(mat3(world))`, `worldShade`, `raw_shadow`, `perLightEm`, metálico,
  fuga de estado WGPU, decal de contacto, duración de clip Walk, normales
  skinned y mips IBL WGSL. Limitación residual ~0,005 RMSE lineal en IBL
  especular. Carta C9 PBR frente a three.js r188 intacta: 55,833 dB /
  0,999985 / ΔE 0,0957 (`ok=true`). **Tras 13B (look v9) los goldens CPU
  cambian: C9/paridad GPU y los renders GPU de 900 frames deben re-validarse y
  re-renderizarse con v9 en Ola 14; 12A sigue siendo evidencia válida para 8B.**

## Contexto histórico (Ola 7) y splits

- **7C** IBL bilineal (fix rectángulo del suelo); **7D** color único en
  `pipeline_v2` (compensación explícita en `films/showcase/scene.blood` que 8B
  ya no necesita); **7E** split glTF; **7A** arnés GPU alineado a los goldens
  `5828a1fa…` (pre-8B, superado por 8A/8B); **7B** render final
  `25d776fb…`/`ab89cdf9…` (invalidado por el look 8B).
- **Splits completados:** 7E (`loaders/gltf`), 8D (`video/pipeline_v2.blood`) y
  9C (`render/cpu`: `scene_render_v2.blood` y `texture.blood`), sin cambios de
  API ni de píxeles. **Deuda PT de doble sRGB resuelta en 8C** (una sola OETF
  sRGB; `frozen_showcase_look` explícito en `examples/pt-showcase`, intencional).

## Deudas conocidas

- **RESUELTO · `verify-determinism.sh` (PT showcase, 30 dic 2026):** el hash
  congelado `16806433731208360467` se fijó en `e7fe3e1` con Blood **0.0.23**;
  no era un bug de cherry3d ni de determinismo, sino una mejora de exactitud
  de `std.f32.sin`/`cos` en Blood **0.0.24** (`UPGRADE.md` #6561).
  - **Biseción por toolchain** sobre código HEAD fijo: 0.0.23 →
    `16806433731208360467` / `sha256=af98f277…`; 0.0.24, 0.0.25, 0.0.26,
    0.0.27 y 0.0.28 → `13692206702135032400` / `sha256=79f882a7…`. El código
    de la muestra no cambió entre `e7fe3e1` y HEAD: 0.0.23 sobre HEAD
    reproduce exactamente el hash y el PNG de `e7fe3e1`.
  - **Causa demostrada en IR LLVM:** en 0.0.23 `std.quadrant32`,
    `std.reduced32`, `sin_kernel32` y `cos_kernel32` se compilan en `float`
    (reducción de argumento y polinomios de Chebyshev en f32), con error de
    hasta 1 ULP; en 0.0.24+ `reduce_small32` devuelve `(u32, f64)` y los
    kernels operan en `double` con un único `fptrunc` final. Frente a una
    referencia Decimal de 60 dígitos en 400 ángulos, 0.0.23 da 46 errores de
    1 ULP en `sin` y 72 en `cos`; 0.0.24–0.0.28 dan 0 errores.
  - **Aislamiento por píxel:** emulando el `sin`/`cos` de 0.0.23 bajo 0.0.28
    únicamente en `pkg/cherry3d/render/pt/sampling.blood`
    (`sample_cosine_hemisphere`, `sample_ggx_vndf`) y
    `examples/pt-showcase/scene_setup.blood` (`add_cylinder`, `add_ember`) se
    reproducen bit a bit el `fnv64` y el PNG de 0.0.23; el resto de llamadas
    a `sin`/`cos` del workspace no afectan a esta muestra.
  - **Referencia de muchas muestras (1024 spp, 0.0.28):** a 256 spp 0.0.23 vs
    0.0.28 difieren en 107 píxeles > 2/255 (496 píxeles con algún cambio,
    máx. 20/255, RMSE 0,223/255), pero contra la referencia de 1024 spp ambas
    presentan el mismo error (RMSE 1,86216 vs 1,86127; media absoluta 0,52597
    vs 0,52341/255) y su diferencia media firmada es −0,00041/255: sin sesgo
    sistemático, cambio legítimo y 0.0.24+ más exacta (0 ULP vs ≤1 ULP).
  - **Determinismo actual en 0.0.28:** 8 ejecuciones (2 repeticiones, `--dev`,
    `--release`, workers 1/2/4/8/16) → `fnv64=13692206702135032400`
    idéntico en todas. Se actualiza el hash en
    `examples/pt-showcase/verify-determinism.sh` y se cablea en
    `tools/ai-gates.sh` (`goldens`, `no-gpu`).
- **Anclas actualizadas por redondeo de toolchain 0.0.27/0.0.28:** `torus_knot`
  (`builders_tests.blood`: `std.f32.sin_cos`, 255/1800 f32 con Δ≤2.38e-7,
  render 320×180 sin diff de píxel) y GLTF `flags=0` de `post-browser-test.mjs`
  (`math.Mat4.look_to_rh` reortogonaliza el vector derecho: 6 f32 en 3
  `OP_UNIFORM_MAT4` con Δ≤2.46e-7; 38/262144 px, máx 3/255, media 1,33/255
  sobre canales cambiados, 7,25e-5/255 global; UV/luces/texturas bit-idénticos
  y dos ejecuciones con `sha256` idéntico `53ef6d06…`).
- **C9 (look v9)** (paridad perceptual CPU↔GPU del showcase): **cerrado en
  Ola 16** en WebGL2 y WebGPU con 900 frames GPU verificados (WebGL2
  `video_sha256=e8010948…`, WebGPU `519180f4…`, `gpu_error: null`,
  `verify_artifact ok: true`, `mismatches: []`). Anclas vs goldens CPU v9:
  WebGL2 mín 32,86 dB / 0,9942, WebGPU mín 32,95 dB / 0,9960 (C9 ≥30 dB /
  ≥0,95 SSIM). Limitación residual ~0,005 RMSE lineal en IBL especular.
- **Pixel-exactitud GPU D2 (verificada 2026-12-27):** `tools/check-bit-exact.sh --frames 0,180,405,540,870 --backend both --require d2 --exact --json` → **D2 en los 5 anclas para WebGL2 Y WebGPU**: max 0, mean 0, p99 0, 100 % idénticos, SSIM 1.0 en los 10 renders (5 anclas × 2 backends). Modo exacto CPU-autoritativo. Chrome 159 con WebGPU disponible y verificado. **900 frames renderizados en modo exacto** (video_sha256=8c72b55a7ad8150c2ba8fd503af26b7c58460c8163356c57611d995680d8f840, determinista, policy bit-exact). Pendiente: shading GPU propio (M1/M2).
- **Efectos del runtime web (0.1.0):** LOD, partículas GPU, SSR, GI por sondas
  SH9, GTAO y TAA están implementados en `examples/web-runtime` /
  `pkg/cherry3d/host.web.gl` y se activan por flags (off por defecto). En
  WebGPU, LOD, partículas por compute, SSR y sondas GI son nativas;
  `WG_NO_EFFECTS` ya no se emite; el arnés de vídeo MCP sigue sin ofrecerlos en `scene.blood`. Derrotas
  medidas: TAA estático detrás de three.js. WebGPU (NVIDIA Lovelace, Chrome
  headless, 640×360/320×180, medición por `performance.now()` + `onSubmittedWorkDone()`):
  LOD cherry 1,28 ms vs three.js r188 WebGPURenderer 0,74 ms (cherry más lento;
  geometría/simplificador no equivalentes: quadric wasm vs `SimplifyModifier`);
  partículas 10k cherry 3,12 ms vs three 2,91 ms (casi empate; simulación distinta,
  misma cuenta/cámara/paso/semilla); GI por sondas SH9: banco con mismos assets
  (DamagedHelmet+HDR, 320×180, 512 sondas 8³) da cherry 3,31 ms vs three 0,90 ms/frame,
  pero MAE visual cherry-vs-three 25,4 (no equivalente: tonemapping/IBL/material path
  distinto) => **no se declara victoria/derrota**. La comparación anterior (3,56 vs 0,80)
  tampoco era equivalente (three: esfera lisa sin glTF/HDR, 8 sondas). Pendiente:
  perfilar coste base frame glTF WebGPU (~3,7 ms GI off, 320×180). GPU-driven 50 000 objetos (estático/movimiento):
  cherry 3,4/3,7 ms vs three `InstancedMesh` 27,6/35,7 ms (cherry 8,1×/9,6× más
  rápido). La nota «~3,8× más lento» ya había sido corregida en `13589a4`
  (3,5–3,7 ms vs 28,0 ms; la comparación de 1,1 ms era inválida porque el banco
  pasaba arrays de color como materiales a `InstancedMesh`) y fue reintroducida
  después en `2856526`.
- **Móvil no verificado al completo:** última build sin probar en iPhone y giro
  del dispositivo sin probar.
- La evaluación T1–T6 y el delta T6↔T1 siguen sin ejecutarse:
  [`bench/ai_readiness.md`](../bench/ai_readiness.md) solo registra métricas
  observables, sin estimaciones.

## Seguir leyendo

[`AGENTS.md`](../AGENTS.md) · [`README.md`](../README.md) ·
[`skills/cherry3d/SKILL.md`](../skills/cherry3d/SKILL.md) ·
[`docs/llms.txt`](llms.txt) · [`docs/mcp.md`](mcp.md)
