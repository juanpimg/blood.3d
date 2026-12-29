# AGENTS · cherry3d.core

Núcleo puro de `cherry.3d`: ids, interner de nombres y errores POD. Solo nombra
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
- `SLOT_NONE` (`std.u32.MAX`) y `Arena<T: Discard>` con `Arena.new<T>()`,
  `insert(mut a, move value)`, `remove(mut a, h)`, `get(a, h)`,
  `with(a, h, f)`, `with_mut(mut a, h, f)` (edición mutable por handle; `f` no
  corre si el handle no resuelve), `for_each(a, f)`, `for_each_mut(mut a, f)`,
  `clear(mut a)`, `len(a)` y `contains(a, h)`.
- `MathUtils` escalar (M2): `DEG2RAD`, `RAD2DEG`, `EPSILON`, `deg_to_rad`,
  `rad_to_deg`, `clamp`, `lerp`, `inverse_lerp`, `smoothstep`, `ping_pong`,
  `euclidean_mod`, `is_power_of_two`, `next_power_of_two`,
  `approximate_eq`. Todo sobre `std.f32`: `core` no nombra `math`.
- `Clock` y `Timer` (M2): reloj y temporizador **virtuales**. El host pasa
  `now_ns`; nunca se lee el reloj del sistema.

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
- **Arena generacional:** `generations` se indexa por slot lógico y empieza en
  `FIRST_GENERATION`; liberar un slot la incrementa saturando en
  `std.u32.MAX`, y un slot en `MAX` no se reutiliza. `insert` reutiliza
  `free` en LIFO o añade slot; `remove` hace `swap_remove` denso y el valor
  movido conserva slot y generación (solo se reescriben `index_of[dense]` y
  `logical_of[slot]`); `get` resuelve solo con índice en rango, generación
  igual y `logical_of[slot] != SLOT_NONE`; `clear` sube todas las
  generaciones y rellena `free` en orden descendente (el siguiente `insert`
  reusa el slot 0); la iteración va en orden denso.
- **`for_each_mut` pasa el handle por `move`:** Blood 0.0.19 rechaza
  (`view_escapes`) un agregado prestado de lectura junto a un argumento
  `mut T` genérico en la misma llamada al closure. `Handle` es `Copy`, así
  que `move` no cambia la semántica; el test de la property lo cubre.
- Sin globales mutables ni singletons: todo estado es explícito.

## Adiciones de M2

- **`Arena.with_mut`** edita in situ y devuelve el valor del closure; `.None`
  si el handle no resuelve. No saca el valor de la arena, así que no mueve ni
  cambia la generación.
- **`Clock`/`Timer` son virtuales por contrato.** `Clock.tick(now_ns)`
  deriva el delta del timestamp del host; sin auto-start y parado devuelve 0 y
  no muta nada; un `now_ns` menor que el último no genera delta negativo.
  `Timer.tick(dt_ns)` devuelve `true` exactamente una vez al cruzar la
  duración y queda agotado hasta `reset`. Hay un test de determinismo: la misma
  secuencia de timestamps da el mismo `elapsed_ns`.
- **`MathUtils` no exporta `math`.** `clamp`/`lerp`/`smoothstep`/`ping_pong`/
  `euclidean_mod` son funciones escalares sobre `f32`; los tipos vectoriales y
  matriciales son de `math` y se usan directamente en `geometry`/`scene`.
- **`SphericalHarmonics3.get_irradiance` incluye las tres bandas** (constantes
  de three.js r188: `0.886227`, `2*0.511664`, `2*0.429043`, `0.743125`,
  `0.247708`, `0.429043`) y recorta a 0 los negativos. `Clock.tick` mantiene
  `last_ns = max(last_ns, now_ns)` para que un timestamp host que retrocede no
  permita recontar un intervalo ya consumido. `ellipse_arc_length` ordena los
  extremos y siempre devuelve longitud no negativa; `nurbs_knots` devuelve un
  vector vacío cuando `controls == 0` o `controls < degree` (evita underflow
  `u32`) y usa aritmética `u64` para la longitud y el bucle.

## Layouts (M0, congelados)

| Tipo | Tamaño |
|---|---|
| `Handle` | 8 B |
| `StrId` | 8 B |
| `CoreError` | ≤ 24 B |

Los tests de `std.mem.size_of` en `*_tests.blood` son la puerta.

## Lint

`blood-lint.json` de la raíz lleva `{"lexicon": true, "allow": ["lex_stutter_error"]}`.
El waiver es de todo el workspace porque 0.0.19 solo lee el config de la raíz
(un `blood-lint.json` dentro del paquete se ignora, se corra `lint` desde donde
se corra) y `allow` es la única supresión que funciona: el nombre `CoreError` lo
fijan el plan M0 y `docs/layouts.md`, y renombrarlo a `Error` sería un cambio de
contrato que exige PR.

## Cómo probar

Los tests usan `verify.property(seed:, trials:)` de `pkg/verify`, declarado en
`test_deps` (solo tests, no entra en un bundle de producción).

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/cherry3d/core     # tests del paquete
"$BLOOD" check                    # typecheck del workspace
"$BLOOD" lint                     # exit 0 (avisos solo del dep test-only verify)
"$BLOOD" lint pkg examples        # ok: 0 lint findings en el código propio

# desde examples/wasm-smoke
"$BLOOD" build --release --target wasm32-unknown-unknown -o ../../dist/wasm-smoke.wasm
# o desde la raíz, nombrando el entry
"$BLOOD" build wasm_smoke.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm
```

`blood test` de 0.0.19 no acepta `--target`: el carril wasm es de compilación,
no de ejecución (Q-12).

## `mathdet` (M3)

`mathdet.blood` es la única fuente de trascendentes del núcleo: `exp`, `log`,
`pow`, `sin` y `cos` en f32, más `ulp_distance(a, b) -> u32`.

- **API:** `mathdet.exp(x)`, `mathdet.log(x)`, `mathdet.pow(x, y)`,
  `mathdet.sin(x)`, `mathdet.cos(x)`, `mathdet.ulp_distance(a, b)`.
- **Prohibido** llamar a `std.f32.{exp,ln,pow,sin,cos}` ni a sus variantes f64
  desde la implementación; los tests sí usan las f64 como oráculo. Nada de
  `std.f32.fma`, `std.f64.fma` ni `@overflow(wrap)`.
- **Cómo funciona:** reducción de rango en f64 (Cody-Waite para `pi/2`, `k*ln2`
  partido en dos para `exp`/`log`), polinomios de Taylor con coeficientes fijos
  y escalado exacto por potencia de dos; el resultado se estrecha a f32 una sola
  vez. `pow(x, y) = exp(y * log(|x|))` con el signo resuelto aparte.
- **Tabla ULP** (dominio, muestras, techo) en `docs/determinism.md`:
  `exp` 2, `log` 2, `pow` 4, `sin` 2, `cos` 2. Medido 0 ULP en el barrido de
  262 144 muestras por función.
- **Fuera del dominio** el resultado es determinista pero sin garantía ULP:
  `sin`/`cos` con `|x| >= 1e7` dan NaN, `pow` con base negativa y exponente no
  entero da NaN, `log` de un negativo da NaN.
- **La tabla es el golden.** Cambiar un coeficiente o el orden de las
  operaciones cambia los bits y exige actualizar `docs/determinism.md` en el
  mismo PR.
- **No se usa en el bucle caliente todavía:** M3 la usa para el encode sRGB
  (`pow`) y para el arnés BRDF; M4/M9 la conectan al intérprete de shaders.
