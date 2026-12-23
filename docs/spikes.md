# Spikes de Blood 0.0.19

Veredicto de las 12 features del compilador que M0 asume antes de escribir
`core`. Medido con `blood 0.0.19 (#5e13f0cd, store vintage #c0ae8ad1)` en
`linux-x64`. El carril wasm de M0 es de **compilación**
(`blood build --target wasm32-unknown-unknown`), no de ejecución: `blood test`
de 0.0.19 no acepta `--target` y no hay runtime wasm instalado (decisión abierta
**Q-09**).

Regla del roadmap: **ningún hito depende de un spike rojo**. Si `Status` es
`fallback`, el texto de `Fallback adopted` se adopta en la API antes de M1.

| # | Feature | Test | Status | Fallback adopted |
|---|---|---|---|---|
| 1 | `Option<view T>` | spike 01: Option<view T> | green | none |
| 2 | Bounds en structs genéricos | spike 02: bounds on generic structs | green | none |
| 3 | Closures con captura como visitor | spike 03: closure capture passed as an argument | green | none |
| 4 | `service`/`layer` con dos implementaciones | spike 04: service with two layers (A)/(B) | green | none |
| 5 | Tipos lineales dentro de `Vec`/`Option` | spike 05: linear values inside Option and Vec | green | none |
| 6 | `@budget` en wrapper privado de test | spike 06: @budget on a private test wrapper | green | none |
| 7 | `std.simd` en x86-64-v3 y wasm simd128 | spike 07: std.simd on x86-64-v3 and wasm simd128 | green | none |
| 8 | `std.tasks` en nativo y wasm | spike 08: std.tasks par_map with PoolTasks | green | none |
| 9 | Tabla de punteros a función | spike 09: table of function pointers | green | none |
| 10 | `@derive(std.SoA)` | spike 10: @derive(std.SoA) | green | none |
| 11 | Destructuring para prestar dos stores | spike 11: destructure to borrow two stores at once | fallback | Funciones libres con ambos stores como parámetros (`fill(mut p.a, mut p.b)`) |
| 12 | `std.json` sobre un buffer de bytes | spike 12: std.json over a byte buffer | green | none |

`tools/spikes-check.sh` recorre esta tabla: cada fila `green` debe tener su
`spike_NN_*_tests.blood` y pasar; las filas `fallback` se documentan aquí y su
fichero queda deshabilitado como `*.blood.disabled`.

## Fallbacks pre-decididos

`S<n>` identifica el spike `n`; el prefijo `S` evita que
`tools/spikes-check.sh` cuente estas filas como veredictos (solo cuenta las
filas que empiezan por un número).

| Spike | Feature | Fallback |
|---|---|---|
| S1 | `Option<view T>` | `Option<T>` copiado o `bool` + índice re-validado por el dueño |
| S2 | Bounds en structs genéricos (`Arena<T: Discard>`) | `Arena<T>` sin bound + invariante documentada, o tipos concretos |
| S3 | Closures con captura como visitor | función libre con el estado explícito como parámetro |
| S4 | `service`/`layer` con dos implementaciones | un solo `layer` + enum cerrado de dispatch |
| S5 | Tipos lineales dentro de `Vec`/`Option` | `Vec.new_linear` si existe; si no, slot manual no lineal |
| S6 | `@budget` en wrapper privado de test | medir `std.perf.heap_allocs()` antes/después |
| S7 | `std.simd` en x86-64-v3 y wasm simd128 | variante escalar obligatoria; SIMD opcional |
| S8 | `std.tasks` en nativo y wasm | ejecución secuencial; hilos wasm quedan en Q-08 |
| S9 | Tabla de punteros a función | enum cerrado + `match` |
| S10 | `@derive(std.SoA)` | struct SoA manual |
| S11 | Destructuring para prestar dos stores | funciones libres con ambos stores como parámetros |
| S12 | `std.json` sobre un buffer de bytes | `std.text.from_utf8` + `std.json.decode` |

## Correcciones aplicadas a los snippets (R-E)

Los snippets del plan son la intención, no firmas. Cada corrección se comprobó
con `blood guide std`, `blood map --sig` y compilando de verdad:

- **Spike 1.** `for x in xs { ... return .Some(x) }` no puede devolver
  `Option<view T>`: `x` es local y el compilador da `view_escapes`. Se indexa
  (`for i in 0..xs.len() { ... .Some(xs[i]) }`), que sí presta el elemento.
- **Spike 2.** `fn Bag.push<T: Discard>` se rechaza con
  `type_argument: fn type parameters already require Discard by default;
  write <T>`. El bound del struct (`struct Bag<T: Discard>`) es la feature y se
  conserva; el método usa `<T>`.
- **Spike 3.** `let mut seen` es `old_syntax` en 0.0.19: `let seen` (los
  locales son mutables hasta que se presten).
- **Spike 5.** `take` debe recibir `move o: Option<Token>`; leer `t.id` deja el
  lineal sin consumir, así que se destructura (`let Token { id } = move t`);
  `Vec<Token>` es lineal y se consume con `std.Vec.drain_with`; `got` se
  consume igual.
- **Spike 6.** `let mut total` es `old_syntax`: `let total`.
- **Spike 9.** `table[0](3)` da `not_built_yet: construct: malformed`; se
  enlaza antes (`let f0 = table[0]`) y se llama `f0(3)`. La tabla de punteros y
  el dispatch indirecto sí funcionan.
- **Spike 10.** `ps.push(1.0, 2.0, 3)` da `argument_arity_mismatch`; la forma
  real es `ps.push(Particle { x: 1.0, y: 2.0, life: 3 })`. `@derive(Copy)` se
  añade junto a `std.SoA` para silenciar el lint `unmarked_copy` (el struct solo
  contiene valores copiables).
- **Spike 11.** Rojo: los bindings de patrón no admiten `mut`
  (`pattern bindings cannot be marked mut`) y, sin los `mut`, mutar las
  bindings da `BorrowedWrite` / `cannot_mutate_immutable_borrow`. El fichero
  queda como `.disabled` con el snippet y los errores; el fallback
  `fill(mut p.a, mut p.b)` se comprobó aparte y pasa.
- **Spike 12.** `??` no captura errores `fails` (`unhandled_failure`); dentro de
  un `test` se usa `?` directamente.

## wasm_probe

`pkg/blood3d/spikes/wasm_probe.blood` (`namespace
blood3d.spikes.wasm_probe`, `pub fn main() -> u8`) re-ejecuta SIMD, la tabla de
punteros y el cursor JSON, y devuelve el número del spike que falla (0 si todos
pasan):

```sh
"$BLOOD" build blood3d.spikes.wasm_probe.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
# ok: built blood3d.spikes.wasm_probe.main -> dist/wasm-spikes.wasm
```

Nota de 0.0.19: `blood build blood3d.spikes.wasm_probe` no resuelve
(`expected exactly one build entry`); el símbolo construible es
`blood3d.spikes.wasm_probe.main`. Con `entry: "blood3d.spikes.wasm_probe"` en
`package.blood`, `blood build` sin `ENTRY` también lo encuentra. El probe corre
en nativo con `blood run blood3d.spikes.wasm_probe.main` (exit 0); en wasm solo
se compila (Q-09). SIMD128 está activo por defecto en wasm32 (se desactiva con
`BLOOD_CPU=-mno-simd128`).

## Reproducir

```sh
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
"$BLOOD" test pkg/blood3d/spikes
tools/spikes-check.sh
"$BLOOD" lint
"$BLOOD" build blood3d.spikes.wasm_probe.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
```

## Notas

- **Q-08 (hilos wasm):** el spike 8 prueba `std.tasks.par_map` con
  `PoolTasks` en nativo; el lado wasm de tareas/hilos sigue siendo una decisión
  abierta y no se compila en el probe.
- **Q-09 (tests en wasm32):** `blood test` 0.0.19 no acepta `--target`; el
  carril wasm de M0 es `blood check` + `blood build` + size gate.
- Un spike rojo deja de serlo con otra versión de la toolchain: al subir el pin,
  se vuelve a correr todo y se actualiza esta tabla.
