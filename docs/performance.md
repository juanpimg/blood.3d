# Rendimiento y presupuestos

Resumen de §4 y §5.4 del
[roadmap](superpowers/plans/2026-12-23-blood-3d-roadmap.md). La tabla completa
de presupuestos `B-*` vive en el roadmap (§4) y, desde M0, en
`bench/budgets.blood`; los techos de tamaño wasm que aplica la CI están en
`size-budget.json`.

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
