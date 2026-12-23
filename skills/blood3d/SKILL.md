---
name: blood3d
description: Trabajar en el repositorio blood.3d (biblioteca de gráficos 3D en tiempo real en Blood 0.0.19, wasm y nativa). Úsala para localizar paquetes y símbolos, escribir código del núcleo, añadir tests, presupuestos o goldens, y verificar sin GPU con las puertas del proyecto.
---

# blood3d

Skill del proyecto `blood.3d`. Se completa en M24; en M0 cubre lo que ya
existe: el núcleo (`core`), el arnés test-only (`testing`), los spikes, los
presupuestos y las puertas.

## Cuándo usarla

- Vas a tocar código, tests, docs o presupuestos de blood.3d.
- Necesitas localizar un paquete o un símbolo del repo.
- Tienes que verificar un cambio sin GPU.
- Te piden añadir un test, un budget o arreglar un golden.

## Flujo

1. Lee el `AGENTS.md` raíz y el del paquete que vas a tocar.
2. Localiza el símbolo con `blood map --sig pkg/blood3d/core` o
   `blood show --sig blood3d.core.Arena`.
3. Escribe el test que falla (RED) en `*_tests.blood`.
4. Cambia lo mínimo y mira el test pasar (GREEN).
5. `tools/ai-gates.sh no-gpu` en verde.
6. Un commit por tarea, con el mensaje que manda el plan.

## Write this / Not that

| Write this | Not that |
|---|---|
| `Handle.is_none(h)` | `h.index == std.u32.MAX` repartido por el código |
| `Arena<T: Discard>` para valores con handle | índices sueltos en un `Vec` |
| `CoreError.InvalidHandle { index, generation }` | errores como `str` o `bool` |
| `a.get(h)` → `Option<view T>` | devolver una copia de `T` |
| `Names.intern(mut n, s)` → `StrId` | ids de otro interner reutilizados |
| `assert a.remove(h) == .Some(20)` | un `if` con `panic` cuando basta `assert` |
| `assert std.mem.size_of<Handle>() == 8` | un layout "que encaja" sin test |
| `tools/ai-gates.sh no-gpu` | verificar a mano y suponer que pasa |

## Firmas de día a día

`Handle` (`blood3d.core`):

- `Handle { index: u32, generation: u32 }`, `ID_NONE`, `FIRST_GENERATION`.
- `Handle.new(index, generation) -> Handle`, `Handle.is_none(h) -> bool`.

`Names` (interner de nombres por dueño):

- `Names.new(owner: u32) -> Names`.
- `Names.intern(mut n: Names, s: str) -> StrId` (deduplica por contenido).
- `Names.resolve(n: Names, id: StrId) -> Option<view str>` (`.None` si el
  dueño no coincide), `Names.len(n) -> u64`.

`Arena<T: Discard>` (arena generacional densa):

- `Arena.new<T>() -> Arena<T>`.
- `Arena.insert(mut a, move value) -> Handle`.
- `Arena.remove(mut a, h) -> Option<T>` (`swap_remove`; el movido conserva
  generación).
- `Arena.get(a, h) -> Option<view T>` (un handle viejo nunca resuelve).
- `Arena.with(a, h, f) -> Option<U>`, `Arena.for_each(a, f)`,
  `Arena.for_each_mut(mut a, f)`.
- `Arena.clear(mut a)`, `Arena.len(a) -> u64`, `Arena.contains(a, h) -> bool`.

`CoreError`:

- variantes `InvalidHandle`, `NameNotFound`, `CapacityExceeded`, `OutOfMemory`.
- `CoreError.b3d_id(e) -> str` (`B3D-0001` .. `B3D-0004`).
- `CoreError.describe(e, mut out: std.bytes.Bytes)`.

## CLI del proyecto

```sh
blood check
blood test
blood test pkg/blood3d/core -k arena
blood lint
blood map --sig pkg/blood3d/core
blood show --sig blood3d.core.Arena
blood show --docs blood3d.core.Arena
blood guide std

cd examples/wasm-smoke
blood build --release --target wasm32-unknown-unknown -o ../../dist/wasm-smoke.wasm
```

Puertas (las mismas que la CI):

```sh
tools/ai-gates.sh <gate>        # check lint test goldens size bench docs no-gpu
tools/ai-gates.sh no-gpu       # goldens + docs + test + no-mutable-globals
tools/parity/check.sh
tools/deps-check.sh
tools/size-check.sh dist/wasm-smoke.wasm
```

La suborden `bench` de `ai-gates.sh` no está cableada en M0: sale con exit 2 y
`not implemented: bench`. Las puertas no implementadas nunca se omiten.

## Recetas

### Añadir un test

1. El test va en el `*_tests.blood` del paquete, con nombre
   `test "área: qué fija el test" { ... }`.
2. Usa `assert` para lo que debe cumplirse; un caso negativo afirma la
   variante concreta del error, no un `is_err` genérico.
3. `blood test pkg/blood3d/<paquete> -k <filtro>`: primero RED, luego GREEN.
4. Si el test fija un código `B3D`, regístralo en `docs/errors.md`.

### Añadir un budget

1. Añade la fila a `BUDGETS` en `bench/budgets.blood` y su id a `BUDGET_IDS`
   (mismo orden y misma longitud).
2. Con unidad, estado `provisional` y `subset_of` si aplica (subconjunto ≤
   superconjunto).
3. Test en `bench/budget_tests.blood`; `blood test bench` en verde.
4. Cambiar un techo o un estado exige medición y acta en
   `bench/calibration.md`.

### Arreglar un golden

1. `blood test pkg/blood3d/testing -k golden` muestra el diff (`max_delta`,
   píxeles afectados).
2. Decide con el diff: si el cambio visual es correcto, regenera el golden
   con el arnés; si es regresión, arregla el código.
3. Nunca subas la tolerancia ni toques el comparador para que pase.

## Errores comunes

- Un handle viejo resuelve: la arena movió la generación; usa `get`.
- Ids que se cruzan entre interners: cada `StrId` lleva su `owner`.
- `B3D-XXXX` desconocido: mira `docs/errors.md`; si no está, regístralo.
- Un comando citado en docs no existe: `tools/check-doc-commands.sh` lo
  detecta; corrige el doc o el comando, nunca omitas la puerta.

## Where to read next

- `AGENTS.md` raíz y el del paquete.
- `docs/architecture.md`, `docs/layouts.md`, `docs/performance.md`.
- `docs/gpu-contract.md` y `docs/gpu-sim.md` para GPU.
- `docs/errors.md` y `docs/ai-eval.md`.
- `docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md` para el hito.
