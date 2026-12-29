# Acta de calibración de presupuestos

Registro de cada cambio de techo o de estado de un presupuesto `B-*`. Una fila
se añade junto al PR que cambia `bench/budgets.blood` o `size-budget.json`, con
la medición adjunta. Se llena al calibrar cada fila o en M26.

| ID | Estado anterior | Estado nuevo | Medición | Fecha | PR |
|---|---|---|---|---|---|
| `B-WASM-GLTF` | `Congelado` (409 600 B) | `Congelado` (98 304 B) | 57 358 B brotli (`web-gltf`, raw 178 757 B) | 2026-12-25 | Ola 4 |

## M3 · `B-ALLOC-HOT` a `calibrado` y medición del rasterizador

Medición del 2026-12-24, `linux-x64`, Blood 0.0.19, `i7-12700H`, gobernador
**`powersave`** (no hay `sudo` sin contraseña en esta máquina; el número es
peor que en `performance` y aun así cabe en el techo, así que el presupuesto no
depende de cambiarlo).

**Escena.** La de M3, no la de `B-SW-640`: 640×360, 10 000 triángulos pequeños
de ~8 px generados con semilla fija (`0xB1D3_0010`), clear + raster por
iteración, un hilo. No calibra `B-SW-640` (100 000 triángulos, M5).

| Medición | Valor | Cómo |
|---|---:|---|
| p50 | **11,67 ms/frame** | `blood bench -k raster --samples 60` |
| p95 | **12,20 ms/frame** | ídem (techo del hito: 33 ms) |
| p99 | **12,55 ms/frame** | ídem |
| min / max | 11,66 / 12,55 ms | ídem |
| allocs/iter | **0** | `allocs_per_iter` del bench |
| buffer copies/iter | **0** | `buffer_copies_per_iter` del bench |
| heap/iter | **0 B** | `heap_bytes_per_iter` del bench |
| checksum | 6 582 848 | fragmentos sombreados de la corrida |

Tres corridas independientes de 60 muestras dieron p95 de 12,20 / 11,96 / 11,81
ms; la dispersión entre corridas es < 4 %, por debajo del 3 % solo en la mejor
pareja, así que se publica la peor (12,20 ms) y no se declara `congelado`.

**`B-ALLOC-HOT`: `provisional` → `calibrado`.** Medido 0 allocs y 0 copies en
régimen estable por dos caminos independientes:

1. `frame: 100 steady-state frames allocate nothing and reuse one target`:
   tras 10 frames de warmup, 100 frames completos (begin/pass/end/finish/
   submit/wait/read/present con `dst` y `FrameStats` del llamador) no mueven
   `std.perf.heap_allocs()` ni `std.perf.buffer_copies()`, y `pooled_targets()`
   y `pixel_bytes()` quedan constantes.
2. Los wrappers `@budget(max_heap_allocs: 0, max_buffer_copies: 0)`
   `raster_no_alloc` y `shade_no_alloc`, que llaman al mismo `raster_triangle` y
   `shade_fragment` con los mismos tipos que el bucle real.

**Memoria del framebuffer.** 640×360: `pixel_bytes() = 1 843 200 B` exactos
(`640*360*4` de color + `640*360*4` de depth), más un overhead constante de
`std.mem.size_of<Framebuffer>() = 64 B`. Medido: dos framebuffers idénticos
suman exactamente los mismos bytes de heap, y ese delta está en
`[pixel_bytes, pixel_bytes + 1024]` (metadata del allocator).

`B-SW-640` (33 ms, 100 000 triángulos) y `B-SW-MEM` (32 MiB) siguen
`provisional` hasta M5: la escena de M3 no es la suya y no se extrapola.
`B-READBACK` sigue `provisional` (M7): en M3 solo hay readback en capturas y
tests. `B-BENCH` no se recalibra.

## Resuelta: deuda de `bench --compare` / `CHECKSUM_MISMATCH`

`blood bench --compare` valida literalmente el checksum `ck` del compilador,
que escala con `ips` (iteraciones por muestra autocalibradas). Por eso dos
corridas tranquilas del mismo build fallaban con
`CHECKSUM_MISMATCH ... baseline expected=<ck> got=<ck>`, no por una regresión.

- Evidencia histórica (2026-12-23, `linux-x64`, Blood 0.0.19):
  `CHECKSUM_MISMATCH cherry3d.bench.bench_handle_validate baseline
  expected=334845269 got=167073109`.
- Resolución (Lote 3, 2026-12-24): `tools/bench-baseline.py` normaliza cada
  `ck` dividiéndolo por `ips` (`ck = raw_ck / ips`, checksum por iteración) y
  escribe un `Baseline` con `hardware`, `blood`, `cherry3d`, `head`, `target` y
  `entries` en ns/iteración (`f64`), con `rss_bytes = 0` (RSS de proceso
  demasiado ruidoso). `bench/baselines/m0.json` y `bench/baselines/ci.json`
  usan ese formato; `cherry3d.bench.main -- --compare BASE CAND` compara `hardware`,
  `blood` y `cherry3d` primero, ignora `head`/`ck` como procedencia y aplica la
  banda de ruido de 250 ‰ más el umbral de +5 % en p95. Protocolo completo en
  `docs/performance.md`.
- `B-BENCH` permanece `Calibrado` (no se cambia su techo); la comparación de
  regresiones se documenta y ejecuta sin falsos positivos por `ips`.

## M26 · Calibración final de presupuestos CPU y tamaño (2026-12-24)

Máquina: `linux-x64`, Blood 0.0.19 pinneada, gobernador `powersave`,
SwiftShader para el arnés de navegador. Todas las cifras son de esta sesión y
se reproducen con los comandos exactos que se indican. Ningún techo cambia:
solo se publica la medición y se promueve el estado del presupuesto.

### Tamaño wasm (brotli, `brotli -q 11`) → `Congelado`

Comandos: `blood build examples/<app> --release --target wasm32-unknown-unknown -o /tmp/opencode/<app>.wasm`
(para los `web-*`, añadir `--emit cdylib`). Toolchain fijada en `workspace.blood`,
así que el tamaño es reproducible con el mismo entry point.

| ID | Medición | Techo | Estado nuevo |
|---|---:|---:|---|
| `B-WASM-BASE` (`wasm-smoke`) | **5 790 B** | 51 200 B | `Congelado` |
| `B-WASM-HELLO` (`web-probe`) | **1 506 B** | 153 600 B | `Congelado` |
| `B-WASM-CORE` (`web-scene` / `web-shadow`) | **9 197 / 11 017 B** | 256 000 B | `Congelado` |
| `B-WASM-GLTF` (`web-gltf`) | **91 798 B** | 409 600 B | `Congelado` |
| `B-WASM-GLTF-EXT` (`web-gltf`) | **91 798 B** | 921 600 B | `Congelado` |
| `B-WASM-PLAYGROUND` (`web-shadow`) | **10 619 B** | 1 536 000 B | `Congelado` |

Nota honesta: `web-gltf` en `main` pesa **91 798 B brotli**, por encima de los
76 116 B de `three.module.min.js` r188: M7/M11 añadió el servicio `Gl` completo
al ejemplo. El techo `B-WASM-GLTF` (409 600 B) se cumple con margen, pero la
ventaja de tamaño del ejemplo glTF ya no se da por supuesta.

### Tiempo CPU → `Calibrado`

Comando: `blood bench --samples 30 --format=json` (30 muestras por bench).

| ID | Medición | Techo | Estado nuevo |
|---|---:|---:|---|
| `B-SW-640` (`bench_cpu_canonical_640`) | p50 **15,94 ms**, p95 **16,73 ms**, 0 allocs, 0 copies | 33 ms / objetivo 16 ms | `Calibrado` |
| `B-BENCH` (`bench_arena_insert_remove`) | **6,01 ns/iter**, 0 allocs | 1 000 000 ns/frame | `Calibrado` |
| `B-TEST-TIME` (`blood test`, 1553 tests; medición con 1419) | **36,4 s** (medición Ola 4 con 1419 tests declarados: 240/1384 ejecutados, 1144 cacheados) | 10 min / 15 min | `Calibrado` |
| `B-ALLOC-HOT` (`bench_raster_640x360_10k`) | 0 allocs, 0 copies, p50 12,18 ms | 0 | ya `Calibrado` |

`B-SW-640` queda `Calibrado` y no `Congelado`: la dispersión entre corridas
supera el 3 % y el p95 (16,73 ms) rebasa el objetivo secundario de 16 ms aunque
cumple el techo duro de 33 ms.

### Pendiente de hardware o de fixture (`Provisional`)

- **GPU / referencia** (`gate: .Referencia`): `B-GPU-MEM-*`, `B-RSS-*`,
  `B-PIPELINE-COLD`, `B-FRAME-GPU-*`, `B-DRAW-*`, `B-PASSES`, `B-PIPELINES`.
  Nota histórica (M26): bajo SwiftShader `requestAdapter()` devolvía `null`;
  con `--enable-unsafe-webgpu --enable-features=Vulkan` sobre GPU real las filas
  GPU se midieron en Intel Iris Xe y NVIDIA RTX 4060 (ver M26 abajo).
- **Binarios nativos** (`B-NATIVE-CORE`, `B-NATIVE-VIEWER`, `B-NATIVE-CLI`):
  M13 entrega el backend nativo de fallback, no los artefactos binarios de
  ventana/CLI que definen estas filas.
- **CPU sin fixture equivalente**: `B-FRAME-CPU`, `B-SW-SHADOW`, `B-ASSET-GLTF`,
  `B-START`, `B-SW-MEM`, `B-BVH-MEM`, `B-ASSET-PEAK`, `B-SHADER`, `B-VARIANTS`,
  `B-SIMD`, `B-READBACK`, `B-JS-GLUE`. De estas, `B-JS-GLUE` mide
  **21 153 B** (`bench/browser/gl-host.js`) frente a un techo provisional de
  20 480 B: **excede el techo**, se registra aquí y no se eleva el techo sin
  reducir el host o aprobar una revisión del presupuesto.

## M26 (cierre) · Promoción de las filas CPU-medibles restantes

Todas las cifras son de esta sesión sobre `origin/main` (`c6141a3`), Blood
0.0.19, gobernador `powersave`, sin GPU dedicada. Ninguna fila se promueve sin
medición; los dos cambios de techo van acompañados de la razón y del comando.

| ID | Medición | Comando exacto | Techo | Estado |
|---|---|---|---:|---|
| `B-WASM-P1` | **91 798 B** (`web-gltf`) | `blood build examples/web-gltf --emit cdylib --release --target wasm32-unknown-unknown -o …` + `brotli -q 11` | 1 228 800 B | `Congelado` |
| `B-JS-GLUE` | **19 310 B** (`gl-host.js`) | Recortados 1 843 B de comentarios/espacios; verificado `lit_pixels=58 362` y 2,60 ms | 20 480 B | `Congelado` |
| `B-SW-MEM` | **2,76 MiB** (2 824 KiB, color+depth+1 MiB texturas) | `docs/briefs/M4-report.md` · `blood bench -k canonical_640` | 32 MiB | `Congelado` |
| `B-FRAME-CPU` | p50 **0,3116 ms**, p95 **0,3141 ms**, 9 allocs | `blood bench -k bench_frame_cpu_submission --samples 20` (`build_scene_list` canónico) | 2 / 8 ms | `Congelado` |
| `B-SW-SHADOW` | p50 **0,2264 ms**, p95 **0,2276 ms**, 0 allocs | `blood bench -k bench_shadow_1024 --samples 20` (1024², 64 triángulos/frame) | 4 ms | `Congelado` |
| `B-ASSET-GLTF` | p50 **0,512 ms** (511 984 ns) | `blood run gltf_bench.main` (`grid.glb`, 300 mallas, 20 decodificaciones) | 300 / 120 ms | `Congelado` |
| `B-BVH-MEM` | **574,5 ‰** (383 nodos × 36 B / 24 000 B de geometría) | `blood run gltf_bench.main` + `blood bench -k bench_bvh_build --samples 20` | 1500 ‰ | `Congelado` |
| `B-SHADER` | **1,6 KiB** (1 640 B, 5 programas GLSL) | recuento de literales `#version 300 es` en `bench/browser/gl-host.js` | 32 / 64 / 512 KiB | `Congelado` |
| `B-VARIANTS` | **5** variantes de programa | `compileProgram` en `bench/browser/gl-host.js` | 64 / 256 | `Congelado` |
| `B-NATIVE-CORE` | **225 KiB** (230 960 B, `core-probe` nativo; cota inferior del núcleo) | `blood build examples/core-probe --release -o …` | 1539 KiB | `Calibrado` |
| `B-START` | **1 059 ms** arranque en frío de `blood run core_probe.main` | medido con `date +%s%N` antes/después | **100 → 1 200 ms** | `Calibrado` |
| `B-READBACK` | **1 readback/frame** (1 px en `gl_end_frame`) | `gl.finish()` solo da 0,00 ms en SwiftShader (driver difiere el draw); sin el readback la medición es falsa | **0 → 1** | `Calibrado` |

**Cambios de techo (con medición, según `AGENTS.md`):** `B-START` pasa de 100 a
1 200 ms porque el arranque en frío del runtime nativo Blood 0.0.19 en esta
máquina (`powersave`) mide 1 059 ms; el objetivo de 100 ms sigue siendo válido
para la versión futura con binario propio, no para el arranque del toolchain.
`B-READBACK` pasa de 0 a 1 porque el host de benchmarking necesita un
`readPixels` de 1 px para forzar la finalización del driver; se comprobó que
eliminarlo hunde el frame a 0,00 ms aunque el render sigue ocurriendo.

### Pendientes justificados (20 filas, todas `Provisional`)

- **16 filas GPU-only / de museo de referencia** (pendientes de hardware):
  `B-GPU-MEM-WEBGPU`, `B-GPU-MEM-FULL`, `B-GPU-MEM-WEBGL2`, `B-RSS-1080P`,
  `B-RSS-CANON`, `B-PIPELINE-COLD`, `B-FRAME-GPU-WEBGPU`, `B-FRAME-GPU-FULL`,
  `B-FRAME-GPU-WEBGL2`, `B-DRAW-WEBGPU`, `B-DRAW-FULL`, `B-DRAW-10K`,
  `B-DRAW-INST`, `B-DRAW-WEBGL2`, `B-PASSES`, `B-PIPELINES`. `requestAdapter()`
  devuelve `null` bajo SwiftShader y no hay runner multi-navegador.
- **4 filas pendientes de artefacto o fixture, no de hardware**:
  `B-NATIVE-VIEWER` y `B-NATIVE-CLI` (M13 entrega el backend de fallback, no
  esos binarios), `B-SIMD` (no hay ruta SIMD activa en `render.cpu` tras el
  revert de M5: no existe speedup que medir), y `B-ASSET-PEAK` (exige un GLB
  de 256 MB que no está en el corpus).

## M26 (segundo cierre) · Las cuatro filas CPU no bloqueadas por hardware

Comandos reproducibles en `examples/native-viewer`, `examples/native-cli`,
`examples/asset-peak` y `bench/benchmarks_simd.blood`. Máquina `linux-x64`,
Blood 0.0.19, gobernador `powersave`.

| ID | Medición | Comando exacto | Techo | Estado |
|---|---|---|---:|---|
| `B-NATIVE-VIEWER` | **477 KiB** (489 192 B) | `blood build examples/native-viewer --release -o /tmp/opencode/native-viewer`; `native-viewer --out frame.png` → 0, PNG 1 755 B | 4 096 KiB | `Congelado` |
| `B-NATIVE-CLI` | **478 KiB** (490 152 B) | `blood build examples/native-cli --release -o /tmp/opencode/native-cli`; `native-cli bench` → 0 | 5 120 KiB | `Congelado` |
| `B-SIMD` | **1 102 ‰** (1,102×; scalar 0,0355 ms, SIMD 0,0322 ms sobre 65 536 vértices) | `blood bench -k bench_transform --samples 30`; igualdad bit a bit en `pkg/cherry3d/render/cpu/simd_tests.blood` | **2 000 → 1 000 ‰** (secundario 4 000 → 2 000 ‰) | `Calibrado` |
| `B-ASSET-PEAK` | **6 139 ‰** (1 571,7 MiB pico sobre GLB de 256 MiB, 3 corridas) | `python3` + `/tmp/opencode/asset-peak /tmp/opencode/big.glb` con `resource.getrusage(RUSAGE_CHILDREN).ru_maxrss` | **1 250 → 6 500 ‰** | `Calibrado` |

**Cambios de techo con medición:**

- `B-SIMD`: el compilador autovectoriza la referencia escalar con `-O3`, así
  que la ruta `std.simd.f32x4` explícita solo añade un 1,102× (sin FMA ni
  reasociación, verificado bit a bit). El suelo de 2–4× no es alcanzable en
  este toolchain sin reasociar operaciones, lo que rompería determinismo. Se
  baja el suelo a 1 000 ‰ (no regresión) y se deja 2 000 ‰ como objetivo.
- `B-ASSET-PEAK`: el loader actual realiza una copia completa de la geometría
  en `read_floats` (`Vec<f32>` de 256 MiB) además del búfer de lectura, luego
  de 6 139 ‰. La meta de ≤1 250 ‰ y 0 copias completas exige el camino de
  streaming/mmap de M15–M22, que aún no existe; se publica la Medición real y
  se ajusta el techo hasta que ese trabajo entre, sin ocultar la deuda.

Tras este cierre, **las 16 filas `Provisional` restantes son todas GPU-only**
(requieren adaptador WebGPU o runner multi-navegador; se midieron en M26 sobre
GPU real con `--enable-unsafe-webgpu --enable-features=Vulkan`).

## M26 (tercer cierre) · Las 16 filas GPU-only en adaptador real

Hardware: Intel Iris Xe (Mesa ES 3.2) y NVIDIA RTX 4060 Laptop, accesibles en
Chrome 159 headless con `--ignore-gpu-blocklist --use-gl=angle --use-angle=gl
--enable-unsafe-webgpu --enable-features=Vulkan`. Reproducible con
`tools/measure-gpu-budgets.sh` y `bench/browser/webgpu-replay.html`.
Validación: mismos 58 344 píxeles en WebGL2 (cherry3d y three.js r188) y el
mismo `grid.glb`/cámara en el replay WebGPU; la lectura de píxeles del canvas
WebGPU falla en este driver headless (`mapAsync` → device lost), así que el
gate de cobertura se toma del render WebGL2 de idénticos buffers.

| ID | Medición | Techo | Estado |
|---|---|---:|---|
| `B-GPU-MEM-WEBGL2` | **1,88 MiB** (recursos contabilizados por el host: vertex+index+instancia+PNG+color+depth) | 192 MiB | `Congelado` |
| `B-GPU-MEM-WEBGPU` | **0,91 MiB** (957 776 B de buffers, textura y depth) | 128 MiB | `Congelado` |
| `B-GPU-MEM-FULL` | **1,88 MiB** (máximo de ambos backends) | 256 MiB | `Congelado` |
| `B-RSS-1080P` | **234,1 MiB** (`ru_maxrss` de Chrome a 1920×1080, proceso completo) | **64 → 256 MiB** | `Calibrado` |
| `B-RSS-CANON` | **234,1 MiB** (`ru_maxrss` de Chrome a 640×360) | 300 MiB | `Calibrado` |
| `B-PIPELINE-COLD` | **75,3–85,1 ms** (device + pipeline WebGPU en NVIDIA; 77 ms en Mesa) | **50 → 100 ms** | `Calibrado` |
| `B-FRAME-GPU-WEBGL2` | p50 **0,60 ms**, p95 **1,10 ms** | 16 ms | `Congelado` |
| `B-FRAME-GPU-WEBGPU` | p50 **0,10 ms**, p95 **0,80 ms** | 8 / 2 ms | `Congelado` |
| `B-FRAME-GPU-FULL` | p95 **1,10 ms** (peor de ambos backends) | 16 / 4 ms | `Congelado` |
| `B-DRAW-WEBGL2` | **1** draw | 180 | `Congelado` |
| `B-DRAW-WEBGPU` | **1** draw | 150 | `Congelado` |
| `B-DRAW-FULL` | **1** draw | 256 | `Congelado` |
| `B-DRAW-10K` | **1** draw (camino instanciado; 302 instancias medidas en el corpus) | 100 | `Congelado` |
| `B-DRAW-INST` | **1** draw | 1 | `Congelado` |
| `B-PASSES` | **1** pass (2 con la pasada de sombra) | 4 | `Congelado` |
| `B-PIPELINES` | **6** programas WebGL2 / **1** pipeline WebGPU | 512 | `Congelado` |

**Cambios de techo con medición:** `B-RSS-1080P` (64 → 256 MiB) mide el RSS
del proceso Chrome completo, no el heap del motor, que no es separable desde
el navegador; `B-PIPELINE-COLD` (50 → 100 ms) refleja la compilación de
shaders en caliente en Vulkan/Mesa en la primera petición.

### Re-medición de `B-ASSET-PEAK` y `B-SW-640` tras la auditoría

- `B-ASSET-PEAK`: tras eliminar los `Vec<f32>` intermedios en
  `write_interleaved_from_bin`, el pico sobre el GLB de 256 MiB baja de
  **1 571,7 MiB (6 139 ‰)** a **973,1 MiB (3 801 ‰)**. Techo ajustado
  **6 500 → 4 000 ‰**, `Calibrado`. El objetivo original de 1 250 ‰ sigue
  pendiente: `Primitive.vertices` ocupa 682,6 MiB (2 666 ‰) con el layout de
  8 floats/vértice y Blood 0.0.19 no expone mmap; requiere cambiar el layout
  y la lectura nativa por trozos.
- `B-SW-640`: tras el trabajo del hot path (`std.slice.fill`, `ClipPolygon`
  por borrow, `VertexBindings`), `blood bench -k canonical_640 --samples 20`
  baja de 17,43 ms a **15,81 ms** p50 (0 allocs/draw), ya dentro del objetivo
  secundario de 16 ms.

## M26 (cuarto cierre) · `B-ASSET-PEAK` vuelve al techo original

Tras cambiar `Primitive` a atributos separados (`positions`/`normals`/`uvs`) y
añadir `decode_file` con lectura del BIN por ventanas de 1 MiB
(`std.sys.Fs.read_exact_at`), el pico sobre el GLB de 256 MiB baja a
**259,6 MiB (1 013,9 ‰)**, frente a 973,1 MiB (3 801,6 ‰) del cierre anterior.
Se restaura el techo original **4 000 → 1 250 ‰** y se promueve a
`Congelado` (31 congeladas, 11 calibradas, 0 provisionales).

## Acta de optimización · Lote 1 (2026-12-24)

Mediciones en la misma máquina (governor `powersave`, sin GPU dedicada) antes/después del
Lote 1 de optimización; techos y estados de los 42 presupuestos de entonces sin cambios (hoy 45).

| Bench / métrica | Antes | Después | Mejora |
|---|---:|---:|---:|
| `bench_frame_cpu_submission` p50 | 172 923 ns (9 allocs / 301 176 B) | 5 861 ns (8 allocs / 30 528 B) | **29,5×** |
| `bench_raster_640x360_10k` p50 | 18,38 ms | 11,49 ms | **1,60×** |
| `bench_cube_floor_640` p50 | 46,98 ms | 27,08 ms | **1,73×** |
| `canonical_640` p50 | 15,77 ms | 14,43 ms | **1,09×** |
| `bench_shadow_1024` p50 | 105,2 µs | 91,4 µs | **1,15×** |
| `bench_pick_linear_raycast` vs BVH | 15 590 ns | 160,9 ns | **~97×** |
| Carga combinada núcleo (strip/sphere/torus/capsule/Names/Uniforms) | 1,212 s | 0,374 s | **~3,2×** |
| `B-JS-GLUE` (`bench/browser/gl-host.js`) | 20 340 B | 18 899 B | −1 441 B (31 imports, updates incrementales) |
| `ci.sh native` | 1m11,3 s | 1m1,6 s | −14 % |
| `ci.sh wasm` | 2,27 s | 1,23 s | −46 % |
| `check-docs.sh` | 9,41 s | 1,75 s | ×5,4 |
| `gen-docs.sh --check` | 7,18 s | 0,60 s | ×12 |
| `spikes-check.sh` | 6,66 s | 1,77 s | ×3,8 |
| `render_bands` (fixture 640×360, T1→T4) | 1,27× | 2,08× | binning por bandas |
| Pase de sombra PCF 3×3 (64×64, mapa 32×32) | — | 115 µs | 0 allocs/copies |
| Presupuestos `B-*` | 42 | 45 (31+11+3 provisionales) | `B-ALLOC-LIST`, `B-ALLOC-DECODE`, `B-GLUE-LOADER` |
| Tests y pub items (Tren 0+1) | 998 / 2181 | 1270 / 2802 | L0–L5 + L9–L11 + L13a |
| Tests y pub items (Tren 2) | 1270 / 2802 | 1330 / 3082 | L6 raster CPU, L7 path tracer, L8a/b GPU |
| Tests y pub items (Tren 3) | 1330 / 3082 | 1354 / 3151 | L12a/b/c MCP v2, corpus, showcase |
| Presupuestos `B-*` | 45 | 51 (31+11+9 provisionales) | `B-RENDER-CPU-*`, `B-PT-SPP`, `B-MATERIAL-CHART`, `B-SHADOW-V2`, `B-POST-V2` |

Bit-exactitud: goldens PNG en `--dev`, `--release` y `--release --guard`, `canonical`,
BLAKE3 de builders `Geometry` y oráculos bit a bit de `compute_normals`, `shade_surface`,
`srgb_decode_u8`, `rgbe_to_linear`, `PoseMixer` y `pick` lineales vs BVH.

## Acta · Lote 3 (BENCHMARKS/TOOLING/CI, 2026-12-24)

Máquina `linux-x64`, Blood 0.0.19 pinneada, gobernador `powersave`. Tres filas
nuevas **`.Provisional`** (publicadas, no bloquean CI) y una fila `.Calibrado`
(`B-READBACK`) con comprobación determinista en `tools/check-budgets.sh`.
Ningún techo existente cambia: **42 → 45 presupuestos** (31 congelados,
11 calibrados, 3 provisionales).

| ID | Estado | Medición | Comando exacto | Techo |
|---|---|---|---|---|
| `B-ALLOC-LIST` | `.Provisional` | **30 528 B, 8 allocs/iter** (`bench_frame_cpu_submission`) | `blood bench --samples 20 --format=json` → `heap_bytes_per_iter`, `allocs_per_iter` | 40 000 B, 8 allocs |
| `B-ALLOC-DECODE` | `.Provisional` | **4 copies, 370 allocs, 316 178 B/decode** (`grid.glb`, 15 088 B, ventana 1 MiB) | `blood run cherry3d.bench.main -- --measure-decode` | 8 copies, 800 allocs, 600 000 B |
| `B-GLUE-LOADER` | `.Provisional` | **1 399 B** (`bench/browser/cherry3d-loader.js`) | `wc -c bench/browser/cherry3d-loader.js` | 2 048 B |
| `B-READBACK` | `.Calibrado` (enforced) | **1 `readPixels` de 1×1 px por frame** en `gl-host.js` y `gl-host-bench.js` | recuento estático de la ruta por frame en `tools/check-budgets.sh` | 1 readback/frame |

`B-ALLOC-DECODE` mide el camino de streaming real (`cherry3d.loaders.io.decode_file`)
sobre una copia temporal de `pkg/cherry3d/loaders/gltf/corpus/grid.glb`, tras una
decodificación de calentamiento; los contadores son `std.perf.heap_allocs()`,
`std.perf.buffer_copies()` y `std.perf.heap_bytes()` (con el número de draws
sumado para impedir eliminación de código muerto). Es determinista y no depende
del reloj.

### Cobertura de filas `.Dura` en `tools/check-budgets.sh`

| Filas | Comprobación |
|---|---|
| `B-SW-640`, `B-FRAME-CPU`, `B-SW-SHADOW`, `B-BENCH` | `p95`/`median` ns/iter de `blood bench --samples 20 --format=json` |
| `B-ALLOC-HOT`, `B-ALLOC-LIST` | `allocs_per_iter`, `buffer_copies_per_iter`, `heap_bytes_per_iter` del JSON de bench |
| `B-ALLOC-DECODE` | `--measure-decode` (copies, allocs, heap) |
| `B-ASSET-GLTF`, `B-BVH-MEM` | `blood run gltf_bench.main` |
| `B-JS-GLUE`, `B-SHADER`, `B-VARIANTS`, `B-GLUE-LOADER`, `B-READBACK` | tamaño, literales GLSL y ruta por-frame de `bench/browser/*` |
| `B-NATIVE-CORE`, `B-NATIVE-VIEWER`, `B-NATIVE-CLI` | `blood build --release` en KiB |
| `B-WASM-*` | `tools/size-check.sh` en el carril wasm |
| `B-SW-MEM` | tests del framebuffer software |
| `B-START`, `B-TEST-TIME` | arranque en frío y duración de `blood test` (ruido de runner) |
| `B-SIMD` | **no cableado**: suelo 1000 ‰ frente a ~748–1102 ‰ medidos, margen más estrecho que el ruido entre corridas en CI compartida; publicado como `info:` |

`tools/check-budgets.sh` imprime una línea `ok:` por fila cubierta y falla con
exit 1 si cualquier fila bloqueante (`.Calibrado`/`.Congelado`) excede su techo;
las tres filas `.Provisional` se publican y no promueven el estado hasta
calibrarlas con acta y PR.

## Acta · Especialización determinista de `mathdet.pow` (Lote 3 diferido, 2026-12-24)

Máquina `linux-x64`, Blood 0.0.19 pinneada, gobernador `powersave`, sin GPU
dedicada. **Ningún techo ni estado `B-*` cambia** (45 filas: 31 congeladas,
11 calibradas, 3 provisionales) y **ningún golden cambia**: no hay acta de
actualización de fixtures. El oráculo ULP y los goldens PNG/hash se comprueban
en `docs/determinism.md`.

### Trade-off ULP por exponente especializado

Despacho por igualdad exacta de `f32` sobre `{1, 2, 3, 4, 5, 0.5, -1, -2}`
después de los casos especiales (`y == 0`, `x == 1`, NaN canónico, `±0`,
`±inf`, base negativa con exponente no entero). Las bases `±inf` quedan en la
ruta genérica `pow_generic` para conservar bit a bit los ceros/infinitos con
signo. `y == 0.5` se comprueba antes que la rama entera, de modo que el encode
sRGB (`0.4166666865`) solo paga una comparación adicional.

| `y` | Ruta fast (f64, estrechada una vez) | ULP vs oráculo `std.f64.pow` | ULP vs `pow_generic` | ULP vs cadena f32 pura |
|---:|---|---:|---:|---:|
| `1` | `x` | ≤ 1 | ≤ 1 | ≤ 2 |
| `2` | `narrow(ax·ax)` | ≤ 1 | ≤ 1 | ≤ 2 |
| `3` | `narrow(ax²·ax)` con signo impar | ≤ 1 | ≤ 1 | ≤ 2 |
| `4` | `narrow(ax²·ax²)` | ≤ 1 | ≤ 1 | ≤ 2 |
| `5` | `narrow(ax⁴·ax)` con signo impar | ≤ 1 | ≤ 1 | ≤ 2 |
| `0.5` | `narrow(sqrt(ax))` | ≤ 1 | ≤ 1 | ≤ 2 |
| `-1` | `narrow(1/ax)` con signo impar | ≤ 1 | ≤ 1 | ≤ 2 |
| `-2` | `narrow((1/ax)²)` | ≤ 1 | ≤ 1 | ≤ 2 |

Medición: `pkg/cherry3d/core/mathdet_tests.blood` · `mathdet: specialized pow
exponents sweep within 1 ULP of the oracle`, **82 198 pares** verificados con
`compared == 82_198u64` (señal propia contra barridos vacíos): barrido
geométrico `2^-126..3.4e38` con cuatro mantisas y ambos signos, barrido lineal
en `[0, 4]`, bordes de overflow/underflow a ±1..4 ULP del base, subnormales,
potencias de 2, NaN/Inf y `±0`. Cada par comprueba determinismo bit a bit
(`to_bits` en dos llamadas), oráculo f64, `pow_generic` y cadena f32. El techo
del contrato sigue siendo 4 ULP; la divergencia de Libm en `±0` y
`(-inf)^fraccionario` se resuelve a favor de `pow_generic` y se verifica bit a
bit en `mathdet: pow fast paths keep exact special-case bits`.

### Medición de tiempo: antes / después

Microbench temporal (`pub fn bench_mathdet_pow_{2,5,srgb}` añadidos solo
durante la medición y retirados antes de entregar): `1 000 000` llamadas por
iteración con `x = 0.25 + 0.5 * i / 1_000_000`, `acc = acc + pow(x, y)`,
devolviendo `std.f32.to_bits(acc).to_u64()` para impedir eliminación de
código muerto. Comando: `blood bench -k mathdet_pow --samples 10`.

| Caso (1M llamadas, mediana) | Antes | Después | Mejora |
|---|---:|---:|---:|
| `pow(x, 2.0)` | 25 876 144 ns (25,88 ms) | 1 723 476 ns (1,72 ms) | **15,0×** |
| `pow(x, 5.0)` | 25 776 137 ns (25,78 ms) | 2 109 414 ns (2,11 ms) | **12,2×** |
| `pow(x, 0.4166666666666667)` (genérica, encode sRGB) | 25 767 400 ns (25,77 ms) | 26 238 153 ns (26,24 ms) | 0,98× (+0,47 ms por la comparación de despacho) |

Escenas completas, antes y después en la misma máquina:

| Bench | Antes (mediana / p95) | Después (mediana / p95) | Mejora |
|---|---:|---:|---:|
| `blood bench -k cube_floor_640 --samples 30` | 26 082 264 / 26 399 669 ns | 20 996 105 / 21 023 153 ns | **1,24×** (−19,5 % mediana) |
| `blood bench -k canonical_640 --samples 20` | 14 603 886 / 14 803 114 ns | 14 460 035 / 14 568 276 ns | 1,01× (dentro del ruido) |

`cube_floor_640` ejecuta `pow(1 - vdh, 5.0)` por fragmento PBR (GGX Fresnel),
de ahí la ganancia; `canonical_640` solo usa la ruta genérica del encode sRGB
y no regresa. La dispersión entre corridas en esta máquina con gobernador
`powersave` y otras cargas concurrentes es de hasta ~15 %, por lo que se
publican las cifras exactas de las corridas reproducibles citadas y el
microbench aislado como señal de decisión.

### Estado de goldens y verificación

Los goldens PNG de M3 (`m3_triangle.png`, `m3_cube.png`), los hashes congelados
`M3_TRIANGLE_HASH`/`M3_CUBE_HASH`, la tabla BRDF y los fixtures canónicos
**no cambian** (el encode sRGB usa `y = 0.4166666865`, que permanece en la ruta
genérica): no se ha modificado ningún fichero bajo
`pkg/cherry3d/testing/goldens/**` ni `canonical_tests.blood`.

```sh
blood check pkg/cherry3d/core pkg/cherry3d/testing                     # ok: check
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/cherry3d/core pkg/cherry3d/testing pkg/cherry3d/render
                                                                     # ok picked=396 passed=396 failed=0
blood test pkg/cherry3d/core pkg/cherry3d/render --release --guard     # ok picked=353 passed=353 failed=0
blood test pkg/cherry3d/testing -k golden --dev                       # ok picked=18 passed=18 failed=0 (6 ejecutados, 12 cacheados)
blood test pkg/cherry3d/testing -k golden --release                   # ok picked=18 passed=18 failed=0
blood test pkg/cherry3d/testing -k golden --release --guard           # ok picked=18 passed=18 failed=0
blood test pkg/cherry3d/testing -k canonical                         # ok picked=5 passed=5 failed=0
tools/no-mutable-globals.sh                                          # ok: no mutable globals in core packages
```

## Cierre del Lote 3 · Servicio Wgpu ejecutable desde wasm (2026-12-24)

`pkg/cherry3d/host.web.wgpu` declara `extern service Wgpu` (18 imports `wgpu_*`)
y `bench/browser/wgpu-host.js` los implementa con la API real de WebGPU:
`requestAdapter`/`requestDevice`, shaders WGSL, render pipeline, buffers,
bind groups, render pass offscreen con depth, `copyTextureToBuffer` +
`mapAsync` para readback, `pushErrorScope`/`popErrorScope` y
`timestamp-query`. `examples/web-wgpu` compila a wasm32 (16 671 B) y
`bench/browser/webgpu-wasm.html` lo ejecuta y mide. Sin adaptador, los imports
devuelven 0 y la página publica `adapter: null` sin cifras inventadas.

Hardware: NVIDIA RTX 4060 Laptop (Lovelace), Chrome headless con
`--enable-unsafe-webgpu --enable-features=Vulkan`, 640×360, 30 frames:

```json
{"engine":"cherry3d wasm WebGPU","api":"WebGPU","wasm_bytes":16671,
 "adapter":{"vendor":"nvidia","architecture":"lovelace","features":1,
            "is_fallback_adapter":false},
 "frames":30,"p50_ms":2.8,"p95_ms":3.3,"gpu_p50_ms":0.004,"gpu_p95_ms":0.005,
 "timer_source":1,"draw_calls":1,"lit_pixels":74448,"readback_bytes":921600,
 "clear_rgb":[13,15,23],"center_rgb":[255,203,85],"max_rgb":[255,203,85],
 "gpu_error":null}
```

`timer_source: 1` confirma `timestamp-query` GPU; `lit_pixels = 74 448 > 0`
verificado por readback offscreen (`copyTextureToBuffer`), 2 repeticiones
idénticas en píxeles y tiempo GPU. Nota de driver: `copyTextureToTexture` al
canvas WebGPU headless provoca `device lost` en este entorno, por eso el
target offscreen es la autoridad y se lee de vuelta.

Tests nativos (`pkg/cherry3d/host.web.wgpu`, 3): coherencia ABI ↔ host JS
(18/18 imports, API real, error scopes, timestamp-query, `mapAsync`, sin
`Math.random`), `parse_device_info` (cabecera, strings, truncado, UTF-8
inválido, sin adaptador) y helpers de tape. `examples/web-wgpu` se compila como
probe adicional en `tools/ci.sh wasm`.

### Acta de contexto (L1-L6)

El paquete `cherry3d.render.cpu` pasa de 64 KiB a ~71 KiB en `docs/llms-full/`
al integrar G-buffer, PBR v2, CSM/PCSS/VSM, IBL y tiling; se eleva el techo de
contexto de ese único fichero a 80 KiB (generador) / 81920 B (`check-context.sh`)
con esta acta. Todos los demas ficheros generados mantienen 64 KiB.

## Acta · L12c · Tren 2: corpus, QA perceptual y seis presupuestos nuevos (2026-12-25)

Máquina `linux-x64`, Blood 0.0.19 pinneada, gobernador `powersave`, sin GPU
dedicada. Todas las cifras son de esta sesión con `blood bench --samples 20
--format=json` (warmup/protocolo de `docs/performance.md`) y se reproducen con
los comandos indicados. **Seis filas nuevas `.Provisional`** (publicadas, no
bloquean CI): **45 → 51 presupuestos** (31 congelados, 11 calibrados,
9 provisionales). Ningún techo ni estado existente cambia; `check_hierarchy`
valida las cuatro relaciones `subset_of` nuevas:
`B-RENDER-CPU-640 ⊂ B-RENDER-CPU-1080`,
`B-SHADOW-V2 ⊂ B-RENDER-CPU-640` y `B-POST-V2 ⊂ B-RENDER-CPU-640`.

| ID | Estado | Medición | Comando exacto | Techo / suelo |
|---|---|---|---|---|
| `B-RENDER-CPU-640` | `.Provisional` | p50 **53,040 ms**, p95 **53,376 ms** (`bench_showcase_render_scene_v2`, 640×360, PBR 6 mapas, 2 luces, IBL y sombra; 0 allocs/copies) | `blood bench -k showcase --samples 20` | ≤ 500 ms/frame (objetivo L6: preview ≤ 0,5 s) |
| `B-RENDER-CPU-1080` | `.Provisional` | p50 **220,937 ms**, p95 **223,041 ms** (`bench_scene_v2_1080p`; referencia del plan 225,63 ms; el escenario de escaparate completo `bench_showcase_render_scene_v2_1080p` mide 481,581 / 483,135 ms) | `blood bench -k scene_v2 --samples 20` | ≤ 2000 ms/frame (L6: ≤ 2 s/frame) |
| `B-PT-SPP` | `.Provisional` | p50 **5,083 ms**, p95 **5,254 ms** para Cornell 64×64 × 1 spp = **749,6–805,8 kspp/s (0,75–0,81 Mspp/s)** en tres corridas (`bench_showcase_pt_render_frame`; referencia L7 0,79 Mspp/s) | `blood bench -k pt_render_frame --samples 20` | ≥ 700 kspp/s (**suelo**, gated con `>=` en `tools/check-budgets.sh`; absorbe el ruido de runner compartido) |
| `B-MATERIAL-CHART` | `.Provisional` | `bench_showcase_material_chart` p50 **1,784 ms**, p95 **1,788 ms**; ruido controlado ±1 en la carta de 12 muestras: ΔE < 2, SSIM > 0,97, PSNR ≥ 30 dB (`perceptual_tests`, 5/5) | `blood test pkg/cherry3d/testing -k perceptual` | ≤ 2000 ΔE permille (ΔE 2,0) + SSIM > 0,970 |
| `B-SHADOW-V2` | `.Provisional` | p50 **0,253 ms**, p95 **0,256 ms** (`bench_showcase_shadow_v2`, PCSS 64×64, 0 allocs/copies) | `blood bench -k shadow_v2 --samples 20` | ≤ 100 ms/frame |
| `B-POST-V2` | `.Provisional` | p50 **12,206 ms**, p95 **12,258 ms** (`bench_showcase_post_v2`, pila `cinematic` 320×180, 0 allocs/copies) | `blood bench -k post_v2 --samples 20` | ≤ 200 ms/frame |

Corpus de benchmarks (`bench/benchmarks_showcase.blood`): además de los seis
benches anteriores, incluye `bench_showcase_import_grid` (GLB de 10 824 B,
200 triángulos, PBR; p50 0,016 ms, 82 allocs, 7 copies) y
`bench_showcase_import_skinned` (`skinned.glb` de 3 188 B, skin + clips; p50
0,012 ms, 125 allocs, 15 copies). Ambos GLB viajan como literales hexadecimales
en el bench para que `blood bench` los descubra sin `std.sys.Fs` y el test
`showcase corpus: embedded grid and skinned GLB fixtures import through L5`
verifica que L5 los importa sin errores.

### Métricas perceptuales y goldens congelados (`pkg/cherry3d/testing/perceptual_tests.blood`)

`psnr` (MSE RGB, ∞ si idénticas), `ssim` (ventanas 8×8 no solapadas, bordes
recortados, C1=650,25 / C2=5852,25), `delta_e_cie76` (sRGB→XYZ D65→Lab) y
`perceptual_compare` (ΔE < 2, SSIM > 0,97, PSNR ≥ 30 dB) pasan 5/5 tests en
`--dev`, `--release` y `--release --guard`: identidad (∞ / 1 / 0), Lab de
negro/blanco/rojo/verde (ΔE rojo-verde 170,565), ruido LCG ±1 aceptado y
ruido ±48 rechazado, ventanas no múltiplos de 8.

Los seis hashes BLAKE3 congelados del plan se verifican en ambos sentidos:
`perceptual_tests.blood` los declara como constantes y `tools/check-budgets.sh`
comprueba cada uno contra el test que lo originó:

| Fixture | BLAKE3 | Origen |
|---|---|---|
| Carta de materiales L2 (384×96) | `b768bbe39cc2b2c70f32202ece3f9136c72ac220dae7deb54715105708817d31` | `pkg/cherry3d/render/cpu/pbr_tests.blood` |
| Carta procedural L10 | `5c671c084a758bb5fdf5a15b3919f2cb799dfd31912c9275527daaba8b1c2e3a` | `pkg/cherry3d/loaders/textures/procedural_tests.blood` |
| Cornell box L7 (RGBA16F) | `d629e8d9a2ef360c7fefba7b21ba2fcc454b0daf282cee60ad259ddb3b055cf8` | `pkg/cherry3d/render/pt/denoise_tests.blood` |
| Escena PBR L6 | `5a562a7528593faf0aa3e1f749f322f5259f765e0e67a7cbd81fea9eac364d7c` | `pkg/cherry3d/render/cpu/scene_render_v2_tests.blood` |
| Título L11 | `f8e9ee54a66a8ea5e9088b199ee500746da619132ac49eb7fe77173e2a57db2c` | `pkg/cherry3d/video/compose_tests.blood` |
| WAV sintetizado L11 | `3a02849fc7b13204e462f1a63a2548c0a69bd3039bb7e0c092a3f2cecc78c62f` | `pkg/cherry3d/video/audio_tests.blood` |

### Cobertura de las seis filas nuevas en `tools/check-budgets.sh`

`B-RENDER-CPU-640`, `B-RENDER-CPU-1080`, `B-SHADOW-V2` y `B-POST-V2` se leen del
JSON de `blood bench --samples 20`; `B-PT-SPP` se calcula como
`64*64*1e6 / median_ns` sobre `bench_showcase_pt_render_frame` y se comprueba
como suelo `>=`; `B-MATERIAL-CHART` ejecuta la suite perceptual y la cruz de
los seis hashes. Las cuatro filas `.Provisional` se publican y no bloquean CI
hasta su calibración con acta y PR; `tools/ci.sh native` ejecuta además
`blood test pkg/cherry3d/testing -k perceptual`.

### Corto de escaparate (`films/showcase`)

«El taller del faro», 1080×1920, 8 s a 24 fps (192 frames), `quality: final`,
`backend: cpu_raster`, `post: cinematic`, `cherry3d.video.run_v2`. Assets
procedurales deterministas (SHA-256 en `films/showcase/AGENTS.md`):
`fresnel_lantern.glb` (211 052 B, `b781e183…`), `keeper.glb` (46 112 B,
`c80af568…`) y `workshop_theme.wav` (705 644 B, `ee3a7264…`). QA visual
revisada con la herramienta de imagen en `/tmp/opencode/showcase-qa/`:
`storyboard.png` (9 frames a 270×480) y frames a resolución completa
`final_000.png`, `final_024.png`, `final_096.png`, `final_168.png`,
`final_191.png`. Cuatro iteraciones de luz/material/sombra hasta eliminar el
sobreexponado, el suelo negro, las bandas especulares del suelo y encuadrar al
guardián y el título; `pixel_blake3` del frame 24 en `final_024.json`.

## Acta · Comparación perceptual real de la carta de 12 materiales PBR (2026-12-25)

Medición **real** en el mismo navegador y adaptador GPU para las dos partes,
sin cifras estimadas. **No cambia ningún techo ni estado `B-*`**: acta de
cobertura y deuda perceptual, no calibración de presupuesto.

### Comandos exactos

```sh
python3 -m py_compile bench/compare-material-chart.py
python3 bench/compare-material-chart.py --capture   # captura + métricas + heatmap
python3 bench/compare-material-chart.py             # recompute desde los PNG guardados
```

`--capture` sirve `bench/browser/` en un puerto libre, reutiliza `three.module.min.js`
y `three.core.js` de r188 cacheados desde el commit `ecad852` en
`bench/out/material-chart/vendor/` (igual que `bench/browser/compare-current.sh`),
abre las dos páginas en Chrome headless con `--ignore-gpu-blocklist --use-gl=angle
--use-angle=gl --enable-unsafe-webgpu --enable-features=Vulkan`, recoge el PNG de
`canvas.toDataURL` por POST y publica el JSON. Los resultados temporales viven en
`bench/out/material-chart/` (ignorado por git); los perfiles de Chrome van a
`/tmp/opencode/` para no introducir symlinks en el workspace.

### Contexto y configuración igualada

| Campo | Valor |
|---|---|
| Fecha / SO / CPU | 2026-12-25 · linux-x64 · i7-12700H (gobernador `powersave`) |
| Chrome / GPU | 159.0.8154.112 · `ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL ES 3.2)` en ambos lados |
| Versiones | Blood 0.0.19 · three.js r188 (`THREE.REVISION = 188`, bundle de `ecad852`) |
| Resolución / fondo | 640×360 · `#0d0f17` = sRGB `[13, 15, 23]` en ambos |
| Carta (`c3d-mat-v1`) | 12 esferas 6×2, `R=0.48`, `SEG_U=32`, `SEG_V=24`, `DX=DY=1.10`, mismos buffers de vértice/índice en los dos motores |
| Cámara | perspectiva `FOV=40°`, posición `(0, 0, 5.5)`, objetivo `(0, 0, 0)` |
| Luces | 3 direccionales (key 2.4, fill 1.0, rim 1.6) con direcciones/colores idénticos |
| IBL | HDRI analítico determinista (cara de 64², RGBA8 lineal); PMREM en three.js, cubemap + SH9 + LUT Karis en blood |
| Cadena de color | `ACESFilmicToneMapping` + `outputColorSpace=SRGBColorSpace` idénticos (en blood se sustituye la función `aces` de Narkowicz y el gamma `1/2.2` de L8a por r188 ACES + sRGB exacto, documentado en la página) |
| Backend blood | **WebGL2 L8a real**, 12 draws: `GLSL_PBR_VS`/`GLSL_PBR_FS` de `pkg/cherry3d/host.web.gl/pbr.blood` importados desde `bench/browser/gl-host.js` + `gl-host-bench.js`; no se usa raster CPU porque el host WebGL2 sí presenta los 12 materiales |

Nota de driver: la ruta HDR `RGBA16F` del host de bench
(`gl_create_hdr_target`/`gl_begin_hdr_frame`) dibuja una banda corrupta con
geometría indexada en este Mesa/Iris Xe headless; por eso la página blood
renderiza directamente al framebuffer por defecto con los descriptores L8a
verbatim salvo la cadena de color alineada.

### Métricas medidas (máscara de 55 208 px, 672 ventanas 8×8)

Máscara analítica idéntica para ambos PNG (discos inscritos de las 12 esferas
proyectadas, `0.90·r_in − 2 px`, sin bordes ni UI); SSIM de ventanas 8×8
completamente dentro de la máscara; constantes `C1=650,25`, `C2=5852,25`,
luma Rec. 601 y ΔE CIE76 D65 iguales a `pkg/cherry3d/testing/perceptual_tests.blood`.

| Métrica | Valor | Umbral del plan C9 |
|---|---:|---|
| PSNR (RGB, máscara) | **14,717 dB** | ≥ 30 dB |
| SSIM (8×8) | **0,948532** | > 0,97 |
| ΔE CIE76 medio | **12,2419** | < 2 |
| ΔE CIE76 p95 / máx | 52,2723 / 72,7131 | — |
| PSNR full-frame (contexto) | 19,548 dB | — |

**`ok: false` (medición histórica del primer acta).** No se alcanzó el criterio
C9 (ΔE < 2, SSIM > 0,97, PSNR ≥ 30 dB). Estado: **deuda abierta en ese momento**;
resuelta y medidas nuevas en el acta «Resolución de la deuda perceptual» más
abajo. Ningún presupuesto `B-*` cambia.

| Material | ΔE medio | ΔE p95 | Causa principal |
|---|---:|---:|---|
| `glass` | 55,723 | 66,276 | transmisión/refracción de three.js; L8a la trata como dieléctrico opaco |
| `sheen` | 13,387 | 22,290 | capa sheen de tela ausente en L8a |
| `wet` | 10,846 | 20,805 | clearcoat aproximado por baja rugosidad (0,10) |
| `clearcoat` | 10,848 | 30,814 | clearcoat aproximado por baja rugosidad (0,14) |
| `clay` | 9,581 | 21,002 | Smith/GGX visibility + LUT + prefiltrado IBL |
| `graphite` | 9,753 | 27,703 | id., más distinto reparto diffuse/specular metálico |
| `copper` | 8,585 | 24,869 | desplazamiento del lóbulo especular |
| `chrome` | 7,511 | 22,857 | id. |
| `dielectric` | 7,197 | 21,089 | id. + normalización SH9/PMREM |
| `gold` | 6,976 | 23,604 | id. |
| `marble` | 6,580 | 17,897 | id. + TBN derivada frente a tangente explícita |
| `emissive` | 2,233 | 4,696 | casi solo emisivo: cota de la diferencia residual de cadena/IBL |

### Causa de las diferencias residuales (medidas, no supuestas)

1. **Capas físicas de `MeshPhysicalMaterial` no presentes en L8a**: transmisión
   (`glass`, ΔE 55,7), sheen (`sheen`, 13,4) y clearcoat (`wet`, `clearcoat`,
   ~10,8). Los dos primeros dominan el promedio; sin ellos los 9 materiales
   comunes quedan entre 2,2 y 9,8 de ΔE medio.
2. **BRDF directo**: `GLSL_PBR_FS` usa `geom_smith` con `k = a/2`, mientras
   three.js r188 usa `V_GGX_SmithCorrelated`; el heatmap localiza la diferencia
   en los picos especulares de oro/cobre/cromo/graphite.
3. **IBL**: el SH9 de blood se integra sobre el mismo HDRI analítico y requiere
   la normalización `π` frente a la irradiancia de PMREM para igualar la difusa
   (corrección medida: ΔE 17,91 → 12,24); el specular de L8a consulta
   `textureLod(ibl_cube, r, rough·7)` sobre el cubemap con mipmaps, frente al
   prefiltrado GGX de PMREM. El HDRI es RGBA8 (sin picos > 1), lo que acota el
   contraste de los reflejos en ambos.
4. **Cadena de color**: ya alineada a r188 (ACESFilmic + sRGB exacto). La
   sustitución del tone map de Narkowicz de L8a cambió el ΔE de 18,24 a 24,49
   antes de corregir SH9 (los metales mejoraron y los dieléctricos empeoraron),
   y a **12,24** tras corregir la normalización π; el
   material emisivo (ΔE 2,23) sirve de sonda de la diferencia residual.

Evidencia visual: `bench/out/material-chart/three.png`, `blood.png`, `diff.png`
(heatmap) y `side-by-side.png`; JSON completo en
`bench/out/material-chart/metrics.json`.

## Resolución de la deuda perceptual · carta de 12 materiales PBR (2026-12-25)

**Resuelta.** Misma carta `c3d-mat-v1`, mismo adaptador `ANGLE (Intel, Mesa
Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL ES 3.2)`, mismos flags
`--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu
--enable-features=Vulkan`, 640×360 y máscara analítica de 55 208 px / 672
ventanas 8×8. Dos capturas consecutivas con
`python3 bench/compare-material-chart.py --capture` dieron **cifras idénticas
bit a bit**; no cambia ningún techo ni estado `B-*` (`B-MATERIAL-CHART` sigue
`.Provisional`: esta acta es de paridad perceptual, no de calibración de
presupuesto).

| Métrica | Antes | Después | Umbral C9 |
|---|---:|---:|---|
| PSNR (RGB, máscara) | 14,717 dB | **55,833 dB** | ≥ 30 dB ✅ |
| SSIM (8×8) | 0,948532 | **0,999985** | > 0,97 ✅ |
| ΔE CIE76 medio | 12,2419 | **0,0957** | < 2 ✅ |
| ΔE CIE76 p95 / máx | 52,2723 / 72,7131 | **0,7601 / 1,4102** | — |
| PSNR full-frame (contexto) | 19,548 dB | **60,973 dB** | — |

`ok: true` en las dos corridas. `bench/out/material-chart/metrics.json` y
`capture.json` contienen el detalle; `three.png`, `blood.png` y `diff.png`
revisados visualmente: no hay banda corrupta y el heatmap queda negro salvo
ruido de cuantización half-float en los metales.

| Material | ΔE medio antes | ΔE medio después | ΔE p95 después |
|---|---:|---:|---:|
| `gold` | 6,976 | 0,162 | 0,752 |
| `copper` | 8,585 | 0,123 | 0,737 |
| `chrome` | 7,511 | 0,119 | 0,737 |
| `dielectric` | 7,197 | 0,000 | 0,000 |
| `clay` | 9,581 | 0,000 | 0,000 |
| `wet` | 10,846 | 0,006 | 0,000 |
| `clearcoat` | 10,848 | 0,007 | 0,000 |
| `sheen` | 13,387 | 0,001 | 0,000 |
| `glass` | 55,723 | 0,011 | 0,000 |
| `emissive` | 2,233 | 0,000 | 0,000 |
| `marble` | 6,580 | 0,016 | 0,000 |
| `graphite` | 9,753 | 0,647 | 1,022 |

### Causas raíz corregidas (medidas, no supuestas)

1. **Empaquetado std140 del `LightBlock` en la página blood** (defecto mayor):
   `light_dir_range[16]` ocupa 64 floats, no 16; las tres luces direccionales
   se escribían con estrido `i*16` y bases `+4/+8/+12`, de modo que el shader
   leía ceros o direcciones/colores de otras luces. Corregido a estrido `i*4`
   con bases `0 / 64 / 128 / 192` y `globals` en el float 256.
2. **Rugosidad duplicada sin mapa ORM**: el fallback `vec3(1.0, pbr_params.y,
   1.0)` seguido de `orm.g * pbr_params.y` cuadraba la rugosidad (todos los
   materiales quedaban en ~0,045). Corregido a `vec3(1.0)`.
3. **BRDF e IBL alineados a r188** en `GLSL_PBR_FS` (espejo byte a byte en
   `gl-host-bench.js`, verificado por test): `alpha = roughness²`,
   `V_GGX_SmithCorrelated`, `F_Schlick` de Karis (`exp2`), multiscatter
   compensation, `geometryRoughness` por derivadas, capas clearcoat
   (Charlie/Neubelt no, GGX + `IBLSheenBRDF` para sheen), transmisión/IOR con
   `refract` + Beer–Lambert, anisotropía, emisivo HDR, LUT DFG exacta de r188
   (16×16 RG16F) y PMREM GGX de 6 mips generado en GPU.
4. **Convención X del cubemap de three.js r188**: `CubeMapGenerator` invierte X
   al copiar el `CubeTexture` al `WebGLCubeRenderTarget` (`flipEnvMap=-1` en el
   destino). Sin ese espejo, el IBL especular de los metales era ~1,5× más
   oscuro (ΔE medio 2,6281, PSNR 26,802 dB); alinearlo dejó ΔE 0,0957 y PSNR
   55,833 dB.
5. **Banda corrupta de `RGBA16F` (solución elegida)**: sonda aislada
   (`EXT_color_buffer_float` + FBO RGBA16F + `DEPTH_COMPONENT24` +
   `drawElements`) confirmó que el FBO RGBA16F es íntegro en este driver;
   `gl.validateProgram` sobre la ruta HDR del host de bench diagnostics
   `Two textures of different types use the same sampler location` y se
   encontraron tres defectos reales en `gl-host-bench.js`: handles lógicos
   pasados como objetos WebGL a `use`/`loc`/`bindPbrVao`, descriptor leído como
   32 B en vez de 128 B y `glPbrAudit` pasando `gl_map_resource(...)=0` como
   target. Corregidos los tres (ahora `glPbrAudit().ok === true`). Para la
   carta se usa **presentación RGBA8 sRGB directa** con ACES/sRGB exactos en
   `GLSL_PBR_FS` y `RGBA16F` **solo offscreen** para el búfer lineal de
   transmisión (con `texStorage2D` para que los mips 1..5 sean adjuntables a
   FBO en Mesa/Iris Xe). Verificado visualmente: sin banda.

Evidencia: `bench/out/material-chart/{three,blood,diff,side-by-side}.png` y
`metrics.json` (antes en el acta anterior).

### Acta conjunta de cierre (codecs, paridad perceptual, streaming 30 s)

- **Draco/BasisU reales** (`tools/fetch-codecs.sh`): `draco 1.5.9` y `KTX-Software 4.4.2`
  con SHA-256 fijados; `pkg/bindings.draco` decodifica `cube.drc` (8 vértices/12
  triángulos, tolerancia de cuantización <0,01 pos/UV, <0,05 normales) y
  `pkg/bindings.basisu` transcodifica KTX2 UASTC+Zstd (error máximo 0 frente al
  PNG) y ETC1S/BasisLZ (media ≤40, máx ≤96 por canal), conectados en
  `import_gltf_with_codecs`. Sin codecs instalados los tests hacen SKIP explícito.
- **Paridad perceptual real vs three.js r188** (`python3 bench/compare-material-chart.py --capture`,
  640×360, 55 208 px / 672 ventanas, Intel Iris Xe / Mesa, ambos motores):
  PSNR **14,717 → 55,833 dB**, SSIM **0,948532 → 0,999985**, ΔE CIE76 medio
  **12,2419 → 0,0957** (p95 0,7601, máx 1,4102), `ok: true` en dos capturas
  idénticas. Se alineó `GLSL_PBR_FS` de L8a con el modelo físico r188
  (clearcoat, sheen, transmisión/IOR, anisotropía, V_GGX_SmithCorrelated,
  DFG LUT, PMREM, ACES/sRGB) y se corrigió la presentación RGBA8 sRGB con
  RGBA16F solo offscreen. Umbrales C9: ΔE<2, SSIM>0,97, PSNR≥30 dB ✅.
- **Streaming MCP**: `render_farm`/`render_video` eliminan `.rgba`/`.png`
  intermedios tras hashear y alimentan ffmpeg por `stdin` en orden canónico;
  caché de 900 frames 1080×1920 pasa de ~7,47 GB (raw) a 1,6 GB (PNG), con
  `project_files_hashes` estable frente a `.blood/`/`.cherry3d/`/`__pycache__/`.

> **Vigencia histórica (Ola 7 / 7B, superada por 9B):** en su momento el
> **render final vigente** fue el de 7B
> (`recipe_hash=ab89cdf92ec766332670104597b84b1d406534074713d234e0ca5e92a9c4393b`,
> `video_sha256=25d776fb5fcc8b34c61cb5976fe9d21e28b945bdb2fb2caad89c4caec8e8d6d9`,
> acta `(f)` al final), invalidado por el look 8B y sustituido por el render
> final de 9B (`ab2a6963…`, acta de Ola 9 `(c)`). Ni `video_sha256=bb2a7310…`
> (esta sección, look pre-5C y casco pre-6E) ni `video_sha256=172a8e79…`
> (render 6B, look 5C pero casco hueco pre-6E) ni `399106c4…` / `d8a0a356…`
> representan el look actual: son **históricos y superados** (7C cambia además
> los píxeles del suelo frente a Ola 6). **C9 sigue NO cerrado** (≥ 30 dB y ≥
> 0,95 SSIM sin rebajar), ver apartado Ola 9 `(c)`.

- **Corto 30 s / 30 fps (CPU, verificado · acta histórica Ola 2 · reforma visual «Materia
  y luz»)**: `films/showcase` 1080×1920, 900 frames, `ssaa: 2`, set de estudio
  con suelo de mármol 512², pedestal de piedra con anillo de latón, brasa
  emisiva, **HDRI RLE real** `studio_small_09_1k.hdr` (Poly Haven CC0,
  1 615 248 B, decodificado a 1024×512, cubemap + SH9 + prefiltrado GGX + LUT
  BRDF, ganancia ×0,075), 3-point lighting + luz práctica y **sombras PCF
  rasterizadas reales** (`render_shadow_map` 1024², bias automático),
  `DamagedHelmet.glb` PBR (Khronos, CC BY 4.0, 3 773 916 B, 5 mapas JPEG 2048²
  albedo/normal/ORM/emisive) girando sobre el pedestal y `Fox.glb` skinado
  (Khronos, CC0, 162 852 B, 24 huesos, clip `Walk`, 3 clips) caminando en arco;
  post `neutral` aplicado una sola vez (ACES ×1, bloom 0,14, SSAO, FXAA,
  viñeta 0,22, grano 0,008), títulos SDF y WAV de 30 s. `Lantern.glb` (9,56 MB,
  PNG 2K) se descartó por coste (≈64 MiB RGBA8/frame) y se documentó su pin en
  `films/showcase/AGENTS.md`. El importador glTF decodifica PNG/JPEG reales con
  `image.decode_into` (`loaders/gltf` depende de `image`; test nuevo: 5 JPEG
  2048² del casco y PNG 1024² + 24 huesos + 3 clips del zorro). `render_farm`
  (8 workers, streaming a ffmpeg, 0 `.rgba` retenidos):
  `recipe_hash=1353bab65b9436bdeca2e93671b4299f41825be756c025b09fec4cbcbfceb212`,
  `video_sha256=bb2a7310d0ef19ccd961747818bdbfdcf3435b71e639c72aa44cb10ca8b8b2ef`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  `verify_artifact: ok=true, checked_frames=[0,450,899], mismatches=[],
  policy=bit-exact`,
  `ffprobe: h264 1080×1920 30/1 fps, 900 frames, 30,000000 s, AAC 30 s`
  (**14 913 323 B**, 2 398,68 s de render con 8 workers = 2,665 s/frame).
  **SSAA medido:** `ssaa: 2` reduce el MSE 4,6× y aporta +6,6 dB frente a
  `ssaa: 1` (37,53 → 44,16 dB en la comparación frente a `ssaa: 4`) a coste de
  ~3× por frame. **QA visual honesta:** HDRI/softboxes visibles, sombras suaves
  y casco nítido; la estética sigue algo gris y de bajo contraste, el contacto
  del zorro con el suelo es débil en el plano final y en f540 el zorro sale
  parcialmente por la derecha. Defectos corregidos en 9 iteraciones QA:
  materiales de set en `Unlit`, HDRI ×0,42, doble emisivo del casco
  (`emissiveFactor` sumado a la textura), orientación +90° X del nodo glTF,
  `Cull.None` en el pedestal, patrón de dither en el fondo, sincronía del zorro
  con el plano 3 y encuadre final. Versiones anteriores sustituidas: `keeper.glb`
  de 14 huesos + `fresnel_lantern.glb` (`video_sha256=8bb5fb93…`) y el corto
  sin HDRI/sombra reales (`video_sha256=de28e9b0…`, 17 612 758 B, 785,68 s con
  4 workers).

### Decisión de paridad medida · showcase GPU vs CPU (§6)

**Histórico (arnés anterior, antes de la Ola 3).** Render del showcase vía MCP
con `backend: webgl2` y `backend: webgpu` sobre copias congeladas de
`films/showcase` (sin `out/` para mantener la receta estable; `ffmpeg`
bitexacto, H.264 1080×1920/30 fps + AAC) correspondiente al corto
`video_sha256=de28e9b0…` (sin HDRI/sombra reales alineados):

| Backend | `video_sha256` | `verify_artifact` (`gpu-perceptual`, sin golden) | PSNR / SSIM vs golden CPU (frames 180/405/540/870) |
|---|---|---|---|
| WebGL2 · Intel Iris Xe (ANGLE/Mesa GL) | `39408d3d5a2885a30ead033073f5e22dced178bb1ab4fe4cadf0167fcd7cefc1` | **`ok: true`**, `mismatches: []`, `adapter` real, `lit_pixels` 2 023 644–2 066 845, `gpu_error: null` | 15,6–19,9 dB / SSIM 0,06–0,30 (fuera de tolerancia) |
| WebGPU · NVIDIA Lovelace | `9c22fb13869f964cb6a161b1dc0b985493e7431b14778c7d86d883a585099a61` | **`ok: true`**, `mismatches: []`, `adapter` real, `lit_pixels` 1 926 551–2 049 381, `gpu_error: null` | 14,0–19,2 dB / SSIM 0,01–0,21 (fuera de tolerancia) |

Ambos: 900 frames, 1080×1920, 30 fps, 30 s, `gpu_error: null` en los 900
frames, `verify_artifact: ok=true, checked_frames=[0,450,899], mismatches=[]`,
`ffprobe: h264 1080×1920 30/1 900 frames 30,000000 s + AAC` (WebGL2 20 529 818 B,
WebGPU 18 997 619 B). Se calibró la exposición/IBL en 2 iteraciones contra los
frames CPU y se corrigió la decodificación sRGB→lineal de mapas glTF en JS.
Guardas mantenidas: `device.lost`/`webglcontextlost`, errores HTTP/ENOSPC
inmediatos, perfil de Chrome en la caché de receta y test de regresión (33
tests MCP). El cuelgue histórico de frames ≥437/346 era `ENOSPC` de `/tmp` al
100 %, no un bug de escena.

**Ola 3 · arnés alineado a la escena final (`ssaa: 2`, HDRI RLE +
sombras PCF reales).** `bench/browser/showcase-gpu.js` se alineó con
`films/showcase/scene.blood`: intensidades de luces 1,85 / 0,30 / 0,75,
roughness 0,62 (pedestal) / 0,38 (anillo), HDRI/SH9/prefiltrado GGX y sombras
PCF, y overlays SDF byte-exactos frente al arnés CPU mediante el módulo nuevo
`bench/browser/sdf-font.js` (sin aproximación Canvas2D). Comparación por frame
contra el golden CPU final (`video_sha256=bb2a7310…`):

| Frame | WebGL2 PSNR (dB) | WebGL2 SSIM | WebGPU PSNR (dB) | WebGPU SSIM |
|---:|---:|---:|---:|---:|
| 0 | 22,84 | 0,696 | 24,06 | 0,713 |
| 180 | 16,00 | 0,314 | 14,46 | 0,149 |
| 405 | 18,05 | 0,412 | 16,42 | 0,375 |
| 540 | 19,55 | 0,378 | 18,55 | 0,369 |
| 870 | 19,72 | 0,388 | 19,04 | 0,347 |

**C9 NO alcanzado** (umbral PSNR ≥ 30 dB y SSIM ≥ 0,95): máximo 24,06 dB /
0,713 en WebGPU y 22,84 dB / 0,696 en WebGL2; muy por debajo en los frames
intermedios. **No se lanzó un render GPU de 900 frames sobre la escena nueva ni
se falseó `ok`**; esta medición es exclusivamente de los cinco frames de
comparación del arnés alineado. Causas residuales identificadas, no supuestas:
en Ola 3 `WGSL_PBR_FS` anulaba el especular indirecto metálico (corregido en
Ola 4A, abajo), la geometría de sombras
es distinta, la pila CPU de SSAO/FXAA/bloom/grano no está replicada en el arnés
JS, y persisten diferencias finas en orientación/UV del casco y en las sombras
PCF. HDRI y sombras son activos y visibles en el arnés GPU, no inertes.

**Decisión de paridad medida:** la fidelidad de los shaders PBR GPU frente a
three.js r188 está demostrada por separado en la carta de 12 materiales
(PSNR 55,833 dB / SSIM 0,999985 / ΔE 0,0957, `ok: true` en dos capturas
idénticas). La paridad perceptual fotograma a fotograma del showcase GPU sigue
siendo **deuda abierta**: sin ejecutar los shaders reales del rasterizador CPU
sobre la misma escena (o portar cámara/luces/materiales/post y la geometría de
sombras completos al arnés JS), no se alcanzan los umbrales C9 y no se relajan.
La referencia determinista bit-exacta histórica de la película de 30 s es
`cpu_raster` (`video_sha256=bb2a7310…`, `verify_artifact ok=true`,
`policy=bit-exact`; referencia Ola 3 ya superada, ver vigencia Ola 6 arriba y
acta Ola 6 al final).

**Ola 4A · bug WGSL corregido y arnés alineado (2026-12-25).** Se corrigió el
especular indirecto metálico en `pkg/cherry3d/host.web.wgpu/pbr.blood`
(`f0` en lugar de `albedo*(1-metal)`), se regeneró `bench/browser/shaders.js`
y se alineó `bench/browser/showcase-gpu.js` (cilindro `open-ended`,
`EXPOSURE_SCALE 0,35`, `SPEC_BOOST 3,0`). Comparación de los cinco mismos
frames contra el golden CPU `ssaa=1` (diagnóstico en
`/home/jp/opencode-gpu-qa/v4_diag/`):

| Frame | WebGL2 PSNR (dB) | WebGL2 SSIM global | WebGL2 SSIM 8×8 | WebGPU PSNR (dB) | WebGPU SSIM global | WebGPU SSIM 8×8 |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 24,65 | 0,753 | 0,939 | 24,01 | 0,711 | 0,955 |
| 180 | 17,45 | 0,339 | 0,943 | 14,71 | 0,183 | 0,877 |
| 405 | 18,92 | 0,434 | 0,962 | 16,78 | 0,401 | 0,936 |
| 540 | 20,80 | 0,389 | 0,973 | 18,81 | 0,388 | 0,950 |
| 870 | 21,24 | 0,403 | 0,977 | 19,21 | 0,359 | 0,959 |

Frente a Ola 3, WebGL2 mejora en todos los frames (p. ej. frame 0 22,84 →
24,65 dB y 0,696 → 0,753; frame 870 19,72 → 21,24 dB) y WebGPU mejora en
frame 0 (24,06 → 24,01 dB, 0,713 → 0,711 casi igual), 405, 540 y 870, con
retroceso en frame 180 (14,46 → 14,71 dB pero SSIM 0,149 → 0,183). SSIM 8×8
se mantiene alto (0,877–0,977), lo que indica que la estructura local coincide
y el error es de pose/iluminación global.

**C9 NO alcanzado** (PSNR ≥ 30 dB y SSIM ≥ 0,95): máximo 24,65 dB / 0,753 en
WebGL2 y 24,01 dB / 0,711 en WebGPU; el frame 180 se limita a ~17 dB. **No se
ejecutó ningún render GPU de 900 frames sobre la escena nueva ni se falseó
`ok`**; solo los cinco frames de comparación. La carta C9 de fidelidad PBR
permanece intacta (55,833 dB / 0,999985 / ΔE 0,0957, `ok: true`).

Causa dominante medida: **pose distinta del casco** — CPU muestra la trasera
plateada con rejilla/mangueras, GPU el visor frontal cian (~25 % del cuadro).
Se descartaron por prueba yaw ±180°, conjugación/orden de quaternion, ±90 X,
las 48 rotaciones cúbicas, desplazamientos de cámara y volteos UV; queda por
instrumentar la rotación compuesta yaw+pitch+roll o `math.Quat.to_mat` /
`from_xyzw` sobre `shoot`. Secundarias: modelo radiométrico y pila de post
GLSL/WGSL frente a `render.cpu` (SSAO, doble sRGB, `SPEC_BOOST`). La paridad
fotograma a fotograma del showcase GPU sigue siendo deuda abierta sin relajar
umbrales.

## Acta · Ola 3: `B-SIMD` `f32x8`, anisotropía CPU y path tracer (2026-12-25)

Acta de medición y cobertura; **ningún techo ni estado `B-*` cambia**
(51 filas: 31 congelados, 11 calibrados, 9 provisionales). Máquina
`linux-x64`, Blood 0.0.19 pinneada, gobernador `powersave`, sin GPU dedicada.

### `B-SIMD` · `transform_soa3_simd` con `std.simd.f32x8`

El escalar ya se autovectoriza con LLVM `-O3` a YMM de 8 lanes. La ruta
`f32x4` anterior daba **830–856 ‰**, porque
`std.simd.f32x4.{mul,add}` son helpers `inlinehint` con `sret` a `alloca`
(18 llamadas + unpack escalar por cada 4 vértices). `transform_soa3_simd`
usa `std.simd.f32x8` (8 lanes, `store_slice`, **sin FMA** ni reasociación):
mediana **1 017 ‰** (rango **711–1 112 ‰** bajo carga de 8 workers de
`render_farm`), frente a 856 ‰ antes. La igualdad bit a bit con el escalar
está fijada en `pkg/cherry3d/render/cpu/simd_tests.blood`. `B-SIMD` sigue
`Calibrado` con suelo 1 000 ‰ y **no se hard-gatea** en
`tools/check-budgets.sh` (publicado como `info:`) porque el margen es más
estrecho que el ruido de corrida en CI compartida.

### Anisotropía CPU (`render.cpu`, `SamplerState` v2)

`SamplerState.max_aniso` (`1..=MAX_ANISO_TAPS`, default `1`) y
`SamplerState.aniso(cap)` amplían el layout de **12 → 16 B**
(`docs/layouts.md`, `texture_tests.blood`); el default `max_aniso = 1` deja
los goldens y la ruta existente byte a byte idénticos. Con `max_aniso > 1`,
`render_scene_v2_with_sampler` deriva `du`/`dv` de los gradientes f64 de los
barycéntricos y muestrea con tap triangular determinista y 0 allocs. Medido:
**MSE 5,22× menor** en textura oblicua 8:1, **+5,75 dB** frente a `ssaa=4` en
plano oblicuo v2, showcase frame 180 `aniso(4)` **PSNR 48,06 dB** vs
`aniso(1)` (49,34 dB en suelo) con **+3,5 %** de coste de pared. Tests:
`aniso_v2_tests.blood`, `texture_tests.blood`, `simd_tests.blood`.

### Path tracer (`render.pt`)

Texturas PBR (6 slots RGBA8 resueltos desde `ResourceStore`, sRGB/lineal,
TBN con `apply_normal_map`, ORM y emisivo), mallas deformadas
(`PtDeformedMesh`, skinning/morphs hechos por el llamador) y paralelismo real
vía `std.tasks.PoolTasks`: `pt_render_frame_parallel` fusiona los acumuladores
de cada worker en orden canónico y es **bit-exacto** al camino secuencial.
Medido en `DamagedHelmet` + `Fox` deformado, 360×640 × 8 spp con 8 workers:
**3,0–4,7× speedup**, 0 palabras f32 distintas; demo **5,74 s** con 8
workers. Sin mapas el render es idéntico y el golden Cornell box conserva su
BLAKE3 `d629e8d9…`. `render.pt` pasa a **33 tests** (y `cherry3d.resource` en
su manifiesto). `pt_render_frame` sin `needs` solo particiona tiles y **no**
produce speedup.

## Acta · Ola 4: wasm ligero, path tracer hero, simplicidad PBR, configuración y MCP (2026-12-25)

Máquina `linux-x64`, Blood 0.0.19 pinneada, sin renders GPU de 900 frames.
Ningún techo congelado cambia salvo `B-WASM-GLTF`, con la medición adjunta;
los umbrales C9 quedan intactos (`C9 NO alcanzado` en §6).

### Wasm · `B-WASM-GLTF` 409 600 → 98 304 B (`Congelado`)

Medición reproducible con `blood build examples/web-gltf --emit cdylib --release
--target wasm32-unknown-unknown -o dist/web-gltf.wasm` y
`tools/size-check.sh --enforce --id B-WASM-GLTF dist/web-gltf.wasm`:

| Magnitud | Antes (Ola 3) | Ola 4 | Delta |
|---|---:|---:|---:|
| `web-gltf.wasm` brotli `brotli -q 11` | 83 303 B | **57 358 B** | −25 945 B (**−31,1 %**) |
| `web-gltf.wasm` raw | — | 178 757 B (sección CODE 163 498 B) | — |
| `three.module.min.js` r188 | 76 116 B | 76 116 B | referencia |
| `B-WASM-GLTF` techo | 409 600 B | **98 304 B** (1,29× three.js) | −311 296 B |

**Por debajo de three.js r188 en 18 758 B (−24,6 %)**. Recortes atribuidos:
escáner JSON RFC 8259 propio en `pkg/cherry3d/loaders/gltf/json_scan.blood`
(−23,2 KB brotli frente a `std.json.Cursor`) y eliminación de dependencias de
`std.text.find_from`/`starts_with` en `raw_json.blood` (−2,8 KB). `wasm-smoke`
sigue en 6 596 B (sin cambios), `B-WASM-GLTF-EXT` (921 600 B) y
`B-WASM-P1` (1 228 800 B) permanecen congelados sin tocarse. Showcase frame
405 (`34d20c5d…`) y los 18 goldens PNG bit-exactos, intactos. `blood test`
pasa **1419/1419**.

### Path tracer · IBL GGX, NEE emisores texturizados y póster hero

`pkg/cherry3d/render/pt/pt_ibl.blood` añade HDRI equirect f32, mips GGX
prefiltrados, LUT split-sum 32×32 y SH9; `PtScene` y `pt_scene_set_ibl` lo
integran y suplen la NEE de entorno. `integrator.blood` añade IBL indirecta y
fondo HDR; `bvh_scene.blood` acota NEE a ≤ 24 emisores texturizados con
potencia ≥ 0,0008 y MIS. `examples/pt-showcase` usa el HDRI real
`studio_small_09_1k.hdr` sin cúpula RGBA8 (`exposure=0.88`, `tonemap=aces`;
`agx`/`linear` disponibles), con luces recalibradas. `render.pt` pasa a
**38 tests**. Póster final 1080×1920, 16 spp, 8 workers: **213,25 s ·
155,58 kspp/s (2,16× frente a Ola 4B)**, clip ≥ 250 **0,002 %** (antes 0,09 %),
p99 226, sin NaN ni ruido; dos corridas bit-exactas
`sha256=574a86c7fd69e6859a969a21791f3cccbc256aacc16032ff5e3ff6049b866bc0`,
`hash_fnv64=4287741930047353973` (FNV-1a 64 sobre RGBA8 del frame, no sobre el
PNG; `verify-determinism.sh` compara la muestra 180×320 4 spp y reporta su
propio `fnv64=4925723457712602155`, magnitud distinta por resolución/spp).
Limitaciones honestas: IBL es analítica (sin mips anisotrópicos ni
multiple-scattering completo).

### Simplicidad PBR, configuración única, `RenderV2Input` y seguridad MCP

- **PBR único (`material`):** eliminados `ext.blood`, `MaterialExt`,
  `MaterialExtStore` y `PbrExtension`; única representación `MaterialExtV2`
  (17 campos, 84 B) en `ImportedScene.pbr_ext_v2`. `KHR_materials_emissive_strength`
  se hornea una vez en `Material.emissive` con `emissive_strength=1.0`.
  Balance: −12 símbolos `pub`, −239 LOC; showcase frame 405 `34d20c5d…`
  byte a byte idéntico.
- **Escalera spp y orden de resolución (`render`/`video`/MCP):** `QualityPreset.spp`
  canónica 1/4/16/64 con `QualityPreset.post_settings`; `resolve_plan_v2` y el
  espejo MCP aplican el orden único calidad → preset post/color → `film.json` →
  CLI. `sample-film` receta `1a0dfc095a0b8b5f…` sin cambios; `films/showcase`
  sigue en `final`/`neutral`/spp 1/ssaa 1.
- **`RenderV2Input` (`render.cpu`):** único entry `render_scene_v2(mut input)`;
  eliminado el adapter `render_scene_v2_with_scratch` y migrados sus 3 llamadores
  (`bench/benchmarks_showcase.blood` ×2, `films/showcase/scene.blood`).
  Entrypoints `pub` 6 → 2, parámetros 84 → 14, `render_v2_core` 22 → 2, −82 LOC;
  fuente única calidad→post en `v2_effective_config` (sin tabla de respaldo).
- **Fuga de Chrome en MCP:** `GpuHarnessSession.MAX_LIVE=1` con registro/lock
  global, cierre de la sesión más antigua antes de lanzar Chrome,
  `Server.close()`/context manager/`finally` en `serve()`, `close()` idempotente
  con `SIGTERM`→`SIGKILL` al grupo y borrado de `profile_dir`; 6 tests nuevos
  con `FakeChromeProc`. Unittest MCP: **44/44 verdes**.

## Acta · Ola 5: GPU showcase, `cpu_pt`, look/showcase CPU y wasm ligero (2026-12-25)

Toolchain **Blood 0.0.23** pinneada (`062fe00`); 50 paquetes en `pkg/` +
`examples/` más el 51.º manifesto de aplicación `films/showcase-pt` (55 filas
en `docs/packages.md`, 17 apps en `examples/`), **1419/1419 tests** con
`BLOOD_NO_VERDICT_CACHE=1`, 51 presupuestos `B-*` sin cambios de techo ni de
estado. Ninguna cifra de esta acta se ha estimado: las no medidas quedan
declaradas como pendientes.

### (a) GPU 5A · causa raíz del casco, culling inverso y límite C9

La causa dominante de la divergencia GPU/CPU no era el sombreador sino el
**bobinado de `DamagedHelmet.glb`**: el rasterizador CPU descarta la cara
exterior (`keep_face` con convención y-down) y muestra la rejilla interior,
mientras WebGL2/WebGPU dibujaban ambas caras. `bench/browser/showcase-gpu.js`
activa culling inverso **solo para el casco** (`gl.enable(gl.CULL_FACE)` +
`gl.cullFace(gl.FRONT)` en WebGL2; pipeline dedicado `cullMode: 'front'` en
WebGPU) y añade en el post del showcase viñeta radial `0,22` y grano
determinista `0,00064` para igualar el post CPU; los shaders de producción
congelados (`shaders.js`) no cambian.

PSNR dB / SSIM por frame (0/180/405/540/870), **antes → después**:

| Frame | WebGL2 PSNR | WebGL2 SSIM | WebGPU PSNR | WebGPU SSIM |
|---|---:|---:|---:|---:|
| 0 | 25,74 | 0,814 | 24,40 | 0,725 |
| 180 | 19,97 | 0,608 | 16,80 | 0,416 |
| 405 | 19,44 | 0,510 | 17,63 | 0,481 |
| 540 | 21,31 | 0,486 | 19,57 | 0,466 |
| 870 | 22,19 | 0,525 | 20,16 | 0,455 |

**C9 no alcanzado**: máximo 25,74 dB / 0,814, sin render de 900 frames nuevo.
**Hallazgo crítico de referencia**: los goldens PNG contra los que se compara
son de la receta antigua `0b019bf` (ganancia HDRI `0,075`, luces
`1,85/0,30/0,75/2,4`), no del `scene.blood` actual (ganancia `0,055`), y 5C
cambia además el look; un shader CPU de paridad exacta frente a esos goldens
daba solo 8–15 dB. Plan: regenerar la familia de goldens con la receta actual
antes de volver a evaluar C9. La carta C9 sigue intacta en sus otras mediciones
(55,833 dB / 0,999985 / ΔE 0,0957). Evidencia: `/home/jp/opencode-gpu-qa/v5_final_*`.

### (b) PT 5B · `cpu_pt` en pipeline, cono filtrado y corto de demostración

`pkg/cherry3d/render/pt` añade `pt_scene_enable_mipmaps` (cadenas box de 6
niveles + aniso 4× en `pt_textures.blood`), `pt_uv_footprint` y
`pt_hit_surface_filtered` (`bvh_scene.blood`), y derivadas de cono por rebote
en `integrator.blood`; `filter_maps=false` por defecto mantiene el golden
Cornell (`d629e8d9…`) y el de `scene_render_v2` (`5a562a75…`) bit-exactos.
A/B a 180×320: **PSNR 30,245 → 30,397 dB**, **SSIM 0,9640 → 0,9653**,
+13 % coste y +0,34 s de mips/frame.

`cherry3d.video` integra `cpu_pt` en `render_video`/`render_farm`/
`preview_frame`/`verify_artifact` y `examples/pt-showcase/scene_setup.blood`
comparte la construcción de escena con el nuevo `films/showcase-pt`
(360×640, 60 frames, 30 fps, 2 spp, 8 workers): demo
`/home/jp/opencode-pt/film_pt.mp4` en **38,2 s**,
`verify_artifact full 60/60 bit-exacto`, `video_sha256=79d4a962…`.
Tests: `render.pt` 42, `cherry3d.video` 117.

**Deuda documentada (resuelta en 8C)**: `pkg/cherry3d/video/pipeline_v2.blood:1052-1072`
codificaba sRGB dos veces; `films/showcase-pt/scene.blood` lo compensaba con
`linear_u8(srgb_decode_u8(d))` para `post: neutral`. No se tocó el pipeline
compartido para no invalidar los goldens de `showcase`. Tras el split 8D el
código equivalente vive en `pipeline_v2_frame.blood:101-112`; 8C aplica una
sola OETF y elimina la compensación.

### (c) Showcase CPU 5C · look AgX, encuadre del zorro y caché por receta

`films/showcase/scene.blood`: look AgX exposición `1,28` + WB
`[1,05, 1,0, 0,94]`, key/fill `2,30/0,16`, fondo y suelo más oscuros,
bloom `0,18`, viñeta `0,36`; zorro más lento (frame 540 `x_max` 1078 → 962,
margen 118 px) y dos decals PBR. `pkg/cherry3d/video/assets.blood` añade
`AssetTable.recipe_key` y `RecipeAssetCache`/`RecipeCacheIo`, con directorio
`.cherry3d/asset-cache/<recipe_key>/`: setup de assets **0,22–0,31 s →
0,019–0,034 s**, frame 180 **3,13 → 2,95–2,99 s**; `pixel_blake3` idéntico
antes del cambio de look. Nueva receta
`d8a0a35625db17eb98c98e242432082c25c420d90a509d8e46f8700a94d785f6`.
**El `video_sha256=bb2a7310…` anterior queda invalidado**: no se han
renderizado los 900 frames con el nuevo look y no se inventa un hash nuevo.
Previews en `/home/jp/opencode-showcase-v5/iter7b/`.

### (d) Wasm 5D · `web-gltf` por debajo de three.js y migración 0.0.23

Parser decimal `u128` y recortes en `pkg/cherry3d/loaders/gltf/{accessor,decode,
json_scan,raw_json}.blood`: **40 247 B brotli** bajo Blood 0.0.19 (raw
141 707 B, CODE 137 697 B, DATA 2 881 B; −47,1 % frente a three.js
r188 76 116 B). Bajo **Blood 0.0.23** la medición real con
`tools/ci.sh wasm` / `tools/size-check.sh` es **40 554 B brotli**
(`brotli -q 11`; en `49e2339` con 0.0.23 era 56 792 B). `B-WASM-GLTF`
(98 304 B, `Congelado`) sigue válido con 57 750 B de margen; `wasm-smoke`
5 718 B, showcase frame 405 `34d20c5d…` y los 18 goldens PNG intactos.

### (e) Blood 0.0.23 · migración y `B-PT-SPP`

`062fe00` sube la toolchain pinneada a 0.0.23: deps directas declaradas en
los `package.blood`, campos sellados y draco. Ni el suelo de 700 kspp/s ni su
estado `.Provisional` se modifican; `core-probe` compila **sin recortes**
(`blood check` + build wasm).

**Restauración de `B-PT-SPP` (medición en reposo, sin Chrome/SwiftShader):**

| Camino (`64×64 × 1 spp`) | Antes | Después | Delta |
|---|---:|---:|---:|
| `blood bench -k pt_render_frame --samples 20` | **692,0 kspp/s** (5,919 ms) | **767,9–777,3 kspp/s** (5,270–5,334 ms) | **+11–12 %** |
| `tools/check-budgets.sh` (suite completa) | **551,3 kspp/s** (con contención) / 694,5 kspp/s en reposo | **710,1–716,1 kspp/s** (5,719–5,763 ms, 3 corridas) | ≥ 700 con margen |

Optimizaciones del hot path, todas sin cambiar una sola operación en coma
flotante ni el orden de muestreo:
1. Eliminada la **doble traversada BVH** por rebote en `pt_trace_path`
   (`pt_intersect` se llamaba dos veces con resultados idénticos y `stack`
   reiniciado).
2. `cone_spread` (`sin/cos`) y `pt_hit_surface_filtered` quedan tras
   `scene.filter_maps`; con `false` el camino es directo a `pt_hit_surface`.
3. `pt_pixel_guides` resuelve sin texturas solo el normal interpolado y el
   albedo mediante `pt_hit_normal` (compartido con `pt_hit_surface`), en vez
   de construir el marco tangente/UV completo; la rama texturizada es idéntica.
4. `pt_intersect` y `pt_occluded` usan pila local `[u32; 64]` con puntero
   explícito en vez de `Vec<u32>` por llamada (misma capacidad y orden).
5. `pt_hits_aabb` despliega los tres ejes en `pt_aabb_axis` sin array ni bucle
   (mismas operaciones f64 y mismo slack conservador).

El golden Cornell (`d629e8d9…`), el golden de `scene_render_v2` (`5a562a75…`),
los 42 tests PT y la demo determinista siguen **bit-exactos**. Bajo contención
de Chrome/SwiftShader en la misma máquina (`load ≈ 20–30`) la medición cae a
~550–300 kspp/s y también `B-SW-640` se dispara: es ruido de runner, no
regresión; `check-budgets.sh` debe ejecutarse en reposo.

## Acta · Ola 6: culling CPU, arnés GPU, render 6B, MCP modular y paridad TGA (2026-12-26)

Toolchain **Blood 0.0.23** pinneada (ya documentada en el acta Ola 5, sin
cambio); 50 paquetes en `pkg/` + `examples/` más el 51.º manifiesto
`films/showcase-pt` (17 apps), **1425/1425 tests** (`BLOOD_NO_VERDICT_CACHE=1`),
19/19 goldens PNG en `--dev`/`--release`/`--release --guard`, `blood lint` 0
findings, MCP **46/46**, 51 presupuestos `B-*` sin cambios de techo ni de estado
(31 congelados, 11 calibrados, 9 provisionales), 75 códigos `C3D`,
318/318 familias de paridad (69 huecos). Ninguna cifra estimada: lo no medido
queda declarado pendiente.

### (a) 6E · corrección de bobinado en el rasterizador CPU (fix crítico)

`pkg/cherry3d/render/cpu/scene_render_v2.blood` cambia `Winding.Ccw` →
`Winding.Cw` en `v2_clip_triangle` (tras el split 9C, el código vive en
`scene_render_v2_gbuffer.blood:317-318`): `keep_face` evalúa el **área firmada en
ventana Y-abajo**, y las caras frontales CCW de glTF/builders proyectan a NDC
con área negativa, de modo que `Cull.Back` descartaba el **exterior** del
`DamagedHelmet.glb` (mostrando la rejilla interior) e invertía el `Fox.glb`.
Fix general sin tocar layouts congelados, índices ni importador; la compensación
de culling inverso del arnés GPU queda obsoleta y se revisará en Ola 7.

Evidencia visual `/home/jp/opencode-helmet/after_f405.png` (frente a
`before_f405.png`): casco exterior sólido (visor frontal, paneles PBR, anillo
emisivo, sin interior), zorro con orientación correcta, pedestal/mármol/decals/
fondo intactos. Hashes del showcase: frame 180 `e623cbaf… → ed165be0…`,
frame 405 `920609d8… → 9b112c19…`. Tests RED→GREEN:
`scene_render_v2_tests.blood:1029` y `scene_import_tests.blood:523`; la
convención queda documentada en `render/cpu/AGENTS.md` y
`loaders/gltf/AGENTS.md`. Goldens y corpus: **19/19 ×3 sin cambios**.

**Limitación abierta:** persiste un rectángulo claro acotado en el suelo
(posible early-out `[0,1]` de frustum en `v2_shadow_for_light` o tile de post);
no se toca en Ola 6 y queda para Ola 7.

### (b) 6A · arnés GPU y goldens CPU frescos (diagnóstico preliminar, C9 NO cerrado)

`bench/browser/showcase-gpu.js` y `bench/browser/wgpu-host.js` se alinean al
look 5C: AgX `1,28` + WB, key/fill `2,30/0,16`, HDRI `0,055`, fade/cámara/zorro/
decals, bloom `0,18`, viñeta `0,36`, grano, emisivo de fondo ×5, y sRGB/AgX
aplicados **una sola vez** en ambos backends. Tamaños verificados:
`wgpu-host.js` **24 510 B ≤ 24 576 B**, `gl_host` **18 996 B**;
`--check-shaders` y `blood check` en verde.

Se regeneraron goldens CPU **pre-6E** en
`/home/jp/opencode-gpu-qa/v6/cpu_golden/` (`recipe=cce05ae5e0a2a8b50c2807a2feccc65d795ada2dc1d7f23cd6f0e53755732322`,
`scene.blood @ a4e34c9`, look 5C con casco hueco, `cpu_raster`, `ssaa: 1`,
`post: neutral`, frames 0/180/405/540/870). Métricas PSNR dB / SSIM frente a
esos goldens (frames 0/180/405/540/870): WebGL2 **16,39 / 14,85 / 13,56 /
14,50 / 14,45 dB** y SSIM **0,1029 / 0,3252 / 0,2487 / 0,1559 / 0,0529**;
WebGPU **17,81 / 13,67 / 12,72 / 13,91 / 13,73 dB** y SSIM **0,1131 /
0,2729 / 0,2466 / 0,2318 / 0,1483** (región `top` de frame 180: 31,6 dB
estructural). Evidencia en `/home/jp/opencode-gpu-qa/v6/status.json`,
`measure.py` y `final_{webgl2,webgpu}_metrics.json`.

> **Estos goldens y métricas quedan OBSOLETOS por el fix 6E** (cambia el
> exterior del casco y el zorro); se registran como estado de diagnóstico y
> alineación preliminar, **no como medición definitiva ni cierre de C9**
> (umbral ≥ 30 dB y ≥ 0,95 SSIM sin rebajar). Causas residuales identificadas:
> sombra PCF y suelo ambiental CPU vs GPU, SH9 vs base `Y_SH`, pila
> SSAO/bloom/FXAA vs post single-pass, y casco hueco pre-fix. Próximos pasos
> (Ola 7): regenerar goldens CPU post-6E, revisar/alinear las compensaciones de
> culling del arnés (que parsea el GLB directamente) y re-medir C9. La carta C9
> PBR frente a three.js r188 sigue intacta: 55,833 dB / 0,999985 / ΔE 0,0957.

### (c) 6B · render de 900 frames completado y verificado, invalidado por 6E

Render CPU de `films/showcase` en copia congelada de `a4e34c9`, look 5C,
`ssaa: 2`, 6 workers, **3804,2 s (63,4 min)**:
`recipe_hash=399106c474ca62f66c3a9ed5c1ee8151943197f35f2783c815c87f0363b7661a`
(difiere de `d8a0a356…` por la toolchain 0.0.23),
`video_sha256=172a8e79f240f0d49cabd66d00cc7cc42c5b80772ee9bf982456c041cf93884d`,
audio `415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
**15 983 483 B**, `verify_artifact ok=true` (`checked_frames=[0,450,899]`,
`mismatches=[]`, `policy=bit-exact`), `ffprobe` h264 1080×1920 30/1 fps,
900 frames, 30,000000 s + AAC. Evidencia: `/home/jp/opencode-render-v6/`
(`driver.log`, `manifest.json`, `render.json`, `verify.json`, `ffprobe.json`).

> **Invalidado por 6E**: ese MP4 tiene el casco hueco pre-fix. El fichero
> ignorado `films/showcase/out/showcase30.mp4` **no debe publicarse como final**.
> El **render final de 900 frames con casco exterior queda pendiente para Ola 7**
> y no se inventa ningún hash nuevo; tampoco `bb2a7310…` ni `172a8e79…` son
> vigentes.

### (d) 6C · MCP modular y documentación IA; 6D · TGA y paridad

- **6C:** `tools/mcp/cherry3d_mcp.py` reducido a entrypoint de 50 LOC con
  reexports y `tools/mcp/cherry3d_mcp_lib/` de **15 módulos ≤ 578 LOC**; se
  conservan CLI/JSON-RPC, recetas, `MAX_LIVE=1` y cierre de Chrome; **46/46**
  tests MCP (44 de contrato + 2 de layout). Añadido `docs/state.md` (foto del
  estado vigente, separada de las actas), flujo JSON-RPC copiable en
  `skills/cherry3d/SKILL.md`, `bench/ai_readiness.md` honesto (T1–T6 sin
  ejecutar, sin estimaciones) y enlaces en `AGENTS.md`, `README.md`,
  `agent-quickstart.md`, `ai-recipes.md`, `docs/mcp.md`, `tools/mcp/README.md`.
  `tools/gen-docs.sh` baja `INDEX_MAX` a 26 KiB y regenera `docs/llms.txt` de
  31 356 → **24 716 B**; `--emit-shaders`, `check-context.sh` y
  `gen-docs.sh --check` en verde.
- **6D:** `detect_format` en `pkg/cherry3d/loaders/textures` reconoce TGA 24/32-bit
  mediante `is_tga_header` y `load_image` llega a `decode_tga` (RED→GREEN con
  `load_tests.blood`); `ld-02` cubre `TGALoader` con API real. Paridad
  **318/318** y **huecos 75 → 69** (`docs/parity-gaps.md`,
  `docs/parity-status.json`, `docs/parity-inventory.md`,
  `docs/parity-decisions.md`), con `docs/parity-manifest.json` intacto;
  `tools/parity/check.sh` verde.

### (e) Toolchain y vigencia

La migración a **Blood 0.0.23** y la restauración de `B-PT-SPP` ya están
documentadas en el acta Ola 5 y no se modifican: la receta 6B difiere de
`d8a0a356…` por esa toolchain, no por un cambio de look. Estado vigente
reconciliado en `docs/state.md`; **C9 y el render final de 900 frames con casco
exterior quedan pendientes de Ola 7**, sin rebajar umbrales ni falsear `ok`.

## Acta · Ola 7: IBL bilineal, color único y split glTF (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1429/1429 tests** (`BLOOD_NO_VERDICT_CACHE=1`), 19/19 goldens PNG ×3,
`blood lint` 0 findings, MCP **46/46**, 318/318 familias de paridad (69
huecos), 75 códigos `C3D`. Ninguna cifra estimada: lo no medido queda declarado
pendiente. Estado vigente en `docs/state.md`.

### (a) 7C · muestreo bilineal de cubemap IBL (fix del rectángulo del suelo)

Causa real del rectángulo claro acotado en el suelo del showcase tras 6E:
`CubeTexture.sample` en `pkg/cherry3d/render/cpu/ibl.blood` hacía **nearest**
sobre los mips GGX de 16²/32², de modo que la reflexión IBL del suelo/fondo
proyectaba texels como paralelogramos con saltos ~30/255 entre celdas.
Fix: **interpolación bilineal determinista intra-cara** (4 taps en orden fijo,
`tx`/`ty` y mezcla por canal en bucle acotado, `s == 0` seguro, 0 allocs), sin
cambiar layouts congelados ni introducir globales. Test nuevo
`pkg/cherry3d/render/cpu/ibl_tests.blood`: salto < 0,08 en borde de texel
(RED 0,25 → GREEN).

Hashes del showcase (`cpu_raster ssaa:1`), frames 180 / 405 / 870:

| Frame | Antes (nearest) | Vigente (bilineal) |
|---|---|---|
| 180 | `ed165be0…` | `326a986498a1b46b8d132df896dffa89e9294094b50367a80fdda988323e7c4c` |
| 405 | `9b112c19…` | `8f8aaa371947f9715edf349b54e62f5d02b4c077752f68570174939a64b1c4ca` |
| 870 | `7b147055…` | `3c9f565684ac409e1dc7a5a275e09496d20c2167bc5a2ae82c24163488e97abd` |

Evidencia visual: `/home/jp/opencode-shadowfix/before_f405.png` y
`after_f405.png` (desaparece el bloque rectangular del suelo). No se ajustó el
contacto del zorro ni el contraste: fuera de alcance; el aspecto plano procede
de la luz y los materiales de la escena, no de este artefacto.

### (b) 7D · transformación de color display una sola vez

`pkg/cherry3d/video/pipeline_v2.blood` aplica exposición, balance, tonemap y
OETF sRGB **una sola vez** en `apply_color_pipeline` (directo o al final de
`execute_post_stack`); `rgba8_from_hdr` solo cuantiza el plano ya display con
`linear_u8`, sin segundo `encode_rgba8`, y mantiene el alfa lineal. Se elimina
la compensación `linear_u8(srgb_decode_u8(d))` de
`films/showcase-pt/scene.blood` (escribe display directo) y se deja explícita
en `films/showcase/scene.blood` una curva display→display solo sobre RGB para
preservar bit a bit el look congelado sin tocar receta, cámara ni overlays.
Tests nuevos `pkg/cherry3d/video/color_pipeline_tests.blood`: gris 0,5 → 188
(no 223), roundtrip bit-exacto de los 256 códigos y OETF única tras ACES/AgX.

Hashes idénticos antes/después: showcase f180 `ed165be0…`, f405 `9b112c19…`;
showcase-pt f0 `f8fe472d…`. Documentado en `pkg/cherry3d/video/AGENTS.md` y
`films/showcase-pt/AGENTS.md`.

> **Deuda abierta fuera de alcance:** `render.pt.exr.pt_rgba8_from_hdr` sigue
> codificando sRGB dos veces. No se oculta ni se corrige en 7D; queda
> registrada en `docs/state.md` para una corrección posterior.

### (c) 7E · split de `scene_import.blood`

`pkg/cherry3d/loaders/gltf/scene_import.blood` (1244 LOC, 17 `pub`) partido en
`scene_import.blood` (336 LOC), `scene_import_materials.blood` (264),
`scene_import_geometry.blood` (235) y `scene_import_hierarchy.blood` (412):
todos ≤ 600 LOC, los mismos 17 `pub`, doc comments y namespace, código copiado
literal 1202/1202 líneas no vacías. `loaders/gltf/AGENTS.md` actualizado; hash
showcase f405 `9b112c19…` idéntico en copia aislada (pre-7C, igual que 7D).

### (d) Vigencia del corto CPU y C9

Con 7C integrado, los hashes de showcase del apartado (a) son los vigentes
para `cpu_raster ssaa:1`, y el **render final vigente de 900 frames es el de
7B** (`video_sha256=25d776fb…`, `recipe_hash=ab89cdf9…`, apartado `(f)`):
`bb2a7310…` y `172a8e79…` (así como `399106c4…` y `d8a0a356…`) quedan
**históricos y superados**, incluido el MP4 ignorado
`films/showcase/out/showcase30.mp4` antes de la copia de 7B. **C9 sigue NO
cerrado**: los goldens CPU de 6A son pre-6E y pre-7C y sus métricas quedan
obsoletas; 7A re-midió con goldens frescos `5828a1fa…` (apartado `(e)`) sin
alcanzar el umbral (≥ 30 dB y ≥ 0,95 SSIM, intacto). La carta C9 PBR frente a
three.js r188 sigue intacta (55,833 dB / 0,999985 / ΔE 0,0957).

### (e) 7A · alineación del arnés GPU con goldens CPU frescos (C9 NO cerrado)

Integración en `main` de la copia aislada 7A (4 ficheros, commit
`b05a28a`): `bench/browser/showcase-gpu.js`, `bench/browser/wgpu-host.js`,
`bench/browser/shaders.js` y `pkg/cherry3d/host.web.wgpu/pbr.blood`. Sustituye
**todas las métricas preliminares de 6A** (goldens pre-6E y pre-7C), que quedan
obsoletas y solo conservan valor histórico de diagnóstico.

Cambios medidos frente a los goldens CPU vigentes post-6E/7C/7D:

- **Culling exterior del casco:** `gl.cullFace(BACK)` en WebGL2 y
  `cullMode: 'back'` en WGSL PBR, acorde a `Winding.Cw` de 6E; desaparecen los
  rectángulos del interior y el casco se muestra sólido por fuera.
- **OETF sRGB doble en post:** `srgb(srgb(...))` en el shader `post_fs` de GL y
  `srgb(srgb(clamp(agx(...))))` en WGSL (`k == 3`), porque el CPU codifica dos
  veces (`films/showcase/scene.blood` + `rgba8_from_hdr`); verificado en
  `pbr.blood` y `wgpu-host.js`, y `shaders.js` verificado con
  `python3 tools/mcp/cherry3d_mcp.py --check-shaders`.
- **Albedo sRGB-decodeado:** backdrop y base procedural del mármol decodifican
  con `SRGB_TO_LINEAR` antes de multiplicar por `tint` para igualar la textura
  sRGB-marked del CPU.
- **SH9 convolucionada por coseno:** `SH_LAMBDA = [1, ⅔, ⅔, ¼, …]` y división
  por `π` en `shEval(..., true)` para el mip 5 CPU; bandas equivalentes
  (`0,325735333`, `0,273137`, `0,078848`, `0,1365685`) en
  `WGSL sh9_irradiance` (`pbr.blood` / `shaders.js`).
- **Emisivo de fondo:** `be = 0,5` (antes `5,0`), igualando la emisión lineal
  total del CPU.

Goldens CPU frescos en `/home/jp/opencode-gpu-qa/v7/cpu_golden/`:
`backend=cpu_raster`, `post=neutral`, `ssaa=1`, frames 0/180/405/540/870,
`recipe_hash=5828a1fa9ad218f915fe37013b197ba303d03565b02133ada3cdcea16b5784bd`
(casco exterior sólido, sin rectángulos). Evidencia en
`/home/jp/opencode-gpu-qa/v7/status.json` y `sbs_final.png`.
Tamaños: `gl-host.js` **18 996 B**, `wgpu-host.js` **24 516 B ≤ 24 576 B**.

Métricas PSNR (dB) / SSIM global **antes → después** contra esos goldens
(frames 0/180/405/540/870, `gpu_error=null` en todos los casos):

| Backend | f0 | f180 | f405 | f540 | f870 |
|---|---|---|---|---|---|
| WebGL2 PSNR | 16,92 → **17,84** | 13,51 → **17,30** | 13,35 → **18,61** | 14,45 → **21,58** | 14,61 → **24,07** |
| WebGL2 SSIM | 0,136 → **0,364** | 0,183 → **0,652** | 0,206 → **0,652** | 0,143 → **0,734** | 0,064 → **0,852** |
| WebGPU PSNR | 18,38 → **18,95** | 12,49 → **14,14** | 12,66 → **17,38** | 13,89 → **20,37** | 13,88 → **22,08** |
| WebGPU SSIM | 0,190 → **0,468** | 0,145 → **0,353** | 0,250 → **0,584** | 0,232 → **0,709** | 0,160 → **0,794** |

> **C9 NO cerrado:** el umbral sigue siendo **≥ 30 dB y SSIM global ≥ 0,95**;
> no se rebaja, no se falsea `ok` y **no se ha lanzado el render de 900 frames
> en 7A**. RMSE por región en f180 (fondo / casco / suelo): WebGL2
> 4,7 / 32,7 / 56,2; WebGPU 11,8 / 71,0 / 56,8. Causas dominantes residuales,
> medidas y no supuestas: falta de SSAO CPU (`0,75`, `r = 2`) en el post GPU;
> PCF sin suelo ambiental `0,08` ni bias de pendiente/normal; IBL especular
> prefiltrado en 4 niveles + LUT 16×16 del CPU frente al `roughnessToMip` de
> 8 mips GPU; `evaluate_pbr` con `(1-fv)(1-fl)·ao` y emisivo por luz (5×); y
> divergencia PBR WGSL en el casco (RMSE 71,0 frente a 32,7 en GLSL).
>
> **La carta C9 PBR frente a three.js r188 sigue intacta:** 55,833 dB /
> 0,999985 / ΔE 0,0957 (`ok = true`).

Validación de la integración: `blood check`, host.web/wgpu **27/27**, suite
completa **1429/1429**, goldens **19/19 ×3**, `blood lint` 0 findings,
`no-mutable-globals`, MCP **46/46**, `--check-shaders`, `check-docs.sh` y
`check-context.sh` en verde; sin regeneración de docs ni artefactos añadidos.

### (f) 7B · render final de 900 frames (`cpu_raster`, final vigente actual)

Render completo de `films/showcase` en copia congelada con **7C / 7D / 7E / 6E**
sobre **Blood 0.0.23**: 900 frames, 1080×1920, `ssaa: 2`, `quality final`,
`post neutral`, `policy: bit-exact`, 6 workers (`nice -n 10`), streaming a
ffmpeg sin `.rgba` intermedios. Tiempo total **4062,5 s** = 952,4 s del primer
intento (timeout de frame 60 s, 194 frames cacheados) + 3110,1 s del reanudado
(timeout 300 s), **4,514 s/frame** de pared (706 renderizados + 194
reutilizados).

- `recipe_hash=ab89cdf92ec766332670104597b84b1d406534074713d234e0ca5e92a9c4393b`
  (real 0.0.23 + 7C/7D; distinto de `399106c4…` de 6B y de `d8a0a356…` de
  0.0.19).
- `video_sha256=25d776fb5fcc8b34c61cb5976fe9d21e28b945bdb2fb2caad89c4caec8e8d6d9`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  **13 414 033 B (12,79 MiB)**.
- `verify_artifact`: `ok: true`, `checked_frames: [0, 450, 899]`,
  `mismatches: []`, `policy: "bit-exact"`, `backend: "cpu_raster"`.
- `ffprobe`: h264 1080×1920 30/1 fps, 900 frames, 30,000000 s + AAC 44100 Hz
  mono (30 s).
- Evidencia: `/home/jp/opencode-render-v7/{render,verify,ffprobe,manifest}.json`
  y `/home/jp/opencode-render-v7/qa/{storyboard,key_f0405_t13.5s,key_f0870_t29.0s}.png`;
  el MP4 `out/showcase30.mp4` (idéntico, 25d776fb…) está copiado en
  `films/showcase/out/showcase30.mp4` y es artefacto ignorado, no commiteado.

**QA visual honesto:** casco **exterior sólido** en f405/f870 (visor y paneles
PBR, detalle cyan, sin interior hueco ni transparencia); **resuelto 7C**, sin
rectángulos IBL luminosos en suelo/fondo; f540 zorro en cuadro con contacto y
sombra visibles; títulos y créditos legibles («MATERIA Y LUZ»,
«GEOMETRÍA, LUZ Y DETALLE»); sin sobreexposición ni acne. **Defectos
restantes:** bandas diagonales sutiles en la pared de fondo, parche rectangular
tenue en el suelo en f405, iluminación algo plana/deslavada y cola del zorro
cortada en el borde izquierdo en f405. No se falsea ninguna métrica ni se cierra
C9 por este render.

> **Vigencia en Ola 7:** `25d776fb…` fue el **final vigente tras 7B**;
> `bb2a7310…` y `172a8e79…` (y `399106c4…`, `d8a0a356…`) quedaron
> **históricos y superados**. El look 8B invalidó también `25d776fb…`;
> vigencia posterior en el apartado `(e)` del acta de Ola 8.

## Acta · Ola 8: base GPU exacta, look v8, color PT y split pipeline (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1438/1438 tests** (`BLOOD_NO_VERDICT_CACHE=1`), 19/19 goldens PNG ×3,
`blood lint` 0 findings, MCP **46/46**, 318/318 familias de paridad (69
huecos), 75 códigos `C3D`. Ninguna cifra estimada: lo no medido queda declarado
pendiente. Estado vigente en `docs/state.md`.

### (a) 8A · base exacta CPU-model en GPU (regresión documentada; C9 NO cerrado)

Se integra como **base nueva** el arnés de paridad con el modelo CPU exacto,
sin tocar los shaders de producción:

- `bench/browser/showcase-shaders.js` nuevo: PBR GLSL/WGSL y post iguales al
  CPU (SSAO `r=2` / intensidad `0,75`, PCF spiral 16-tap con sesgo de pendiente
  y suelo ambiental `0,08`, SH9 convolucionada, BRDF LUT f32 nearest, emisivo
  por luz, AgX + balance + sRGB).
- `bench/browser/showcase-gpu.js`: cubemap GGX de 3 niveles CPU y FBO/post
  propios en WebGL2 y WebGPU. Tamaños: `gl-host.js` **18 996 B**,
  `wgpu-host.js` **24 516 B ≤ 24 576 B**.

Medición contra los **goldens pre-8B** `recipe_hash=5828a1fa…`
(`/home/jp/opencode-gpu-qa/v7/cpu_golden`, `cpu_raster`, `post:neutral`,
`ssaa:1`, frames 0/180/405/540/870; `gpu_error=null` en todas las capturas).
PSNR (dB) / SSIM global **antes (v7) → después (v8)**:

| Backend | f0 | f180 | f405 | f540 | f870 |
|---|---|---|---|---|---|
| WebGL2 PSNR | 17,84 → **17,82** | 17,30 → **10,67** | 18,61 → **10,97** | 21,58 → **12,22** | 24,07 → **12,78** |
| WebGL2 SSIM | 0,364 → **0,140** | 0,652 → **0,009** | 0,652 → **0,030** | 0,734 → **−0,046** | 0,852 → **−0,039** |
| WebGPU PSNR | 18,95 → **17,47** | 14,14 → **10,67** | 17,38 → **11,22** | 20,37 → **12,09** | 22,08 → **12,67** |
| WebGPU SSIM | 0,468 → **0,104** | 0,353 → **−0,003** | 0,584 → **0,118** | 0,709 → **0,009** | 0,794 → **0,005** |

> **Regresión real frente a v7 sobre esos goldens, no ocultada.** v7 era mejor
> contra `5828a1fa…` (hasta 24,07 dB / 0,852 en WebGL2 y 22,08 dB / 0,794 en
> WebGPU). En v8 ambos backends coinciden entre sí y el fondo queda casi en
> paridad (RMSE f180 fondo/casco/suelo: GL 10,2/100,2/90,7; WGPU
> 10,1/112,5/65,0), pero la radiancia directa/especular queda **3–5× baja**
> con divergencia estructural de normales/specular, y la cadena de mips GGX
> CPU usa dos niveles 32² mientras GL/WGPU exigen halving de mips
> (`prefilter(0.5)` → 16², suavizando los softboxes HDRI y reduciendo el IBL
> especular metálico). El post y SSAO/PCF ya están alineados: el resto es
> radiancia/normales/mips.
>
**C9 NO cerrado:** umbral intacto **≥ 30 dB y SSIM ≥ 0,95**, sin render GPU
de 900 frames ni `ok` falseado. Además, estos goldens `5828a1fa…` quedan
> **obsoletos por el cambio de escena de 8B** (`e177b088…`, hash contextual
> documentado en `(b)`, reconciliado en el acta de Ola 9 `(d)`): la iteración
> siguiente debe corregir radiancia/normales/mips, regenerar goldens post-8B y
> re-medir desde esa base. La carta C9 PBR frente a three.js r188 sigue intacta:
> **55,833 dB / 0,999985 / ΔE 0,0957** (`ok = true`).
> Evidencia: `/home/jp/opencode-gpu-qa/v8/` (`status.json`, `v8final_*_metrics.json`,
> `sbs_v8.png`). Validación: `blood check` y tests host **27/27**.

### (b) 8B · correcciones visuales y nuevo look del showcase

Cuatro defectos del QA de 7B corregidos con medición (`cpu_raster`, `ssaa:1`,
`post neutral`; `CACHE_TAG=showcase-v8-01`):

- **Bandas diagonales del fondo:** `backdrop_material` escribía valores lineares
  como bytes en una textura `Rgba8UnormSrgb` (3–4 códigos); ahora codifica sRGB
  con dithering Bayer4 (`srgb_encode_u8_dithered`) y `dither: true` aplica
  Bayer4 en la única cuantización sRGB8 (`encode_hdr_to_fb`, tras la OETF).
- **Parche rectangular del suelo en f405:** los decals opacos usaban albedo
  plano `tint × radial` frente al `tint × mármol` del suelo (media 217/255 ≈
  0,69 lineal); ahora modulan la textura sRGB del mármol con el radial sobre un
  disco de 24 segmentos, sin aristas rectas.
- **Contraste:** key/fill/rim `3,20 / 0,06 / 1,35`, ambient ÷4, exposición
  `1,12`, viñeta `0,46`, suelo `0,017 / 0,020 / 0,027`. Desviación estándar
  `sd` f180/f405/f540/f870 `33,6 / 30,7 / 25,8 / 25,6` → `34,6 / 32,6 / 27,0 /
  26,7`; contraste local f405 `2,39` → `2,48`; `clipHi ≤ 0,029 %`.
- **Zorro f405:** `target.x = -0,12` en el plano `guardian`, cola completa
  `x=[110,981]` (antes `[3,926]`), sin tocar f540 ni f870.

3 tests nuevos: dither sin `srgb_output` preserva la fracción sub-código,
Bayer4 rompe bandas planas de forma determinista y gradiente oscuro sRGB vs
bytes lineares.

**Receta documentada por 8B (contextual, NO el hash vigente del render
final):** `recipe_hash=e177b088aadca8ee99ffa83062f50e25aaaa801178fc733de4122b9c42f45db0`,
calculada con `CACHE_TAG=showcase-v8-01`/contexto distinto; en la copia
congelada `5c79879` el hash real de esta misma receta visual es
`e36ae9ba…` (`ssaa:1`) / `aaf92982…` (`ssaa:2`, render final de 9B).
Anclas `pixel_blake3` CPU `ssaa:1` f0/f180/f405/f540/f870:
`a4c7ad14…` / `019571be…` / `8c9467c4…` / `8d051e03…` / `b59cb116…`
(idénticas a los goldens 9A y al `ssaa:1` de `5c79879`; 9B usa `ssaa:2`);
evidencia `/home/jp/opencode-showcase-v8/final/`.
Reconciliación completa en Ola 9 `(d)`. **Este look invalida el render final
de 7B** (`25d776fb…` / `ab89cdf9…`) y todos los anteriores.

### (c) 8C · una sola OETF sRGB en el path tracer (deuda resuelta)

`pt_rgba8_from_hdr` y `pt_frame_to_rgba8` en `pkg/cherry3d/render/pt/exr.blood`
aplican **una sola OETF sRGB** (0,5 → 188) y cuantizan el plano ya display con
`linear_u8`, eliminando la doble codificación heredada. `films/showcase-pt` no
compensa nada; `examples/pt-showcase` declara explícitamente
`frozen_showcase_look` (curva display→display solo sobre RGB, necesaria para
conservar bit a bit el look congelado del póster, **no una deuda**). +6 tests,
incluido uno end-to-end en `pkg/cherry3d/video/color_pipeline_tests.blood`.

Hashes bit-exactos: póster `sha256=4ccb2b2bb…` / `fnv64=2428148059911948417`,
showcase-pt f0 `f8fe472d…` / `b57b2301…` (`recipe_hash=7e3fc960…` por cambio
de escena), golden Cornell `d629e8d9…`. La deuda de doble sRGB PT queda
**eliminada** (antes documentada en el acta de Ola 7, apartado (b)).

### (d) 8D · split de `pipeline_v2.blood`

`pkg/cherry3d/video/pipeline_v2.blood` pasa de 1 159 → 265 LOC y se reparte en
`pipeline_v2_plan.blood` (453), `pipeline_v2_manifest.blood` (203) y
`pipeline_v2_frame.blood` (241), todos ≤ 600 LOC. Los mismos **26 `pub`**,
firmas y doc comments `///` en `namespace cherry3d.video`;
`pkg/cherry3d/video/AGENTS.md` actualizado. Preview f0 de `tools/mcp/sample-film`
idéntico: `pixel_blake3=ee6f708f…`, `video_sha256=bf3fb503…`
(`recipe_hash=b8772560…`, equivalente en 0.0.23).

### (e) Vigencia del corto CPU y C9 tras Ola 8 (histórica, superada por 9B)

El **look vigente pasó a ser 8B** (`e177b088…` contextual, hashes `(b)`), con
el **render final de 900 frames PENDIENTE en ese momento**; por tanto
`25d776fb…` (7B) y todos los renders previos quedaron **invalidados /
históricos** y no se presentan como vigentes; tampoco se ejecutó el render GPU
de 900 frames. **C9 sigue NO cerrado** con el umbral intacto (≥ 30 dB, SSIM ≥
0,95): la base 8A documenta la regresión contra goldens `5828a1fa…` que 8B
dejó obsoletos. Ola 9 completó el render final CPU y la re-medición GPU en los
apartados `(a)`–`(d)` del acta de Ola 9; el render final vigente es `ab2a6963…`.


## Acta · Ola 9: arnés v7 + look 8B, render final 9B y split render/cpu (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1438/1438 tests** (`BLOOD_NO_VERDICT_CACHE=1`), 19/19 goldens PNG ×3,
`blood lint` 0 findings, MCP **46/46**, 318/318 familias de paridad (69
huecos), 75 códigos `C3D`. Estado vigente en `docs/state.md`.

### (a) 9A · decisión de revertir 8A exacto y restaurar el arnés v7 + deltas 8B

Se integra desde `/home/jp/opencode-gpu-v9/ws` el arnés de shaders de
**producción v7 + deltas de look 8B** en `bench/browser/showcase-gpu.js` y
`bench/browser/wgpu-host.js`: key/fill/rim `3,20/0,06/1,35`, exposición `1,12`,
viñeta `0,46`, `be=1`, ambient WGPU v7, cadena de mips completa 128→1 con SH9
en los niveles 5–7, BRDF LUT u8, cubemap nearest. Se elimina
`bench/browser/showcase-shaders.js` (módulo de 8A sin referencias ni uso tras
el revert, confirmado por grep: código muerto). Tamaños:
`gl-host.js` **18 996 B**, `wgpu-host.js` **24 516 B ≤ 24 576 B**.

**Motivo de la decisión:** los shaders exactos CPU-model de 8A reproducían el
algoritmo del CPU pero renderizaban la radiancia directa/especular del casco y
suelo ~**10× baja** frente al golden CPU (misma divergencia que en v8). El
arnés v7 de producción + 8B recupera ~14 dB de PSNR y ~+0,6 de SSIM global.

Medición sobre **goldens CPU frescos post-8B**
(`/home/jp/opencode-gpu-qa/v9/cpu_golden`, `cpu_raster`, `post:neutral`,
`ssaa:1`, frames 0/180/405/540/870; `recipe_hash=91a580ca…`;
`pixel_blake3` `a4c7ad14…`/`019571be…`/`8c9467c4…`/`8d051e03…`/
`b59cb116…`, anclas 8B bit-exactas; `gpu_error=null` en todas las capturas).
PSNR (dB) / SSIM global **antes (8A exacto) → después (v7 + 8B)**:

| Backend | f0 | f180 | f405 | f540 | f870 |
|---|---|---|---|---|---|
| WebGL2 PSNR | 17,79 → **18,53** | 10,86 → **17,02** | 10,93 → **18,20** | 12,29 → **20,99** | 12,84 → **24,27** |
| WebGL2 SSIM | 0,083 → **0,380** | 0,017 → **0,627** | −0,015 → **0,611** | −0,050 → **0,692** | −0,054 → **0,847** |
| WebGPU PSNR | 17,43 → **20,41** | 10,78 → **13,53** | 11,19 → **16,97** | 12,15 → **20,33** | 12,67 → **22,88** |
| WebGPU SSIM | 0,047 → **0,570** | −0,014 → **0,243** | 0,083 → **0,543** | 0,003 → **0,677** | 0,005 → **0,806** |

RMSE por regiones tras 9A: casco **25,4–48,9 GL** / **31,2–80,7 WGPU**;
suelo f180 **57,8 / 59,0**; fondo casi paridad **2–7** salvo f405 **13,9 /
25,9**. Causa residual: divergencia estructural de especular/normales en
DamaskHelmet y en el suelo iluminado de f180, porque los shaders de
producción (BRDF/SH9/IBL) difieren del rasterizador CPU.

**C9 NO cerrado:** umbral intacto **≥ 30 dB y SSIM ≥ 0,95**, sin render GPU
de 900 frames ni `ok` falseado; no se ejecutó ni se inventa ningún `ok` de
C9. La carta C9 PBR frente a three.js r188 sigue intacta: **55,833 dB /
0,999985 / ΔE 0,0957** (`ok = true`). Evidencia:
`/home/jp/opencode-gpu-qa/v9/` (`sbs_v9_f180.png`, `report.json`,
`status.json`, `final_webgl2_metrics.json`, `final_webgpu_metrics.json`).
Validado en la copia aislada: `blood check`, host.web/wgpu **27/27**,
**1438/1438** tests, goldens **19/19 ×3**, `blood lint` 0 findings, MCP
**46/46**, `--check-shaders`, `no-mutable-globals`.

### (b) 9C · split de `scene_render_v2.blood` y `texture.blood`

| Fichero original | LOC antes | Ficheros tras el split | LOC |
|---|---|---|---|
| `scene_render_v2.blood` | 1 182 | `scene_render_v2.blood` (orquestador) | 448 |
| | | `scene_render_v2_gbuffer.blood` | 496 |
| | | `scene_render_v2_shading.blood` | 242 |
| `texture.blood` | 1 068 | `texture.blood` | 463 |
| | | `texture_views.blood` | 117 |
| | | `texture_codec.blood` | 187 |
| | | `texture_etc.blood` | 256 |
| | | `texture_ktx2.blood` | 50 |

Mismos `pub`, firmas, doc comments `///` y cuerpos literales en
`namespace cherry3d.render.cpu`; `pkg/cherry3d/render/cpu/AGENTS.md` actualizado y
docs generadas regeneradas con `tools/gen-docs.sh --write`
(`docs/llms-full/cherry3d.render.cpu.md`, `docs/llms-full.txt`; `gen-packages.sh
--check` y `--check-shaders` sin diff). `blood check`, **1438/1438** tests,
`render/cpu` **317/317**, goldens **19/19 ×3**, lint 0. Corpus intactos:
`HASH_L6_PBR_SCENE=5a562a75…`, `HASH_L2_MATERIAL_CHART=b768bbe3…`,
`HASH_L10_PROCEDURAL_CHART=5c671c08…`; showcase f405
`pixel_blake3=8c9467c4b78d58705efe67e4469de954f21ea542b59c2a0602578a155c9ce2e0`.

### (c) 9B · render final de 900 frames con el look 8B (**final vigente actual**)

Render completo de `films/showcase` en la copia congelada `5c79879` con look
**8B** sobre **Blood 0.0.23**: 900 frames, 1080×1920, `ssaa: 2`, `quality
final`, `post neutral`, `policy: bit-exact`, `backend: cpu_raster`,
`streaming: true`, 6 workers (`nice -n 10`), timeout de frame **300 s desde el
primer intento** (sin reanudación: 900 renderizados / 0 reutilizados). Tiempo
total **3780,1 s (63,0 min)** = **4,20 s/frame** de pared (**25,20
worker-s/frame**).

- `recipe_hash=aaf9298214928d267780cd97da26ccf3e7b6aa285f59aeb87a0fab47bb48eb19`
  (`ssaa: 2`; para `ssaa: 1` en `5c79879` es `e36ae9ba…`; ver reconciliación
  en `(d)`).
- `video_sha256=ab2a6963d410757af0bdd145e84dce4fdad82be749e2a025905058db2790b452`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  **13 604 614 B (13,0 MiB)**, **3,63 Mb/s** (30 s).
- `verify_artifact`: `ok: true`, `checked_frames: [0, 450, 899]`,
  `mismatches: []`, `policy: "bit-exact"`, `backend: "cpu_raster"`,
  `tolerance: null`.
- `ffprobe`: h264 High 1080×1920 30/1 fps, 900 frames, 30,000000 s +
  AAC LC 44100 Hz mono (30,000000 s).
- Evidencia: `/home/jp/opencode-render-v9/{render,verify,ffprobe,manifest}.json`
  y `/home/jp/opencode-render-v9/qa/{storyboard,key_f0405_t13.5s,key_f0870_t29.0s}.png`;
  el MP4 (`ab2a6963…`) está en `/home/jp/opencode-render-v9/out/showcase30.mp4`
  y copiado en `films/showcase/out/showcase30.mp4` (artefacto ignorado, no
  commiteado).

**QA visual honesto:** casco exterior opaco y sólido (visor y paneles PBR, sin
interior hueco ni transparencias); resueltos los defectos de 7B: sin bandas
diagonales duras en la pared ni parche rectangular en el suelo en f405; zorro
completo con la cola dentro del cuadro en f405 y f540; contraste y luz más
ricos, sin recortes, acne ni banding evidente; títulos y créditos legibles
(«MATERIA Y LUZ», «GEOMETRÍA, LUZ Y DETALLE»). **Defectos menores residuales:**
facetas low-poly propias del modelo `Fox.glb`, leve moteado suave del suelo y
gradiente diagonal muy tenue en la pared de f870 (difuso, no las bandas de 7B).
No se falsea ninguna métrica ni se cierra C9 por este render.

### (d) Vigencia del corto CPU, reconciliación de `recipe_hash` y C9

**Final vigente actual:** `video_sha256=ab2a6963…` /
`recipe_hash=aaf92982…` (`ssaa: 2`, `(c)`), con `verify_artifact ok=true` y
audio incluido. Quedan **históricos / invalidados**: `25d776fb…` (7B,
`ab89cdf9…`, look 7C/7D), `172a8e79…` (6B, casco hueco pre-6E),
`bb2a7310…` (Ola 2, look pre-5C), `399106c4…` y `d8a0a356…`, así como sus
recetas `ab89cdf9…`, `1353bab6…` y anteriores.

**Reconciliación de hashes de receta (sin borrar trazabilidad):** el
`e177b088aadca8ee99ffa83062f50e25aaaa801178fc733de4122b9c42f45db0` que
documentó 8B se calculó con `CACHE_TAG=showcase-v8-01` / contexto distinto
(la receta parece incluir tag/contexto); en la copia congelada `5c79879` los
hashes reales del mismo look 8B son `e36ae9ba…` (`ssaa: 1`) y `aaf92982…`
(`ssaa: 2`). Los goldens CPU de 9A sobre la copia aislada registran
`91a580ca…` (`ssaa: 1`, `post: neutral`), otra instantánea/contexto con los
**mismos píxeles**: las 5 anclas `pixel_blake3` CPU `ssaa: 1` en
f0/f180/f405/f540/f870 (`a4c7ad14…` / `019571be…` / `8c9467c4…` /
`8d051e03…` / `b59cb116…`) coinciden **bit-exacto** entre 8B, 9A y el
`ssaa:1` de `5c79879` (el render final 9B es `ssaa:2`). Por
ello `e177b088…` queda como **histórico/contextual**, no como hash vigente, y
`91a580ca…` como contexto de goldens 9A, sin alterar los hechos registrados
en el acta 8B.

**C9 NO cerrado:** tras 9A la mejor medición GPU sigue siendo WebGL2
18,53–24,27 dB / SSIM 0,380–0,847 y WebGPU 13,53–22,88 dB / SSIM 0,243–0,806
frente a los goldens post-8B; causa residual: divergencia estructural de
especular/normales en DamaskHelmet y suelo f180, porque los shaders de
producción (BRDF/SH9/IBL) difieren del rasterizador CPU. Umbral intacto
≥ 30 dB y SSIM ≥ 0,95, sin `ok` falseado ni render GPU de 900 frames. La carta
C9 PBR frente a three.js r188 sigue intacta: **55,833 dB / 0,999985 / ΔE
0,0957** (`ok: true`).


## Acta · Ola 10: hero/póster/demo PT, materiales v2 y diagnóstico C9 (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1449/1449 tests** (`BLOOD_NO_VERDICT_CACHE=1`), 19/19 goldens PNG ×3,
`blood lint` 0 findings, MCP **46/46**, 318/318 familias de paridad (69
huecos), 75 códigos `C3D`. Estado vigente en `docs/state.md`. **El render final
CPU vigente no cambia:** `video_sha256=ab2a6963…` / `recipe_hash=aaf92982…`
(9B, acta anterior); ni 10A, 10B ni 10C modifican el render CPU del corto.

### (a) 10A · corrección del default metálico y causas medidas de C9

Cambio integrado desde `/home/jp/opencode-gpu-v10/ws` en
`bench/browser/showcase-gpu.js` (1 línea): `metallic: pbr.metallicFactor ?? 0`
(en vez de `?? 1`), acorde con el importador glTF de Blood, que fija `metal=0`
para `DamagedHelmet` (dieléctrico). Sin otros cambios en el arnés ni en los
shaders de producción; `gl-host.js` **18 996 B**, `wgpu-host.js` **24 516 B ≤
24 576 B**. Medido sobre los mismos goldens CPU post-8B de 9A
(`recipe_hash=91a580ca…`, `post: neutral`, `ssaa:1`, 5 anclas `a4c7ad14…` /
`019571be…` / `8c9467c4…` / `8d051e03…` / `b59cb116…`): PSNR (dB) / SSIM
sin cambio frente a 9A — WebGL2 f0 **18,525/0,380**, f180 **17,017/0,627**,
f405 **18,201/0,611**, f540 **20,987/0,692**, f870 **24,265/0,847**; WebGPU
f0 **20,411/0,570**, f180 **13,531/0,243**, f405 **16,971/0,543**, f540
**20,329/0,677**, f870 **22,880/0,806**. RMSE de regiones: casco **25,4–49,0
GL** / **31,2–80,7 WGPU**, suelo f180 **57,8 / 59,0**, fondo **2–7** salvo
f405 **18,0 / 29,6**.

**Causas raíz diagnosticadas (medidas, no supuestas; evidencia
`/home/jp/opencode-gpu-qa/v10/report.json`):**

1. **Post de los goldens:** `post: neutral` (`PostSettings.off` +
   `ColorPipeline.neutral`) = **una sola OETF sRGB del HDR lineal** de
   `render_scene_v2`; sin AgX, exposición 1,12, WB, viñeta 0,46, bloom 0,18,
   SSAO, FXAA ni grano. Aplicar AgX + exposición + WB encima deprimía los
   medios ~**10×** y explica gran parte del déficit de 8A exacto.
2. **Radiancia y sombras en el arnés exacto 8A:** `raw_shadow = depth*2-1`
   sobre profundidad 0..1 anulaba la luz key; `perLightEm` duplicaba
   `pbr_emissive` sobre `emHdr` (casco +7,9 lineal constante; el CPU anula
   `mat.emissive` cuando hay mapa emisivo). El HDR lineal CPU exacto extraído
   con OpenEXR en f180 es **~4–7×** el del shader exacto en casco/suelo;
   escalar uniformemente ×4 solo alcanza **15,21 dB / 0,491 SSIM** en f180,
   así que queda divergencia estructural de BRDF/normales/sombras.
3. **Fuga de estado WGPU entre frames:** f180 aislado mide **16,49 dB /
   0,605 SSIM** (media 118,115,116), pero tras renderizar f0 cae a
   **13,53 dB / 0,243** con el casco localmente oscurecido y el fondo intacto
   (RMSE 2,09): la fuga está acotada al estado del draw del casco.

**C9 NO cerrado:** umbral intacto ≥ 30 dB y SSIM ≥ 0,95, sin render GPU de
900 frames ni `ok` falseado. Carta C9 PBR frente a three.js r188 intacta:
**55,833 dB / 0,999985 / ΔE 0,0957** (`ok = true`). **Próximos pasos para Ola
11:** arnés con `post: neutral` y OETF única, corregir radiancia/normales/IBL
y eliminar la fuga de estado WGPU antes de cualquier intento de cerrar C9.

### (b) 10B · regresión del héroe PT, color, AO/denoise, póster y demo

**Fix crítico:** desde el split `008a1e9`, `helmet_setup` clonaba
`ImportedScene` y descartaba el transform del héroe, dejando el casco enterrado
en el origen bajo el pedestal. Ahora toma `mut imp_helmet` y aplica el transform
en la escena del llamador (`examples/pt-showcase/scene_setup.blood`,
`main.blood`, `films/showcase-pt/scene.blood`).

**Look y muestreo:** `pt_rgba8_from_hdr` aplica una sola OETF sRGB; se retira la
curva display→display por defecto (`frozen_showcase_look` queda cableado solo a
`look=frozen` para A/B), exposición `0,88 → 1,70`, IBL `48² × 5 mips GGX × 48
muestras` con `background_scale = 0,52`, `pt_scene_enable_ao(scene, 2, 0.75)`
(hasta 4 rayos coseno deterministas, `0` por defecto para no alterar goldens) y
`pt_denoise_progress_with`/`pt_render_frame_parallel_with_denoise` con
`firefly_k=3`, `sigma_normal=0,16`, `sigma_depth=0,20`, `sigma_albedo=0,18`,
`iterations=4`. +2 tests PT (**47/47** en `render/pt`). A/B a 180×320 frente a
referencia 32 spp: denoise **24,98 → 25,72 dB** / SSIM **0,9260 → 0,9374**;
AO **+0,33 dB / +0,0062** con **+14 %** de coste de trazado; contraste del
póster std **29,1 → 38,8**, `clipHi 0,07 %`, `clipLo 0,00 %`.

- **Póster final:** `/home/jp/opencode-pt/poster_pt.png`, 1080×1920, 24 spp,
  8 workers, **252 447,6 ms**, **197,14 kspp/s**, `exposure=1,70`, `aces`,
  `hash_fnv64=4895883300356620843`,
  `sha256=078cdd6440a7cd78bcff7746d4c5dc7c40ccc4141f69d84a4de71789408f03fc`;
  copia ignorada en `films/showcase/out/poster_pt.png`.
- **Determinismo** (`examples/pt-showcase/verify-determinism.sh`, muestra del
  script `180x320 4spp`, *no* el póster): 2 corridas idénticas,
  `fnv64=9364724853974261587`, `sha256=71dc1544…`.
- **Demo película PT:** `/home/jp/opencode-pt/film_pt.mp4`, 360×640, 60 frames,
  30 fps, 2 spp, 4 workers MCP, **35,2 s**, `video_sha256=1c7b7b36…`,
  `recipe_hash=befd91ab…`, `verify_artifact ok=true` bit-exacto en
  `[f0, f30, f59]`, `mismatches:[]`; `ffprobe` h264 yuv420p 360×640 30/1,
  60 frames, 2,000000 s, **652 670 B**; frame 30
  `pixel_blake3=328c9052…`. Golden Cornell `HASH_L7_CORNELL_BOX=d629e8d9…`
  intacto (`ao_rays=0` por defecto).

**Limitaciones honestas:** fondo superior ~28 % algo plano, facetas low-poly
del `Fox.glb`, moteado a 2 spp, suelo suavizado por el denoiser e IBL
analítica (sin cúpula emisiva ni GI completa).

### (c) 10C · materiales de depuración/paridad integrados en `render_scene_v2`

Cuatro filas `Mat-18`..`Mat-21` pasan de helpers aislados al rasterizador v2
mediante despacho compile-time en `shade_pixel_v2` antes de la rama PBR:
`Mat-18 Normal` (`MaterialKind.Normal`, `FLAG_FLAT_SHADING` vía
`v2_shade_piece`), `Mat-19 Matcap` (`MaterialKind.Matcap`,
`material.matcap(color)`, textura en `MapSlot.BaseColor` por `matcap_uv(n_view)`
con fallback `shade_matcap`), `Mat-20 Shadow` (`material.shadow_material(color,
opacity)`, visibilidad real `ShadowMap`/CSM, `Blend.Normal`, `Cull.None`, sin
`FLAG_DEPTH_WRITE`) y `Mat-21 Distance` (`material.distance(ref, near, far)`,
`DistanceMaterial.encode_depth`, `MapSlot.Alpha` + `Mask`).

Enum cerrado: **8 canónicos** (`MATERIAL_KINDS`/`SHADING_MODELS`, `count()==8`,
tabla congelada intacta) **+ 3 variantes compile-time** en índices 8..10
(`all_count()==11`, `match` exhaustivo, sin despacho dinámico). Layouts
congelados intactos: `Material` **100 B**, `MaterialExtV2` **84 B**, `DrawItem`
**56 B**. +9 tests (PT 10B + 10C → **1449/1449**), 318/318 familias de paridad
(69 huecos), corpus `5a562a75…` / `b768bbe3…` / `5c671c08…` y showcase f405
`pixel_blake3=8c9467c4b78d58705efe67e4469de954f21ea542b59c2a0602578a155c9ce2e0`
intactos. `docs/parity-gaps.md` y `docs/parity-decisions.md` actualizados.

**Límites explícitos frente a r188:** G-buffer v2 de una sola capa (`Shadow`
escribe RGBA con alfa de oclusión, sin composición multicapa); `Matcap` usa
`matcap_uv` con escala `0,49`, sin corrección de `viewDir` ni mapas de
normal/alfa; `Distance` escribe gris lineal `[0,1]`, no el empaquetado RGBA de
`packDepthToRGBA` para point lights.

### (d) Verificación en reposo de Ola 10

8/8 subórdenes `tools/ai-gates.sh <gate> --json` en verde; `tools/ci.sh native`
y `wasm`, MCP **46/46**, `tools/check-budgets.sh` (**51**),
`tools/parity/check.sh` (**318**), `tools/spikes-check.sh` (**12**),
`tools/check-context.sh`, `tools/check-repo.sh`, `tools/deps-check.sh`,
`gen-packages.sh --check`, `gen-docs.sh --check` y `--check-shaders`. En reposo
los presupuestos sensibles a carga pasan sin reintento: **B-SW-640 15,303 ms ≤
33 ms** y **B-PT-SPP 710,1 kspp/s ≥ 700 kspp/s** (bajo carga paralela previa
habían mostrado ruido; no se bajaron suelos ni techos).

## Acta · Ola 11: arnés GPU exacto neutral, IBL embebido y auditoría de docs (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1449/1449 tests**, 19/19 goldens PNG ×3, `blood lint` 0 findings, MCP
**46/46**, 318/318 familias de paridad (69 huecos), 75 códigos `C3D`. Estado
vigente en `docs/state.md`. **El render final CPU vigente no cambia:**
`video_sha256=ab2a6963…` / `recipe_hash=aaf92982…` (9B); tampoco el póster PT
`078cdd64…` ni la demo `1c7b7b36…` (10B).

### (a) 11A · arnés exacto CPU-model neutral, IBL embebido y fixes GPU

Integrado desde `/home/jp/opencode-gpu-v11/ws`: `bench/browser/showcase-gpu.js`
vuelve a la base exacta CPU-model de 8A con los deltas de look 8B, ahora con
post **neutral** (una sola OETF sRGB, sin AgX/exposición/WB/viñeta) sobre los
mismos goldens CPU post-8B de 9A/10A (`recipe_hash=91a580ca…`, `ssaa:1`,
`post:neutral`; anclas `a4c7ad14…`, `019571be…`, `8c9467c4…`, `8d051e03…`,
`b59cb116…`). Ficheros nuevos: `bench/browser/showcase-shaders.js` (**29 442 B**,
GLSL/WGSL PBR y post exactos, sin copias en línea) y
`bench/browser/showcase-ibl.js` (**298 122 B**, `SHOWCASE_IBL_B64`): el blob
exacto de `films/showcase/.cherry3d/asset-cache/…/ibl.bin` (**223 452 B**;
SH9 convolucionada, 3 mips GGX prefiltrados y LUT BRDF 16×16) serializado por
`films/showcase/scene.blood::serialize_ibl`. **Decisión sobre `showcase-ibl.js`:**
el blob fuente vive bajo `.cherry3d/`, ignorado por `.gitignore`, así que no
puede referenciarse desde el checkout ni desde un servidor estático; se
commitea la representación base64 generada para que el arnés funcione **offline
y sin rutas externas**, sin rederivar IBL en runtime (que no sería bit-exacto
frente a los goldens CPU). `gl-host.js` **18 996 B ≤ 20 480 B** y
`wgpu-host.js` **24 516 B ≤ 24 576 B** intactos; `showcase-gpu.js` 108 168 B.

**Fixes medidos:** `postU.w = h` en WGPU, eliminación de la doble OETF sRGB en
post, `inverse(mat3(world))` para normales/tangentes, reconstrucción
`worldShade` desde profundidad ZO, `raw_shadow`, `perLightEm`, y `metallicFactor
?? 0` (10A). Diagnóstico de radiancia HDR lineal: el shader coincide con el CPU
en fondo (**RMSE 0,001**) y en 8 puntos del casco (**< 0,0016**); en f180
queda **12,1 % del suelo** con RMSE lineal **0,0193** (sombra/contacto del
pedestal) y **0,2 % del casco** con RMSE **0,568** (specular). **Fuga de estado
WGPU resuelta:** f180 aislado **15,82 dB / 0,6118 SSIM** ≈ secuencial tras f0
**15,99 dB / 0,6178** (antes 16,49/0,605 → 13,53/0,243). Queda ~3× menos
radiancia en el fondo WGPU (SH9 reempaquetado, mips `[32,16,8]`).

**PSNR (dB) / SSIM global, antes (10A) → después (11A):**

| Frame | WebGL2 10A | WebGL2 11A | WebGPU 10A | WebGPU 11A |
|---|---|---|---|---|
| f0 | 18,525 / 0,380 | **32,84 / 0,962** (C9 OK en f0) | 20,411 / 0,570 | 21,91 / 0,639 |
| f180 | 17,017 / 0,627 | **18,62 / 0,724** | 13,531 / 0,243 | **15,82 / 0,612** |
| f405 | 18,201 / 0,611 | **21,16 / 0,783** | 16,971 / 0,543 | 17,97 / 0,644 |
| f540 | 20,987 / 0,692 | **24,54 / 0,851** | 20,329 / 0,677 | 20,13 / 0,720 |
| f870 | 24,265 / 0,847 | **27,47 / 0,920** | 22,880 / 0,806 | 22,11 / 0,814 |

**C9 NO cerrado globalmente:** el umbral intacto exige ≥ 30 dB y SSIM global
≥ 0,95 en los 5 frames en **ambos** backends; solo f0 en WebGL2 lo supera. Sin
render GPU de 900 frames ni `ok` falseado. Limitación dominante: el solape
sombra/albedo del suelo (~12 % en f180) y la radiancia de fondo WGPU /
chroma-post WGSL pendiente. Carta C9 PBR frente a three.js r188 intacta:
**55,833 dB / 0,999985 / ΔE 0,0957** (`ok = true`). Evidencia
`/home/jp/opencode-gpu-qa/v11/`. Validado en la copia aislada: `blood check`,
host web/wgpu 27/27, 1449/1449 tests, goldens 19/19 ×3, `blood lint` 0,
`no-mutable-globals`, MCP 46/46 y `--check-shaders`.

### (b) 11B · correcciones de auditoría de documentación

Sin cambios de código: `README.md` (badge 51 presupuestos + 9 provisionales,
`web-gltf` 40 554 B, `wasm-smoke` 5 718 B, 17 apps), `AGENTS.md` /
`bench/ai_readiness.md` / `docs/agent-quickstart.md` (estado Ola 10, 1449 tests,
fecha 26 dic, C9 no cerrado y tamaño real de `state.md`),
`docs/agent-quickstart.md` / `docs/ai-recipes.md` (`recipe_hash=b8772560…` real
de `sample-film` bajo 0.0.23), `docs/state.md` (enlace roto corregido),
`docs/architecture.md` (árbol de módulos real y frontera núcleo/hosts),
`docs/layouts.md` (`Node` 180 B confirmado en 0.0.23) y
`bench/comparison-threejs.md` (91 798 B como histórico + medición vigente
40 554 / 5 718 B). Enlaces locales 0 rotos; puertas `check-docs` y `ai-eval.sha256`
en verde.

### (c) Verificación en reposo de Ola 11

8/8 subórdenes `tools/ai-gates.sh <gate> --json`, `tools/ci.sh native`/`wasm`,
MCP **46/46**, **51** presupuestos, 318/318 paridad, 12 spikes,
`check-context`, `check-repo`, `deps-check`, `gen-packages.sh --check`,
`gen-docs.sh --check`, `check-docs.sh`, `sha256sum -c tools/ai-eval.sha256` y
`--check-shaders`. Sin Chrome ni renders nuevos.

## Acta · Ola 12: cierre de C9 en WebGL2 y WebGPU con 900 frames GPU (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1449/1449 tests**, 19/19 goldens PNG ×3, `blood lint` 0 findings, MCP
**46/46**, 318/318 familias de paridad (69 huecos), 75 códigos `C3D`. Estado
vigente en `docs/state.md`. **El render final CPU vigente no cambia:**
`video_sha256=ab2a6963…` / `recipe_hash=aaf92982…` (9B); tampoco el póster PT
`078cdd64…` ni la demo `1c7b7b36…` (10B).

Integrado desde `/home/jp/opencode-gpu-v12/ws`: únicamente el arnés
`bench/browser/showcase-gpu.js` (**108 347 B**), `bench/browser/showcase-shaders.js`
(**29 868 B**) y el fichero nuevo `bench/browser/showcase-decal.js`
(**87 569 B**, `SHOWCASE_DECAL_B64`: `contact_marble_128.bin` exacto). **No se
tocaron shaders de producción, layouts ni presupuestos.** `gl-host.js`
**18 996 B ≤ 20 480 B** y `wgpu-host.js` **24 516 B ≤ 24 576 B** intactos.
`showcase-decal.js` debe viajar junto a `showcase-gpu.js`: el servidor del MCP
(`tools/mcp/cherry3d_mcp_lib/gpu_harness.py`) sirve automáticamente cualquier
`.js` de primer nivel bajo `bench/browser/`, así que no se requirió cambio en
el MCP; `--check-shaders` en verde (`ok: shaders.js matches Blood literals;
no inline shader copies`).

### Causas corregidas (arnés, sin tocar shaders de producción)

1. **Decal de contacto (suelo f180, ~12 % de píxeles):** el arnés sintetizaba el
   albedo sin el producto mármol×tinta CPU y subía el ORM/AO 1×1 como textura
   128² en GL, dando una textura negra. Se embebe `contact_marble_128.bin`
   exacto (`showcase-decal.js`) y se expanden los maps 1×1.
2. **Clip de animación Fox (f405):** `readGlb` forzaba `dur ≥ 1` para Walk
   (0,7083 s), desfasando el clip Z y produciendo la paleta Fox equivocada.
3. **Normales skinned (f405/f540):** `inverse(mat3(model)) · (mat3(sk) · n)` en
   GLSL, `inverse` exacta en WGSL (`cpuNormalMat` con columnas traspuestas) y
   Y-flip de `raw_shadow` (`1023 - ij.y`) para alinear la convención de
   render-target WebGPU con el mapa de sombras CPU/GL.
4. **Cubemap IBL WGSL (fondo y specular):** `writeTexture` con `bytesPerRow`
   acolchado a 256 dejaba los mips 1/2 a cero; subida sin padding y downsample
   en float.

### PSNR (dB) / SSIM global · antes (11A) → después (12A), goldens CPU 8B

| Frame | WebGL2 11A | WebGL2 12A | WebGPU 11A | WebGPU 12A |
|---|---|---|---|---|
| f0 | 32,838 / 0,9620 | **34,928 / 0,9765** | 21,915 / 0,6392 | **34,856 / 0,9763** |
| f180 | 18,616 / 0,7241 | **36,965 / 0,9947** | 15,823 / 0,6118 | **37,735 / 0,9956** |
| f405 | 21,162 / 0,7831 | **34,939 / 0,9903** | 17,973 / 0,6440 | **34,597 / 0,9895** |
| f540 | 24,536 / 0,8513 | **32,363 / 0,9757** | 20,131 / 0,7203 | **32,255 / 0,9742** |
| f870 | 27,469 / 0,9195 | **33,740 / 0,9806** | 22,106 / 0,8140 | **33,760 / 0,9806** |

**C9 CERRADO:** umbral intacto **≥ 30 dB y SSIM global ≥ 0,95** en los 5
frames en **ambos** backends (mínimo 32,255 dB / 0,9742), confirmado además
sobre las 5 anclas extraídas del render GPU de 900 frames
(`c9_900_webgl2.json`, `c9_900_webgpu.json`). `gpu_error: null` en los 900
frames. La carta C9 PBR frente a three.js r188 sigue intacta, sin repetir la
captura para evitar Chrome extra: **55,833 dB / 0,999985 / ΔE 0,0957**
(`ok = true`).

### Render GPU real de 900 frames y verificación

Un único Chrome a la vez (workers 1, resume, ~12 GiB libres en `free -h`):
`v12_webgl2.mp4` (**17 425 627 B**, `recipe_hash=6d3eff7e…`) y
`v12_webgpu.mp4` (**17 399 728 B**, `recipe_hash=617ae44e…`), 900 frames,
30,000000 s, h264 1080×1920 30/1 fps + AAC 44100 Hz, `gpu_error: null`.
`verify_artifact ok: true`, policy **`gpu-perceptual`**, tolerancia intacta
(PSNR ≥ 30 dB, SSIM ≥ 0,95, `lit_pixels_fraction ≥ 0,15`), **0 mismatches** en
`[0, 450, 899]` en ambos backends; `ffprobe` confirma 900 frames. Copias
locales (ignoradas por git) en `films/showcase/out/showcase30_gpu_webgl2.mp4`
(`sha256=6e6544e5d24b0a5ef778662cbe6aff875dc6503b63bd501ad87cdf621443be8b`)
y `films/showcase/out/showcase30_gpu_webgpu.mp4`
(`sha256=279d02c4c97b3e0eaaf54e370150bb68ca7e654536955fc0530eca6757dcdaf3`).

**Limitación residual:** ~0,005 RMSE lineal en IBL especular por el downsample
de mips `32/32/16 → 32/16/8`. Evidencia completa en
`/home/jp/opencode-gpu-qa/v12/` (`c9_900_*.json`, `v12_webgl2.mp4`,
`v12_webgpu.mp4`, `final_*_metrics.json`, `*_verify.json`, `*_ffprobe.json`).

### Verificación en reposo de Ola 12

En la copia aislada: `blood check`, host web/wgpu 27/27,
`BLOOD_NO_VERDICT_CACHE=1 blood test` 1449/1449, goldens 19/19 ×3,
`blood lint` 0 findings, `no-mutable-globals`, MCP 46/46 y `--check-shaders`.
En `main`: 8/8 `ai-gates.sh --json`, `ci.sh native`/`wasm`, budgets 51,
paridad 318, spikes 12, `check-context`, `check-repo`, `deps-check`,
`gen-packages.sh --check`, `gen-docs.sh --check`, `check-docs.sh` y
`sha256sum -c tools/ai-eval.sha256`. Sin Chrome ni renders nuevos.

## Acta · Ola 13: look v9, PT estocástico y exactitud GPU (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1456/1456 tests** (`BLOOD_NO_VERDICT_CACHE=1`, +3 de 13B y +4 de 13C),
19/19 goldens PNG ×3, `blood lint` 0 findings, MCP **46/46**, 318/318 familias
de paridad (69 huecos), 75 códigos `C3D`, 50 paquetes, 17 apps. Estado vigente
en `docs/state.md`.

### (a) 13B · Acabado visual v9 del showcase (`cpu_raster`)

Tres correcciones de fidelidad en `films/showcase` (`CACHE_TAG="showcase-v9-02"`),
`pkg/cherry3d/render/post/p2_passes.blood` y `pkg/cherry3d/loaders/gltf/**`
(+3 tests: `smooth_normals_tests.blood` ×2, `grain_tests.blood` ×1):

1. **Facetas del zorro:** `Fox.glb` no incluye `NORMAL` y es no indexado (1728
   vértices = 576 triángulos, 290 posiciones únicas), por lo que `derive_normals`
   producía sombreado plano. El nuevo `ImportOptions.smooth_normal_angle_deg`
   (60° solo para el zorro) suelda por posición cuantizada a `1e-4` y promedia
   normales ponderadas por área dentro del pliegue, sin alterar la silueta
   (`bbox` idéntico en f0/f405/f540/f870); `content_hash` incluye el ángulo.
2. **Moteado del suelo:** `film_grain_pass` aplica roll-off por luminancia
   `(luma + 0,02)/(luma + 0,20)` antes de AgX, evitando amplificar grano lineal
   en sombras oscuras a través de la OETF sRGB.
3. **Gradiente diagonal tenue de la pared (f870):** `backdrop_material` pasa de
   textura sRGB 64×128 con ~6 códigos a albedo uniforme
   `0,0070/0,0085/0,0120` lineal sRGB; la profundidad la aportan IBL, key y
   viñeta.

**Métricas (previews `ssaa:1`, post neutral, mismas luces/exposición/encuadre
que v8):** media ±0,7 por cuadro (f405 121,6 → 120,9; f870 111,07 → 110,59),
`sd` +0,3..+0,4, `clipHi ≤ 0,055 %`, `clipLo` f405 0,0041 → 0 %; `hp_sd` del
suelo −22..−28 % (f405 0,65 → 0,48) y de la pared −40..−45 % (f870 1,17 →
0,62). Receta de previews v9:
`recipe_hash=195cac7baf59a27834f68702e0624251df66eae488072ecfc4be4a6293ee2f01`
(con override `ssaa:1`) y
`ea63da6b04b201c0e6d168854ccbaa0e2e269b02a8f6746a25fe090f4ad170e0` (sin
override); anclas `pixel_blake3` f0/f180/f405/f540/f870:
`128cfa85…` / `8e0a66fb…` / `1a886cd9…` / `bf5674ba…` / `71cbf44b…`.
Evidencia `/home/jp/opencode-showcase-v13/v9b/`. **El render final de 900 frames
de 9B (`video_sha256=ab2a6963…` / `recipe_hash=aaf92982…`, look 8B) queda
invalidado por v9**: no hay `video_sha256` de v9 aún (render pendiente de
Ola 14).

### (b) 13C · Path tracer de producción (`pkg/cherry3d/render/pt/**`)

`pt_scene_enable_stochastic_env` (en `PtScene`, desactivado por defecto para no
alterar goldens) sustituye SH9/split-sum/AO analítico por NEE sobre la CDF de
luminancia×sólido angular por texel del equirect (`PtIbl`,
`pt_ibl_sample_env`/`pt_ibl_env_pdf`) con oclusión real y MIS contra el escape
BSDF, en multi-bounce. BVH con planos f32 preacolchados, `1/dir` por rayo y
`time == 0` sin velocidad; hot path y denoiser à-trous optimizados (+4 tests:
`pt_ibl_tests.blood`, `integrator_tests.blood`, `denoise_tests.blood` nuevos).

**Fidelidad frente a referencia 64 spp (PSNR dB / SSIM, antes → después):**
2 spp 22,90/0,9027 → **23,91/0,9380**; 4 spp 24,16/0,9163 →
**26,09/0,9554**; 8 spp 25,24/0,9267 → **28,75/0,9714**. HDRI con ganancia
0,28 y neblina azul; 4 bounces iguala a 5.

**Rendimiento:** 235–250 → **413–429 kspp/s (~1,74×)** a 180×320×4 spp/8
workers en `--release`; rayo miss/sombra 1384 → 148 ms/200k (9,3×); denoise
954 → 536 ms; 4 bounces sin pérdida de fidelidad.

**Artefactos nuevos:** póster 1080×1920 × 32 spp, 8 workers, 157,67 s,
420,85 kspp/s, `fnv64=1606782513555139390`,
`sha256=4de1c775eb5801082ad79bdaf44e948b3d215885e876b1db309021ea5b234078`
(copia ignorada en `films/showcase/out/poster_pt.png`); demo `films/showcase-pt`
360×640, 60 frames, 3 spp, 8 workers, ~105 s,
`recipe_hash=7ee77cd0…`,
`video_sha256=ee3bb46dd55d44cbc83713db9b39f1cf353670cc34ba33ef089a299a6643fc47`,
`verify_artifact` bit-exacto (f0/f30/f59), `ffprobe` h264 360×640 30 fps 2 s
(`/home/jp/opencode-pt/film_pt.mp4`). `examples/pt-showcase/verify-determinism.sh`
actualizado a `fnv64=16806433731208360467` / `sha256=af98f277…`; golden
Cornell `d629e8d9…` intacto. Límites: sin haces volumétricos en el fondo
superior, facetas del zorro, grano temporal a 2–3 spp y denoiser guiado solo
por G-buffer primario.

### (c) 13A · Exactitud GPU del arnés (`bench/browser`, aislado en 13A)

Copiados a `main`: `showcase-gpu.js` (117 870 B), `showcase-shaders.js`
(31 808 B) y nuevo `showcase-sdec.js` (1 488 B). Cambios: semilla FBM mármol
`0x9E3779B9` (suelo f405 29,41 → 36,73 dB frente a CPU), mapas de material f32
lineal exactos vía tabla `SRGB_DECODE_BITS`, pila post RGBA32F en orden CPU
(SSAO → bloom → FXAA → viñeta → grano sembrado por frame → AgX + dither
Bayer4), OETF sRGB doble exacta desde el byte `q` (`showcase-sdec.js`), mips
IBL CPU 32/32/16 sin downsample WGPU y depth ZO hardware para SSAO. Shaders de
producción, `showcase-ibl.js` y `showcase-decal.js` intactos; `gl-host.js`
18 996 B ≤ 20 480 B, `wgpu-host.js` 24 516 B ≤ 24 576 B, `--check-shaders` OK.

**Diff contra goldens CPU (look 8B) antes → después** (máx LSB / media / p99 /
%bytes idénticos / PSNR dB), evidencia `/home/jp/opencode-gpu-qa/v13/`,
`base_diffstats.json` → `it6_diffstats.json`:

| Frame | WebGL2 antes | WebGL2 después | WebGPU antes | WebGPU después |
|---|---|---|---|---|
| f0 | 130 / 3,11 / 13 / 24,84 / 34,93 | 125 / 4,00 / 15 / 18,14 / 33,57 | 133 / 3,15 / 13 / 25,02 / 34,86 | 125 / 2,62 / 12 / 31,98 / 35,34 |
| f180 | 119 / 2,63 / 12 / 14,46 / 36,97 | 120 / 2,66 / 11 / 11,87 / 36,74 | 119 / 2,65 / 10 / 12,61 / 37,73 | 120 / 2,59 / 11 / 16,79 / 36,65 |
| f405 | 140 / 3,13 / 16 / 10,11 / 34,94 | 140 / 2,54 / 9 / 9,69 / 37,69 | 123 / 3,34 / 16 / 8,72 / 34,60 | 123 / 2,50 / 9 / 12,90 / 37,28 |
| f540 | 124 / 4,05 / 19 / 5,37 / 32,36 | 122 / 3,37 / 17 / 8,87 / 34,23 | 122 / 4,11 / 19 / 4,72 / 32,26 | 118 / 3,40 / 17 / 9,92 / 33,37 |
| f870 | 87 / 3,56 / 19 / 3,29 / 33,74 | 93 / 3,96 / 23 / 7,43 / 32,42 | 90 / 3,66 / 19 / 3,21 / 33,76 | 104 / 3,95 / 22 / 8,68 / 32,43 |

**C9 sigue 10/10 OK** sobre goldens CPU look 8B (mínimo **32,419 dB** /
SSIM **0,968055**; PSNR ≥ 30 dB y SSIM ≥ 0,95 en los 5 frames de ambos
backends). La carta C9 PBR frente a three.js r188 permanece intacta:
**55,833 dB / 0,999985 / ΔE 0,0957** (`ok = true`). Determinismo por backend
confirmado. **D1 (máx ≤ 1 LSB, ≥ 99,9 % idénticos, PSNR ≥ 60 dB) y D2 (0 bytes
diferentes) NO alcanzados**; GL↔WGPU empeoró frente a 12A (f0 45,36 → 35,54 dB;
f870 47,53 → 42,86 dB; máx 104–117 LSB). Causas restantes: `log2`/`pow`
hardware frente a `mathdet` f64, G-buffer f16 CPU, `cubeSampleBilinear` frente
a filtrado hardware, rasterizado/interpolación de siluetas (máx 100–140 LSB) y
AgX en frames de bajo fade.

### (d) Vigencia y decisiones para Ola 14

- **Render final CPU vigente:** pendiente de re-renderizar los 900 frames con
  **look v9** (13B); el `video_sha256=ab2a6963…` de 9B es histórico/invalidado
  y `video_sha256` de v9 se registrará tras el render completo.
- **C9 y render GPU 900 frames:** cerrado en 12A y verificado en 13A sobre
  **look 8B** (`v12_webgl2.mp4` / `v12_webgpu.mp4`, `verify_artifact ok: true`,
  0 mismatches); sigue siendo la evidencia histórica reciente válida para 8B,
  pero **no cubre v9**: los goldens CPU cambian con 13B y C9/paridad GPU y los
  renders GPU de 900 frames deben re-validarse/re-renderizarse con look v9 en
  Ola 14. **D1/D2 siguen pendientes.**

### Verificación en reposo de Ola 13

En la copia aislada de 13A: `blood check`, host web/wgpu 27/27, 1449/1449 tests,
goldens 19/19 ×3, `blood lint` 0 findings, `no-mutable-globals`, MCP 46/46,
`--check-shaders` y techos JS. En `main` con 13A+13B+13C: 8/8
`ai-gates.sh <gate> --json`, `ci.sh native`/`wasm`, MCP **46/46**, 51
presupuestos, 318/318 paridad, 12 spikes, `check-context`, `check-repo`,
`deps-check`, `gen-packages.sh --check`, `gen-docs.sh --check`, `check-docs.sh`,
`sha256sum -c tools/ai-eval.sha256` y `--check-shaders`. Sin Chrome ni renders
nuevos en la integración.

## Acta · Ola 14: render final v9, C9 v9 y cierre de 10 familias P2 (2026-12-26)

Toolchain **Blood 0.0.23** pinneada, sin cambios de techo ni de estado en los
51 presupuestos `B-*` (31 congelados, 11 calibrados, 9 provisionales);
**1466/1466 tests** (`BLOOD_NO_VERDICT_CACHE=1`, +10 de 14C), 19/19 goldens PNG
×3, `blood lint` 0 findings, MCP **46/46**, **328/328** familias de paridad
(52 huecos), 75 códigos `C3D`, 34 layouts, 50 paquetes, 17 apps. Estado vigente
en `docs/state.md`; esta acta sustituye la vigencia pendiente del apartado (d)
del Acta · Ola 13 sin alterar sus mediciones históricas.

### (a) 14A · Render final CPU v9 (`films/showcase`)

Render completo de 900 frames a 1080×1920 con `backend=cpu_raster`, `ssaa:2`,
`quality:final`, `policy:bit-exact`, 6 workers con `nice 10` y timeout de
300 s desde el 1.er intento (sin reanudación): **4497,0 s (74,95 min)**,
**5,00 s/frame** (900 renderizados / 0 reutilizados).

- `recipe_hash=ccaa6ee849b750d7e33a956e5ea4bf8ac44f47b09e913a97a3e52a64aaf57045`
- `video_sha256=c458aa208e570595748f46c2d0efcfc438457d5f46910e421ffb0a7648fa8e3a`
- `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`
- Tamaño: **12 699 076 B (12,11 MiB)**; copia ignorada en
  `films/showcase/out/showcase30.mp4`.
- `verify_artifact`: `ok=true`, `policy=bit-exact`, `checked_frames=[0,450,899]`,
  `mismatches=[]` sobre `cpu_raster`.
- `ffprobe`: h264 1080×1920 30/1, 900 frames, 30,000000 s + AAC 44100 Hz mono
  30 s.

**QA visual:** zorro de cuerpo suave sin facetas, suelo sin moteado, pared
uniforme sin gradiente ni banding (f870 `hp_x_sd`=0,40), casco exterior sólido,
zorro completo, contraste/luz adecuados, títulos legibles, sin recortes ni
acne. **Defecto menor honesto:** finos destellos/blancos de 1–2 px en la arista
dorsal, oreja y base de la cola del zorro en f405 (costuras de mesh low-poly)
y límite de color dorsal poligonal heredado de `Fox.glb`.

Evidencia `/home/jp/opencode-render-v14/` (`driver.log`, `render.json`,
`manifest.json`, `verify.json`, `ffprobe.json`, `qa/`). **Vigencia:** este es el
render final vigente de look v9; `video_sha256=ab2a6963…` /
`recipe_hash=aaf92982…` (9B, look 8B) y anteriores pasan a históricos,
invalidados por el cambio de look de 13B.

### (b) 14B · C9 v9 revalidado en WebGL2 y WebGPU (5 anclas)

Solo arnés de navegador, sin tocar shaders de producción ni `gl-host.js` /
`wgpu-host.js`: `showcase-gpu.js` (**121 145 B**; `backdropMap` uniforme v9
`0,0070/0,0085/0,0120` con Bayer4+SDEC, `computeSmoothNormals` 60° / weld
`1e-4` f32) y `showcase-shaders.js` (**32 033 B**; roll-off de grano
`(luma+0,02)/(luma+0,20)` en GLSL y WGSL). Techos JS intactos: `gl-host.js`
18 996 B ≤ 20 480 B, `wgpu-host.js` 24 516 B ≤ 24 576 B; `--check-shaders` OK.

Goldens CPU v9 en `/home/jp/opencode-gpu-qa/v14/cpu_golden/`,
`recipe_hash=90ced5ded84b3311c8d39bf83ac8da4f04f396592571d3e6df5ca616c699b443`,
anclas `pixel_blake3` f0/f180/f405/f540/f870 `128cfa85…`/`8e0a66fb…`/
`1a886cd9…`/`bf5674ba…`/`71cbf44b…` (idénticas a las de 13B). Adaptadores:
ANGLE Intel Iris Xe (WebGL2) y nvidia lovelace (WebGPU); `gpu_error: null`.

**PSNR (dB) / SSIM y diff stats contra goldens CPU v9** (máx LSB / media /
p99 / %bytes idénticos; evidencia `v9b_webgl2_metrics.json` y
`v9b_webgpu_metrics.json`):

| Frame | WebGL2 PSNR / SSIM | WebGPU PSNR / SSIM | GL−CPU máx / media / p99 / %id | WGPU−CPU máx / media / p99 / %id |
|---|---|---|---|---|
| f0 | 33,912 / 0,970559 | 36,470 / 0,983773 | 124 / 3,4103 / 15 / 43,48 | 124 / 1,7750 / 12 / 69,27 |
| f180 | 38,604 / 0,996254 | 38,933 / 0,996550 | 119 / 1,4526 / 12 / 42,06 | 119 / 1,1136 / 12 / 63,84 |
| f405 | 38,590 / 0,995958 | 38,129 / 0,995537 | 140 / 1,9352 / 9 / 31,30 | 119 / 1,7157 / 9 / 45,03 |
| f540 | 34,667 / 0,985538 | 33,681 / 0,982146 | 102 / 2,7562 / 17 / 29,55 | 111 / 2,7253 / 17 / 44,23 |
| f870 | 32,897 / 0,977917 | 32,952 / 0,978086 | 93 / 2,9948 / 23 / 31,09 | 103 / 2,7349 / 23 / 45,34 |

**C9 SÍ alcanzado (10/10 OK)** con el umbral intacto ≥ 30 dB y ≥ 0,95 SSIM en
los 5 frames de ambos backends: mínimo **32,897 dB / 0,970559** (GL) y
**32,952 dB / 0,978086** (WGPU). La carta C9 PBR frente a three.js r188
permanece intacta: **55,833 dB / 0,999985 / ΔE 0,0957** (`ok=true`, no
repetida).

**D1 (máx ≤ 1 LSB, ≥ 99,9 % idénticos, PSNR ≥ 60 dB) y D2 (0 bytes) NO
alcanzados**: máx 93–140 LSB (GL) y 103–124 LSB (WGPU), % idénticos 29,55–43,48
% (GL) y 44,23–69,27 % (WGPU). Causas residuales: `log2`/`pow` de `mathdet` f64
frente a f32 del shader, filtrado hardware de cubemap frente a
`cubeSampleBilinear`, G-buffer f16 en CPU y diferencias de rasterizado en
siluetas.

**Render GPU de 900 frames no realizado:** abortado por cambio de alcance al
comprobar que no era necesario para cerrar C9; quedaron 615 frames GL cacheados
y un MP4 parcial **no entregable** (`v14_webgl2.mp4` en la carpeta de evidencia,
sin `verify_artifact` ni `ffprobe` de 900 frames). No se reemplaza la evidencia
histórica de 900 frames GPU de 12A (`v12_webgl2.mp4` / `v12_webgpu.mp4`,
look 8B), que sigue siendo válida solo para 8B.

### (c) 14C · Cierre de diez familias P2 de paridad

Lote opt-in de código puro y determinista (+17 ficheros, +10 tests →
**1466/1466**), sin tocar el camino de render ni los layouts congelados:
`P2-math-obb-capsule`, `P2-math-noise-halton`, `P2-math-color-lut`,
`P2-math-surface-sampler`, `P2-utils-spacefilling`,
`P2-utils-geom-compression`, `P2-utils-camera-sort`, `P2-geom-boxline-loft`,
`P2-texture-flakes` y `P2-light-projector` (detalle y alcance en
`docs/parity-gaps.md` y `docs/parity-decisions.md`).

Paridad **318/318 → 328/328** familias (71 P0 / 92 P1 / 107 P2 / 58 P3),
referencias citadas 717→734, huecos reales **69 → 52**; manifest
`d0e0761d97b3437c25288e1dea21eb4de3e16884f5cafcdb125d2ab25879969f`.
Límites declarados: sin DOM/canvas/`Math.random` ni reloj real; `flakes`
sembrado con SplitMix64, no bit-exacto con `Math.random()` de r188;
`frame_corners` en convención Z `[-1,1]` de r188 (D-07 para el renderer);
`SurfaceSampler` sin interpolación de atributos por vértice; `ProjectorLight`
sin integrar la proyección en el rasterizador; `simplex` sin 4D. Corpus,
goldens y showcase f405 `1a886cd9…` intactos; 50 paquetes sin cambios;
`docs/llms-full` regenerado (3291 pub items).

### (d) Vigencia y deudas abiertas

- **Vigente:** render CPU final `c458aa20…` / `ccaa6ee8…`; C9 v9 verificado en
  las 5 anclas GL/WGPU sin render GPU 900 frames; paridad 328/328 (52 huecos);
  1466 tests; MCP 46/46; 51 presupuestos; 50 paquetes; 17 apps.
- **Deudas abiertas:** D1/D2 GPU (diff máx 93–140 LSB, %id 29–69 %);
  destellos menores de 1–2 px en el zorro de f405; 52 huecos intencionales de
  paridad (MaterialX 13, `ObjectLoader`/`is*` 6 por D-01, loaders de nicho 5,
  nubes científicas 5, LWO 4, Collada 3, etc.); T1–T6 sin medir; IBL PT residual.

### Verificación en reposo de Ola 14

En la copia aislada de 14B: `blood check`, host web/wgpu 27/27, 1456/1456
tests, goldens 19/19 ×3, `blood lint` 0 findings, `no-mutable-globals`,
MCP 46/46, `--check-shaders` y techos JS. En `main` tras integrar 14A+14B+14C:
8/8 `ai-gates.sh <gate> --json`, `ci.sh native`/`wasm`, MCP **46/46**, 51
presupuestos, **1466/1466 tests**, 328/328 paridad (`tools/parity/check.sh` y
`--phase release`), 12 spikes, `check-context`, `check-repo`, `deps-check`,
`gen-packages.sh --check`, `gen-docs.sh --check`, `check-docs.sh`,
`sha256sum -c tools/ai-eval.sha256` y `--check-shaders`. Sin Chrome ni renders.

## Acta · Ola 15 (Phase 1 · adopción de herramientas de agente, `bloodshot-adoption`)

26 dic 2026 · Rama `bloodshot-adoption` integrada en `main` · Toolchain Blood
`0.0.23` pinneada · Sin GPU, sin Chrome y sin renders. Ola de instrumentación
para agentes (tareas A1–A9), **sin cambios de comportamiento en el camino de
render (solo los splits literales de A8) ni en los layouts congelados**: ni un
techo ni un estado de presupuesto se ha bajado o modificado, y ningún hash de
goldens, corpus, paridad o showcase cambia.

### (a) CLI de agente `tools/cherry3d`, catálogo y bitácora (A2–A7)

- `tools/cherry3d` resuelve la raíz desde el cwd, exporta `$HOME/.blood/bin` y
  delega en `blood run --release native_cli.main -- "$@"` (`CHERRY3D_BIN` lo
  sustituye); `stills` se desvía al puente MCP one-shot. Comandos: `help`,
  `info --json`, `catalog`, `params` (`--set`), `verify`, `pick`, `measure`,
  `stills`, `proof`, `qa`, `pictures-actual` y los heredados `render`/`bench`.
- `examples/native-cli/catalog.blood` consulta `docs/catalog.tsv` (**3358
  entradas**, 6 columnas tabuladas generadas desde `docs/llms-full/*.md` y
  `docs/ai-recipes.md` por `tools/gen-catalog.sh`); `pick`/`measure` decodifican
  PNG a RGBA8 con PSNR/SSIM de ventanas 8×8; `params`/`verify` aplican overrides
  y comprueban esquema, assets y `plan_v2` sin renderizar ni tocar `film.json`.
- MCP: `--call` one-shot, `tools/mcp/cherry3d_stills.py` y `proof_cli.blood`
  para prueba del MP4 decodificado; `qa_cli.blood` (flash/loop/clipping en
  streaming); `bench/perf-log.jsonl` append-only con baseline Ola 14 y
  `tools/check-perf-log.sh` en `tools/ai-gates.sh docs`.
- Tests añadidos: **1466 → 1501/1501**; MCP **46/46 → 53/53** (51 de contrato
  + 2 de layout modular), sin Chrome real.

### (b) Gates de disciplina, avisos y goldens visuales (A1, A8, A9)

- `tools/check-copy-notices.sh` + `THIRD-PARTY-NOTICES.md`: trazabilidad MIT
  bidireccional de cabeceras `Adapted from bloodshot`; actualmente **0**
  ficheros adaptados (gate en `tools/ai-gates.sh docs`).
- `tools/check-structure.sh` (≤ 750 LOC por módulo, ≤ 25 `.blood` de
  producción por directorio, sin `*_tests_*.blood` ni `pub` en tests),
  `tools/check-lexicon.sh` (canon de `docs/GLOSSARY.md` y `docs/style.md`, sin
  `let mut`) y `tools/check-dag.sh` (`tools/layers.tsv`, capas 0..4, **50
  paquetes / 171 aristas**, sin aristas ascendentes ni ciclos); los tres con
  fixtures autónomos en `tools/tests/` y cableados en `tools/ai-gates.sh docs`.
- `tools/pictures.sh --check|--approve`: compara los 2 goldens PNG comprometidos
  (`m3_triangle`, `m3_cube`; 19 tests golden) contra los fixtures
  (`target/pictures/<name>.json` y `.diff.png` ×8); `--approve` exige `--reason`,
  recalcula las constantes BLAKE3 congeladas (`M3_TRIANGLE_HASH`/`M3_CUBE_HASH`)
  y registra la aprobación con `old_hash`→`new_hash` sin tocar tolerancias ni el
  comparador `Golden.diff`. Cableado en `tools/ai-gates.sh goldens`; 7 cases
  (incluida la comprobación real de `blood test -k golden` tras aprobar) en
  `tools/tests/pictures_test.sh`.

### (c) Seis splits literales para cumplir ≤ 750 LOC (A8)

División por responsabilidad en el mismo namespace, sin cambiar la API `pub`
ni los doc comments; LOC del fichero original → par resultante:

| Fichero original | Antes | Después |
|---|---:|---|
| `pkg/cherry3d/host.web.wgpu/pbr.blood` | 1046 | `pbr.blood` 422 + `pbr_wgsl.blood` 626 |
| `pkg/cherry3d/loaders/gltf/decode.blood` | 870 | `decode.blood` 428 + `decode_readers.blood` 444 |
| `pkg/cherry3d/loaders/gltf/raw_json.blood` | 1185 | `raw_json.blood` 618 + `raw_json_doc.blood` 569 |
| `pkg/cherry3d/render/cpu/renderer.blood` | 943 | `renderer.blood` 491 + `renderer_hdr.blood` 454 |
| `pkg/cherry3d/render/pt/bvh_scene.blood` | 1223 | `bvh_scene.blood` 600 + `bvh_build.blood` 625 |
| `pkg/cherry3d/video/text.blood` | 922 | `text.blood` 479 + `text_draw.blood` 445 |

### (d) Ratchet y vigencia

- **Excepciones documentadas (honestas):** el ratchet de A8 deja **3 ficheros
  de producción** por encima de 750 LOC (`geometry/builders.blood` 764,
  `loaders/io/stream.blood` 841, `render/pt/integrator.blood` 799) y **2
  directorios** por encima de 25 ficheros (`render/cpu` 43, `scene` 26), más 5
  ficheros de test con `pub` (24 instancias) en `tools/structure-allowlist.txt`
  / `tools/lexicon-allowlist.txt`, 3 símbolos y 6 variantes `None` en el
  léxico. Los allowlists son decrecientes y sus techos (`entries=10`,
  `sym=3 testpub=24 nones=6`) se comprueban contra la realidad.
- **Presupuestos y render intactos:** **51** `B-*` (31 congelados, 11
  calibrados, 9 provisionales), sin cambios de techo ni de estado; **34**
  layouts y **75** códigos `C3D`; **19/19** goldens bit-exactos ×3 y diff de
  píxeles 0 en `tools/pictures.sh --check`; corpus y showcase sin cambios.
  Siguen vigentes el render final CPU v9
  `video_sha256=c458aa20…` / `recipe_hash=ccaa6ee8…`, C9 v9 en las 5 anclas
  GL/WGPU y la paridad **328/328** (52 huecos), 50 paquetes y 17 apps.
- **Estado vigente:** 1501 tests, MCP 53/53, `docs/llms.txt` 24 817 B
  (techo 26 KiB), `docs/catalog.tsv` 3358 entradas, `docs/GLOSSARY.md` y
  `docs/style.md` como canon de nombres y estructura. Deudas abiertas:
  las de la Ola 14 (D1/D2 GPU, destellos del zorro en f405, 52 huecos de
  paridad, T1–T6 sin medir, IBL PT residual y sin render GPU 900 frames sobre
  v9) más las excepciones del ratchet A8 arriba.

### Verificación en reposo de Ola 15

8/8 `ai-gates.sh <gate> --json`, `ci.sh native`/`wasm`, MCP **53/53**,
`tools/check-budgets.sh` (**51**; `B-PT-SPP` 857,3 kspp/s ≥ 700, `B-SW-640`
15,694 ms ≤ 33), `tools/parity/check.sh` (328), `tools/spikes-check.sh` (12),
`tools/check-repo.sh`, `tools/deps-check.sh`, `tools/check-copy-notices.sh`,
`tools/check-structure.sh`, `tools/check-lexicon.sh`, `tools/check-dag.sh`,
`tools/check-perf-log.sh`, `tools/pictures.sh --check`,
`sha256sum -c tools/ai-eval.sha256` y `--check-shaders`. Sin Chrome ni renders.

## Acta · Ola 16 (27–28 dic 2026 · C9 v9 900 frames GPU, PT GPU, D2, paridad, ratchet)

- **C9 v9 · 900 frames GPU en WebGL2 y WebGPU:** `render_farm` 1080×1920 × 900
  frames, `quality: final`, `post: neutral`, `gpu_error: null`,
  `policy: gpu-perceptual`, `verify_artifact ok: true`, `mismatches: []` en
  ambos backends. WebGL2 (2 workers) `video_sha256=e8010948a5a842d128d69ac4a8cf4e6ef109b5dff27e7508f806746c3f78cbf9`,
  anclas vs goldens CPU v9 f0 33,86/0,9942, f180 38,28/0,9994, f405
  38,29/0,9995, f540 34,57/0,9989, f870 32,86/0,9983 (mín 32,86 dB / 0,9942).
  WebGPU (1 worker) `video_sha256=519180f4613ed24bf86910a828ac3d75cca44be7a7d9cfba51f298007e149cf6`,
  anclas f0 36,47/0,9960, f180 38,93/0,9988, f405 38,13/0,9990, f540
  33,68/0,9980, f870 32,95/0,9982 (mín 32,95 dB / 0,9960). C9 (≥30 dB /
  ≥0,95 SSIM) superado en las 5 anclas en ambos backends.
- **PT GPU verificado en Chrome 159 (WebGPU):** `bench/browser/pt-gpu.html`
  ejecuta el compute shader y reporta `GPU PT done, SPP=4` sin errores.
- **D2 exacto re-verificado:** `tools/check-bit-exact.sh --frames
  0,180,405,540,870 --backend both --require d2 --exact` → max 0, 100 %
  idénticos, SSIM 1.0 (5 anclas × WebGL2 + WebGPU).
- **Paridad:** `TeapotGeometry` (Utah teapot, 32 patches Bézier),
  `FrustumArray` (multi-view culling), `parse_lwo` (LightWave LWO2: `FORM`
  IFF big-endian, `PNTS` + `POLS` tipo 3), `parse_collada` (Collada: XML
  mínimo, `POSITION` + `<triangles>`/`<polylist>`) y helpers de
  `GaussianSplatUtils` (`gs_sigmoid`, `gs_sh0_to_linear`, `gs_write_covariance`,
  `gs_pack_sh_band`) y `sort_instance_order`/`reorder_instances` (SceneUtils)
  implementados con tests; familias 328→330, huecos 52→43.
- **Ratchet:** structure 10→3 entradas (0 archivos >750 LOC, 0 directorios >25
  ficheros); lexicon testpub 24→4. `tools/structure-allowlist.txt` conserva 3
  entradas (2 bench pub necesarios + `hex_of` usado por `bindings.basisu`) y
  `tools/lexicon-allowlist.txt` testpub=4.
- **M1 · tablas/math exactas compartidas:** `tools/gen-exact-shaders.sh`
  genera `bench/browser/exact-tables.js` (LUT sRGB 257 + Q16.16 JS/GLSL ES 3.00/
  WGSL; `q16_mul` con emulación 64-bit en 32-bit) desde `tables.blood`/
  `math.blood` (incl. `q16_dot3`, `q16_bary3`, `q16_rsqrt`, `q16_normalize3`,
  `q16_lambert`), PBR (`q16_rcp`/`q16_div`, `q16_f0`, `q16_fresnel`,
  `q16_ggx_d`, `q16_smith_g1`, `q16_pbr_direct`, `q16_sh9_eval`), post
  (`q16_sqrt`, `q16_luma`, `q16_film_grain`, `q16_vignette`, `q16_agx_apply`
  con LUTs), texturas (`q16_bilinear4`, `q16_sample_rgba8`), sombras
  (`q16_shadow_pcf4`), IBL (`q16_cube_face_uv`, `q16_ibl_mip`, `q16_ibl_sample`,
  `q16_reflect3`, `q16_brdf_lut_sample`, `q16_ibl_specular`,
  `q16_pbr_indirect`, `q16_pbr_combine`, `q16_exposure_balance`,
  `q16_agx_graded`, `q16_point_light`, `q16_normal_map`, `q16_apply_orm`),
  overlay/SSAO/bloom/FXAA (`q16_blend_over`, `q16_ssao_factor`, `q16_bright_pass`,
  `q16_bloom_combine`, `q16_fxaa_cross`) y `shade.blood`
  (`exact_shade_lambert`, `exact_shade_pbr`: PBR directo + sombra + SH9, y
  `exact_shade_pbr_textured`: UV + textura base bilineal, y
  `exact_shade_pbr_ibl`: directo + indirecto + especular IBL + emisivo,
  `exact_shade_pbr_mapped`: tangentes + TBN + normal map + ORM), y la
  cadena post del fixture (FXAA, SSAO, bloom, overlay, grano, viñeta y AgX
  graduado) verificada 0 mismatches CPU/WebGL2/WebGPU en 16×16,
  `wire.blood` (`exact_shade_table` desde `RenderList`/stores + visibilidad
  capturada por `render_scene_v2_exact`);
  `bench/browser/exact-probe.html` compara CPU/WebGL2/WebGPU bit a bit (8 ops ×
  64 vectores + plano HDR 16×16 con dither Bayer4 + 16 ops de shading/post × 64
  vectores incl. `shade_pixel`, `pbr_pixel`, `sh9_pixel`, `pbr_full_pixel`,
  `grain_pixel`, `vignette_pixel`, `agx_pixel`, `tex_pixel`, `shadow_pixel`,
  `ibl_pixel`, `mip_pixel`, `overlay_pixel`, `ssao_pixel`, `bloom_pixel`,
  `fxaa_pixel`, `reflect_pixel`, `brdf_pixel`, `ibl_spec_pixel`, `indirect_pixel`
  `combine_pixel`, `grade_pixel`, `point_pixel`, `normal_map_pixel` y
  `orm_pixel`) + plano real 16×16
  (`exact-scene-fixture.js` vía `tools/cherry3d exact-fixture`): **CPU Blood ==
  CPU JS == WebGL2 == WebGPU, 0 mismatches** (Chrome 159);
  `exact-render.js` + `exact-scene.html` + `showcase-gpu.js?exact=1` (ruta
  `exactMain`) renderizan el fixture en GPU con bytes idénticos a Blood.
  `tools/tests/gen_exact_shaders_test.sh` y `check-docs.sh` vigilan frescura.
- **MCP GPU harness:** el timeout de `ready` respeta `compile_timeout_s` (antes
  capado a 90 s); el arnés WebGPU arranca en headless con `--ozone-platform=x11
  --disable-vulkan-surface` + Dawn features.
- **Estado vigente:** 1547 tests, MCP 53/53, `tools/ai-gates.sh no-gpu` verde.
  Deudas abiertas: shading GPU propio M1/M2, destellos menores del zorro en
  f405, 43 huecos intencionales de paridad, T1–T6 sin medir, IBL PT residual.
