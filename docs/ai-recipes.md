# Recetas de tareas

Recetas para una sesión de IA (o un humano con prisa) que trabaja en blood.3d.
Cada receta tiene tres partes: **checklist** (qué hacer, en orden), **ejemplo
canónico** (código real del repo, no inventado) y **validación** (el comando o
la puerta que demuestra que está bien). Si un comando de esta página no existe,
`tools/check-doc-commands.sh` hace fallar la CI.

Contexto mínimo antes de empezar: [`AGENTS.md`](../AGENTS.md) raíz, el
`AGENTS.md` del paquete que vas a tocar y [`docs/llms.txt`](llms.txt) para
saber qué hay.

## Reglas que valen en todas las recetas

- **TDD:** primero el test que falla, luego el cambio mínimo que lo pone
  verde. Sin excepciones, incluida la documentación (su test es la puerta de
  frescura).
- **Un commit por tarea**, con el mensaje que manda el plan del hito.
- **Antes de cerrar:** `tools/ai-gates.sh no-gpu` en verde. Es la misma
  verificación que corre la CI sin GPU.
- **Idioma:** código y nombres en inglés; prosa y docs en español.
- **Nada de `std` inventado.** Comprueba la API real con `blood guide std` o
  `blood map --sig <path>` antes de usarla.
- **No toques lo que no pide la tarea.** Sin refactors oportunistas, sin APIs
  que nadie usa (YAGNI).

---

## 1 · Añadir una feature

**Checklist**

1. Lee el `AGENTS.md` del paquete y localiza el dueño de lo que vas a tocar
   (`blood map --sig <path>` da las firmas; `blood show --docs <symbol>`, el
   doc comment y los miembros).
2. Escribe el test en el `*_tests.blood` del paquete, con nombre
   `test "<área>: qué fija el test"`. Ejecútalo y **mira el rojo**.
3. Implementa lo mínimo en el fichero de producción del paquete. Todo item
   `pub` nuevo lleva doc comment `///` (la puerta `tools/check-docs.sh` lo
   exige) y, si es un tipo con layout público, su test de `std.mem.size_of`.
4. Si emite un error nuevo, dale un código `B3D` (receta 6).
5. Si toca un budget o un golden, actualízalo con medición (recetas 4 y 5).
6. Actualiza el `AGENTS.md` del paquete si la API pública cambia.
7. Regenera las docs de IA (`tools/gen-docs.sh --write`) y mira el diff: si
   cambió una firma, el diff lo dice.

**Ejemplo canónico** — así está escrito `Arena.insert` en
`pkg/blood3d/core/arena.blood`, con su test en `arena_tests.blood`:

```blood
/// Inserts `value` and returns its handle. Reuses the most recently freed
/// logical slot (LIFO) or appends a new one at `FIRST_GENERATION`.
pub fn Arena.insert<T>(mut a: Arena<T>, move value: T) -> Handle { ... }
```

```blood
test "arena: swap_remove keeps the moved value's generation" {
    let a = Arena<u64>.new()
    let ha = a.insert(10)
    let hb = a.insert(20)
    assert a.remove(hb) == .Some(20)
    assert a.get(hb).is_none()
    ...
}
```

Fíjate en las tres cosas que hacen bueno al test: nombre que describe la
propiedad, `assert` de la propiedad (no del mecanismo) y un caso negativo
(`a.get(hb).is_none()`) que distingue "funciona" de "no explota".

**Validación**

```sh
blood test pkg/blood3d/core -k arena
blood check
blood lint
tools/ai-gates.sh no-gpu
tools/gen-docs.sh --check
```

---

## 2 · Añadir un loader

El registro de loaders es **cerrado** por MIME y extensión (roadmap §2): un
loader nuevo es un paquete nuevo `blood3d.loaders.<formato>` más su fila en el
registro y su corpus.

**Checklist**

1. Crea `pkg/blood3d/loaders/<formato>/` con su `package.blood` (namespace
   igual al nombre del paquete), su `AGENTS.md` (≤ 200 líneas) y `test_deps`
   con `verify`.
2. La detección no se inventa: el loader se registra en el registro cerrado de
   `blood3d.loaders` con su MIME y sus extensiones. Un formato no registrado se
   rechaza con un error del dueño, no con un `panic`.
3. Los bytes entran como `ByteSource` (interfaz de `blood3d.assets`); el
   loader **no** abre ficheros. Abrir ficheros es de `loaders.io` (host) o del
   proveedor del host, y solo `host/*`, `bindings/*`, `loaders.io` y las apps
   pueden nombrar `std.sys`.
4. Corpus de fixtures versionado + tests: caso válido, cada caso inválido con
   su código `B3D`, y un test de determinismo (misma entrada → mismo hash de
   salida).
5. Añade la fila del paquete a `docs/package-meta.tsv` y regenera la tabla.
6. Añade el budget de tamaño si el formato suma al bundle (receta 4).

**Ejemplo canónico** — el borde host/loader ya existe con la escena canónica:
`blood3d.testing` lee un JSON con `std.sys` en un **test** (permitido: es
test-only), y la descripción de escena no toca el sistema.

```blood
// pkg/blood3d/testing/scene_tests.blood
provide { std.sys.Host } {
    ...
}
```

```blood
// pkg/blood3d/testing/scene.blood — el tipo de dominio no nombra std.sys
pub fn SceneDesc.decode(text: str) -> SceneDesc fails { std.json.Bad, SceneError }
```

**Validación**

```sh
blood test pkg/blood3d/loaders/<formato>
tools/gen-packages.sh --check
tools/deps-check.sh
tools/ai-gates.sh no-gpu
```

---

## 3 · Añadir un test

**Checklist**

1. El test va en el `*_tests.blood` del **paquete dueño** del símbolo, con
   nombre `test "<área>: qué fija el test"`.
2. Usa `assert` para lo que debe cumplirse. Un caso negativo afirma la
   variante concreta del error (`CoreError.InvalidHandle { .. }`), nunca un
   `is_err` genérico.
3. Si el test fija un layout, usa `std.mem.size_of`. Si fija un código `B3D`,
   regístralo en [`docs/errors.md`](errors.md).
4. Para propiedades, usa `verify.property(seed:, trials:)` (test-only,
   determinista: semilla y número de trials fijos). Nada de aleatoriedad del
   sistema ni de reloj real.
5. Primero RED: corre el test y comprueba que falla por la razón correcta.

**Ejemplo canónico** — el test de layout y el de código estable de
`pkg/blood3d/core/error_tests.blood`:

```blood
test "error: every code has a stable B3D id" {
    assert (CoreError.InvalidHandle { index: 3, generation: 7 }).b3d_id() == "B3D-0001"
    assert (CoreError.NameNotFound { index: 3, owner: 1 }).b3d_id() == "B3D-0002"
    assert (CoreError.CapacityExceeded { requested: 99 }).b3d_id() == "B3D-0003"
    assert (CoreError.OutOfMemory { requested: 99 }).b3d_id() == "B3D-0004"
}

test "error: POD layout stays small" {
    assert std.mem.size_of<CoreError>() <= 24
}
```

**Validación**

```sh
blood test pkg/blood3d/core -k error
blood test
```

---

## 4 · Añadir un budget

Un presupuesto es una cifra **con unidad** y un estado
(`provisional` → `calibrado` → `congelado`). Una cifra sin unidad no es un
budget.

**Checklist**

1. Añade la fila a `BUDGETS` en `bench/budgets.blood` y su id a `BUDGET_IDS`,
   en el **mismo orden** y con la **misma longitud** (los dos arrays están
   espejados; si no, el test del paquete falla).
2. Rellena `id`, `unit` (canónica: `bytes brotli`, `MiB`, `ms`, `draws`…),
   `primary` (y `secondary`/`tertiary` si aplica), `gate`, `since` y
   `subset_of` cuando la fila es un subconjunto (un subconjunto nunca puede
   superar a su superconjunto).
3. Estado `provisional` salvo que el hito diga otra cosa.
4. Añade el test en `bench/budget_tests.blood` (valor exacto o rechazo de una
   violación) y actualiza el test "N provisional rows with unique ids".
5. Si cambia un techo `calibrado`/`congelado` o un estado, hace falta un PR
   con medición y una fila en `bench/calibration.md`.

**Ejemplo canónico** — la fila y el espejo de ids en `bench/budgets.blood`:

```blood
pub const BUDGET_IDS: [str; 42] = [
    "B-WASM-BASE",
    ...
]

pub const BUDGETS: [Budget; 42] = [
    Budget { id: "B-WASM-BASE", unit: "bytes brotli", primary: 51200u64,
             gate: .Dura, since: "M0", subset_of: "B-WASM-HELLO" },
    ...
]
```

**Validación**

```sh
blood test bench
blood bench
tools/size-check.sh dist/wasm-smoke.wasm
```

`B-BENCH` sigue `provisional` y `blood bench` no bloquea: ver la deuda
documentada en `bench/calibration.md`.

---

## 5 · Arreglar un golden

Un golden es una imagen RGBA8 de referencia. El comparador mide **píxeles**,
no bytes: `max_delta` es el máximo delta por canal y `affected` cuenta píxeles
con algún canal distinto. La regla por defecto es 1 LSB y 0,1 % de píxeles
afectados, exacta en enteros.

**Checklist**

1. Reproduce el fallo:
   `blood test pkg/blood3d/testing -k golden` muestra `max_delta` y píxeles
   afectados.
2. Decide con el diff, no con la intuición:
   - **regresión** → arregla el código que la causó; el golden no se toca;
   - **cambio visual correcto** → regenera el golden con el arnés del paquete.
3. **Nunca** subas la tolerancia ni toques el comparador para que pase. Eso
   convierte el golden en un test que no prueba nada, y la CI no lo detecta
   por ti.
4. Si el golden usa la escena canónica, recuerda que `SceneDesc.hash` es
   BLAKE3 del JSON: cualquier cambio en `scenes/canonical.json` cambia la
   identidad de **todos** los goldens que la usan.
5. Deja en el mensaje del commit el motivo del cambio (qué se ve distinto y
   por qué es correcto).

**Ejemplo canónico** — la regla exacta del 0,1 %, en
`pkg/blood3d/testing/golden_tests.blood`:

```blood
test "golden: the 0.1% pixel rule is exact" {
    let a = solid(100u32, 100u32, 10u8)?
    let b = solid(100u32, 100u32, 10u8)?
    b.pixels[0] = 11u8
    let d = Golden.diff(a, b)?
    assert d.total == 10000
    ...
}
```

**Validación**

```sh
blood test pkg/blood3d/testing -k golden
tools/ai-gates.sh goldens
```

---

## 6 · Añadir un código `B3D`

Un código `B3D-XXXX` identifica una **causa**, no un sitio: el mismo código
puede emitirse desde varios paquetes con el mismo significado. No se reutiliza
ni se renumera.

**Checklist**

1. Elige el siguiente número libre en [`docs/errors.md`](errors.md).
2. Añade la variante al enum de error de su paquete, con doc comment `///`.
3. Mapea la variante al código en la función `b3d_id` del paquete.
4. Si el paquete tiene `describe`, escribe el diagnóstico completo con el
   formato `B3D-000N: <causa> (<campo>=<valor> ...) · suggestion: <hint>`,
   sin asignar más de lo que el `Bytes` del llamador ya posee.
5. Añade la fila a la tabla de `docs/errors.md` (causa, sugerencia, primer
   hito y test).
6. Añade el test que afirma el código y el `describe`.
7. Dos puertas miran esto en las dos direcciones: `tools/check-b3d.sh`
   (emitido ↔ registrado) y `tools/check-docs.sh` (doc comments).

**Ejemplo canónico** — variante, `b3d_id` y `describe` en
`pkg/blood3d/core/error.blood`:

```blood
/// POD error of the core: small, copyable and mapped to a stable `B3D-XXXX`
/// code.
@derive(Copy, Eq, Show)
pub enum CoreError {
    /// A handle's slot or generation is not live.
    InvalidHandle { index: u32, generation: u32 }
    ...
}

/// Stable diagnostic code of `e`: `B3D-0001` .. `B3D-0004`.
pub fn CoreError.b3d_id(e: CoreError) -> str {
    match e {
        .InvalidHandle { .. } => "B3D-0001",
        ...
    }
}
```

**Validación**

```sh
tools/check-b3d.sh
blood test pkg/blood3d/core -k error
tools/ai-gates.sh docs
```

---

## 7 · Cerrar la tarea

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood lint
tools/gen-docs.sh --check
tools/ai-gates.sh no-gpu
```

Si algo de esto falla, **no es un detalle de estilo**: es la puerta que la CI
va a correr. Las subórdenes de `tools/ai-gates.sh` no implementadas fallan con
exit 2 (`not implemented: <gate>`), no se omiten.

Un commit por tarea. En el cuerpo del mensaje, qué se hizo y qué puerta lo
demuestra.
