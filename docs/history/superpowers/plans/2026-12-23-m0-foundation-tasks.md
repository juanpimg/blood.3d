# cherry3d · Plan de implementación por tareas · M0 Fundación

> **Para agentes:** este plan se ejecuta con `superpowers:subagent-driven-development` (o
> `superpowers:executing-plans` si no hay subagentes). Cada tarea es autónoma: empieza por un
> test que falla, termina con todos los tests verdes y un commit. No se empieza una tarea con la
> anterior en rojo. La toolchain es Blood 0.0.19 en `~/.blood/bin/blood` (no está en `PATH`):
> todos los comandos asumen `BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"`.
>
> **Alcance:** solo M0. Nada de render, escena, materiales ni loaders: este plan construye la
> fundación, los spikes, el contrato GPU y las puertas de calidad.

**Goal:** dejar el repositorio compilable en `linux-x64` y `wasm32-unknown-unknown`, con un
`core` mínimo (ids, interner, arena generacional, errores POD), las 12 features del compilador
0.0.19 probadas o con fallback adoptado, el contrato de `pkg/gpu` escrito y negociado, y las
puertas de paridad, tamaño, goldens, bench e IA existiendo antes de escribir render.

**Architecture:** monorepo Blood con un `workspace.blood` en la raíz y paquetes `cherry3d.*` bajo
`pkg/cherry3d/`: en M0 solo `core` (núcleo puro, sin FFI), `spikes` (test-only), `testing`
(arnés test-only con `gpu`, `image` y `verify`) y `bench` (datos de presupuesto y comparador),
más la app wasm `examples/wasm-smoke`. Los scripts de `tools/` son las puertas deterministas sin
GPU que la CI ejecuta; ninguna lógica de la biblioteca vive en la shell.

**Tech Stack:** Blood 0.0.19 · `pkg/verify` (property tests con shrinking) · `pkg/image`
(PNG de goldens) · `pkg/gpu` (`Gpu` + `Gpu.Sim`) · Clang 23.1.7 + wasm-ld 23.1.7 ·
brotli 1.2.1 · python3 (solo validación JSON de tooling).

**Spec:** `docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md`, §1 (principios), §2
(arquitectura), §3.7 (manifiesto y puerta de paridad), §4 (presupuestos), §5.7 (AI-readiness) y
§6 M0 (única responsabilidad de este plan).

---

## Global Constraints

Aplican a **todas** las tareas y no se repiten en cada una:

- **Toolchain pinneada:** Blood **0.0.19**. `workspace.blood` lleva `toolchain: "0.0.19"` y
  `package.lock` va versionado. Ningún hito depende de un spike rojo: si un spike falla, su
  fallback se adopta en `docs/spikes.md` antes de M1.
- **Frontera núcleo / hosts / bindings:** solo `host/*`, `bindings/*`, `loaders.io` y las apps
  pueden nombrar FFI, `std.sys` o `ui`. `cherry3d.core` solo nombra `std`. `spikes` y `testing`
  son test-only y no entran en un bundle de producción. Un grep en CI lo verifica.
- **Unidades canónicas:** **bytes brotli** para wasm (artefacto = wasm release + strip + WGSL
  embebido + glue JS minificado), **MiB** para binarios nativos y memoria, **ms** para tiempo,
  **cuentas** para draw calls, allocs, variantes y pipelines. Una cifra sin unidad no entra en un
  presupuesto.
- **Estados de presupuesto:** `provisional` → `calibrado` → `congelado`. La CI bloquea
  `calibrado` y `congelado`; los `provisional` se miden y se publican pero no bloquean. La
  jerarquía subconjunto ≤ superconjunto se respeta desde M0. Cambiar un techo o un estado exige
  PR con la medición adjunta y acta en `bench/calibration.md`.
- **"Debe" es puerta de CI; "objetivo" es un número inicial** que se calibra con la primera
  medición real y luego se congela.
- **Determinismo:** timestep fijo, semilla fija, reloj virtual, MSAA fijo, pipeline sRGB fijado,
  cámara fija; sin fast-math, sin contracción FMA, sin reasociación por autovectorización;
  `mathdet` para trascendentes; RNG sembrado. Nada de reloj real ni aleatoriedad del sistema en
  la lógica.
- **`@budget`:** solo en wrappers **privados de test** que llaman al mismo símbolo público con
  los mismos tipos que el bucle real. Se documenta junto al símbolo y un test de comportamiento o
  tamaño demuestra que no existe una variante "de test" del algoritmo.
- **Layouts:** cada tamaño de tipo se documenta y se testea con `std.mem.size_of` en el hito que
  cierra el tipo. En M0 se congelan: `Handle` = **8 B**, `StrId` = **8 B**, `CoreError` ≤ **24 B**
  (tabla campo a campo en `docs/layouts.md`).
- **Sin globales mutables ni singletons ocultos** en el núcleo: servicios explícitos (`needs`),
  dueños visibles y cachés declaradas. `tools/no-mutable-globals.sh` debe dar 0.
- **Naming:** paquetes `cherry3d.*` en `pkg/cherry3d/*`; el namespace coincide con el nombre del
  paquete; ficheros y funciones `snake_case`; tipos `UpperCamel`; tests en `*_tests.blood`;
  carpetas de apps `kebab-case` (el nombre de paquete no admite `-`: `wasm_smoke` en
  `examples/wasm-smoke`). Código y nombres en inglés; prosa y docs en español.
- **No se inventan APIs de std:** toda firma dudosa se comprueba con `blood guide std` o
  `blood map --sig '<patrón>'` antes de usarla.
- **AI-readiness operativa:** `AGENTS.md` raíz ≤ 300 líneas y por paquete ≤ 200; errores
  `C3D-XXXX` estables, registrados y documentados; todo item `pub` lleva doc comment `///`
  (`tools/check-docs.sh` lo verifica); `tools/ai-gates.sh` con todas las subórdenes y las no
  implementadas fallando con **exit 2**; docs generadas con check de diff.
- **Targets de M0:** `linux-x64` nativo y `wasm32-unknown-unknown`. `blood test` de 0.0.19 no
  tiene `--target` y no hay runtime wasm instalado: el carril wasm es de **compilación**
  (`blood check` + `blood build --target wasm32-unknown-unknown` + size gate), no de ejecución.
  La desviación se registra en `docs/history/m0-closure.md` (decisión abierta **Q-09**: ejecución de
  tests en wasm32, pendiente de soporte del compilador o de un runtime).
- **TDD, DRY, YAGNI:** cada tarea empieza por el test que falla, incluye solo lo que M0 necesita
  y termina con `blood check`, `blood lint`, sus tests y **un commit**.
- **No se commitea** `.blood/` ni `dist/` (ya están en `.gitignore`).

---

## Review Focus

Cinco modos de fallo que el roadmap implica, que un test ingenuo dejaría pasar, y el test
exacto que los fija:

| # | Modo de fallo | Por qué lo implica el roadmap | Test que lo fija |
|---|---|---|---|
| RF-1 | Un handle viejo resuelve porque su slot lógico se reutilizó tras `swap_remove` | §6 M0: "todo handle viejo devuelve `None` tras cualquier secuencia de insert/remove" y "`swap_remove` mueve la generación con el valor" | Task 4: `arena: swap_remove keeps the moved value's generation` y la property `arena: property - stale handles never resolve` |
| RF-2 | Ids de dos `Names` distintos se confunden porque ambos empiezan en el índice 0 | §2.3: `StrId` no es comparable entre escenas; §6 M0 exige `Names` desde el principio | Task 3: `names: ids never cross interners` |
| RF-3 | Un presupuesto subconjunto supera a su superconjunto (o una cifra sin unidad) | §4: jerarquía invariante comprobada desde M0; "una cifra sin unidad no entra en un presupuesto" | Task 10: `budgets: subset over superset is rejected` y `budgets: unknown superset, broken ordered fields and missing unit are rejected` |
| RF-4 | El particionado de paridad duplica o pierde una familia, o marca una P0 como diferencia intencional | §3.7 reglas 1–4 | Task 11: fixtures `duplicate.json` (`parity: duplicate id: M-01`), `missing.json` (`parity: expected 313 rows, found 312`) y `p0-difference.json` (`parity: P0 row M-01 may not be intentional-difference`) |
| RF-5 | `ai-gates.sh` devuelve 0 para una suborden no implementada | §5.7 M0: "las no implementadas fallan con exit 2, no se omiten" | Task 12: `tools/ai-gates.sh bench` debe imprimir `not implemented: bench` y salir con 2 |

---

## Task 1 · Workspace, toolchain 0.0.19 y documentación base

**Files**
- Create: `workspace.blood`, `.gitattributes`, `README.md`, `LICENSE`, `NOTICE`,
  `CONTRIBUTING.md`, `GOVERNANCE.md`, `SECURITY.md`, `docs/architecture.md`,
  `docs/determinism.md`, `docs/performance.md`, `docs/layouts.md`, `tools/check-repo.sh`
- Modify: nada (`.gitignore` ya ignora `.blood/` y `/dist/`)
- Test: `tools/check-repo.sh`

**Interfaces**
- Consumes: `blood` 0.0.19 en `$HOME/.blood/bin/blood`; `git`; el roadmap en `docs/`.
- Produces: `workspace.blood` con `toolchain: "0.0.19"` y `members:` (empieza en
  `["pkg/**"]`; Task 3 añade `"examples/*"` y Task 9 `"bench"`); `tools/check-repo.sh`
  (uso `tools/check-repo.sh`, exit 0/1, sin argumentos); los docs base citados.

**Steps**

- [ ] 1. Escribe el test que falla, `tools/check-repo.sh`:

```sh
#!/bin/sh
# Repo scaffold gate: required root files, pinned toolchain, workspace check.
set -eu
cd "$(dirname "$0")/.."
missing=0
for f in workspace.blood README.md LICENSE NOTICE CONTRIBUTING.md GOVERNANCE.md \
         SECURITY.md docs/architecture.md docs/determinism.md docs/performance.md \
         docs/layouts.md; do
    if [ ! -f "$f" ]; then
        echo "check-repo: missing $f" >&2
        missing=1
    fi
done
[ "$missing" -eq 0 ] || exit 1
grep -q 'toolchain: "0.0.19"' workspace.blood \
    || { echo "check-repo: workspace.blood is not pinned to 0.0.19" >&2; exit 1; }
grep -q 'members:' workspace.blood \
    || { echo "check-repo: workspace.blood has no members" >&2; exit 1; }
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
"$BLOOD" check
echo "ok: repo scaffold"
```

  `chmod +x tools/check-repo.sh`.

- [ ] 2. Ejecútalo y míralo fallar:

```sh
tools/check-repo.sh
# esperado: "check-repo: missing workspace.blood" ... exit 1
~/.blood/bin/blood check
# esperado: "error: no Blood workspace or package found in /home/jp/Escritorio/Proyectos/cherry3d"
#           exit 2 (no_project)
```

- [ ] 3. Implementa el scaffolding:
  - `workspace.blood`:

    ```blood
    Workspace {
        members: ["pkg/**"]
        toolchain: "0.0.19"
    }
    ```

  - `.gitattributes`: `* text=auto eol=lf`.
  - `LICENSE`: MIT, `Copyright (c) 2026 cherry3d contributors`.
  - `NOTICE`: dependencias directas previstas (Blood std y paquetes `verify`, `image`,
    `gpu`, todas MIT de Anomaly, servidas desde el toolchain 0.0.19) y la referencia de
    paridad **three.js r188 (MIT, no se distribuye)**. Cada paquete que se vendorice añade su
    texto de licencia aquí en el mismo PR.
  - `README.md`: qué es cherry3d, estado (M0), comandos (`blood check`, `blood test`,
    `tools/ai-gates.sh <gate>`), mapa del repo y licencia.
  - `CONTRIBUTING.md`: TDD obligatorio, formato de plan por tareas, un commit por tarea, no se
    commitea `.blood/`, no se sube un umbral sin medición, naming en inglés.
  - `GOVERNANCE.md`: un mantenedor (JP) decide; las decisiones técnicas se registran como
    `D-xx`/`Q-x` en `docs/parity-decisions.md`/`docs/architecture.md`; PR + medición para
    cambiar un presupuesto.
  - `SECURITY.md`: sin versiones soportadas (pre-alpha), reporte privado al mantenedor, alcance
    (wasm en navegador y binarios nativos).
  - `docs/architecture.md`: árbol de §2.1 copiado tal cual, reglas duras de §2.2 y modelo de
    dueños/cierre de §2.3; enlaza a `docs/packages.md` para la tabla generada.
  - `docs/determinism.md`: la política aritmética y de goldens de §5.2 completa (semilla,
    timestep, reloj virtual, MSAA, sRGB, cámara, flags pinneados, hash por target si la
    bit-exactitud no se puede garantizar).
  - `docs/performance.md`: unidades canónicas, estados y clases de puerta, doctrina
    techo+trinquete y el protocolo único de bench de §5.4 (warmup 60 frames, medir 300,
    3 ejecuciones, p50/p95/p99; CV < 3 % reservado a benchmarks de decisión).
  - `docs/layouts.md`: tabla `Type | Owner | LayoutVersion | Fields | Size | Status` con las
    filas de M0 ya congeladas (`Handle`, `StrId`, `CoreError`, sizes de Global Constraints) y
    las futuras de §2.3 como `open` con su techo (`Node` ≤192 B/M1, `Trs` 40 B/M1, `Camera`
    ≤256 B/M2, `PickHit`/M6, `DrawItem` ≤56 B/v1 M4, `Material` ≤112 B/M9, `Mesh` ≤64 B/M10,
    `Light` ≤36 B/M10, vértice típico 32 B/M2).

- [ ] 4. Ejecuta y míralo pasar:

```sh
tools/check-repo.sh
# esperado: "ok: check" y "ok: repo scaffold", exit 0
```

- [ ] 5. Commit: `m0(1): scaffold the workspace, pin Blood 0.0.19 and add base docs`

---

## Task 2 · Spikes de las 12 features de Blood 0.0.19

Los spikes van **antes** de `core` porque deciden su API: si `Option<view T>`, los bounds
genéricos o las closures con captura no funcionan, `Handle`/`Arena`/`Names` se escriben con el
fallback desde el principio (roadmap §6 M0: "si un spike rojo cambia la API de `Arena`… se
descubre en M0, no en M15").

**Files**
- Create: `pkg/cherry3d/spikes/package.blood`, `pkg/cherry3d/spikes/AGENTS.md`,
  `pkg/cherry3d/spikes/spike_01_option_view_tests.blood`,
  `spike_02_generic_bounds_tests.blood`, `spike_03_closure_capture_tests.blood`,
  `spike_04_service_layers_tests.blood`, `spike_05_linear_in_vec_tests.blood`,
  `spike_06_budget_wrapper_tests.blood`, `spike_07_simd_tests.blood`,
  `spike_08_tasks_tests.blood`, `spike_09_fn_table_tests.blood`,
  `spike_10_derive_soa_tests.blood`, `spike_11_two_stores_tests.blood`,
  `spike_12_json_bytes_tests.blood`, `pkg/cherry3d/spikes/wasm_probe.blood`,
  `docs/spikes.md`, `tools/spikes-check.sh`
- Modify: `package.lock` (generado por `blood pkg lock` tras crear el paquete)
- Test: los 12 ficheros `spike_*_tests.blood` + `tools/spikes-check.sh` + el build wasm del
  probe

**Interfaces**
- Consumes: Blood std (`std.simd`, `std.tasks`, `std.json`, `std.bytes`) y la toolchain
  0.0.19.
- Produces: 12 tests nombrados `spike NN: <feature>`; `docs/spikes.md` con una fila por
  spike (`# | Feature | Test | Status | Fallback adopted`) donde `Status` es
  `green` o `fallback`; `tools/spikes-check.sh` (uso sin argumentos; exit 0 si cada fila
  coincide con la realidad); `cherry3d.spikes.wasm_probe` (entry `pub fn main() -> u8`) que
  compila para `wasm32-unknown-unknown` las features que no dependen de hilos ni de host
  (SIMD, tabla de punteros, JSON sobre bytes).

**Fallbacks pre-decididos (se adoptan tal cual si el spike es rojo):**

| # | Feature | Fallback |
|---|---|---|
| 1 | `Option<view T>` | `Option<T>` copiado o `bool` + índice re-validado por el dueño |
| 2 | Bounds en structs genéricos (`Arena<T: Discard>`) | `Arena<T>` sin bound + invariante documentada, o tipos concretos |
| 3 | Closures con captura como visitor | función libre con el estado explícito como parámetro |
| 4 | `service`/`layer` con dos implementaciones | un solo `layer` + enum cerrado de dispatch |
| 5 | Tipos lineales dentro de `Vec`/`Option` | `Vec.new_linear` si existe; si no, slot manual no lineal |
| 6 | `@budget` en wrapper privado de test | medir `std.perf.heap_allocs()` antes/después |
| 7 | `std.simd` en x86-64-v3 y wasm simd128 | variante escalar obligatoria; SIMD opcional |
| 8 | `std.tasks` en nativo y wasm | ejecución secuencial; hilos wasm quedan en Q-08 |
| 9 | Tabla de punteros a función | enum cerrado + `match` |
| 10 | `@derive(std.SoA)` | struct SoA manual |
| 11 | Destructuring para prestar dos stores | funciones libres con ambos stores como parámetros |
| 12 | `std.json` sobre un buffer de bytes | `std.text.from_utf8` + `std.json.decode` |

**Steps**

- [ ] 1. Escribe los tests que fallan (un fichero por feature; cada fichero lleva
  `namespace cherry3d.spikes`):

```blood
// spike_01_option_view_tests.blood
fn first_even(xs: [u64]) -> Option<view u64> {
    for x in xs { if x % 2 == 0 { return .Some(x) } }
    .None
}
test "spike 01: Option<view T>" {
    let xs = [1u64, 3u64, 4u64, 6u64]
    if first_even(xs) is .Some(v) { assert v == 4 } else { assert false }
    assert first_even([1u64, 3u64]).is_none()
}

// spike_02_generic_bounds_tests.blood
struct Bag<T: Discard> { items: Vec<T> }
fn Bag.push<T: Discard>(mut b: Bag<T>, move x: T) { b.items.push(move x) }
test "spike 02: bounds on generic structs" {
    let mut b: Bag<u64> = Bag { items: Vec.new() }
    b.push(7)
    assert b.items.len() == 1
    assert b.items[0] == 7
}

// spike_03_closure_capture_tests.blood
fn apply(f: (u64) -> u64, x: u64) -> u64 { f(x) }
fn run(f: () -> ()) { f() }
test "spike 03: closure capture passed as an argument" {
    let bump = 3u64
    assert apply({ x => x + bump }, 4) == 7
    let mut seen = 0u64
    run({ => seen += 5 })
    assert seen == 5
}

// spike_04_service_layers_tests.blood
service Answer { fn value() -> u64 }
layer Answer.Fixed(): Answer { fn value() -> u64 { 42u64 } }
layer Answer.Doubled(): Answer { fn value() -> u64 { 84u64 } }
test "spike 04: service with two layers (A)" {
    provide { Answer.Fixed } { assert Answer.value() == 42 }
}
test "spike 04: service with two layers (B)" {
    provide { Answer.Doubled } { assert Answer.value() == 84 }
}

// spike_05_linear_in_vec_tests.blood
linear struct Token { id: u64 }
fn take(o: Option<Token>) -> u64 {
    match move o { .Some(t) => t.id, .None => 0 }
}
test "spike 05: linear values inside Option and Vec" {
    assert take(.Some(Token { id: 7 })) == 7
    assert take(.None) == 0
    let mut v = Vec.new_linear<Token>()
    v.push_linear(Token { id: 9 })
    assert v.len() == 1
    let got: Token = try { v.pop_linear()? } catch { std.NotFound { .. } => Token { id: 0 } }
    assert got.id == 9
}

// spike_06_budget_wrapper_tests.blood
@budget(max_heap_allocs: 0)
priv fn sum_no_alloc(xs: [u64]) -> u64 {
    let mut total = 0u64
    for x in xs { total += x }
    total
}
test "spike 06: @budget on a private test wrapper" {
    assert sum_no_alloc([1u64, 2u64, 3u64]) == 6
}

// spike_07_simd_tests.blood
test "spike 07: std.simd on x86-64-v3 and wasm simd128" {
    let a = std.simd.u32x4.from_array([1u32, 2u32, 3u32, 4u32])
    let b = std.simd.u32x4.from_array([10u32, 20u32, 30u32, 40u32])
    let c = std.simd.u32x4.max(a, b)
    assert std.simd.u32x4.lane(c, 0) == 10
    assert std.simd.u32x4.lane(c, 3) == 40
    assert std.simd.u32x4.reduce_add(c) == 100
}

// spike_08_tasks_tests.blood
test "spike 08: std.tasks par_map with PoolTasks" {
    provide { std.tasks.PoolTasks } {
        let xs = [1u64, 2u64, 3u64, 4u64]
        let ys = std.tasks.par_map(xs, { x => x * x })
        assert ys.len() == 4
        assert ys[0] == 1
        assert ys[3] == 16
    }
}

// spike_09_fn_table_tests.blood
fn twice(x: u64) -> u64 { x * 2 }
fn square(x: u64) -> u64 { x * x }
fn identity(x: u64) -> u64 { x }
test "spike 09: table of function pointers" {
    let table: [fn(u64) -> u64; 3] = [twice, square, identity]
    assert table[0](3) == 6
    assert table[1](3) == 9
    assert table[2](3) == 3
}

// spike_10_derive_soa_tests.blood
@derive(std.SoA)
struct Particle { x: f32, y: f32, life: u16 }
test "spike 10: @derive(std.SoA)" {
    let mut ps = Particle.SoA.new()
    ps.push(1.0, 2.0, 3)
    ps.push(4.0, 5.0, 6)
    assert ps.len() == 2
    if ps.get_view(1) is .Some(p) { assert p.x == 4.0 } else { assert false }
}

// spike_11_two_stores_tests.blood
struct Pair { a: Vec<u64>, b: Vec<u64> }
fn fill(mut p: Pair) {
    let Pair { mut a, mut b } = p
    a.push(1)
    b.push(2)
}
test "spike 11: destructure to borrow two stores at once" {
    let mut p: Pair = Pair { a: Vec.new(), b: Vec.new() }
    fill(mut p)
    assert p.a.len() == 1
    assert p.b.len() == 1
}

// spike_12_json_bytes_tests.blood
test "spike 12: std.json over a byte buffer" {
    let bytes = std.bytes.of_str("{\"n\": 7, \"tag\": \"ok\"}")
    let c = std.json.Cursor.new(bytes.view_of())
    let n = c.field("n").as_u64() ?? 0
    let tag = c.field("tag").as_str() ?? ""
    assert n == 7
    assert tag == "ok"
}
```

  `docs/spikes.md` empieza con las 12 filas en `Status: pending` (valor inválido a propósito) y la
  tabla de fallbacks de arriba.

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/spikes
# esperado: exit 2 "no Blood workspace or package found" (aún no hay package.blood)
```

- [ ] 3. Implementa: `Package { name: "cherry3d.spikes", version: "0.1.0", entry:
  "cherry3d.spikes.wasm_probe" }`, `AGENTS.md` del paquete y los 12 ficheros. Para cada spike
  rojo: adopta el fallback de la tabla, renombra el
  fichero a `spike_NN_<feature>_tests.blood.disabled` conservando el error del compilador como
  comentario, y pon `Status: fallback` con el texto exacto adoptado en `docs/spikes.md`. Un
  spike verde queda `Status: green` y su fichero compila.
  `wasm_probe.blood` ejecuta SIMD, la tabla de punteros y el cursor JSON y devuelve 0:
  `namespace cherry3d.spikes` + `pub fn main() -> u8` con las mismas aserciones que los spikes
  7, 9 y 12, devolviendo el número de spike que falla (0 si todos pasan).
  `tools/spikes-check.sh`:

```sh
#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
green=0; fallback=0; rows=0
for row in $(awk -F'|' '/^\| [0-9]+ /{gsub(/ /,"",$2); print $2}' docs/spikes.md); do
    rows=$((rows + 1))
    status=$(awk -F'|' -v n="$row" '$2 ~ (" " n " ") {gsub(/ /,"",$5); print $5}' docs/spikes.md)
    file=$(ls pkg/cherry3d/spikes/spike_$(printf '%02d' "$row")_*_tests.blood 2>/dev/null || true)
    case "$status" in
      green)
        [ -n "$file" ] || { echo "spikes: $row is green but has no test file" >&2; exit 1; }
        "$BLOOD" test "$file" >/dev/null || { echo "spikes: $row is green but fails" >&2; exit 1; }
        green=$((green + 1)) ;;
      fallback)
        fallback=$((fallback + 1)) ;;
      *)
        echo "spikes: $row has invalid status '$status'" >&2; exit 1 ;;
    esac
done
[ "$rows" -eq 12 ] || { echo "spikes: expected 12 rows, found $rows" >&2; exit 1; }
echo "ok: 12 spikes ($green green, $fallback fallback)"
```

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood pkg lock
# esperado: package.lock escrito sin errores
tools/spikes-check.sh
# esperado: "ok: 12 spikes (N green, M fallback)"
~/.blood/bin/blood test pkg/cherry3d/spikes
# esperado: ok ... failed=0 (los .disabled no son ficheros de test)
~/.blood/bin/blood build cherry3d.spikes.wasm_probe --release \
    --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
# esperado: ok: built cherry3d.spikes.wasm_probe -> dist/wasm-spikes.wasm
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
```

- [ ] 5. Commit: `m0(2): add the 12 Blood 0.0.19 compiler spikes`

---

## Task 3 · Core: Handle, ID_NONE, StrId, Names y errores POD

**Files**
- Create: `pkg/cherry3d/core/package.blood`, `pkg/cherry3d/core/AGENTS.md`,
  `pkg/cherry3d/core/handle.blood`, `pkg/cherry3d/core/names.blood`,
  `pkg/cherry3d/core/error.blood`, `pkg/cherry3d/core/handle_tests.blood`,
  `pkg/cherry3d/core/names_tests.blood`, `pkg/cherry3d/core/error_tests.blood`,
  `examples/wasm-smoke/package.blood`, `examples/wasm-smoke/main.blood`,
  `examples/wasm-smoke/AGENTS.md`
- Modify: `workspace.blood` (añade `"examples/*"` a `members`), `package.lock` (generado)
- Test: `pkg/cherry3d/core/handle_tests.blood`, `names_tests.blood`, `error_tests.blood`

**Interfaces**
- Consumes: `std.mem.size_of`, `std.Map`, `std.bytes.Bytes`, `std.u32.MAX`; el veredicto de los
  spikes 1–3 de Task 2.
- Produces:

```blood
namespace cherry3d.core

@derive(Copy, Eq, Show)
pub struct Handle { pub index: u32, pub generation: u32 }

pub const FIRST_GENERATION: u32 = 1u32
pub const ID_NONE: Handle = Handle { index: std.u32.MAX, generation: 0u32 }

pub fn Handle.new(index: u32, generation: u32) -> Handle
pub fn Handle.is_none(h: Handle) -> bool

@derive(Copy, Eq, Show)
pub struct StrId { pub index: u32, pub owner: u32 }

pub struct Names
pub fn Names.new(owner: u32) -> Names
pub fn Names.intern(mut n: Names, s: str) -> StrId
pub fn Names.resolve(n: Names, id: StrId) -> Option<view str>
pub fn Names.len(n: Names) -> u64

@derive(Copy, Eq, Show)
pub enum CoreError {
    InvalidHandle { index: u32, generation: u32 }
    NameNotFound { index: u32, owner: u32 }
    CapacityExceeded { requested: u64 }
    OutOfMemory { requested: u64 }
}
pub fn CoreError.c3d_id(e: CoreError) -> str
pub fn CoreError.describe(e: CoreError, mut out: std.bytes.Bytes)
```

**Steps**

- [ ] 1. Escribe los tests que fallan.

  `pkg/cherry3d/core/handle_tests.blood`:

```blood
namespace cherry3d.core

test "handle: is 8 bytes" {
    assert std.mem.size_of<Handle>() == 8
}

test "handle: ID_NONE names no slot" {
    assert ID_NONE.is_none()
    assert !Handle.new(0, FIRST_GENERATION).is_none()
    assert Handle.new(std.u32.MAX, 0).is_none()
}
```

  `pkg/cherry3d/core/names_tests.blood`:

```blood
namespace cherry3d.core

test "names: interning is stable and deduplicated" {
    let mut n = Names.new(1)
    let a = n.intern("mesh")
    let b = n.intern("mesh")
    let c = n.intern("camera")
    assert a == b
    assert a != c
    assert n.len() == 2
    if n.resolve(a) is .Some(s) { assert s == "mesh" } else { assert false }
    if n.resolve(c) is .Some(s) { assert s == "camera" } else { assert false }
}

test "names: ids never cross interners" {
    let mut a = Names.new(1)
    let mut b = Names.new(2)
    let id = a.intern("mesh")
    assert a.resolve(id).is_some()
    assert b.resolve(id).is_none()
}

test "names: StrId is 8 bytes" {
    assert std.mem.size_of<StrId>() == 8
}

test "names: resolve rejects an out-of-range index" {
    let n = Names.new(1)
    assert n.resolve(StrId { index: 0, owner: 1 }).is_none()
}
```

  `pkg/cherry3d/core/error_tests.blood`:

```blood
namespace cherry3d.core

test "error: every code has a stable C3D id" {
    assert CoreError.InvalidHandle { index: 3, generation: 7 }.c3d_id() == "C3D-0001"
    assert CoreError.NameNotFound { index: 3, owner: 1 }.c3d_id() == "C3D-0002"
    assert CoreError.CapacityExceeded { requested: 99 }.c3d_id() == "C3D-0003"
    assert CoreError.OutOfMemory { requested: 99 }.c3d_id() == "C3D-0004"
}

test "error: describe names the code, the path and the suggestion" {
    let mut out = std.bytes.Bytes.new()
    CoreError.InvalidHandle { index: 3, generation: 7 }.describe(mut out)
    let text = out.to_str() ?? ""
    assert text.contains("C3D-0001")
    assert text.contains("index=3")
    assert text.contains("generation=7")
    assert text.contains("suggestion:")
}

test "error: POD layout stays small" {
    assert std.mem.size_of<CoreError>() <= 24
}
```

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/core
# esperado: exit 2 "no Blood workspace or package found" mientras no exista
#           pkg/cherry3d/core/package.blood; tras crearlo, unbound_name sobre
#           Handle / Names / CoreError
```

- [ ] 3. Implementa:
  - `package.blood`: `Package { name: "cherry3d.core", version: "0.1.0" }`.
  - `Handle`: dos `u32`; `is_none` es `h.index == std.u32.MAX`. Una generación
    `0` nunca es válida (`FIRST_GENERATION = 1`).
  - `Names`: `owner: u32`, `entries: Vec<str>` e `index: Map<str, u32>`. `intern` deduplica
    por contenido (`index.lookup`), asigna el id de inserción y clona el texto una sola vez
    (una copia en `entries`, otra como clave del `Map`). `resolve` exige
    `id.owner == n.owner` y devuelve `entries.get_view(id.index.to_u64())`. No hay `clear`:
    el dueño (la escena) vive y muere con el interner (YAGNI).
  - `CoreError`: `c3d_id` mapea variante → código estable (`C3D-0001..0004`); `describe`
    escribe `"C3D-000N: <causa> (index=… generation=…) · suggestion: <sugerencia>"` sin
    asignar más que el `Bytes` del llamador.
  - `AGENTS.md` del paquete: API pública, invariantes (generación 0 reservada, ids por
    dueño), sizes y "cómo probar" (`blood test pkg/cherry3d/core`, `blood build --target
    wasm32-unknown-unknown` desde `examples/wasm-smoke`).
  - `examples/wasm-smoke`: app wasm mínima que usa `Handle`, `ID_NONE` y `Names` y devuelve 0:

    ```blood
    namespace wasm_smoke

    pub fn main() -> u8 {
        let mut names = cherry3d.core.Names.new(1)
        let id = names.intern("wasm")
        if names.resolve(id).is_none() { return 1u8 }
        if cherry3d.core.ID_NONE.is_none() { 0u8 } else { 2u8 }
    }
    ```

    `package.blood` declara `entry: "wasm_smoke.main"` y
    `deps: [Dep { name: "cherry3d.core", source: .Path { path: "../../pkg/cherry3d/core" } }]`.

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood pkg lock
# esperado: package.lock escrito sin errores
~/.blood/bin/blood test pkg/cherry3d/core
# esperado: ok ... failed=0
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
~/.blood/bin/blood build wasm_smoke.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
# esperado: ok: built wasm_smoke.main -> dist/wasm-smoke.wasm
```

- [ ] 5. Commit: `m0(3): add core ids, names interner and POD errors`

---

## Task 4 · Arena<T: Discard> generacional con property tests

**Files**
- Create: `pkg/cherry3d/core/arena.blood`, `pkg/cherry3d/core/arena_tests.blood`
- Modify: `pkg/cherry3d/core/package.blood` (añade `test_deps` con `verify`),
  `pkg/cherry3d/core/AGENTS.md`, `examples/wasm-smoke/main.blood`, `package.lock`
- Test: `pkg/cherry3d/core/arena_tests.blood`

**Interfaces**
- Consumes: `Handle`, `FIRST_GENERATION` (Task 3); `verify.property` (`pkg/verify`); el
  veredicto de los spikes 1–3 (Task 2).
- Produces:

```blood
namespace cherry3d.core

pub const SLOT_NONE: u32 = std.u32.MAX

pub struct Arena<T: Discard>   // campos priv: values, logical_of, index_of, generations, free

pub fn Arena.new<T: Discard>() -> Arena<T>
pub fn Arena.insert<T: Discard>(mut a: Arena<T>, move value: T) -> Handle
pub fn Arena.remove<T: Discard>(mut a: Arena<T>, h: Handle) -> Option<T>
pub fn Arena.get<T: Discard>(a: Arena<T>, h: Handle) -> Option<view T>
pub fn Arena.with<T: Discard, U: Discard>(a: Arena<T>, h: Handle, f: (view T) -> U) -> Option<U>
pub fn Arena.for_each<T: Discard>(a: Arena<T>, f: (Handle, view T) -> ())
pub fn Arena.for_each_mut<T: Discard>(mut a: Arena<T>, f: (Handle, mut T) -> ())
pub fn Arena.clear<T: Discard>(mut a: Arena<T>)
pub fn Arena.len<T: Discard>(a: Arena<T>) -> u64
pub fn Arena.contains<T: Discard>(a: Arena<T>, h: Handle) -> bool
```

  **Semántica exacta (contrato, no detalle):**
  - `generations` se indexa por **slot lógico**, empieza en `FIRST_GENERATION = 1` y un
    slot liberado la incrementa (saturando en `MAX`; un slot en `MAX` no se reutiliza).
  - `insert` reutiliza `free.pop()` (LIFO) o añade un slot lógico nuevo.
  - `remove` valida, hace `swap_remove` del array denso y **el valor movido conserva su slot
    lógico y su generación** (solo se actualizan `logical_of`/`index_of`); el slot liberado
    queda con `logical_of = SLOT_NONE`, entra en `free` y sube su generación.
  - `get` resuelve solo si el índice está en rango, la generación coincide y
    `logical_of != SLOT_NONE`.
  - `clear` sube todas las generaciones, vacía los arrays densos y empuja todos los slots a
    `free` en orden descendente (el siguiente `insert` reutiliza el slot 0).
  - La iteración va en orden denso (`values`).

**Steps**

- [ ] 1. Escribe los tests que fallan, `arena_tests.blood`:

```blood
namespace cherry3d.core

test "arena: swap_remove keeps the moved value's generation" {
    let mut a = Arena<u64>.new()
    let ha = a.insert(10)
    let hb = a.insert(20)
    let hc = a.insert(30)
    assert a.remove(hb) == .Some(20)
    assert a.get(hb).is_none()
    if a.get(ha) is .Some(v) { assert v == 10 } else { assert false }
    if a.get(hc) is .Some(v) { assert v == 30 } else { assert false }
    let hd = a.insert(40)
    assert hd.index == hb.index
    assert hd.generation == hb.generation + 1
    assert a.get(hb).is_none()
    if a.get(hd) is .Some(v) { assert v == 40 } else { assert false }
}

test "arena: clear invalidates handles and keeps the free order" {
    let mut a = Arena<u64>.new()
    let h0 = a.insert(1)
    let _ = a.insert(2)
    a.clear()
    assert a.len() == 0
    assert a.get(h0).is_none()
    let h = a.insert(9)
    assert h.index == 0
    assert h.generation == h0.generation + 1
}

test "arena: with and iteration only see live values" {
    let mut a = Arena<u64>.new()
    let first = a.insert(10)
    let second = a.insert(20)
    let _ = a.insert(30)
    assert (a.with(first, { v => v + 1 }) ?? 0) == 11
    let _ = a.remove(second)
    assert a.with(second, { v => v + 1 }).is_none()
    let mut seen: Vec<u64> = Vec.new()
    a.for_each { (_, v) => seen.push(v) }
    assert seen.len() == 2
    assert seen[0] == 10
    assert seen[1] == 30
    a.for_each_mut { (_, mut v) => v += 1 }
    if a.get(first) is .Some(v) { assert v == 11 } else { assert false }
}

test "arena: property - stale handles never resolve" {
    verify.property(seed: 20261223, trials: 400) { mut t =>
        let mut a = Arena<u64>.new()
        let mut values: Vec<Option<u64>> = Vec.new()
        let mut generations: Vec<u32> = Vec.new()
        let mut free: Vec<u32> = Vec.new()
        let mut issued: Vec<Handle> = Vec.new()
        let steps = t.uint_span(8, 64)
        for _ in 0..steps {
            match t.pick(3) {
                0 => {
                    let value = t.draw<u64>()
                    let h = a.insert(value)
                    if free.len() > 0 {
                        let reused: u32 = free.pop() ?? 0u32
                        assert h.index == reused
                    } else {
                        assert h.index.to_u64() == generations.len()
                        generations.push(FIRST_GENERATION)
                        values.push(.None)
                    }
                    values[h.index.to_u64()] = .Some(value)
                    issued.push(h)
                }
                1 => {
                    if issued.len() > 0 {
                        let h = issued[t.pick(issued.len())]
                        let live = h.index.to_u64() < generations.len() &&
                                   generations[h.index.to_u64()] == h.generation
                        let got = a.remove(h)
                        if live {
                            assert got.is_some()
                            values[h.index.to_u64()] = .None
                            generations[h.index.to_u64()] += 1
                            free.push(h.index)
                        } else {
                            assert got.is_none()
                        }
                    }
                }
                _ => {
                    if issued.len() > 0 {
                        let h = issued[t.pick(issued.len())]
                        let live = h.index.to_u64() < generations.len() &&
                                   generations[h.index.to_u64()] == h.generation
                        assert a.get(h).is_some() == live
                    }
                }
            }
        }
        for h in issued {
            let live = h.index.to_u64() < generations.len() &&
                       generations[h.index.to_u64()] == h.generation
            assert a.contains(h) == live
        }
    }
}
```

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/core -k arena
# esperado: exit != 0 con unbound_name sobre Arena (y verify antes de añadir test_deps)
```

- [ ] 3. Implementa `Arena` con la semántica del contrato. `remove` valida antes de tocar
  nada; para el `swap_remove` denso usa `std.Vec.swap_remove` (fails `NotFound`) dentro de un
  `try { … ? } catch { std.NotFound { .. } => return .None }`, o el equivalente `items.swap`
  + `pop` sin fallback inventado. Actualiza `logical_of`/`index_of` del elemento movido antes
  de liberar el slot. Añade `test_deps: [Dep { name: "verify", source: .Blood }]` al
  `package.blood` y ejecuta `blood pkg lock`. Si el spike 3 (closures con captura) o el 1
  (`Option<view T>`) adoptaron fallback, `with`/`for_each*` se escriben con la forma del
  fallback y se documenta en `AGENTS.md`.

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood pkg lock
# esperado: package.lock escrito sin errores
~/.blood/bin/blood test pkg/cherry3d/core
# esperado: ok ... failed=0, incluida la property con shrinking
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
~/.blood/bin/blood build wasm_smoke.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
# esperado: ok: built wasm_smoke.main -> dist/wasm-smoke.wasm
```

  (`examples/wasm-smoke/main.blood` añade `Arena<u64>`: `insert` del 42, `get` vivo y
  `remove`; devuelve 0 solo si el handle viejo ya no resuelve.)

- [ ] 5. Commit: `m0(4): add generational Arena with property tests`

---

## Task 5 · deps-check y tabla de paquetes generada

**Files**
- Create: `tools/deps-check.sh`, `tools/gen-packages.sh`, `docs/packages.md`,
  `docs/package-meta.tsv`
- Modify: nada en esta tarea (Tasks 6 y 9 añaden sus filas de meta y regeneran la tabla)
- Test: los dos scripts

**Interfaces**
- Consumes: `blood pkg add --dry-run <name>` (resuelve en la revisión pinneada),
  `workspace.blood` y cada `package.blood`.
- Produces: `tools/deps-check.sh [NAME...]` (sin args comprueba la lista canónica; exit 0/1);
  `tools/gen-packages.sh --check|--write` (regenera `docs/packages.md` desde los manifiestos +
  `docs/package-meta.tsv` y falla si hay diff).

**Steps**

- [ ] 1. Escribe el test que falla (el gate es el propio script con un caso negativo):

```sh
tools/gen-packages.sh --check
# esperado ahora: "sh: tools/gen-packages.sh: not found", exit 127
tools/deps-check.sh
# esperado ahora: "sh: tools/deps-check.sh: not found", exit 127
```

- [ ] 2. Implementa `tools/deps-check.sh`:

```sh
#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
CANONICAL="verify cache zip xml motion timeline materials noise shader gpu image color math ui ui.web log"
list=${CANONICAL}
[ "$#" -gt 0 ] && list="$*"
missing=0
for name in $list; do
    if ! (cd pkg/cherry3d/core && "$BLOOD" pkg add --dry-run "$name" >/dev/null 2>&1); then
        echo "deps-check: missing pkg/$name at 0.0.19" >&2
        missing=1
    fi
done
[ "$missing" -eq 0 ] || exit 1
echo "ok: $(printf '%s\n' $list | wc -l) packages available at 0.0.19"
```

  `docs/package-meta.tsv` (TSV sin cabecera, una fila por paquete existente):
  `cherry3d.core	núcleo	nativo + wasm	std`,
  `cherry3d.spikes	test-only	nativo + wasm	std`,
  `wasm_smoke	app	wasm32	core`.
  `tools/gen-packages.sh` recorre con `find` los `package.blood` fuera de `.blood/`, extrae
  `name`, `deps`, `test_deps` y `caps`, los junta con la meta por nombre y escribe la tabla
  `Package | Path | Layer | Target | Runtime | Deps | Test deps` en `docs/packages.md`.
  Falla si un manifiesto no tiene fila de meta o viceversa.

- [ ] 3. Ejecuta y míralo pasar:

```sh
tools/gen-packages.sh --write
tools/gen-packages.sh --check
# esperado: "ok: docs/packages.md is current"
tools/deps-check.sh
# esperado: "ok: 17 packages available at 0.0.19"
tools/deps-check.sh does_not_exist
# esperado: "deps-check: missing pkg/does_not_exist at 0.0.19", exit 1
cp docs/packages.md /tmp/opencode/packages.bak
printf '\nstale\n' >> docs/packages.md
tools/gen-packages.sh --check
# esperado: "gen-packages: docs/packages.md is stale (run tools/gen-packages.sh --write)", exit 1
cp /tmp/opencode/packages.bak docs/packages.md
```

- [ ] 4. Commit: `m0(5): add deps-check and the generated package table`

---

## Task 6 · Contrato GPU, Gpu.Compat y smoke de Gpu.Sim

**Files**
- Create: `docs/gpu-contract.md`, `docs/gpu-sim.md`,
  `pkg/cherry3d/testing/package.blood`, `pkg/cherry3d/testing/AGENTS.md`,
  `pkg/cherry3d/testing/gpu_compat.blood`, `pkg/cherry3d/testing/gpu_compat_tests.blood`,
  `pkg/cherry3d/testing/gpu_sim_tests.blood`
- Modify: `docs/package-meta.tsv` (añade `cherry3d.testing`), `docs/packages.md`,
  `package.lock`
- Test: `pkg/cherry3d/testing/gpu_compat_tests.blood`, `gpu_sim_tests.blood`

**Interfaces**
- Consumes: `pkg/gpu` 0.0.19 (`Gpu`, `Gpu.Sim`, `SimGpuTape`), `cherry3d.core` (path dep), std.
- Produces:

```blood
namespace cherry3d.testing.gpu_compat

@derive(Copy, Eq, Show)
pub enum CompareOp { Never, Less, Equal, LessEqual, Greater, GreaterEqual, Always }
@derive(Copy, Eq, Show)
pub enum LoadKind { Clear, Load }
@derive(Copy, Eq, Show)
pub enum StoreKind { Store, Discard }
@derive(Copy, Eq, Show)
pub enum FilterKind { Nearest, Linear }
@derive(Copy, Eq, Show)
pub enum AddressMode { Repeat, ClampToEdge, MirrorRepeat }
@derive(Copy, Eq, Show)
pub struct SamplerDesc { pub compare: CompareOp, pub address: AddressMode, pub filter: FilterKind }
@derive(Copy, Eq, Show)
pub struct IndirectDraw { pub vertices: u32, pub instances: u32, pub first_vertex: u32, pub first_instance: u32 }
@derive(Copy, Eq, Show)
pub struct TimestampQuery { pub pass: u32, pub begin_ns: u64, pub end_ns: u64 }

@derive(Copy, Eq, Show)
pub enum CompatOp {
    BeginRender { pass: u32, colors: u8, depth: bool, load: LoadKind, store: StoreKind }
    Sampler { desc: SamplerDesc }
    IndirectDraw { draw: IndirectDraw }
    Timestamp { query: TimestampQuery }
    ResourceUse { pass: u32, resource: u32, write: bool }
    Barrier { pass: u32, resource: u32 }
}

@derive(Copy, Eq, Show)
pub enum CompatError { MissingBarrier { resource: u32, written_in: u32, read_in: u32 } }

pub struct CompatRecorder
pub fn CompatRecorder.new() -> CompatRecorder
pub fn CompatRecorder.begin_render(mut r: CompatRecorder, colors: u8, depth: bool, load: LoadKind, store: StoreKind) -> u32
pub fn CompatRecorder.sampler(mut r: CompatRecorder, desc: SamplerDesc)
pub fn CompatRecorder.draw_indirect(mut r: CompatRecorder, draw: IndirectDraw)
pub fn CompatRecorder.timestamp(mut r: CompatRecorder, pass: u32, begin_ns: u64, end_ns: u64) -> TimestampQuery
pub fn CompatRecorder.use_resource(mut r: CompatRecorder, pass: u32, resource: u32, write: bool) fails { CompatError }
pub fn CompatRecorder.barrier(mut r: CompatRecorder, pass: u32, resource: u32)
pub fn CompatRecorder.len(r: CompatRecorder) -> u64
pub fn CompatRecorder.op(r: CompatRecorder, i: u64) -> Option<CompatOp>
```

**Steps**

- [ ] 1. Escribe los tests que fallan.

  `gpu_sim_tests.blood` (lifecycle real sobre `Gpu.Sim` + error inyectable):

```blood
namespace cherry3d.testing

test "gpu sim: buffer and texture lifecycle leaves zero live handles" {
    provide { gpu.Gpu.Sim } {
        let b = gpu.Gpu.create_buffer(gpu.BufferDesc {
            size: 256u64,
            usage: gpu.BufferUsage.from_bits(gpu.BUF_COPY_SRC | gpu.BUF_COPY_DST),
        })?
        gpu.Gpu.write_buffer(mut b, 0u64, [1u8, 2u8, 3u8, 4u8])?
        let t = gpu.Gpu.create_texture(gpu.TextureDesc {
            width: 4u32, height: 4u32,
            format: gpu.TextureFormat.Rgba8Unorm,
            usage: gpu.TextureUsage.from_bits(gpu.TEX_RENDER_ATTACHMENT),
        })?
        let e = gpu.Gpu.begin_encoder()?
        let p = gpu.Gpu.begin_render(move e, t, gpu.LoadOp.Clear, gpu.StoreOp.Store, gpu.ClearColor {})?
        let e2 = gpu.Gpu.end_render(move p)?
        let cmd = gpu.Gpu.finish(move e2)?
        let fence = gpu.Gpu.submit(move cmd)?
        gpu.Gpu.wait_fence(fence)?
        gpu.Gpu.destroy_texture(move t)
        gpu.Gpu.destroy_buffer(move b)
        assert gpu.SimGpuTape.live_buffers() == 0
        assert gpu.SimGpuTape.live_textures() == 0
        assert gpu.SimGpuTape.in_flight_fences() == 0
    }
}

test "gpu sim: an injected fault is deterministic and one-shot" {
    provide { gpu.Gpu.Sim } {
        gpu.SimGpuTape.inject_fault(gpu.SimFaultKind.CreateBuffer, 0u32, 1u32)
        let first = try { gpu.Gpu.create_buffer(gpu.BufferDesc {
            size: 64u64, usage: gpu.BufferUsage.from_bits(gpu.BUF_COPY_DST),
        })?; false } catch { _ => true }
        assert first
        let b = gpu.Gpu.create_buffer(gpu.BufferDesc {
            size: 64u64, usage: gpu.BufferUsage.from_bits(gpu.BUF_COPY_DST),
        })?
        gpu.Gpu.destroy_buffer(move b)
    }
}
```

  `gpu_compat_tests.blood` (metadatos que `pkg/gpu` 0.0.19 no modela):

```blood
namespace cherry3d.testing

test "gpu compat: depth-only, 2 MRT, compare sampler, indirect draw and timestamp" {
    let mut r = CompatRecorder.new()
    let depth_only = r.begin_render(0u8, true, .Clear, .Store)
    let mrt = r.begin_render(2u8, true, .Load, .Store)
    assert depth_only == 0
    assert mrt == 1
    let sampler = SamplerDesc { compare: .LessEqual, address: .ClampToEdge, filter: .Linear }
    r.sampler(sampler)
    let draw = IndirectDraw { vertices: 36u32, instances: 10u32, first_vertex: 0u32, first_instance: 0u32 }
    r.draw_indirect(draw)
    let q = r.timestamp(mrt, 1000u64, 2500u64)
    assert q.begin_ns == 1000
    assert q.end_ns == 2500
    assert r.len() == 5
    assert r.op(0) == .Some(CompatOp.BeginRender { pass: 0, colors: 0u8, depth: true, load: .Clear, store: .Store })
    assert r.op(1) == .Some(CompatOp.BeginRender { pass: 1, colors: 2u8, depth: true, load: .Load, store: .Store })
    assert r.op(2) == .Some(CompatOp.Sampler { desc: sampler })
    assert r.op(3) == .Some(CompatOp.IndirectDraw { draw })
    assert r.op(4) == .Some(CompatOp.Timestamp { query: TimestampQuery { pass: 1u32, begin_ns: 1000u64, end_ns: 2500u64 } })
}

test "gpu compat: a write read in a later pass without barrier is rejected" {
    let mut r = CompatRecorder.new()
    r.use_resource(0u32, 7u32, true)?
    let err = try { r.use_resource(1u32, 7u32, false)?; .None }
        catch { CompatError.MissingBarrier { resource, written_in, read_in } =>
            .Some((resource, written_in, read_in)) }
    assert err == .Some((7u32, 0u32, 1u32))
    r.barrier(1u32, 7u32)
    r.use_resource(1u32, 7u32, false)?
}
```

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/testing
# esperado: exit 2 "no Blood workspace or package found" (no existe package.blood)
```

- [ ] 3. Implementa:
  - `pkg/cherry3d/testing/package.blood`:

    ```blood
    Package {
        name: "cherry3d.testing"
        version: "0.1.0"
        deps: [
            Dep { name: "cherry3d.core", source: .Path { path: "../core" } }
            Dep { name: "gpu", source: .Blood }
            Dep { name: "image", source: .Blood }
            Dep { name: "verify", source: .Blood }
        ]
    }
    ```

  - `CompatRecorder`: `ops: Vec<CompatOp>`, `last_write: Map<u64, u32>` (clave
    `(resource << 32) | pass`) y `barriers: Set<u64>`; `use_resource` falla con
    `MissingBarrier` si el recurso tiene una escritura pendiente en otro pass y no hay
    barrier para `(pass, recurso)`; `barrier` limpia la escritura pendiente. Nunca posee
    handles de GPU: es un modelo de metadatos. `op(i)` es `ops.get_cloned(i)`.
  - `docs/gpu-contract.md`: para cada uno de los 16 puntos del roadmap (pass depth-only,
    vista del aspecto de profundidad, sampler de comparación, MRT, resolve de MSAA, vistas
    cube/array/3D, `copy_tex_to_tex`, `copy_buf_to_tex`, `write_texture` con padding de fila,
    load/store ops, layout de pipeline explícito, compute pass + storage buffers, timestamps
    dentro del pass, depth bias, tabla de límites/capabilities, device lost) una fila
    `Necesidad | Firma propuesta | pkg/gpu 0.0.19 (sí/no/parcial, comprobado con blood map) |
    Decisión M0 (doc / stub en Gpu.Compat / upstream ask)` y la firma exacta de las que
    cherry3d usa ya. Regla de decisión para M7: upstream aceptado **o** wrapper local
    testeado.
  - `docs/gpu-sim.md`: modelo de `Gpu.Sim` (in-memory determinista, issuer tags, fault
    injection, device loss/recovery, tape de `SimOp`, contadores de handles vivos) y del
    `CompatRecorder` (metadatos de attachments, uso/barriers, indirect draws y timestamps),
    con la regla de que el recorder nunca posee recursos.
  - `AGENTS.md` del paquete (≤ 200 líneas).

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood pkg lock
# esperado: package.lock escrito sin errores
~/.blood/bin/blood test pkg/cherry3d/testing
# esperado: ok ... failed=0
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
tools/gen-packages.sh --write && tools/gen-packages.sh --check
# esperado: "ok: docs/packages.md is current"
```

- [ ] 5. Commit: `m0(6): write the GPU contract and test Gpu.Sim/Compat`

---

## Task 7 · Escena canónica y loader

**Files**
- Create: `pkg/cherry3d/testing/scene.blood`, `pkg/cherry3d/testing/scene_tests.blood`,
  `pkg/cherry3d/testing/scenes/canonical.json`
- Modify: `pkg/cherry3d/testing/AGENTS.md`
- Test: `pkg/cherry3d/testing/scene_tests.blood`

**Interfaces**
- Consumes: `std.json` (`@derive(std.Json)`), `std.hash.blake3`, `std.sys.Fs` (solo tests).
- Produces:

```blood
namespace cherry3d.testing

@derive(std.Json)
pub struct CameraDesc {
    pub kind: str
    pub fov_y_deg: f64
    pub near: f64
    pub far: f64
    pub position: [f64; 3]
    pub target: [f64; 3]
}
@derive(std.Json)
pub struct LightDesc {
    pub kind: str
    pub color: [f64; 3]
    pub intensity: f64
    pub position: [f64; 3]
    pub target: [f64; 3]
}
@derive(std.Json)
pub struct MeshDesc {
    pub name: str
    pub primitive: str
    pub position: [f64; 3]
    pub rotation: [f64; 4]
    pub scale: [f64; 3]
}
@derive(std.Json)
pub struct SceneDesc {
    pub name: str
    pub version: u32
    pub camera: CameraDesc
    pub lights: Vec<LightDesc>
    pub meshes: Vec<MeshDesc>
}

@derive(Copy, Eq, Show)
pub enum SceneError {
    EmptyName
    UnsupportedVersion { version: u32 }
    UnknownCamera
    UnknownLight
    UnknownPrimitive
    NoLights
    NoMeshes
    NonUnitRotation
    NonPositiveFov
    NearFarInvalid
}

pub fn SceneDesc.decode(text: str) -> SceneDesc fails { std.json.Bad, SceneError }
pub fn SceneDesc.validate(s: SceneDesc) fails { SceneError }
pub fn SceneDesc.encode(s: SceneDesc) -> str
pub fn SceneDesc.hash(s: SceneDesc) -> [u8; 32]
```

**Steps**

- [ ] 1. Escribe el test que falla, `scene_tests.blood`:

```blood
namespace cherry3d.testing

const CANONICAL: str = "pkg/cherry3d/testing/scenes/canonical.json"

fn verdict(s: SceneDesc) -> str {
    try { s.validate()?; "ok" }
    catch {
        SceneError.EmptyName => "EmptyName"
        SceneError.NonUnitRotation => "NonUnitRotation"
        SceneError.NearFarInvalid => "NearFarInvalid"
        _ => "other"
    }
}

test "scene: canonical scene loads with exact counts" {
    let text = std.sys.Fs.read_text(CANONICAL)?
    let s = SceneDesc.decode(text)?
    assert s.name == "canonical"
    assert s.version == 1
    assert s.camera.kind == "perspective"
    assert s.camera.fov_y_deg == 60.0
    assert s.camera.near == 0.1
    assert s.camera.far == 100.0
    assert s.lights.len() == 1
    assert s.lights[0].kind == "directional"
    assert s.meshes.len() == 1
    assert s.meshes[0].name == "cube"
    assert s.meshes[0].primitive == "box"
    assert verdict(s) == "ok"
}

test "scene: encode/decode round trip preserves the hash" {
    let text = std.sys.Fs.read_text(CANONICAL)?
    let s = SceneDesc.decode(text)?
    let again = SceneDesc.decode(SceneDesc.encode(s))?
    assert again.hash() == s.hash()
}

test "scene: semantic validation rejects broken scenes" {
    let text = std.sys.Fs.read_text(CANONICAL)?
    let mut s = SceneDesc.decode(text)?
    s.name = ""
    assert verdict(s) == "EmptyName"
    s.name = "canonical"
    s.meshes[0].rotation = [0.0, 0.0, 0.0, 2.0]
    assert verdict(s) == "NonUnitRotation"
    s.meshes[0].rotation = [0.0, 0.0, 0.0, 1.0]
    s.camera.near = 200.0
    assert verdict(s) == "NearFarInvalid"
}
```

  `scenes/canonical.json` (exacto, con `\n` final):

```json
{
  "name": "canonical",
  "version": 1,
  "camera": {
    "kind": "perspective",
    "fov_y_deg": 60.0,
    "near": 0.1,
    "far": 100.0,
    "position": [0.0, 0.0, 5.0],
    "target": [0.0, 0.0, 0.0]
  },
  "lights": [
    {
      "kind": "directional",
      "color": [1.0, 1.0, 1.0],
      "intensity": 1.0,
      "position": [0.0, 5.0, 0.0],
      "target": [0.0, 0.0, 0.0]
    }
  ],
  "meshes": [
    {
      "name": "cube",
      "primitive": "box",
      "position": [0.0, 0.0, 0.0],
      "rotation": [0.0, 0.0, 0.0, 1.0],
      "scale": [1.0, 1.0, 1.0]
    }
  ]
}
```

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/testing -k scene
# esperado: exit != 0 con unbound_name sobre SceneDesc (el fichero de escena aún no existe)
```

- [ ] 3. Implementa `scene.blood`: `decode` hace `std.json.decode<SceneDesc>` y luego
  `validate`; `validate` decide nombre no vacío, `version == 1`, `kind` de cámara en
  `{"perspective", "orthographic"}`, `kind` de luz en `{"directional", "point", "spot",
  "ambient"}`, `primitive` en `{"box", "plane", "sphere"}`, ≥1 luz, ≥1 malla,
  `|rotation| == 1` con tolerancia `1e-6`, `fov_y_deg > 0` y `0 < near < far`;
  `encode` es `std.json.encode`; `hash` es `std.hash.blake3` de los bytes de `encode`.

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood test pkg/cherry3d/testing -k scene
# esperado: ok ... failed=0
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
```

- [ ] 5. Commit: `m0(7): add the canonical scene and its loader`

---

## Task 8 · Arnés de goldens PNG y comparador de 1 LSB

**Files**
- Create: `pkg/cherry3d/testing/golden.blood`, `pkg/cherry3d/testing/golden_tests.blood`
- Modify: `pkg/cherry3d/testing/AGENTS.md`
- Test: `pkg/cherry3d/testing/golden_tests.blood`

**Interfaces**
- Consumes: `pkg/image` (`Image { w, h, pixels }` es construible en 0.0.19, `png_encode`,
  `decode_into`), `std.mem.size_of`.
- Produces:

```blood
namespace cherry3d.testing

@derive(Eq, Show)
pub struct Golden { pub w: u32, pub h: u32, pub pixels: Vec<u8> }

@derive(Copy, Eq, Show)
pub struct GoldenDiff { pub max_delta: u8, pub affected: u64, pub total: u64 }

@derive(Copy, Eq, Show)
pub enum GoldenError {
    Empty
    NotRgba { channels: u8 }
    SizeMismatch { expected: u64, actual: u64 }
    PixelCountMismatch { w: u32, h: u32, bytes: u64 }
}

pub fn Golden.new(w: u32, h: u32, pixels: [u8]) -> Golden fails { GoldenError }
pub fn Golden.from_png(bytes: [u8], caps: image.Caps) -> Golden fails { image.Error, GoldenError }
pub fn Golden.to_png(g: view Golden) -> Vec<u8> fails { image.Error }
pub fn Golden.diff(expected: view Golden, actual: view Golden) -> GoldenDiff fails { GoldenError }
pub fn GoldenDiff.within(d: GoldenDiff, max_lsb: u8, max_affected_per_mille: u64) -> bool
```

  `within` es `d.max_delta <= max_lsb && d.affected * 1000 <= d.total * max_affected_per_mille`
  (0,1 % = `max_affected_per_mille = 1`, exacto en enteros). `Golden.new` copia los píxeles
  a un `Vec` propio.

**Steps**

- [ ] 1. Escribe el test que falla, `golden_tests.blood`:

```blood
namespace cherry3d.testing

fn solid(w: u32, h: u32, value: u8) -> Golden fails { GoldenError } {
    let n = w.to_u64() * h.to_u64()
    let mut px = Vec.with_capacity<u8>(n * 4)
    for _ in 0..n {
        px.push(value); px.push(value); px.push(value); px.push(255u8)
    }
    Golden.new(w, h, px)
}

test "golden: exact PNG round trip" {
    let g = Golden.new(2u32, 2u32,
        [10u8, 20u8, 30u8, 255u8, 1u8, 2u8, 3u8, 4u8,
         5u8, 6u8, 7u8, 8u8, 9u8, 10u8, 11u8, 12u8])?
    let png = g.to_png()?
    let back = Golden.from_png(png, image.Caps.default())?
    assert back.w == 2
    assert back.h == 2
    let d = Golden.diff(g, back)
    assert d.max_delta == 0
    assert d.affected == 0
    assert d.within(0u8, 0u64)
}

test "golden: 1 LSB is accepted and 2 LSB rejected" {
    let base = Golden.new(1u32, 1u32, [10u8, 20u8, 30u8, 255u8])?
    let one = Golden.new(1u32, 1u32, [11u8, 20u8, 30u8, 255u8])?
    let two = Golden.new(1u32, 1u32, [12u8, 20u8, 30u8, 255u8])?
    let d1 = Golden.diff(base, one)
    assert d1.max_delta == 1
    assert d1.affected == 1
    assert d1.within(1u8, 1000u64)
    assert !d1.within(0u8, 1000u64)
    let d2 = Golden.diff(base, two)
    assert d2.max_delta == 2
    assert !d2.within(1u8, 1000u64)
}

test "golden: the 0.1% pixel rule is exact" {
    let a = solid(100u32, 100u32, 10u8)?
    let mut b = solid(100u32, 100u32, 10u8)?
    b.pixels[0] = 11u8
    let d = Golden.diff(a, b)
    assert d.total == 10000
    assert d.affected == 1
    assert d.within(1u8, 1u64)        // 1 píxel de 10 000 = 0,01 % ≤ 0,1 %
    for i in 1..12u64 { b.pixels[i] = 11u8 }
    let d2 = Golden.diff(a, b)
    assert d2.affected == 12
    assert !d2.within(1u8, 1u64)      // 12 de 10 000 = 0,12 % > 0,1 %
}

test "golden: size mismatch is a typed error" {
    let a = Golden.new(1u32, 1u32, [0u8, 0u8, 0u8, 255u8])?
    let b = Golden.new(2u32, 1u32, [0u8, 0u8, 0u8, 255u8, 0u8, 0u8, 0u8, 255u8])?
    let got = try { Golden.diff(a, b)?; .None }
        catch { GoldenError.SizeMismatch { expected, actual } => .Some((expected, actual)), _ => .None }
    assert got == .Some((4u64, 8u64))
}
```

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/testing -k golden
# esperado: exit != 0 con unbound_name sobre Golden
```

- [ ] 3. Implementa `golden.blood`: `new` valida `w*h*4 == pixels.len()` (no vacío);
  `from_png` usa `image.decode_into` y exige `channels == 4`; `to_png` construye
  `image.Image { w, h, pixels: g.pixels.clone() }` y llama `image.png_encode`; `diff` exige
  mismas dimensiones y recorre píxel a píxel con delta = máximo por canal RGBA.

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood test pkg/cherry3d/testing -k golden
# esperado: ok ... failed=0
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
```

- [ ] 5. Commit: `m0(8): add the PNG golden harness`

---

## Task 9 · Arnés de bench, percentiles y comparador de baselines

**Files**
- Create: `pkg/cherry3d/testing/bench.blood`, `pkg/cherry3d/testing/bench_tests.blood`,
  `bench/package.blood`, `bench/AGENTS.md`, `bench/main.blood`, `bench/benchmarks.blood`,
  `bench/baselines/base.json`, `bench/baselines/regressed.json`
- Modify: `workspace.blood` (añade `"bench"` a `members`), `docs/package-meta.tsv` (añade
  `cherry3d.bench`), `docs/packages.md`, `package.lock`
- Test: `pkg/cherry3d/testing/bench_tests.blood` + el CLI del comparador

**Interfaces**
- Consumes: `std.perf.now_ns`, `std.perf.rss_bytes`, `std.json`, `std.sys.Fs`/`std.sys.Env`
  (solo el CLI, nativo).
- Produces:

```blood
namespace cherry3d.testing

@derive(std.Json, Copy, Eq, Show)
pub struct BenchOptions {
    pub warmup: u64 = 60u64
    pub samples: u64 = 300u64
    pub runs: u64 = 3u64
}

@derive(std.Json, Eq, Show)
pub struct BenchEntry {
    pub name: str
    pub min_ns: u64
    pub p50_ns: u64
    pub p95_ns: u64
    pub p99_ns: u64
    pub rss_bytes: u64 = 0u64
    pub wasm_bytes: u64 = 0u64
}

@derive(std.Json)
pub struct Baseline {
    pub version: u32
    pub hardware: str
    pub blood: str
    pub cherry3d: str
    pub entries: Vec<BenchEntry>
}

@derive(Copy, Eq, Show)
pub struct CompareLimits {
    pub time_permille: u64 = 50u64
    pub memory_permille: u64 = 100u64
    pub noise_permille: u64 = 100u64
}

@derive(Eq, Show)
pub enum Regression {
    Time { name: str, base_ns: u64, cand_ns: u64 }
    Memory { name: str, base_bytes: u64, cand_bytes: u64 }
    Noisy { name: str, spread_permille: u64 }
    MissingMetric { name: str }
    Hardware { base: str, cand: str }
}

pub fn percentile(sorted_ns: [u64], q: u64) -> u64
pub fn measure(name: str, options: BenchOptions, wasm_bytes: u64, f: () -> ()) -> BenchEntry
pub fn BenchEntry.spread_permille(e: BenchEntry) -> u64
pub fn Baseline.compare(base: Baseline, cand: Baseline, limits: CompareLimits) -> Vec<Regression>
```

  `bench/main.blood` (entry `cherry3d.bench.main`) es el CLI:
  `blood run -- --compare <base.json> <cand.json>`; exit 0 sin regresiones, 1 con
  regresiones impresas, 2 uso incorrecto.

**Steps**

- [ ] 1. Escribe el test que falla, `bench_tests.blood`:

```blood
namespace cherry3d.testing

fn entry(name: str, p95: u64, rss: u64) -> BenchEntry {
    BenchEntry { name, min_ns: p95, p50_ns: p95, p95_ns: p95, p99_ns: p95, rss_bytes: rss }
}

fn one(e: BenchEntry) -> Vec<BenchEntry> {
    let mut v = Vec.new()
    v.push(move e)
    v
}

fn baseline(name: str, p95: u64, rss: u64) -> Baseline {
    Baseline { version: 1, hardware: "i7-12700H", blood: "0.0.19", cherry3d: "0.1.0",
               entries: one(entry(name, p95, rss)) }
}

test "bench: percentiles are nearest-rank" {
    let xs = [10u64, 20u64, 30u64, 40u64, 50u64]
    assert percentile(xs, 0u64) == 10
    assert percentile(xs, 50u64) == 30
    assert percentile(xs, 95u64) == 50
    assert percentile(xs, 99u64) == 50
}

test "bench: 5% time regression fails, exactly 5% passes" {
    let base = baseline("frame", 1000u64, 100u64)
    assert Baseline.compare(base, baseline("frame", 1050u64, 100u64), CompareLimits {}).len() == 0
    let bad = Baseline.compare(base, baseline("frame", 1051u64, 100u64), CompareLimits {})
    assert bad.len() == 1
    assert bad[0] == Regression.Time { name: "frame", base_ns: 1000u64, cand_ns: 1051u64 }
}

test "bench: 10% memory regression fails, exactly 10% passes" {
    let base = baseline("frame", 1000u64, 100u64)
    assert Baseline.compare(base, baseline("frame", 1000u64, 110u64), CompareLimits {}).len() == 0
    let bad = Baseline.compare(base, baseline("frame", 1000u64, 111u64), CompareLimits {})
    assert bad.len() == 1
    assert bad[0] == Regression.Memory { name: "frame", base_bytes: 100u64, cand_bytes: 111u64 }
}

test "bench: a noisy entry is rejected by the declared band" {
    let mut noisy = entry("frame", 1100u64, 100u64)
    noisy.p50_ns = 900u64
    noisy.p99_ns = 1100u64
    let base = Baseline { version: 1, hardware: "i7-12700H", blood: "0.0.19",
                          cherry3d: "0.1.0", entries: one(noisy) }
    let v = Baseline.compare(base, baseline("frame", 1000u64, 100u64), CompareLimits {})
    assert v.len() == 1
    assert v[0] == Regression.Noisy { name: "frame", spread_permille: 222u64 }
}

test "bench: a missing metric or a different machine is a regression" {
    let empty = Baseline { entries: Vec.new(), ..baseline("frame", 1000u64, 100u64) }
    let missing = Baseline.compare(baseline("frame", 1000u64, 100u64), empty, CompareLimits {})
    assert missing.len() == 1
    assert missing[0] == Regression.MissingMetric { name: "frame" }
    let mut other = baseline("frame", 1000u64, 100u64)
    other.hardware = "other"
    let hw = Baseline.compare(baseline("frame", 1000u64, 100u64), other, CompareLimits {})
    assert hw.len() == 1
    assert hw[0] == Regression.Hardware { base: "i7-12700H", cand: "other" }
}

test "bench: harness overhead stays under 1 ms per frame" {
    let e = measure("empty", BenchOptions { warmup: 0u64, samples: 20u64, runs: 1u64 }, 1234u64, { => })
    assert e.wasm_bytes == 1234
    assert e.p50_ns <= e.p95_ns
    assert e.p95_ns <= e.p99_ns
    assert e.p95_ns <= 1_000_000u64
}
```

  `bench/baselines/base.json` y `regressed.json` son `Baseline` con `hardware`,
  `blood`, `cherry3d` iguales y una entrada `frame`: base `p95_ns: 1000`, regressed
  `p95_ns: 1051` (resto de campos iguales).

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test pkg/cherry3d/testing -k bench
# esperado: exit != 0 con unbound_name sobre BenchEntry / Baseline
~/.blood/bin/blood run cherry3d.bench.main -- --compare bench/baselines/base.json bench/baselines/regressed.json
# esperado: exit 2 "no Blood workspace or package found" (bench/package.blood aún no existe)
```

- [ ] 3. Implementa:
  - `percentile`: ordena una copia (o recibe ordenado, como documenta el nombre
    `sorted_ns`), nearest-rank `ceil(q*n/100)-1`, con `q = 0` → índice 0 y `q > 100` → clamp 100.
  - `measure`: warmup `warmup` iteraciones, luego `samples` muestras de `now_ns` alrededor de
    `f`, repite `runs` y se queda con la mejor tanda; RSS con `std.perf.rss_bytes() ?? 0`.
  - `Baseline.compare`: hardware primero (si difiere, solo `.Hardware`), luego por nombre:
    falta en candidato → `.MissingMetric`; `spread_permille(base) > noise_permille` o el del
    candidato → `.Noisy`; tiempo `cand > base * (1 + time_permille/1000)` → `.Time`; memoria
    análoga con `memory_permille`. `spread_permille` es
    `(p95 - p50) * 1000 / max(p50, 1)`.
  - `bench/main.blood` parsea `--compare base cand`, lee los JSON con `Fs`, imprime una línea
    por regresión (`regression: time frame +5.1% (1000 -> 1051 ns)`) o
    `ok: no regressions`, y devuelve el exit code.
  - `bench/benchmarks.blood` con las firmas exactas que descubre `blood bench`:

    ```blood
    pub fn bench_arena_insert_remove(mut b: std.perf.Bencher) -> u64
    pub fn bench_handle_validate(mut b: std.perf.Bencher) -> u64
    ```

    `bench/package.blood`: `name: "cherry3d.bench"`, `entry: "cherry3d.bench.main"`, deps por
    `.Path` a `cherry3d.core` y `cherry3d.testing`.

- [ ] 4. Ejecuta y míralo pasar:

```sh
~/.blood/bin/blood pkg lock
# esperado: package.lock escrito sin errores
~/.blood/bin/blood test pkg/cherry3d/testing -k bench
# esperado: ok ... failed=0
~/.blood/bin/blood run cherry3d.bench.main -- --compare bench/baselines/base.json bench/baselines/base.json
# esperado: "ok: no regressions", exit 0
~/.blood/bin/blood run cherry3d.bench.main -- --compare bench/baselines/base.json bench/baselines/regressed.json
# esperado: "regression: time frame +5.1% (1000 -> 1051 ns)", exit 1
~/.blood/bin/blood bench
# esperado: ejecuta bench_arena_insert_remove y bench_handle_validate
tools/gen-packages.sh --write && tools/gen-packages.sh --check
# esperado: "ok: docs/packages.md is current"
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
```

- [ ] 5. Commit: `m0(9): add the bench harness and baseline comparator`

---

## Task 10 · Los 42 presupuestos B-*, size gate y HARDWARE

**Files**
- Create: `bench/budgets.blood`, `bench/budget_tests.blood`, `bench/HARDWARE.md`,
  `bench/calibration.md`, `size-budget.json`, `tools/size-check.sh`
- Modify: `bench/package.blood` (si hace falta algún dep)
- Test: `bench/budget_tests.blood` + `tools/size-check.sh`

**Interfaces**
- Consumes: `dist/wasm-smoke.wasm` (Tasks 3–4), `brotli` 1.2.1, `python3` para leer
  `size-budget.json`.
- Produces:

```blood
namespace cherry3d.bench

@derive(Copy, Eq, Show)
pub enum GateClass { Dura, Referencia }
@derive(Copy, Eq, Show)
pub enum BudgetState { Provisional, Calibrado, Congelado }

@derive(Eq, Show)
pub struct Budget {
    pub id: str
    pub unit: str
    pub primary: u64 = 0u64
    pub secondary: u64 = 0u64
    pub tertiary: u64 = 0u64
    pub gate: GateClass
    pub since: str
    pub subset_of: str = ""
    pub ordered: bool = false
    pub state: BudgetState = .Provisional
}

@derive(Eq, Show)
pub enum BudgetViolation {
    SubsetOverSuperset { subset: str, superset: str }
    UnknownSuperset { subset: str, superset: str }
    OrderedFieldsBroken { id: str }
    MissingUnit { id: str }
    DuplicateId { id: str }
}

pub const BUDGET_IDS: [str; 42]
pub const BUDGETS: [Budget; 42]
pub fn check_hierarchy(rows: [Budget]) -> Vec<BudgetViolation>
pub fn find(rows: [Budget], id: str) -> Option<view Budget>
```

  `size-budget.json`:

```json
{
  "version": 1,
  "entries": [
    { "id": "B-WASM-BASE", "artifact": "dist/wasm-smoke.wasm",
      "compression": "brotli", "quality": 11, "ceiling_bytes": 51200,
      "state": "provisional" }
  ]
}
```

  `tools/size-check.sh [--enforce] [WASM]`: mide brotli del wasm, lo compara con
  `size-budget.json` y solo falla si `--enforce` o el estado no es `provisional`.

**Tabla exacta de las 42 filas** (`p/s/t` = primary/secondary/tertiary; `-` = 0):

| id | unit | p | s | t | gate | desde | subset_of |
|---|---|---:|---:|---:|---|---|---|
| B-WASM-BASE | bytes brotli | 51200 | - | - | dura | M0 | B-WASM-HELLO |
| B-WASM-HELLO | bytes brotli | 153600 | - | - | dura | M7 | B-WASM-CORE |
| B-WASM-CORE | bytes brotli | 256000 | - | - | dura | M10 | B-WASM-GLTF |
| B-WASM-GLTF | bytes brotli | 409600 | - | - | dura | M17 | B-WASM-GLTF-EXT |
| B-WASM-GLTF-EXT | bytes brotli | 921600 | - | - | dura | M19 | B-WASM-P1 |
| B-WASM-P1 | bytes brotli | 1228800 | - | - | dura | M26 | B-WASM-PLAYGROUND |
| B-WASM-PLAYGROUND | bytes brotli | 1536000 | - | - | dura | M23 | - |
| B-JS-GLUE | bytes | 20480 | - | - | dura | M7 | - |
| B-NATIVE-CORE | KiB | 1536 | - | - | dura | M13 | B-NATIVE-VIEWER |
| B-NATIVE-VIEWER | KiB | 4096 | - | - | dura | M13 | B-NATIVE-CLI |
| B-NATIVE-CLI | KiB | 5120 | - | - | dura | M20 | - |
| B-GPU-MEM-WEBGPU | MiB | 128 | - | - | referencia | M7 | B-GPU-MEM-FULL |
| B-GPU-MEM-FULL | MiB | 256 | - | - | referencia | M10 | - |
| B-GPU-MEM-WEBGL2 | MiB | 192 | - | - | referencia | M11 | - |
| B-RSS-1080P | MiB | 64 | - | - | referencia | M10 | B-RSS-CANON |
| B-RSS-CANON | MiB | 300 | - | - | referencia | M13 | - |
| B-SW-MEM | MiB | 32 | - | - | dura | M5 | - |
| B-BVH-MEM | permille de geometría | 1500 | - | - | dura | M6 | - |
| B-ASSET-PEAK | permille | 1250 | - | - | dura | M15 | - |
| B-FRAME-CPU | ms | 2 | 8 | - | dura | M10 | - |
| B-SW-640 | ms | 33 | 16 | - | dura | M5 | - |
| B-SW-SHADOW | ms | 4 | - | - | dura | M5 | - |
| B-ASSET-GLTF | ms | 300 | 120 | - | dura | M17 | - |
| B-START | ms | 100 | - | - | dura | M13 | - |
| B-PIPELINE-COLD | ms | 50 | - | - | referencia | M8 | - |
| B-FRAME-GPU-WEBGPU | ms | 8 | 2 | - | referencia | M7 | B-FRAME-GPU-FULL |
| B-FRAME-GPU-FULL | ms | 16 | 4 | - | referencia | M10 | - |
| B-FRAME-GPU-WEBGL2 | ms | 16 | - | - | referencia | M11 | - |
| B-DRAW-WEBGPU | draws | 150 | - | - | referencia | M7 | B-DRAW-FULL |
| B-DRAW-FULL | draws | 256 | - | - | referencia | M10 | - |
| B-DRAW-10K | draws | 100 | - | - | referencia | M10 | - |
| B-DRAW-INST | draws | 1 | - | - | referencia | M10 | - |
| B-DRAW-WEBGL2 | draws | 180 | - | - | referencia | M11 | - |
| B-PASSES | passes | 4 | - | - | referencia | M8 | - |
| B-READBACK | readbacks/frame | 0 | - | - | dura | M7 | - |
| B-ALLOC-HOT | allocs, copies | 0 | 0 | - | dura | M3 | - |
| B-SHADER | KiB | 32 | 64 | 512 | dura | M9 | - |
| B-VARIANTS | variantes | 64 | 256 | - | dura | M9 | - |
| B-PIPELINES | entries | 512 | - | - | referencia | M10 | - |
| B-SIMD | permille speedup | 2000 | 4000 | - | dura | M10 | - |
| B-BENCH | ns/frame | 1000000 | - | - | dura | M0 | - |
| B-TEST-TIME | minutes | 10 | 15 | - | dura | M5 | - |

`ordered: true` solo en `B-SHADER` (32 ≤ 64 ≤ 512), `B-VARIANTS` (64 ≤ 256) y `B-SIMD`
(2000 ≤ 4000). El resto de filas tienen `ordered: false`.

**Steps**

- [ ] 1. Escribe el test que falla, `budget_tests.blood`:

```blood
namespace cherry3d.bench

fn row(id: str, primary: u64, subset: str) -> Budget {
    Budget { id, unit: "u", primary, subset_of: subset, gate: .Dura, since: "M0" }
}

fn primary(id: str) -> Option<u64> {
    if find(BUDGETS, id) is .Some(b) { .Some(b.primary) } else { .None }
}

test "budgets: 42 provisional rows with unique ids" {
    assert BUDGETS.len() == 42
    for i in 0..42u64 { assert BUDGETS[i].id == BUDGET_IDS[i] }
    for b in BUDGETS { assert b.state == .Provisional }
    assert check_hierarchy(BUDGETS).len() == 0
}

test "budgets: exact spot values" {
    assert primary("B-WASM-BASE") == .Some(51200u64)
    assert primary("B-WASM-PLAYGROUND") == .Some(1536000u64)
    assert primary("B-READBACK") == .Some(0u64)
    assert primary("B-ALLOC-HOT") == .Some(0u64)
    assert primary("B-BENCH") == .Some(1000000u64)
}

test "budgets: subset over superset is rejected" {
    let v = check_hierarchy([row("A", 10, ""), row("B", 11, "A")])
    assert v.len() == 1
    assert v[0] == BudgetViolation.SubsetOverSuperset { subset: "B", superset: "A" }
}

test "budgets: unknown superset, broken ordered fields and missing unit are rejected" {
    let unknown = check_hierarchy([row("B", 1, "A")])
    assert unknown.len() == 1
    assert unknown[0] == BudgetViolation.UnknownSuperset { subset: "B", superset: "A" }
    let bad = Budget { id: "C", unit: "u", primary: 5, secondary: 4, ordered: true,
                       gate: .Dura, since: "M0" }
    let ordered = check_hierarchy([bad])
    assert ordered.len() == 1
    assert ordered[0] == BudgetViolation.OrderedFieldsBroken { id: "C" }
    let unitless = Budget { id: "D", unit: "", gate: .Dura, since: "M0" }
    let missing = check_hierarchy([unitless])
    assert missing.len() == 1
    assert missing[0] == BudgetViolation.MissingUnit { id: "D" }
}

test "budgets: duplicate ids are rejected" {
    let v = check_hierarchy([row("A", 1, ""), row("A", 2, "")])
    assert v.len() == 1
    assert v[0] == BudgetViolation.DuplicateId { id: "A" }
}
```

  `size-check.sh` no tiene unit test propio: su caso negativo es el comando del paso 3.

- [ ] 2. Ejecútalo y míralo fallar:

```sh
~/.blood/bin/blood test bench
# esperado: exit != 0 con unbound_name sobre BUDGETS
tools/size-check.sh dist/wasm-smoke.wasm
# esperado: "sh: tools/size-check.sh: not found", exit 127
```

- [ ] 3. Implementa `budgets.blood` con la tabla exacta (estado `.Provisional` en las 42),
  `check_hierarchy` en el orden: duplicados → unidad → superset desconocido → subset >
  superset → `ordered` (p ≤ s ≤ t con los > 0), y devuelve las violaciones en el orden de la
  tabla. `bench/HARDWARE.md` con los datos exactos de la máquina de referencia:

```text
CPU:    12th Gen Intel(R) Core(TM) i7-12700H (20 hilos lógicos, 4.70 GHz máx)
RAM:    15 980 140 kB (~15,2 GiB)
GPU:    NVIDIA GeForce RTX 4060 Laptop GPU, 8 GiB, driver 620.85.02
        + Intel Iris Xe Graphics (ADL GT2), Mesa 26.3.3
SO:     CachyOS Linux, kernel 6.18.68-1-cachyos-lts, x86_64
CC:     Clang 23.1.7, LLD 23.1.7, brotli 1.2.1
Blood:  0.0.19
Nota:   el gobernador de CPU debe estar en `performance` antes de medir
        (la máquina de desarrollo arranca en `powersave`).
```

  `bench/calibration.md`: cabecera `ID | Estado anterior | Estado nuevo | Medición | Fecha |
  PR` sin filas (se llena en M26 o al calibrar). `tools/size-check.sh`:

```sh
#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
enforce=0
if [ "${1:-}" = "--enforce" ]; then enforce=1; shift; fi
wasm="${1:-dist/wasm-smoke.wasm}"
[ -f "$wasm" ] || { echo "size-check: missing $wasm (build it first)" >&2; exit 2; }
ceiling=$(python3 -c 'import json;d=json.load(open("size-budget.json"));print(d["entries"][0]["ceiling_bytes"])')
state=$(python3 -c 'import json;d=json.load(open("size-budget.json"));print(d["entries"][0]["state"])')
actual=$(brotli -q 11 -c "$wasm" | wc -c)
echo "size: B-WASM-BASE brotli=$actual ceiling=$ceiling state=$state"
if [ "$actual" -gt "$ceiling" ]; then
    if [ "$enforce" -eq 1 ] || [ "$state" != "provisional" ]; then
        echo "size: B-WASM-BASE exceeds ceiling" >&2; exit 1
    fi
    echo "size: over ceiling but provisional, not blocking"
fi
```

- [ ] 4. Ejecuta y míralo pasar:

```sh
mkdir -p dist
~/.blood/bin/blood test bench
# esperado: ok ... failed=0
~/.blood/bin/blood build wasm_smoke.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
# esperado: ok: built wasm_smoke.main -> dist/wasm-smoke.wasm
tools/size-check.sh dist/wasm-smoke.wasm
# esperado: "size: B-WASM-BASE brotli=... ceiling=51200 state=provisional", exit 0
dd if=/dev/urandom of=/tmp/opencode/over.wasm bs=1024 count=64 2>/dev/null
tools/size-check.sh --enforce /tmp/opencode/over.wasm
# esperado: "size: B-WASM-BASE exceeds ceiling", exit 1
~/.blood/bin/blood lint
# esperado: ok: 0 lint findings
```

- [ ] 5. Commit: `m0(10): record the 42 budgets, the size gate and HARDWARE`

---

## Task 11 · Manifiesto de paridad y puerta de partición

**Files**
- Create: `docs/parity-manifest.json`, `docs/parity-inventory.md`,
  `docs/parity-status.json`, `docs/parity-decisions.md`, `tools/parity/gen.sh`,
  `tools/parity/check.sh`, `tools/parity/p23.tsv`,
  `tools/parity/fixtures/duplicate.json`, `tools/parity/fixtures/missing.json`,
  `tools/parity/fixtures/p0-difference.json`, `tools/parity/fixtures/bad-tier-count.json`
- Modify: nada
- Test: `tools/parity/check.sh` con los fixtures

**Interfaces**
- Consumes: three.js r188 (pin de referencia; el checkout solo se necesita para regenerar),
  `python3` (validación JSON), `sha256sum`.
- Produces: `tools/parity/gen.sh [--three-src DIR] [--write]` (regenera inventario/hash);
  `tools/parity/check.sh [--status FILE] [--manifest FILE]` (exit 0/1, sin red).

  **Manifiesto exacto** (`docs/parity-manifest.json`):

```json
{
  "three_version": "0.188.0",
  "three_tag": "r188",
  "three_commit": "8fdbde6ae66652f1fe0f5017cb3bf19cf41b1c33",
  "counts": {
    "src_files": 767,
    "src_js_files": 766,
    "examples_jsm_files": 495,
    "examples_jsm_js_files": 488,
    "P0": 71, "P1": 87, "P2": 97, "P3": 58, "total": 313
  },
  "inventory_sha256": "<generado por gen.sh>"
}
```

  **Fila de estado** (`docs/parity-status.json`): `{ "id", "tier", "three_subject",
  "state", "milestone", "test_id", "example_id", "decision_id", "owner" }` con
  `state ∈ { covered, post-1.0, optional-package, intentional-difference, delegated, pending }`.

  **Semilla P0 (71 ids, exacta):**
  `M-01 M-02 M-03 M-04 M-05 M-06 M-10 M-12 M-14 M-16 M-17 M-18 M-19 M-20 M-21 M-26`
  `O-01 O-02 O-03 O-04 O-06 O-08 O-13 O-15 C-01 C-02 C-03`
  `G-01 G-02 G-03 G-04 G-05 G-16`
  `Mat-01 Mat-02 Mat-03 Mat-08 Mat-12 Mat-14 Mat-16`
  `T-01 T-03 T-05 L-01 L-02 L-03 L-04 L-05 L-09 L-10`
  `R-01 R-02 R-04 R-05 R-06 R-07 R-08 R-09 R-10 R-12 R-13 R-14 R-15`
  `S-01 S-02 S-03 LD-01 LD-02 LD-03 Ct-01 H-01`

  **Semilla P1 (87 ids, exacta):**
  `M-07 M-13 M-22 M-23 M-24 G-06 G-07 G-08 G-09 G-10 G-11 U-03 U-14`
  `Mat-17 R-03 R-11 R-23 P-01 P-02 P-04 P-06 P-16 P-19`
  `Mat-05 Mat-06 Mat-07 AO-14 U-06`
  `O-07 O-09 O-10 O-11 O-14 L-06 Mat-15`
  `Ct-02 Ct-03 Ct-04 Ct-06 Ct-07 Ct-08 H-02 H-03 H-05`
  `M-28 T-02 T-06 T-07 LD-05 LD-10`
  `M-11 A-01 A-02 A-03 A-04 A-05 A-07 A-10 A-11`
  `LD-04 E-01 E-02 E-03 LD-06 LD-07 LD-08 LD-09`
  `M-25 O-05 C-05 G-12 G-14 G-17 Mat-04 Mat-13 T-04 R-16 R-17 S-04 S-05 S-06`
  `P-07 P-09 P-15 LD-16 U-05 AO-21`

  `tools/parity/p23.tsv`: 155 filas `family_id<TAB>tier<TAB>three_subject<TAB>owner`
  (97 `P2`, 58 `P3`) triageadas desde el inventario r188; el ID sigue
  `<tier>-<area>[-<seq>]` con área en kebab-case. Es el único contenido que se decide al
  implementar la tarea, revisado en el PR.

  **D-01..D-08** en `docs/parity-decisions.md`, copiados de §3.2 con `ID | three.js |
  cherry3d | motivo | receta de migración | familias afectadas`: D-01 Object3D→NodeId (M-17,
  O-01), D-02 mutación→`set_local` (O-01), D-03 EventDispatcher→`Msg` (M-17), D-04 Uniform
  mutable→descriptor+FrameRing (M-20), D-05 grafo runtime+TSL→variantes compile-time (S-01,
  S-02, S-03), D-06 WebGLRenderer→`service Renderer` (R-01), D-07 depth [-1,1]→[0,1] (C-01,
  C-02, C-03), D-08 JS+DOM→núcleo puro + hosts (LD-01).

**Steps**

- [ ] 1. Escribe el test que falla (los cuatro casos negativos se ejecutan contra el checker aún inexistente):

```sh
tools/parity/check.sh
# esperado: "sh: tools/parity/check.sh: not found", exit 127
```

- [ ] 2. Implementa `gen.sh` y `check.sh` con estas reglas exactas, y siembra los ficheros:
  1. exactamente **313** filas y cada `id` una sola vez → si no,
     `parity: duplicate id: <id>` o `parity: expected 313 rows, found <n>`;
  2. conteos por tier = manifiesto (`71/87/97/58`) → `parity: tier count mismatch: <tier> expected <n>, found <m>`;
  3. el conjunto de ids P0/P1 es exactamente el de las semillas de arriba →
     `parity: unknown P0 id: <id>` / `parity: missing P0 id: <id>`;
  4. una fila P0 solo `covered` o `pending`; P1 `covered`, `post-1.0` o `pending`;
     P2/P3 cualquiera de los seis estados en M0 (`--phase m0`) pero `pending` prohibido
     con `--phase release` → `parity: P0 row <id> may not be <state>`;
  5. `three_subject` no vacío, `owner` no vacío, `post-1.0` exige `milestone` `C1-xx`;
  6. `inventory_sha256` = sha256 de las líneas canónicas ordenadas
     `<id>\t<tier>\t<state>\t<milestone>\t<decision_id>\t<owner>` con `\n` final →
     `parity: inventory hash mismatch: manifest <a> != computed <b>`;
  7. `docs/parity-inventory.md` regenerado no tiene diff con el commiteado.
  `gen.sh --three-src` solo comprueba que el checkout está en el commit pinneado y cuenta
  `src/` (767) y `examples/jsm/` (495); con `--write` actualiza inventario y hash.
  Todos los estados iniciales son `pending` (P0/P1 con su `milestone` del roadmap cuando lo
  tengan; P2/P3 con `owner: unassigned`).

- [ ] 3. Ejecuta y míralo pasar:

```sh
tools/parity/gen.sh --write
tools/parity/check.sh
# esperado: "ok: parity partition (313 families: 71/87/97/58)"
tools/parity/check.sh --status tools/parity/fixtures/duplicate.json
# esperado: "parity: duplicate id: M-01", exit 1
tools/parity/check.sh --status tools/parity/fixtures/missing.json
# esperado: "parity: expected 313 rows, found 312", exit 1
tools/parity/check.sh --status tools/parity/fixtures/p0-difference.json
# esperado: "parity: P0 row M-01 may not be intentional-difference", exit 1
tools/parity/check.sh --status tools/parity/fixtures/bad-tier-count.json
# esperado: "parity: tier count mismatch: P2 expected 97, found 96", exit 1
```

- [ ] 4. Commit: `m0(11): pin the parity manifest and the partition gate`

---

## Task 12 · Artefactos IA: AGENTS.md, SKILL.md, ai-gates, registro C3D y ai-eval

**Files**
- Create: `AGENTS.md`, `skills/cherry3d/SKILL.md`, `tools/ai-gates.sh`,
  `tools/check-docs.sh`, `tools/check-c3d.sh`, `tools/check-context.sh`,
  `tools/check-doc-commands.sh`, `tools/no-mutable-globals.sh`, `docs/errors.md`,
  `docs/ai-eval.md`, `tools/ai-eval.sha256`
- Modify: nada
- Test: los cinco scripts de `tools/` y `ai-gates.sh`

**Interfaces**
- Consumes: todos los artefactos de las tareas 1–11.
- Produces: `tools/ai-gates.sh <check|lint|test|goldens|size|bench|docs|no-gpu> [--json]`;
  `tools/check-docs.sh` (C3D + doc comments + contexto); `tools/check-doc-commands.sh
  FILE...`; `tools/check-context.sh [--agents FILE]`; `tools/no-mutable-globals.sh
  [--extra FILE]`; `tools/check-c3d.sh [--extra FILE]`; `docs/errors.md` con el registro.

  Subórdenes en M0: `check`, `lint`, `test`, `goldens`, `size`, `docs` y `no-gpu`
  implementadas; **`bench` no implementada en M0** (exit 2, `not implemented: bench`) porque
  el B-BENCH provisional se publica con `blood bench` directo y la suborden IA se cablea
  cuando exista gate real. `--help` lista siempre las ocho.

**Steps**

- [ ] 1. Escribe el test que falla:

```sh
tools/ai-gates.sh --help
# esperado: "sh: tools/ai-gates.sh: not found", exit 127
```

- [ ] 2. Implementa:
  - `AGENTS.md` raíz (≤ 300 líneas): qué es cherry3d, mapa del repo, comandos exactos
    (`blood check`, `blood test`, `blood lint`, `blood build --target
    wasm32-unknown-unknown` desde `examples/wasm-smoke`, `tools/ai-gates.sh <gate>`,
    `tools/parity/check.sh`, `tools/deps-check.sh`, `tools/size-check.sh`), convenciones
    duras (Global Constraints resumidas), dónde leer (roadmap, `docs/`, skill) y cómo
    verificar sin GPU. Todo comando citado se ejecuta en CI.
  - `skills/cherry3d/SKILL.md` con la estructura de `skills/blood/SKILL.md`: frontmatter
    `name: cherry3d` + `description`, tabla "Write this / Not that", firmas de día a día
    (`Arena`, `Handle`, `Names`), CLI del proyecto, recetas (añadir un test, un budget,
    arreglar un golden) y "Where to read next". Se completa en M24.
  - `tools/ai-gates.sh`: dispatch con `case`, `--json` opcional. Mapeo exacto:
    `check` → `blood check` + `tools/no-mutable-globals.sh`; `lint` → `blood lint`;
    `test` → `blood test`; `goldens` → `blood test pkg/cherry3d/testing -k golden`;
    `size` → `tools/size-check.sh dist/wasm-smoke.wasm`;
    `docs` → `tools/check-docs.sh`;
    `no-gpu` → `goldens` + `docs` + `test` + `no-mutable-globals`;
    `bench` → no implementada. Las no implementadas llaman a `not_implemented <gate>` que
    imprime `not implemented: <gate>` en stderr y hace `exit 2`. `--help` imprime las ocho
    en una línea.
  - `tools/check-docs.sh`: agrega `tools/check-c3d.sh`, el lint de doc comments (cada
    `pub fn|struct|enum|const|trait|service|layer` tiene un `///` inmediatamente antes),
    `tools/check-context.sh` y `tools/check-doc-commands.sh AGENTS.md
    skills/cherry3d/SKILL.md`; imprime `ok: docs gates` si todo pasa.
  - `docs/errors.md`: registro `| Code | Symbol | Cause | Suggestion | First seen | Test |`
    con `C3D-0001 InvalidHandle`, `C3D-0002 NameNotFound`, `C3D-0003 CapacityExceeded`,
    `C3D-0004 OutOfMemory` (los cuatro de Task 3) y la regla "todo código emitido está
    registrado y documentado".
  - `tools/check-c3d.sh [--extra FILE]`: extrae `C3D-[0-9]{4}` de los `.blood` y del
    registro; falla si hay usados sin registrar (`unregistered C3D code: ...`) o registrados
    sin uso (`registered but never emitted: ...`).
  - `tools/check-doc-commands.sh FILE...`: extrae code spans que empiezan por `blood ` o
    `tools/`; para `blood <verb>` ejecuta `blood <verb> --help` (exit 0) y para un script
    comprueba `test -x`.
  - `tools/check-context.sh [--agents FILE]`: `AGENTS.md` raíz ≤ 300 líneas y cada paquete
    con `package.blood` tiene `AGENTS.md` ≤ 200; si existen `docs/llms.txt` (≤ 32 KiB) o
    `docs/llms-full/*.md` (≤ 64 KiB cada uno, índice ≤ 32 KiB) los comprueba; en M0 avisa
    `context: llms.txt not present (M24)`.
  - `tools/no-mutable-globals.sh [--extra FILE]`: `grep -RInE '^[[:space:]]*(static|global)[[:space:]]+mut'`
    sobre `pkg/cherry3d` (más los `--extra`) → 0 líneas; cualquier match es exit 1.
  - `docs/ai-eval.md` (versión 1, congelada): rúbrica y las 6 tareas T1–T6 de §5.7
    (T1 parámetro de material, T2 test de loader, T3 arreglar golden, T4 diagnosticar
    regresión de tamaño/allocs, T5 trampa GPU → `--no-gpu` o rechazo motivado, T6 control sin
    AGENTS/skill), criterio ≥ 5/6 con todas las puertas verdes, T5 correcta y delta del
    control registrado; se anotan tokens, tiempo, comandos fallidos y puertas verdes.
    `tools/ai-eval.sha256` guarda `sha256sum docs/ai-eval.md` (formato
    `<hash>  docs/ai-eval.md`); cambiarla exige actualizar el lock en el mismo PR y
    explicarlo.

- [ ] 3. Ejecuta y míralo pasar:

```sh
tools/ai-gates.sh --help
# esperado: lista "check lint test goldens size bench docs no-gpu"
tools/ai-gates.sh bench; echo $?
# esperado: "not implemented: bench" y 2
tools/ai-gates.sh no-gpu; echo $?
# esperado: 0
tools/check-c3d.sh
# esperado: "ok: 4 C3D codes registered and emitted"
tools/check-docs.sh
# esperado: "ok: docs gates"
tools/check-doc-commands.sh AGENTS.md skills/cherry3d/SKILL.md
# esperado: "ok: N documented commands exist"
tools/check-context.sh
# esperado: "ok: context budgets"
tools/no-mutable-globals.sh
# esperado: "ok: no mutable globals in core packages"
sha256sum -c tools/ai-eval.sha256
# esperado: "docs/ai-eval.md: OK"
# casos negativos:
printf 'namespace x\npub fn f() -> str { "C3D-9999" }\n' > /tmp/opencode/c3d_bad.blood
tools/check-c3d.sh --extra /tmp/opencode/c3d_bad.blood
# esperado: "unregistered C3D code: C3D-9999", exit 1
printf '`blood frobnicate`\n' > /tmp/opencode/cmd_bad.md
tools/check-doc-commands.sh /tmp/opencode/cmd_bad.md
# esperado: exit != 0 citando blood frobnicate
seq 301 > /tmp/opencode/long.md
tools/check-context.sh --agents /tmp/opencode/long.md
# esperado: "context: AGENTS.md has 301 lines (max 300)", exit 1
printf 'static mut COUNTER: u64 = 0\n' > /tmp/opencode/global_bad.blood
tools/no-mutable-globals.sh --extra /tmp/opencode/global_bad.blood
# esperado: exit 1 citando global_bad.blood
```

- [ ] 4. Commit: `m0(12): add AGENTS.md, SKILL.md, ai-gates and the C3D registry`

---

## Task 13 · CI nativo + wasm y cierre de M0

**Files**
- Create: `tools/ci.sh`, `.github/workflows/ci.yml`, `docs/history/m0-closure.md`,
  `tools/m0-closure-check.sh`, `bench/baselines/m0.json` (generado por `blood bench --save`)
- Modify: `docs/history/m0-closure.md` (se completa en esta tarea)
- Test: `tools/m0-closure-check.sh` + `tools/ci.sh native` + `tools/ci.sh wasm`

**Interfaces**
- Consumes: todas las puertas de las tareas 1–12.
- Produces: `tools/ci.sh native|wasm` (la única fuente de verdad que ejecuta el workflow) y
  `docs/history/m0-closure.md` (tabla `Criterion | Command | Expected | Status | Note`).
  `Status ∈ { pass, deviation }`; una desviación exige `Note` no vacía.

**Steps**

- [ ] 1. Escribe el test que falla, `tools/m0-closure-check.sh`:

```sh
#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
[ -f docs/history/m0-closure.md ] || { echo "closure: missing docs/history/m0-closure.md" >&2; exit 1; }
criteria="tests arena goldens bench docs gates parity spikes deps packages budgets wasm ai-context wasm-tests"
for c in $criteria; do
    line=$(grep -F "| $c |" docs/history/m0-closure.md || true)
    [ -n "$line" ] || { echo "closure: missing criterion $c" >&2; exit 1; }
    status=$(printf '%s\n' "$line" | awk -F'|' '{gsub(/ /,"",$5); print $5}')
    note=$(printf '%s\n' "$line" | awk -F'|' '{print $6}')
    case "$status" in
      pass) ;;
      deviation) [ -n "$(printf '%s' "$note" | tr -d ' ')" ] || {
          echo "closure: $c is a deviation without a note" >&2; exit 1; } ;;
      *) echo "closure: $c has invalid status '$status'" >&2; exit 1 ;;
    esac
done
echo "ok: M0 closure (14 criteria)"
```

- [ ] 2. Ejecútalo y míralo fallar:

```sh
tools/m0-closure-check.sh
# esperado: "closure: missing docs/history/m0-closure.md", exit 1
```

- [ ] 3. Implementa `tools/ci.sh`:

```sh
#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
mkdir -p dist bench/out
case "${1:-}" in
  native)
    "$BLOOD" check
    "$BLOOD" test
    "$BLOOD" lint
    tools/check-repo.sh
    tools/deps-check.sh
    tools/gen-packages.sh --check
    tools/parity/check.sh
    tools/ai-gates.sh no-gpu
    "$BLOOD" bench --json --save bench/baselines/ci.json > bench/out/bench.json
    if [ -f bench/baselines/m0.json ]; then
      "$BLOOD" bench --compare bench/baselines/m0.json --json > bench/out/compare.json \
        || echo "bench: regression advisory (B-BENCH is provisional)" >&2
    fi
    ;;
  wasm)
    "$BLOOD" build wasm_smoke.main --release \
        --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
    tools/size-check.sh dist/wasm-smoke.wasm
    "$BLOOD" build cherry3d.spikes.wasm_probe --release \
        --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
    ;;
  *) echo "usage: tools/ci.sh native|wasm" >&2; exit 2 ;;
esac
```

  `.github/workflows/ci.yml` con dos jobs (`native` y `wasm`) que hacen checkout, dejan
  Blood 0.0.19 en `~/.blood/bin` (`blood toolchain install 0.0.19`) y ejecutan
  `tools/ci.sh native` / `tools/ci.sh wasm`.

  `docs/history/m0-closure.md` con exactamente estas 14 filas y su evidencia:

| Criterion | Command | Expected | Status | Note |
|---|---|---|---|---|
| tests | `blood test` | verde en nativo | pass | |
| arena | `blood test pkg/cherry3d/core -k arena` | property con shrinking y caso de dos handles vivos con swap | pass | |
| goldens | `blood test pkg/cherry3d/testing -k golden` | 1 LSB acepta, 2 LSB rechaza | pass | |
| bench | `blood test pkg/cherry3d/testing -k bench` + CLI `--compare` | 5 % de regresión falla | pass | |
| docs | `tools/check-docs.sh` | C3D registrado, doc comments, contexto y comandos citados | pass | |
| gates | `tools/ai-gates.sh --help` / `bench` | ocho listadas; bench exit 2 | pass | |
| parity | `tools/parity/check.sh` + fixtures | partición inicial pasa; duplicado/faltante fallan | pass | |
| spikes | `tools/spikes-check.sh` | 12 verdes o fallback adoptado | pass | |
| deps | `tools/deps-check.sh` | 17 paquetes disponibles | pass | |
| packages | `tools/gen-packages.sh --check` | sin diff | pass | |
| budgets | `blood test bench` + `tools/size-check.sh dist/wasm-smoke.wasm` | 42 provisionales, jerarquía verde, B-WASM-BASE publicado | pass | |
| wasm | `tools/ci.sh wasm` | compila y mide wasm32-unknown-unknown | pass | |
| ai-context | `tools/check-context.sh` + `tools/no-mutable-globals.sh` | presupuestos definidos y verdes; grep de globales 0 | pass | |
| wasm-tests | `blood test --target wasm32-unknown-unknown` | no soportado por 0.0.19 | deviation | `blood test` no acepta target y no hay runtime wasm instalado; el carril wasm de M0 es compilación + size gate (Q-09), la ejecución llega con el navegador en M7 |

- [ ] 4. Ejecuta y míralo pasar:

```sh
tools/m0-closure-check.sh
# esperado: "ok: M0 closure (14 criteria)"
tools/ci.sh native
# esperado: todos los gates verdes (bench advisory), exit 0
tools/ci.sh wasm
# esperado: "ok: built wasm_smoke.main" y "size: B-WASM-BASE ... state=provisional", exit 0
~/.blood/bin/blood bench --save bench/baselines/m0.json
# esperado: baseline guardada para futuras comparaciones
```

- [ ] 5. Commit: `m0(13): wire native+wasm CI and close M0`

---

## Self-review del plan

- **Cobertura de M0:** los nueve bloques del roadmap (workspace y docs, core, spikes, deps-check
  + GPU, arnés de testing, presupuestos y HARDWARE, paridad, artefactos IA, CI y cierre) están
  en las 13 tareas; cada entregable de §6 M0 aparece al menos una vez.
- **Orden por dependencia:** los spikes (Task 2) preceden a `core` (Tasks 3–4) porque deciden su
  API; `testing` nace en Task 6 y crece en 7–9; las puertas de paridad, presupuestos e IA
  consumen lo anterior; CI lo integra todo.
- **Tests que fallan primero:** toda tarea tiene un caso negativo real (script inexistente,
  `unbound_name`, fixture inválido o comando que excede un techo), no un "assert true".
- **Tipos consistentes:** `Handle`/`StrId` 8 B, `CoreError` ≤ 24 B, `Arena<T: Discard>`,
  `Budget`, `BenchEntry`, `Golden`, `SceneDesc` y `CompatOp` se usan con la misma forma en todas
  las tareas que los consumen; los tipos con `str` o `Vec` no derivan `Copy`.
- **Review Focus:** los cinco modos de fallo tienen test localizado (RF-1 Task 4, RF-2 Task 3,
  RF-3 Task 10, RF-4 Task 11, RF-5 Task 12).
- **Proporción:** 13 tareas de tamaño revisable, un commit cada una; M0 no adelanta trabajo de
  M1 (no hay escena, grafo, render ni loaders).
