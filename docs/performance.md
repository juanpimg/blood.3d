# Rendimiento y presupuestos

Resumen de §4 y §5.4 del
[roadmap](superpowers/plans/2026-12-23-blood-3d-roadmap.md). La tabla completa
de presupuestos `B-*` vive en el roadmap (§4) y, desde M0, en
`bench/budgets.blood` (45 filas: 31 congeladas, 11 calibradas y 3
provisionales de hot paths añadidas en M28); los techos de tamaño wasm que
aplica la CI están en `size-budget.json`.

## Unidades canónicas

- **bytes brotli** para wasm: el artefacto exacto es wasm release + strip + WGSL
  embebido + glue JS minificado.
- **MiB** para binarios nativos y memoria. La tabla de presupuestos escribe los
  binarios nativos en **KiB** (`B-NATIVE-*`): es la misma unidad con otro
  múltiplo y 1536 KiB = 1,5 MiB exacto, así que las cifras son comparables sin
  redondear. El resto de medidas de memoria y RSS van en MiB.
- **ms** para tiempo.
- **cuentas** para draw calls, asignaciones, variantes y pipelines.

Una cifra sin unidad no entra en un presupuesto.

## Estados de presupuesto

`provisional` → `calibrado` → `congelado`. Todas las filas empiezan
`provisional` en M0, se calibran en el hito que las mide por primera vez y se
congelan en M26 con acta en `bench/calibration.md`.

- La CI **bloquea** las filas `calibrado` y `congelado`.
- Las `provisional` se miden y se publican, pero no bloquean.
- Cambiar un techo o un estado exige un PR con la medición adjunta y un acta en
  `bench/calibration.md`.

## Clases de puerta

- **`dura`:** corre en la CI normal (CPU, software, tamaño, allocs, handles,
  goldens CPU, traza de `Gpu.Sim`).
- **`referencia`:** corre en un runner con GPU y se publica como informe con
  sus números.

## "Debe" frente a "objetivo"

**"Debe"** es una puerta de CI. **"Objetivo"** es un número inicial que se
calibra con la primera medición real y luego se congela.

### Dirección: techos y suelos

Casi todos los `B-*` son **techos** (`measured ≤ ceiling`). `B-SIMD` es la
excepción: mide el speedup SIMD en permille y es un **suelo** (`measured ≥
floor`), porque más aceleración nunca es peor. Su `primary` (1000 = 1×, igual de rápido) es el
mínimo exigido y `secondary` (2000 = 2×) es el objetivo; no son máximos; el
campo `ordered` solo mantiene los mínimos en orden creciente.
`bench/budgets.blood` documenta la misma regla y el acta de recalibración en
`bench/calibration.md`.

## Doctrina techo + trinquete

`measured ≤ min(ceiling, ratchet)`. El trinquete se actualiza solo en tags:

- `best × 1.10` para tamaño y memoria.
- `best_p95 × 1.05` (o la banda de ruido de la métrica) para tiempo.

**Jerarquía invariante:** el presupuesto de un subconjunto nunca supera el de su
superconjunto. La CI la comprueba desde M0.

## Protocolo único de benchmark (§5.4)

**Un solo protocolo.** Warmup de 60 frames; medir 300; 3 ejecuciones; se
reportan p50, p95 y p99. La exigencia de CV < 3 % con 6 ejecuciones se reserva a
benchmarks de decisión (los que eligen entre dos diseños). M0 y M26 citan esta
sección; no hay un segundo protocolo.

- **Hardware de referencia** documentado en `bench/HARDWARE.md` con modelos
  exactos de CPU, GPU, RAM, SO y driver, gobernador en `performance`. Cada
  baseline JSON guarda el hardware y la versión de Blood y de blood.3d.
- **Entorno wasm** declarado: Chromium headless con versión pinneada, SIMD on,
  hilos según la decisión `Q-08`, hardware de referencia. El mismo entorno se
  guarda en cada baseline wasm.
- **Escenas:** cubo instanciado ×10k, malla de 1M triángulos, escena tipo Sponza
  en glTF, ciudad procedural, cadena de post a pantalla completa, sombras.
- **Métricas:** ms/frame, triángulos/s, draw calls/s, píxeles sombreados/s, ms
  de CPU por subsistema, pico RSS, memoria GPU por recurso, bytes de shader,
  pipelines, bytes subidos por frame y readbacks.
- **Puertas:** p95 con regresión > 5 % en tiempo o > 10 % en memoria falla en la
  máquina de referencia; en otras máquinas solo se comparan ratios y se avisa.
  La banda de ruido es por métrica, no un CV universal.
- **Medición GPU cuando no hay timestamp query:** N frames entre fences, reloj
  monotónico, sin present, misma fórmula para baseline y candidato,
  incertidumbre declarada.
- **Reproducibilidad:** semilla fija, sin reloj real en la lógica, sin
  aleatoriedad del sistema.

### Protocolo de comparación normalizada de baselines

`blood bench --compare` compara el checksum `ck` del compilador literalmente,
pero `ck` escala con `ips` (iteraciones por muestra, autocalibradas en cada
ejecución): dos corridas tranquilas del mismo build producen `ips` distintos y
fallan con `CHECKSUM_MISMATCH`, no por una regresión. El protocolo de blood.3d
normaliza antes de comparar:

1. **Normalización** (`tools/bench-baseline.py normalize`, cableada en
   `tools/ci.sh native`): convierte `blood bench --format=json` o el NDJSON de
   `--save` en un `Baseline` con `version`, `hardware`, `blood`, `blood3d`,
   `head`, `target`, `protocol: "normalized-v1"` y `entries`. Cada entrada
   guarda `min_ns`, `p50_ns`, `p95_ns` y `p99_ns` **en ns por iteración**
   (`f64`, para conservar precisión por debajo de 10 ns), más
   `ck = raw_ck / ips` (checksum de trabajo por iteración,
   independiente de la autocalibración) y `allocs`/`heap_bytes`/
   `buffer_copies` como procedencia. `rss_bytes = 0`: el pico RSS del proceso
   varía >10 % entre corridas, así que la memoria se gatea por
   `B-ALLOC-*` y no por RSS de bench.
2. **Comparación** (`blood run blood3d.bench.main -- --compare <base.json> <cand.json>`):
   `hardware`, `blood` y `blood3d` se comparan primero y cortan con una única
   `Regression.Hardware`; `head` y `ck` son procedencia y **nunca** gatean.
   Para cada entrada del base, en orden: `MissingMetric` → `Noisy` (spread
   `(p95 - p50) / p50` > 250 ‰ en cualquiera de los dos) → `Time`
   (`p95_cand > p95_base * 1,05`) → `Memory` (`rss_cand > rss_base * 1,10`,
   solo si RSS es conocido). Como máximo una regresión por entrada. La banda
   de ruido de 250 ‰ absorbe la cola de benchmarks cortos en runners compartidos
   sin ensanchar el umbral del 5 % en entradas estables.
3. **Ejecución:** comparar siempre en la misma máquina, con el mismo toolchain
   y sin compilaciones concurrentes; el baseline versionado es
   `bench/baselines/m0.json` y la última corrida de CI se publica en
   `bench/baselines/ci.json` (un solo objeto normalizado, sin líneas
   acumuladas).

```sh
blood bench --samples 20 --json > /tmp/opencode/new.json
python3 tools/bench-baseline.py /tmp/opencode/new.json -o /tmp/opencode/new.b.json
blood run blood3d.bench.main -- --compare bench/baselines/m0.json /tmp/opencode/new.b.json
blood run blood3d.bench.main -- --compare bench/baselines/base.json bench/baselines/regressed.json
```

`tools/check-budgets.sh` complementa la comparación con techos por benchmark y
con la verificación estática de `B-READBACK` (≤ 1 `readPixels` de 1×1 px por
frame en `gl-host.js` y `gl-host-bench.js`; las capturas completas de pantalla
se ejecutan una vez por página, fuera del bucle de frames). `B-SIMD` se publica
como diagnóstico: el suelo de 1000 ‰ tiene un margen menor que el ruido entre
corridas en CI compartida y por eso no se cablea como fila bloqueante.

## Especialización determinista de `mathdet.pow` (Lote 3 diferido)

Los exponentes fijos `{1, 2, 3, 4, 5, 0.5, -1, -2}` evitan `log_f64`/`exp_f64`
con potencias encadenadas en f64 y un único estrechamiento a f32, con el mismo
tratamiento de NaN/Inf/±0 y ≤ 1 ULP frente al oráculo f64 y frente a la ruta
genérica (≤ 2 ULP frente a la cadena f32 pura, techo del contrato 4 ULP).
En 1M llamadas: `pow(x, 2.0)` baja de 25,88 ms a 1,72 ms (**15,0×**) y
`pow(x, 5.0)` de 25,78 ms a 2,11 ms (**12,2×**); la ruta genérica no
especializada (encode sRGB) sube 0,47 ms (1,8 %) por una comparación de
despacho. En escenas completas: `cube_floor_640` 26,08 → 21,00 ms (**1,24×**)
y `canonical_640` 14,60 → 14,46 ms (dentro del ruido). Los 45 techos y estados
`B-*` y los goldens no cambian; el acta completa está en
`bench/calibration.md` y la tabla ULP en `docs/determinism.md`.

## Decisiones estructurales del Lote 3 (raster y formas de fan)

- **Tiles 32×32 y early-Z jerárquico: no aplicados en esta iteración.** El
  binning determinista por bandas (`render_bands`, `pkg/blood3d/render/cpu/band.blood`)
  ya elimina el trabajo redundante de transformar/clipar cada draw en cada banda
  (T1→T4 2,08×, salida byte a byte idéntica a `render_list`) y los tiles
  exigen rehacer `row_origin`/top-left con riesgo de bits. El early-Z
  conservador por tile se midió sin ganancia en el fixture `bench_raster_640x360_10k`
  (`z = 0.5` constante con test `LessEqual`); queda pendiente para el pase M5
  de raster por tiles, con goldens y fixture de overdraw dedicados.
- **`DrawState`/`DrawStats` por préstamo (`view`/`mut view`): descartado por
  medición.** Atravesar `mut stats` hasta `shade_pixel` encareció
  `canonical_640` un +35 % por el aliasaje del préstamo exclusivo con
  `Framebuffer`; la cadena `draw_*_into` y `draw_geometry_into` sí usan
  `mut stats` + `ClipScratch` reutilizable (0 allocs, `@budget`) mientras la
  ruta caliente pública conserva `DrawStats` por valor y la caché de esquinas
  del fan (una sola división `to_ndc` por vértice).
- **`ClipScratch` en la ruta pública:** `clip_triangle_into`/`draw_clip_triangle_into`
  ofrecen la variante sin retorno de 728 B; la ruta caliente mantiene
  `clip_triangle` (structs locales SROA) porque el scratch explícito medía
  +5–10 % en `canonical_640`. Ambas rutas son bit-idénticas (`clip_tests.blood`,
  `draw_tests.blood`).

## Servicio WebGPU ejecutable desde wasm (Lote 3 diferido)

`pkg/blood3d/host.web.wgpu` expone `extern service Wgpu` (18 imports) con host
real en `bench/browser/wgpu-host.js` sobre `WebGpuSubmission`/tape de
`blood3d.render.gpu`; `examples/web-wgpu` lo ejecuta desde wasm32 en
`bench/browser/webgpu-wasm.html`. En RTX 4060 Laptop (Lovelace), 640×360 y
30 frames: `lit_pixels = 74 448`, `gpu_p50 = 0,004 ms` con
`timestamp-query` (`timer_source = 1`), `gpu_error = null`, wasm de 16 671 B;
2 repeticiones idénticas en píxeles y tiempo GPU. Sin adaptador la página
publica `adapter: null` y no inventa cifras. El detalle está en
`bench/calibration.md` y la ABI en `pkg/blood3d/host.web.wgpu/AGENTS.md`.

## MCP determinista de vídeo (validación de extremo a extremo)

`tools/mcp/blood3d_mcp.py` (protocolo MCP `2025-03-26` sobre stdio, 7
herramientas y 4 recursos) gobierna `pkg/blood3d/video` y `ffmpeg` bitexact.
Sobre `tools/mcp/sample-film` (320×180, 24 fps, 1,0 s, 24 frames, semilla
`45523`), la sesión real mostró:

```text
initialize -> 2025-03-26 · 7 herramientas · 56 recursos
project_validate -> frame_count=24, recipe_hash=5f04e97794aa6cd6a33beb2446542d65cd7901bb33776f69594591131e95202c
preview_frame(frame=12) -> pixel_blake3=c2aa4f71c5462ccfb9eb93a35801b40882a3981179d37d18e2c911153d998c27
render_video(format=mp4) -> 24 frames, video_sha256=bf3fb50300d9da0938fbe4cc035dd7ec83b028c35383fea6e74eb12e5441d4dc
verify_artifact -> ok=true, checked_frames=[0,12,23], mismatches=[]
```

`preview_frame` coincide con el `--stats` del binario compilado
(`pixel_blake3` del RGBA8) y con el manifiesto del vídeo final; dos
codificaciones idénticas producen el mismo `video_sha256`. Los 10 tests
`tools/mcp/test_blood3d_mcp.py` cubren protocolo, política, caché, formatos,
límite/timeout y re-renderizado/verificación, y se ejecutan en `tools/ci.sh native`.
