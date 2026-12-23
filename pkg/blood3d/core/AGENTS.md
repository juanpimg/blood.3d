# AGENTS · blood3d.core

Núcleo puro de `blood.3d`: ids, interner de nombres y errores POD. Solo nombra
`std` (sin FFI, sin `std.sys`, sin `ui`). Los layouts que publica están
congelados en M0 y documentados en `docs/layouts.md`.

## API pública

- `Handle` (`index: u32`, `generation: u32`), `FIRST_GENERATION`, `ID_NONE`,
  `Handle.new(index, generation)` y `Handle.is_none(h)`.
- `StrId` (`index: u32`, `owner: u32`) y `Names` con `Names.new(owner)`,
  `Names.intern(mut n, s)`, `Names.resolve(n, id)` y `Names.len(n)`.
- `CoreError` con las variantes `InvalidHandle`, `NameNotFound`,
  `CapacityExceeded` y `OutOfMemory`, más `CoreError.b3d_id(e)` y
  `CoreError.describe(e, mut out)`.

Todo item `pub` lleva doc comment `///`.

## Invariantes

- **Generación 0 reservada:** `ID_NONE` es
  `Handle { index: std.u32.MAX, generation: 0 }`; `is_none` mira solo `index`.
  Un handle real usa `generation >= FIRST_GENERATION` (1).
- **Ids por dueño:** `StrId.owner` es el `Names.owner` que lo emitió;
  `Names.resolve` devuelve `.None` si el dueño no coincide. Los ids nunca
  cruzan interners.
- **Interner estable:** `Names.intern` deduplica por contenido (mismo texto →
  mismo `StrId`) y copia el texto una vez en `entries` y otra como clave del
  `Map`. El id es `u32`: pasado `std.u32.MAX` entradas, `intern` trap por el
  contrato de `narrow_index` en vez de truncar en silencio.
- **Sin `clear`:** el interner vive y muere con su escena (YAGNI).
- Sin globales mutables ni singletons: todo estado es explícito.

## Layouts (M0, congelados)

| Tipo | Tamaño |
|---|---|
| `Handle` | 8 B |
| `StrId` | 8 B |
| `CoreError` | ≤ 24 B |

Los tests de `std.mem.size_of` en `*_tests.blood` son la puerta.

## Lint

`blood-lint.json` de la raíz lleva `{"lexicon": true, "allow": ["lex_stutter_error"]}`.
El waver es de todo el workspace porque 0.0.19 solo lee el config de la raíz
(un `blood-lint.json` dentro del paquete se ignora, se corra `lint` desde donde
se corra) y `allow` es la única supresión que funciona: el nombre `CoreError` lo
fijan el plan M0 y `docs/layouts.md`, y renombrarlo a `Error` sería un cambio de
contrato que exige PR.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/blood3d/core     # tests del paquete
"$BLOOD" check                    # typecheck del workspace
"$BLOOD" lint                     # 0 findings

# desde examples/wasm-smoke
"$BLOOD" build --release --target wasm32-unknown-unknown -o ../../dist/wasm-smoke.wasm
# o desde la raíz, nombrando el entry
"$BLOOD" build wasm_smoke.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
```

`blood test` de 0.0.19 no acepta `--target`: el carril wasm es de compilación,
no de ejecución (Q-09).
