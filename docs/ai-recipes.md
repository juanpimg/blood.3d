# Recetas de tareas

Recetas para una sesión de IA (o un humano con prisa) que trabaja en cherry3d.
Cada receta tiene tres partes: **checklist** (qué hacer, en orden), **ejemplo
canónico** (código real del repo, no inventado) y **validación** (el comando o
la puerta que demuestra que está bien). Si un comando de esta página no existe,
`tools/check-doc-commands.sh` hace fallar la puerta local.

Contexto mínimo antes de empezar: [`docs/state.md`](state.md) (estado vigente y
deudas), [`AGENTS.md`](../AGENTS.md) raíz, el `AGENTS.md` del paquete que vas a
tocar y [`docs/llms.txt`](llms.txt) para saber qué hay. Para una puerta de
entrada de 5 minutos, [`docs/agent-quickstart.md`](agent-quickstart.md).

Estado: **v0.1.0 (pre-release)** («M28 · Release 1.0» es un nombre de hito), 54
paquetes, **1698 tests**, 51 presupuestos `B-*`, **83 códigos `C3D`**, 330/330
familias de paridad con three.js r188 (43 huecos), MCP de vídeo v2 y backends
`cpu_raster`/`cpu_pt`/`webgl2`/`webgpu`. Los disparadores automáticos de GitHub
Actions están desactivados: todas las puertas se ejecutan en local.

## Reglas que valen en todas las recetas

- **TDD:** primero el test que falla, luego el cambio mínimo que lo pone
  verde. Sin excepciones, incluida la documentación (su test es la puerta de
  frescura).
- **Un commit por tarea**, con el mensaje que manda el plan del hito.
- **Antes de cerrar:** `tools/ai-gates.sh no-gpu` en verde (goldens en
  `--dev`/`--release`/`--guard`, `tools/check-docs.sh`, suite completa y
  `tools/no-mutable-globals.sh`). Los carriles completos de CI son
  `tools/ci.sh native` y `tools/ci.sh wasm`.
- **Idioma:** código y nombres en inglés; prosa y docs en español.
- **Nada de `std` inventado.** Comprueba la API real con `blood guide std` o
  `blood map --sig <path>` antes de usarla.
- **No toques lo que no pide la tarea.** Sin refactors oportunistas, sin APIs
  que nadie usa (YAGNI).

---

## 0 · Arranque rápido para un agente nuevo

**Checklist**

1. Lee el contexto mínimo (en este orden): `AGENTS.md` raíz (268 líneas),
   `SKILL.md` del proyecto (`skills/cherry3d/SKILL.md`, 242 líneas) y
   `docs/llms.txt` (índice generado de APIs, 24,2 KiB). Añade el `AGENTS.md` del paquete
   o proyecto que vas a tocar.
2. Comprueba la toolchain pinneada y ejecuta una puerta corta antes de tocar nada.
3. Ubica la pieza: `pkg/cherry3d/<paquete>/` (biblioteca), `bench/` (presupuestos
   y comparativas), `tools/` (puertas, generadores, MCP), `examples/`
   (apps nativas/wasm), `films/showcase` (showcase PBR), `docs/llms-full/`
   (API pública por paquete), `docs/mcp.md` (contrato del servidor de vídeo).
4. Nunca inventes una API: `blood map --sig <path>`, `blood show --sig <sym>`,
   `blood show --docs <sym>`, `blood guide std` o
   `tools/cherry3d catalog "<término>" --json` (receta 12).

**Ejemplo canónico**

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version                        # blood 0.0.28 (#de7e0ab5, ...)
blood test pkg/cherry3d/core -k arena   # un paquete, filtro rápido
blood run data_smoke.main              # 0 si recursos/geometría/cámara/luz OK
blood run geometry_gallery.main        # 0 si todos los builders OK
tools/check-docs.sh                    # C3D, ///, contexto, docs generadas
```

**Validación**

```sh
tools/ai-gates.sh no-gpu
```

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
4. Si emite un error nuevo, dale un código `C3D` (receta 6).
5. Si toca un budget o un golden, actualízalo con medición (recetas 4 y 5).
6. Actualiza el `AGENTS.md` del paquete si la API pública cambia.
7. Regenera las docs de IA (`tools/gen-docs.sh --write`) y mira el diff: si
   cambió una firma, el diff lo dice.

**Ejemplo canónico** — así está escrito `Arena.insert` en
`pkg/cherry3d/core/arena.blood`, con su test en `arena_tests.blood`:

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
blood test pkg/cherry3d/core -k arena
blood check
blood lint
tools/ai-gates.sh no-gpu
tools/gen-docs.sh --check
```

---

## 2 · Añadir un loader

El registro de loaders es **cerrado** por MIME y extensión (roadmap §2): un
loader nuevo es un paquete nuevo `cherry3d.loaders.<formato>` más su fila en el
registro y su corpus.

**Checklist**

1. Crea `pkg/cherry3d/loaders/<formato>/` con su `package.blood` (namespace
   igual al nombre del paquete), su `AGENTS.md` (≤ 200 líneas) y `test_deps`
   con `verify`.
2. La detección no se inventa: el loader se registra en el registro cerrado de
   `cherry3d.loaders` con su MIME y sus extensiones. Un formato no registrado se
   rechaza con un error del dueño, no con un `panic`.
3. Los bytes entran como `ByteSource` (interfaz de `cherry3d.assets`); el
   loader **no** abre ficheros. Abrir ficheros es de `loaders.io` (host) o del
   proveedor del host, y solo `host/*`, `bindings/*`, `loaders.io` y las apps
   pueden nombrar `std.sys`.
4. Corpus de fixtures versionado + tests: caso válido, cada caso inválido con
   su código `C3D`, y un test de determinismo (misma entrada → mismo hash de
   salida).
5. Añade la fila del paquete a `docs/package-meta.tsv` y regenera la tabla.
6. Añade el budget de tamaño si el formato suma al bundle (receta 4).

**Ejemplo canónico** — el borde host/loader ya existe con la escena canónica:
`cherry3d.testing` lee un JSON con `std.sys` en un **test** (permitido: es
test-only), y la descripción de escena no toca el sistema.

```blood
// pkg/cherry3d/testing/scene_tests.blood
provide { std.sys.Host } {
    ...
}
```

```blood
// pkg/cherry3d/testing/scene.blood — el tipo de dominio no nombra std.sys
pub fn SceneDesc.decode(text: str) -> SceneDesc fails { std.json.Bad, SceneError }
```

**Validación**

```sh
blood test pkg/cherry3d/loaders/<formato>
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
3. Si el test fija un layout, usa `std.mem.size_of`. Si fija un código `C3D`,
   regístralo en [`docs/errors.md`](errors.md).
4. Para propiedades, usa `verify.property(seed:, trials:)` (test-only,
   determinista: semilla y número de trials fijos). Nada de aleatoriedad del
   sistema ni de reloj real.
5. Primero RED: corre el test y comprueba que falla por la razón correcta.

**Ejemplo canónico** — el test de layout y el de código estable de
`pkg/cherry3d/core/error_tests.blood`:

```blood
test "error: every code has a stable C3D id" {
    assert (CoreError.InvalidHandle { index: 3, generation: 7 }).c3d_id() == "C3D-0001"
    assert (CoreError.NameNotFound { index: 3, owner: 1 }).c3d_id() == "C3D-0002"
    assert (CoreError.CapacityExceeded { requested: 99 }).c3d_id() == "C3D-0003"
    assert (CoreError.OutOfMemory { requested: 99 }).c3d_id() == "C3D-0004"
}

test "error: POD layout stays small" {
    assert std.mem.size_of<CoreError>() <= 24
}
```

**Validación**

```sh
blood test pkg/cherry3d/core -k error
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
pub const BUDGET_IDS: [str; 51] = [
    "B-WASM-BASE",
    ...
]

pub const BUDGETS: [Budget; 51] = [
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

1. Reproduce el fallo con `tools/pictures.sh --check`: ejecuta los 19 tests
   golden, compara los PNG comprometidos frente a los fixtures actuales y
   escribe `target/pictures/<name>.json` (`max_abs_diff`, `changed_pixels`,
   `total_pixels`, `psnr_db`) y `target/pictures/<name>.diff.png` (diferencia
   absoluta amplificada ×8). Sale 1 si hay diff. Para inspeccionar solo algunos,
   pasa sus nombres: `tools/pictures.sh --check m3_triangle`.
2. Decide con el diff, no con la intuición:
   - **regresión** → arregla el código que la causó; el golden no se toca;
   - **cambio visual correcto** → aprueba el diff con
     `tools/pictures.sh --approve --reason "<motivo>" <name>`. El motivo es
     obligatorio (sin él sale 2 sin escribir nada) y se registra junto a las
     métricas en `target/pictures/approvals.log`. Solo se reescriben los
     goldens seleccionados; `--approve` nunca modifica tolerancias ni el
     comparador `Golden.diff`.
3. **Nunca** subas la tolerancia ni toques el comparador para que pase. Eso
   convierte el golden en un test que no prueba nada, y la CI no lo detecta
   por ti.
4. Si el golden usa la escena canónica, recuerda que `SceneDesc.hash` es
   BLAKE3 del JSON: cualquier cambio en `scenes/canonical.json` cambia la
   identidad de **todos** los goldens que la usan.
5. Deja en el mensaje del commit el motivo del cambio (qué se ve distinto y
   por qué es correcto) y verifica las tres modalidades.

**Ejemplo canónico** — la regla exacta del 0,1 %, en
`pkg/cherry3d/testing/golden_tests.blood`:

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

**Ejemplo canónico** — flujo «diff → razón → approve» (los PNG actuales los
genera `cherry3d.testing.build_fixture` a través del subcomando interno
`tools/cherry3d pictures-actual`; el decodificador y la imagen ×8 son Python
stdlib, puente transitorio hasta la Fase 3):

```sh
tools/pictures.sh --check m3_triangle     # exit 1: target/pictures/m3_triangle.json + .diff.png
tools/pictures.sh --approve m3_triangle   # exit 2: exige --reason
tools/pictures.sh --approve --reason "sRGB encode corregido tras M28" m3_triangle
tools/pictures.sh --check                 # exit 0 tras la aprobación
tools/ai-gates.sh goldens --json          # 19/19 ×3 + pictures --check
```

`--approve` recalcula las constantes BLAKE3 congeladas de los fixtures M3
(`M3_TRIANGLE_HASH`/`M3_CUBE_HASH`), registra `old_hash`→`new_hash` en
`target/pictures/approvals.log` y comprueba que `blood test -k golden` pasa en
`--dev`, `--release` y `--release --guard` antes de devolver 0.

**Validación**

```sh
sh tools/tests/pictures_test.sh
blood test pkg/cherry3d/testing -k golden
tools/ai-gates.sh goldens
```

---

## 6 · Añadir un código `C3D`

Un código `C3D-XXXX` identifica una **causa**, no un sitio: el mismo código
puede emitirse desde varios paquetes con el mismo significado. No se reutiliza
ni se renumera.

**Checklist**

1. Elige el siguiente número libre en [`docs/errors.md`](errors.md).
2. Añade la variante al enum de error de su paquete, con doc comment `///`.
3. Mapea la variante al código en la función `c3d_id` del paquete.
4. Si el paquete tiene `describe`, escribe el diagnóstico completo con el
   formato `C3D-000N: <causa> (<campo>=<valor> ...) · suggestion: <hint>`,
   sin asignar más de lo que el `Bytes` del llamador ya posee.
5. Añade la fila a la tabla de `docs/errors.md` (causa, sugerencia, primer
   hito y test).
6. Añade el test que afirma el código y el `describe`.
7. Dos puertas miran esto en las dos direcciones: `tools/check-c3d.sh`
   (emitido ↔ registrado) y `tools/check-docs.sh` (doc comments).

**Ejemplo canónico** — variante, `c3d_id` y `describe` en
`pkg/cherry3d/core/error.blood`:

```blood
/// POD error of the core: small, copyable and mapped to a stable `C3D-XXXX`
/// code.
@derive(Copy, Eq, Show)
pub enum CoreError {
    /// A handle's slot or generation is not live.
    InvalidHandle { index: u32, generation: u32 }
    ...
}

/// Stable diagnostic code of `e`: `C3D-0001` .. `C3D-0004`.
pub fn CoreError.c3d_id(e: CoreError) -> str {
    match e {
        .InvalidHandle { .. } => "C3D-0001",
        ...
    }
}
```

**Validación**

```sh
tools/check-c3d.sh
blood test pkg/cherry3d/core -k error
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
va a correr. Las 8 subórdenes de `tools/ai-gates.sh` (`check lint test goldens
size bench docs no-gpu`) están cableadas; ninguna se omite. Los carriles
completos son `tools/ci.sh native` y `tools/ci.sh wasm`.

Un commit por tarea. En el cuerpo del mensaje, qué se hizo y qué puerta lo
demuestra.

---

## 8 · Crear y validar un proyecto de vídeo con MCP

El servidor `python3 tools/mcp/cherry3d_mcp.py` habla MCP sobre stdio con
JSON-RPC 2.0 de líneas delimitadas (stdlib, sin `pip`). Config de cliente y
contrato v2 en [`docs/mcp.md`](mcp.md); vista resumida en
[`docs/agent-quickstart.md`](agent-quickstart.md).

**Checklist**

1. `engine_info` → herramientas `tools`, `capabilities_v2`, límites (1920×1080, ≤900
   frames) y versión del toolchain.
2. `project_create({ "name": "...", "template": "minimal" | "pbr-showcase" | "character" })`
   → crea `<workspace>/films/<name>/` (no sobrescribe). Los proyectos viven
   bajo `films/` para mantener el confinamiento.
3. Edita `film.json` y `scene.blood`. `scene.blood` solo puede
   `provide { std.sys.Host }` y llamar a `cherry3d.video.run` / `run_v2`: sin
   `std.sys.*` adicionales, reloj, azar ni red (se rechaza antes de compilar).
4. `project_assets` (inventario y confinamiento) y `project_validate` (esquema
   v1+v2, política, `blood build`, `recipe_hash`); **ninguno renderiza**.
5. `preview_frame` / `preview_storyboard` devuelven PNG inline con
   `pixel_blake3`, `raw_sha256`, `comparable` y `policy`. Para comparar hashes
   con el render final usa `scale: 1` y backend `cpu_raster`/`cpu_pt` sin
   overrides de `quality`/`backend`/`spp`/`post` (`comparable: true`).

**Ejemplo canónico** — stdio JSON-RPC real sobre el proyecto de muestra:

```sh
python3 - <<'PY'
import json, subprocess, sys

def mcp(name, arguments=None):
    req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
           "params": {"name": name, "arguments": arguments or {}}}
    p = subprocess.run([sys.executable, "tools/mcp/cherry3d_mcp.py"],
                       input=json.dumps(req) + "\n", text=True,
                       capture_output=True, check=True)
    return json.loads(p.stdout)["result"]["structuredContent"]

print(mcp("engine_info")["tools"])
print(mcp("project_validate", {"project": "tools/mcp/sample-film"})["recipe_hash"])
print(mcp("project_assets", {"project": "films/showcase"})["count"])
PY
```

**Validación**

```sh
python3 -m unittest discover -s tools/mcp -p 'test_*.py' -v
tools/ci.sh native
```

---

## 9 · Renderizar y verificar un vídeo (CPU y GPU)

**Checklist**

1. CPU bit-exacto (`cpu_raster` o `cpu_pt`): `render_video` con `format: "mp4"`
   (o `webm`, `png_sequence`, `exr_sequence`) devuelve `video_path`,
   `video_sha256`, `manifest_path`, `policy: "bit-exact"`. Para cortos largos
   usa `render_farm` (rangos `[start_frame, end_frame]`, `workers`, `resume: true`,
   streaming a ffmpeg y caché de frames validados por `raw_sha256`).
2. GPU perceptual (`webgl2` o `webgpu`): pasa `backend` en `film.json` o en
   `render_video`/`preview_frame`; el puente lanza Chrome headless real sobre el
   arnés PBR (`bench/browser/showcase-gpu.html`) cuando los GLB son válidos.
   Política `gpu-perceptual`: `lit_pixels > 0`, `gpu_error == null`, `adapter`
   declarado y PSNR ≥ 30 dB / SSIM ≥ 0,95 frente a `golden` o referencia CPU de
   la misma `recipe_hash`. CPU y GPU **no** son bit-idénticos.
3. Verifica siempre con `verify_artifact` pasando `manifest_path` (devuelto por
   `render_video`) y `project` cuando la ruta sea absoluta; `full: true`
   re-renderiza todos los frames. Comprueba el contenedor con `ffprobe`.
4. Si la verificación falla, lee `mismatches` / `gpu_error`: nunca aceptes un
   `ok` inventado ni relajes la política.

**Ejemplo canónico** — verificado de punta a punta en `tools/mcp/sample-film`
(320×180, 24 fps, 24 frames, `cpu_raster`):

```sh
python3 - <<'PY'
import json, subprocess, sys

def mcp(name, arguments=None):
    req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
           "params": {"name": name, "arguments": arguments or {}}}
    p = subprocess.run([sys.executable, "tools/mcp/cherry3d_mcp.py"],
                       input=json.dumps(req) + "\n", text=True,
                       capture_output=True, check=True)
    return json.loads(p.stdout)["result"]["structuredContent"]

r = mcp("render_video", {"project": "tools/mcp/sample-film", "format": "mp4"})
print("video_sha256", r["video_sha256"], "policy", r["policy"])
print("verify", mcp("verify_artifact", {"manifest": r["manifest_path"]}))
PY
```

Salida real de `verify_artifact`:
`{"ok": true, "checked_frames": [0, 12, 23], "mismatches": [], "recipe_hash": "b87725609a62c666dcc7465f8c3a10cedf152ddfd29581d376d49f9eabe91eed", "backend": "cpu_raster", "policy": "bit-exact", "tolerance": null}`.

```sh
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames -of default=noprint_wrappers=1 tools/mcp/sample-film/.cherry3d/cache/b87725609a62c666dcc7465f8c3a10cedf152ddfd29581d376d49f9eabe91eed/film.mp4
```

Devuelve `codec_name=h264`, `width=320`, `height=180`, `r_frame_rate=24/1`,
`nb_frames=24`.

Para GPU, añade `"backend": "webgl2"` (o `"webgpu"`) a `render_video` o a
`film.json`; con `CHERRY3D_MCP_GPU_FLAGS` se eligen los flags de Chrome
(SwiftShader/Vulkan por defecto, ANGLE GL para adaptador real). Sin adaptador,
el MCP devuelve `gpu_error` tipado en lugar de inventar píxeles.

---

## 10 · Usar `films/showcase` como referencia PBR

`films/showcase` («Materia y luz») es el corto de referencia del motor
realista: 1080×1920, 30 s a 30 fps (900 frames), `quality: final`,
`backend: cpu_raster`, `post: neutral`, semilla `20261225`. Cinco planos con
`DamagedHelmet.glb` (5 mapas PBR 2048²), `Fox.glb` (24 huesos, clip `Walk`),
HDRI `studio_small_09_1k.hdr`, IBL real, sombras PCF 1024², overlays SDF y
WAV determinista. Lee [`films/showcase/AGENTS.md`](../films/showcase/AGENTS.md)
antes de tocarlo.

**Checklist**

1. Verifica los assets locales por hash (sin red) y el typecheck.
2. Inspecciona `film.json` para ver la declaración v2 de assets, overlays y
   audio, y `scene.blood` para el flujo `showcase.main` → `run_v2(shoot)`.
3. Usa `project_assets` y `preview_frame` (con `scale < 1` para inspección
   rápida: `comparable: false`) antes de lanzar el render completo.
4. Para el render completo usa `render_farm` (streaming: no acumula los ~7,5 GB
   de `.rgba` crudos) y luego `verify_artifact` sobre su `manifest_path`.

**Ejemplo canónico**

```sh
export PATH="$HOME/.blood/bin:$PATH"
python3 films/showcase/generate_assets.py --no-net
blood check
```

```sh
python3 - <<'PY'
import json, subprocess, sys
req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
       "params": {"name": "render_farm", "arguments": {
           "project": "films/showcase", "start_frame": 0, "end_frame": 899,
           "workers": 4, "format": "mp4",
           "out": "films/showcase/out/showcase30.mp4"}}}
p = subprocess.run([sys.executable, "tools/mcp/cherry3d_mcp.py"],
                   input=json.dumps(req) + "\n", text=True, capture_output=True, check=True)
res = json.loads(p.stdout)["result"]["structuredContent"]
print("video_sha256", res["video_sha256"], "audio_sha256", res["audio_sha256"])
PY
```

**Validación**

```sh
blood check
tools/check-docs.sh
```

---

## 11 · Depurar fallos típicos de agente

| Síntoma | Diagnóstico y arreglo |
|---|---|
| `unknown blood command` o `missing script` en docs | Un comando citado no existe: comprueba `blood map --help`, `blood test --help` y corrige el doc. La puerta es `tools/check-doc-commands.sh AGENTS.md skills/cherry3d/SKILL.md docs/llms.txt docs/ai-recipes.md docs/agent-quickstart.md` |
| Test rojo | Primero confirma RED con `blood test pkg/cherry3d/<paquete> -k <filtro>` y que falla por la razón esperada; luego cambio mínimo y GREEN. Caso negativo: afirma la variante concreta del error, no `is_err` |
| Golden rojo | Mira `max_abs_diff` y `changed_pixels` en `target/pictures/<name>.json` tras `tools/pictures.sh --check` (diff ×8 en `.diff.png`); regresión → arregla código, cambio visual correcto → `tools/pictures.sh --approve --reason "<motivo>" <name>`. Nunca subas tolerancia ni toques el comparador; valida con `tools/ai-gates.sh goldens` |
| Presupuesto `B-*` o brotli roto | Mide antes de tocar el techo: `blood bench`, `tools/check-budgets.sh`, `tools/size-check.sh dist/wasm-smoke.wasm`. Cambiar `calibrado`/`congelado` exige PR con acta en `bench/calibration.md` |
| `tools/gen-docs.sh --check` falla | `docs/llms*`, `docs/llms-full/*.md` o `docs/packages.md` son generados: regenera con `tools/gen-docs.sh --write` (o `tools/gen-packages.sh --write`) y nunca los edites a mano |
| `ENOSPC` / timeout de 60 s por frame en GPU | `/tmp` es tmpfs (~7,7 GiB): usa `TMPDIR=/tmp/opencode`, `CHERRY3D_CODEC_DIR=/tmp/opencode/codecs` y `CHERRY3D_MCP_WORKSPACE` fuera de `/tmp`; `df -h /tmp` para confirmar |
| Adapter GPU ausente (`--ozone-platform=wayland is not compatible with Vulkan`) | Configura `CHERRY3D_MCP_GPU_FLAGS` según `docs/mcp.md`: SwiftShader/Vulkan por defecto o `--use-angle=gl --ignore-gpu-blocklist` para GPU real. Sin adaptador, `verify_artifact` reporta `gpu_error` |
| `preview_frame` no coincide con el vídeo | `comparable: false`: usa `scale: 1`, backend `cpu_raster`/`cpu_pt` y sin overrides de calidad/backend/spp/post |
| `verify_artifact`: `pass project or a manifest under…` | Pasa `project` junto al `manifest_path` devuelto por `render_video` (ruta relativa al workspace) |

---

## 12 · Descubrir APIs e inspeccionar PNG/vídeo con `tools/cherry3d`

`tools/cherry3d` es el entry point de agente: resuelve la raíz del workspace
desde cualquier subdirectorio, exporta `$HOME/.blood/bin` y delega en
`blood run --release native_cli.main -- "$@"` (`stills` vía el puente MCP
one-shot). Los subcomandos de inspección **no renderizan ni escriben
`film.json`**. Referencia completa: `examples/native-cli/AGENTS.md`.

**Checklist**

1. Descubre símbolos con `catalog` sobre `docs/catalog.tsv` (4186 entradas de
   6 columnas generadas desde `docs/llms-full/*.md` y `docs/ai-recipes.md` con
   `tools/gen-catalog.sh --write`); confirma la firma exacta con
   `blood show --sig <sym>` antes de escribir código.
2. Lee los parámetros efectivos de una película con `params --set k=v` y
   precomprueba esquema, assets y `plan_v2` con `verify` (sin Chrome ni renders).
3. Inspecciona píxeles con `pick` o compara dos PNG con `measure`
   (`psnr_db`, `ssim` de ventanas 8×8, `max_abs_diff`); usa `stills` para
   frames concretos del MCP y `proof`/`qa` para el vídeo ya decodificado.
4. Registra cada optimización de rendimiento en `bench/perf-log.jsonl` y
   valida la bitácora con `tools/check-perf-log.sh` (nunca reescribas una
   entrada ni subas un techo sin acta en `bench/calibration.md`).

**Ejemplo canónico**

```sh
tools/cherry3d help
tools/cherry3d catalog "shadow" --json --limit 3
tools/cherry3d params films/showcase --json --set ssaa=1 --set samples_spp=4
tools/cherry3d verify films/showcase --json
tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
tools/cherry3d measure examples/native-cli/fixtures/pick_2x2.png examples/native-cli/fixtures/pick_2x2.png --json
tools/cherry3d stills tools/mcp/sample-film --at f0,f1 --dry-run --json
tools/cherry3d proof /tmp/opencode/sample.mp4 --json
tools/cherry3d qa /tmp/opencode/sample.mp4 --json
```

**Validación**

```sh
tools/gen-catalog.sh --check
tools/check-perf-log.sh
sh tools/tests/gen_catalog_test.sh
sh tools/tests/check_perf_log_test.sh
tools/ai-gates.sh docs --json
```
