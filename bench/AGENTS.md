# AGENTS · cherry3d.bench

Herramienta **nativa** de medición de cherry3d: el comparador de baselines
(`cherry3d.bench.main`) y los micro-benchmarks que descubre `blood bench`. No es
test-only (su CLI usa `std.sys`), pero tampoco entra en un bundle de producción:
es una herramienta de desarrollo.

## Ficheros

- `package.blood` — manifiesto `cherry3d.bench`, entrada `cherry3d.bench.main`,
  deps por `.Path` a `cherry3d.core`, `cherry3d.testing` y `cherry3d.scene`.
- `main.blood` — CLI: parsea `--compare BASE CAND` (compara baselines) o
  `--budgets [ID]` (valida la tabla de presupuestos o imprime una fila), y
  devuelve el exit code.
- `benchmarks.blood` — micro-benchmarks con la firma que descubre `blood bench`:
  `pub fn bench_*(mut b: std.perf.Bencher) -> u64` (arena, validación de handle
  y `bench_update_world`: 10 000 nodos con 1 000 transforms sucios por step).
- `budgets.blood` — los 51 presupuestos `B-*` (42 de §4 del roadmap + 9 de hot
  paths de M28) como datos (`BUDGET_IDS`, `BUDGETS`) más `check_hierarchy` y `find`.
- `budget_tests.blood` — tests de la tabla: 45 filas (31 congeladas, 11
  calibradas, 9 provisionales) con ids únicos, valores puntuales, jerarquía
  subconjunto ≤ superconjunto, superset desconocido, campos `ordered` rotos,
  unidad ausente e ids duplicados.
- `decode_bench.blood` — `measure_stream_decode`: medición determinista de
  allocs/copies/heap del decode por ventanas de `grid.glb` (`B-ALLOC-DECODE`).
- `HARDWARE.md` — hardware de referencia exacto de las mediciones.
- `calibration.md` — acta de cambios de techo o estado y cobertura de filas.
- `baselines/base.json` y `baselines/regressed.json` — fixtures del CLI: mismo
  `hardware`, `blood` y `cherry3d`, una entrada `frame` con `p95_ns` 1000 y 1051.
- `baselines/m0.json` — baseline normalizado con `hardware`, `blood`,
  `cherry3d`, `head` y `ck = raw_ck / ips` (ver `docs/performance.md`).

En la raíz, `size-budget.json` declara los techos por artefacto (hoy solo
`B-WASM-BASE` sobre `dist/wasm-smoke.wasm`) y `tools/size-check.sh` mide su
tamaño brotli y lo compara con el techo.

## API pública

Todo vive en `cherry3d.testing` (en `pkg/cherry3d/testing/bench.blood`), salvo el
CLI de este paquete:

- `BenchOptions { warmup, samples, runs }` con los defaults del protocolo único
  de `docs/performance.md` (60 / 300 / 3).
- `BenchEntry { name, min_ns, p50_ns, p95_ns, p99_ns, rss_bytes, wasm_bytes, ck }`,
  con tiempos `f64` en ns/iteración y `ck` el checksum normalizado por
  iteración (procedencia, no gate).
- `Baseline { version, hardware, blood, cherry3d, head, entries }`, serializable
  con `std.Json`; `head` es procedencia, nunca se compara.
- `CompareLimits { time_permille, memory_permille, noise_permille }` con
  defaults 50 / 100 / 250.
- `Regression` (`Time`, `Memory`, `Noisy`, `MissingMetric`, `Hardware`).
- `percentile(sorted_ns, q) -> u64`, `measure(name, options, wasm_bytes, f) ->
  BenchEntry`, `normalize_checksum(raw_ck, ips) -> u64`,
  `BenchEntry.spread_permille(e) -> u64` y
  `Baseline.compare(base, cand, limits) -> Vec<Regression>`.

En `cherry3d.bench` (budgets):

- `GateClass` (`Dura`, `Referencia`) y `BudgetState` (`Provisional`,
  `Calibrado`, `Congelado`).
- `Budget { id, unit, primary, secondary, tertiary, gate, since, subset_of,
  ordered, state }` con defaults 0 / "" / false / `.Provisional`.
- `BudgetViolation` (`SubsetOverSuperset`, `UnknownSuperset`,
  `OrderedFieldsBroken`, `MissingUnit`, `DuplicateId`).
- `BUDGET_IDS: [str; 45]`, `BUDGETS: [Budget; 45]`,
  `check_hierarchy(rows) -> Vec<BudgetViolation>` y
  `find(rows, id) -> Option<view Budget>`.
- `measure_stream_decode() -> Result<(u64,u64,u64), std.sys.IoError>`, que
  devuelve `(allocs, copies, heap)` de una decodificación streaming de `grid.glb`.

Todo item `pub` lleva doc comment `///`.

## Invariantes

- **Todo ratio es entero y en per-mille.** El techo de tiempo es
  `base * (1000 + time_permille) / 1000` con saturación, no aritmética en coma
  flotante: exactamente 5 % pasa y 5,1 % falla.
- **El contexto se compara primero y corta.** Si `hardware`, `blood` o
  `cherry3d` difieren, el resultado es exactamente un `Regression.Hardware`;
  `head` y `ck` son procedencia y nunca gatean la comparación.
- **La banda de ruido es por entrada.** `spread_permille = (p95 - p50) * 1000 /
  max(p50, 1)`; por encima de `noise_permille` (250 ‰ por defecto, en la base o
  en el candidato) la entrada se rechaza como `.Noisy` y no se compara por
  tiempo ni memoria.
- **Como mucho una regresión por entrada**, en el orden de `base.entries`:
  `MissingMetric` → `Noisy` → `Time` → `Memory`.
- **El CLI solo escribe en la salida estándar** una línea por regresión o
  `ok: no regressions`; los errores de uso van a stderr. Exit 0 sin
  regresiones, 1 con ellas, 2 con uso incorrecto o baseline ilegible.
- **Los benchmarks devuelven trabajo real.** Cada `bench_*` itera con
  `while b.step()` y devuelve un contador que depende del trabajo medido, para
  que el medidor no pueda eliminarlo.
- **La tabla de presupuestos es la fuente de §4.** Las 42 filas del roadmap
  están calibradas o congeladas y las 3 de hot paths de M28 son
  `.Provisional` (se miden y publican, no bloquean las puertas locales);
  `ordered` solo es cierto en `B-SHADER`,
  `B-VARIANTS`, `B-SIMD` y `B-ALLOC-DECODE`, y ahí los campos no nulos deben ser no decrecientes
  (`p ≤ s ≤ t`, los 0 no cuentan). `check_hierarchy` agrupa las violaciones en
  este orden: ids duplicados, unidad ausente, superset desconocido, subconjunto
  por encima del superconjunto y `ordered` roto; dentro de cada grupo, en el
  orden de la tabla.
- **Un presupuesto sin unidad no es presupuesto.** `unit` vacía es una
  violación, no un valor por defecto.
- **La jerarquía es subconjunto ≤ superconjunto.** `subset_of` debe existir en
  la tabla y su `primary` no puede superar el del superconjunto.
- **El size gate no bloquea lo provisional.** `tools/size-check.sh` mide brotli
  (`-q 11`) y solo falla con `--enforce` o si el estado no es `provisional`;
  sin artefacto sale con 2.
- **Estados:** `provisional` no bloquea; `calibrado` y `congelado` bloquean.
  Cambiar un techo o un estado exige PR con medición y acta en
  `calibration.md`.

## Frontera

Solo `main.blood` nombra `std.sys` (`Fs`, `Env`, `Stdio`) y lo hace dentro de
`provide { std.sys.Host }`; `benchmarks.blood` y `cherry3d.testing` usan solo
`std`. `cherry3d.bench` no entra en el wasm de producción.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test bench                                  # tests de la tabla de presupuestos
"$BLOOD" test pkg/cherry3d/testing -k bench            # tests del arnés de bench
"$BLOOD" run cherry3d.bench.main -- --compare bench/baselines/base.json bench/baselines/base.json
"$BLOOD" run cherry3d.bench.main -- --budgets            # ok: 45 budgets valid
"$BLOOD" run cherry3d.bench.main -- --budgets B-BENCH    # una fila
"$BLOOD" run cherry3d.bench.main -- --compare bench/baselines/base.json bench/baselines/regressed.json
"$BLOOD" run cherry3d.bench.main -- --measure-decode     # allocs/copies/heap del decode streaming
"$BLOOD" bench
"$BLOOD" lint
tools/check-budgets.sh                                 # todas las filas medibles
tools/bench-baseline.py bench/out/bench.json -o bench/baselines/ci.json
tools/size-check.sh dist/wasm-smoke.wasm                # mide el wasm brotli
tools/size-check.sh --enforce /tmp/opencode/over.wasm   # caso negativo: exit 1
```
