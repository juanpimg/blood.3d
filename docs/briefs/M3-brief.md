# M3 · Rasterizador CPU de referencia y contrato Renderer

**Goal:** tener la especificación ejecutable del pipeline de render: un triángulo
correcto, determinista y con hash, el contrato lineal de `Renderer` con su
semántica de frame, y la aritmética determinista (`mathdet`) que ambos usan.

**Architecture:** cuatro piezas en capas con dependencias en un solo sentido.
`cherry3d.render` posee el contrato backend-agnóstico (`Renderer`, tokens
lineales, `FrameStats`, errores) y no conoce ningún backend.
`cherry3d.render.cpu` es el paquete **opcional** que implementa el rasterizador
software de referencia y la capa `cherry3d.render.Renderer.Cpu` (más el servicio
de inspección `CpuTape`). `cherry3d.core.mathdet` vive en el núcleo puro y es la
única fuente de `exp`/`log`/`pow`/`sin`/`cos`. `cherry3d.testing` (test-only) añade
el volcado PNG y el hash BLAKE3 del framebuffer sobre `render.cpu`. Ningún
paquete de producción depende de `render.cpu` ni de `testing`.

**Tech Stack:** Blood 0.0.19 pinneada, `std`, `math`; `image` y `verify` solo como
dependencias de test. Targets del hito: `linux-x64` nativo (tests) y
`wasm32-unknown-unknown` (compilación; la ejecución wasm sigue fuera del carril,
ver `docs/spikes.md`). Toolchain en `~/.blood/bin/blood`, nunca en `PATH` por
defecto.

**Spec:** roadmap
`docs/superpowers/plans/2026-12-23-cherry-3d-roadmap.md` §1, §2.4 (contrato de
render y orden), §2.5 (bucle de frame), §5.2 (aritmética fijada, goldens y
matriz de comparación), §5.4 (protocolo de bench) y §6 M3; más
`docs/determinism.md`, `docs/layouts.md`, `docs/errors.md` y `docs/gpu-contract.md`.

> **Modo hito.** Este documento es el brief de M3: fija el qué, la frontera
> entre paquetes, las firmas, el algoritmo donde la firma no lo determina, las
> pruebas y los números de aceptación. **No** es un plan por tareas: la
> descomposición en tareas, el orden y los mensajes de commit se escriben
> después con `superpowers:writing-plans` y se ejecutan con
> `superpowers:subagent-driven-development` o `superpowers:executing-plans`.

---

## 2 · Global Constraints

Aplicables a todo el hito. Los números son los de §4 y §5.2 del roadmap; los
que M3 añade como decisión de diseño se marcan aparte en §7.

### 2.1 Presupuestos con número exacto

| Regla | Número exacto | Unidad | Clase | Puerta desde |
|---|---|---:|---|---|
| `B-ALLOC-HOT` | **0** allocs de heap y **0** buffer copies en frame caliente | allocs, copies | dura | **M3** (draw desde M4) |
| `B-SW-640` | **≤ 33 ms** a 1 hilo; **≤ 16 ms** a 4 hilos (referencia) | ms/frame | dura / referencia | M5 |
| `B-SW-MEM` | **≤ 32 MiB** | MiB | dura | M5 |
| `B-READBACK` | **0** readbacks/frame en régimen estable | readbacks/frame | dura | M7 |
| `B-BENCH` | **≤ 1 000 000 ns/frame** (≤ 1 ms) de overhead del arnés | ns/frame | dura | M0 |
| `B-TEST-TIME` | suite nativa **< 10 min**; wasm **< 15 min** | minutos | dura | M5 (provisional) |
| Medición propia de M3 | 640×360 con **10 000** triángulos pequeños: **≤ 33 ms/frame a 1 hilo** | ms/frame | medición del hito | **M3** |

Matiz obligatorio: los 10 000 triángulos de M3 **no son** la escena de
`B-SW-640` (100 000 triángulos, M5). M3 mide y publica su número; `B-SW-640` y
`B-SW-MEM` siguen `provisional` y no se calibran hasta M5 con su escena.

### 2.2 Memoria del framebuffer

- `Framebuffer` ocupa exactamente `w*h*4` bytes de color RGBA8 **más** `w*h*4`
  bytes de profundidad f32 **más** un overhead constante igual a
  `std.mem.size_of<Framebuffer>()`.
- El test lo fija con `std.mem.size_of`, las longitudes de los buffers y
  `std.perf.heap_bytes()` en un scope propio; el valor constante medido se
  documenta en `docs/layouts.md`. Ver §8.8.

### 2.3 Matriz de goldens (§5.2)

| Comparador | Ámbito | Criterio exacto | Clase | En M3 |
|---|---|---|---|---|
| Hash BLAKE3 | CPU nativo, rasterizador software | **exacto** | dura | **sí** |
| ≤ 1 LSB por canal | CPU wasm frente a golden nativo | **≤ 1 LSB** y **≤ 0,1 %** de píxeles afectados; **ningún píxel > 1 LSB** | dura | comparador sí; píxeles wasm pendientes (carril wasm de compilación) |
| Perceptual GPU | GPU frente a software | raster: SSIM ≥ 0,995 ∧ FLIP ≤ 0,05 ∧ PSNR ≥ 40 dB; materiales/IBL: SSIM ≥ 0,99 ∧ FLIP ≤ 0,08 ∧ PSNR ≥ 38 dB; post: igual que materiales | referencia | **N/A** (no hay backend GPU hasta M7) |

Reglas de la matriz que M3 debe respetar:

- **Espacio de color único.** Render lineal en f32 → (M8: target RGBA16F) →
  readback → tonemap + **encode sRGB en código Blood compartido** → diff. M3
  establece ya la función única `srgb_encode`/`srgb_encode_u8` (con
  `mathdet.pow`) que M8 y M9 reutilizan; su `ColorBuffer` RGBA8 guarda el
  resultado **codificado en sRGB** (alfa lineal). Tests de gris al 50 % y de
  gradiente detectan doble codificación.
- **MSAA:** las puertas base son `samples = 1`. M3 solo soporta `samples = 1`;
  MSAA 4× tendrá presupuestos y goldens separados (Q-11).
- **Máscara:** 2 px alrededor de discontinuidades de profundidad/normal y
  bordes de triángulo; solo aplica a comparaciones perceptuales GPU, no al hash
  exacto de M3.
- **Bit-exactitud entre targets:** si `x86-64` y `aarch64` no coinciden, se
  declara y el golden se guarda por target (hash por target), nunca como un
  hash universal falso.
- **Actualización de golden:** solo con `--update` revisado y una explicación en
  el commit. Subir un umbral exige justificación escrita.

### 2.4 Reglas duras del workspace

- Toolchain **Blood 0.0.19** pinneada en `workspace.blood`; no se cambia en este
  hito.
- `cherry3d.core`, `cherry3d.render` y `cherry3d.render.cpu` son núcleo: solo
  `std`/`math` como runtimes externos, más las dependencias internas
  `cherry3d.*` (render.cpu → render y core); nada de `std.sys`, `ui`, FFI ni
  bindings. `render.cpu` es opcional y no entra en el wasm mínimo.
- Sin FMA (`std.f32.fma`/`std.f64.fma`), sin `@overflow(wrap)`, sin fast-math y
  sin reasociación en `mathdet`, `render` ni `render.cpu`. Los flags efectivos se
  verifican con el golden idéntico en `--dev` y `--release` (y `--release
  --guard`).
- Sin globales mutables ni singletons ocultos; el estado del backend vive en el
  `provide` scope de su capa (`Shared<Mutex<CpuState>>`, mismo patrón que
  `Gpu.Sim`).
- Todo item `pub` lleva doc comment `///`; `AGENTS.md` de paquete ≤ 200 líneas;
  raíz ≤ 300.
- Todo error emitido se registra en `docs/errors.md` con su test y su
  `B3D-XXXX`.
- TDD, DRY, YAGNI: test que falla primero, cambio mínimo, sin APIs que nadie
  usa.
- No se commitea `.blood/` ni `dist/`.

---

## 3 · Review Focus

Los cinco modos de fallo que más probablemente rompen M3, con el test que los
fija. Cada uno tiene un ancla numérica y una propiedad.

### 3.1 Fill rule (top-left mal aplicado)

**Fallo probable:** incluir los cuatro bordes, o excluirlos todos, o cambiar la
regla al invertir el winding; píxeles del borde compartido sombreados dos veces
o ninguna.

**Test que lo fija:** un framebuffer 4×4 con el cuadrado `[0,4]²` partido por la
diagonal `(0,0)–(4,4)`.
- Triángulo A: `(0,0) (4,0) (4,4)` → **10** píxeles.
- Triángulo B: `(0,0) (0,4) (4,4)` → **6** píxeles.
- Máscaras separadas (clear entre A y B): para los 16 píxeles,
  `maskA + maskB == 1` exacto; unión **16**.
- Predicado unitario: `is_top_left(dx=+10, dy=0) == true`,
  `is_top_left(dx=-10, dy=0) == false`, `is_top_left(dx=0, dy=-10) == true`,
  `is_top_left(dx=0, dy=+10) == false`.
- Triángulo degenerado (área 0) → **0** píxeles.

### 3.2 Snapping (truncar en vez de redondear; empates)

**Fallo probable:** `to_i64()` trunca hacia cero; los empates a media subpíxel se
resuelven de forma distinta según el signo; una coordenada enorme desborda el
cast.

**Test que lo fija:** tabla exacta de `snap_subpixel` (coordenada en píxeles →
subpíxel entero, con redondeo half-away-from-zero):

| Entrada | Salida |
|---|---:|
| `0.0` | `0` |
| `0.5 / 256.0` | `1` |
| `2.5 / 256.0` | `3` |
| `-0.5 / 256.0` | `-1` |
| `-2.5 / 256.0` | `-3` |
| `0.5` | `128` |
| `639.999` | `163840` |
| `1e9` | `MAX_SUBPIXEL_COORD` |
| `-1e9` | `-MAX_SUBPIXEL_COORD` |

Más dos casos dirigidos: un triángulo con vértices en coordenadas exactas de
píxel (sin empates) da la máscara esperada a mano; un vértice `NaN`/infinito
rechaza el triángulo entero (`0` píxeles, `clamped == true`).

### 3.3 Overflow de punto fijo

**Fallo probable:** edge function en i64 que desborda con coordenadas grandes
(trap en dev y en release con `--guard`, o resultado incorrecto si alguien usa
`@overflow(wrap)`).

**Test que lo fija:**
- `MAX_SUBPIXEL_COORD = 2^26`; un triángulo con vértices en
  `(-2^26,-2^26)`, `(2^26,-2^26)`, `(0,2^26)` se rasteriza sin trap y con
  cobertura > 0; el valor absoluto de cada edge es `≤ 2^56`.
- Test de la cota analítica (privado, mismo paquete): para coordenadas acotadas
  por `C`, `|edge| ≤ 8·C² = 2^55`; el test afirma `≤ 2^56`.
- `RenderTarget` con `width > 16384` o `height > 16384` falla con
  `RenderError.InvalidTarget`; no se multiplica antes de validar.
- La suite de goldens se ejecuta también con `blood test ... --release --guard`.

### 3.4 Determinismo entre `--dev` y `--release`

**Fallo probable:** FMA contraído, reasociación por autovectorización, overflow
que envuelve en un modo y trapa en otro, o una trascendente distinta según
optimización.

**Test que lo fija:**
- El hash BLAKE3 del triángulo y del cubo indexado es **idéntico** en
  `--dev`, `--release` y `--release --guard`; `tools/ai-gates.sh goldens`
  ejecuta las tres variantes.
- La tabla ULP de `mathdet` se evalúa con los mismos bits esperados en ambos
  modos.
- Un grep revisado (no un script nuevo) no encuentra `fma(` ni `@overflow(wrap)`
  en `mathdet`, `render` ni `render.cpu`.

### 3.5 Uso tras `finish`

**Fallo probable:** reutilizar un frame ya terminado, o dejar un frame en medio
de un pass; con tokens lineales el uso directo no compila, pero el estado
envenenado sí puede colarse en runtime.

**Test que lo fija:**
- `Frame`, `EncodedFrame` y `Submitted` son `linear struct`: usar un token tras
  `finish`/`abort`/`submit`/`present` es un error **de compilación**
  (`linear_not_consumed`/valor movido). Es una garantía del tipo, no un test
  runtime; el brief no añade un arnés de compile-fail (YAGNI).
- Runtime del estado envenenado: tras un segundo `begin_pass` sin `end_pass`,
  el error exacto es `RenderError.PassOpen`; `finish` sobre ese frame devuelve
  `RenderError.FramePoisoned`; `abort` sí termina y `CpuTape.live_frames()`
  vuelve a **0**.
- `end_pass` sin pass abierto → `RenderError.NoPass`; el frame queda envenenado
  y solo `abort` lo cierra.

---

## 4 · Alcance

### 4.1 Dentro (M3)

- Rasterizador software mínimo de un triángulo, doble cara, sobre un
  `Framebuffer` RGBA8 + depth f32: viewport transform, snapping a subpíxel de 8
  bits, edge functions en i64, fill rule top-left, depth test `LessEqual`,
  interpolación afín y shader trivial de vértice/fragmento.
- Contrato `Renderer` backend-agnóstico: `Frame` lineal, passes, `finish`,
  `abort`, `submit`, `wait`, `read_pixels`, `present`, `FrameStats` y errores
  tipados; capa CPU en `render.cpu` con inspección `CpuTape`.
- `mathdet`: `exp`, `log`, `pow`, `sin`, `cos` f32 con tabla ULP documentada y
  helper de distancia ULP.
- Función única de encode sRGB y su test de doble codificación.
- Volcado PNG y hash BLAKE3 del framebuffer en `testing`; goldens de triángulo y
  cubo indexado.
- `AGENTS.md` de los paquetes nuevos, docs de determinismo/layouts/errores y
  gates de `ai-gates.sh` (`goldens` y `no-gpu`) actualizados.

### 4.2 Fuera (M4+)

- Clipping homogéneo completo (6 planos, near plane), interpolación
  perspectiva-correcta, depth en window space con `w`, backface culling real.
- Texturas, sampler, mips, blending, alpha test, orden de transparentes.
- `RenderList`, `DrawItem`, orden por pass/`render_order`/clave de 64 bits,
  radix sort, frustum culling y escena canónica.
- Materiales y `ShadingModel`; líneas, puntos, sprites y helpers.
- Tiles, early-Z, SIMD, SSAA/MSAA, sombras y paralelismo (M5).
- Backend GPU, WebGPU/WebGL2, `GpuResources`, `LeaseTracker` y present real
  (M7/M8).
- `FramePipeline.step(dt)` (M10): M3 solo tiene el ciclo `Frame` del `Renderer`,
  sin reloj real ni timestep.

### 4.3 No-objectives de calidad

- No se persigue velocidad de producción en M3; se persigue corrección
  determinista y el presupuesto de 33 ms con 10k triángulos.
- No se emula MSAA: `samples = 1`; SSAA es M5.
- No se optimiza el rasterizador con SIMD: la variante escalar es la referencia
  obligatoria de M5.

---

## 5 · Entregables

### 5.1 `cherry3d.core`: `mathdet`

Ficheros:

- `pkg/cherry3d/core/mathdet.blood`
- `pkg/cherry3d/core/mathdet_tests.blood`
- Actualización de `pkg/cherry3d/core/AGENTS.md` (API e invariantes de mathdet).

Requisitos:

- Implementación propia de `exp`, `log`, `pow`, `sin`, `cos` en f32; prohibido
  llamar a `std.f32.exp/sin/cos/pow/log*` desde la implementación (el oráculo
  de tests sí puede usar las versiones f64 de `std`).
- Reducción de rango acotada y polinomios con coeficientes constantes; sin FMA
  y sin `@overflow(wrap)`.
- Tabla ULP en `docs/determinism.md` con columnas `fn | dominio | muestras | max
  ULP medido | techo ULP` y estos techos iniciales:

| Función | Dominio de la tabla | Techo ULP |
|---|---|---:|
| `exp` | `[-87.0, 88.0]` | 2 |
| `log` | `[2^-126, 3.4e38]` | 2 |
| `pow` | `x ∈ [2^-126, 3.4e38]`, `y ∈ [-16, 16]` | 4 |
| `sin` | `[-2π, 2π]` | 2 |
| `cos` | `[-2π, 2π]` | 2 |

  Fuera del dominio de la tabla el resultado sigue siendo determinista pero no
  tiene garantía ULP; se documenta.
- Casos especiales documentados y testeados: `exp(0) == 1`, `log(1) == +0`,
  `sin(0) == +0`, `cos(0) == 1`, `pow(x, 0) == 1`, `pow(1, y) == 1`,
  `pow(-2, 3) == -8`, `pow(-2, 0.5)` es NaN, `log(0) == -inf`,
  `log(+inf) == +inf`, `log(x < 0)` es NaN, `exp(-inf) == 0`,
  `exp(+inf) == +inf`, NaN se propaga como NaN.
- `ulp_distance(a, b)` con la definición de §7.0.

### 5.2 `cherry3d.render`: contrato

Ficheros:

- `pkg/cherry3d/render/package.blood` (sin deps de host; `math` cuando lo
  necesite).
- `pkg/cherry3d/render/target.blood` (`RenderTarget`, `Viewport`, `ReadRect`,
  formatos y constantes).
- `pkg/cherry3d/render/frame.blood` (`Frame`, `EncodedFrame`, `Submitted`,
  `FrameDesc`, `PassDesc`, `Renderer`).
- `pkg/cherry3d/render/stats.blood` (`FrameStats`, `PassStats`).
- `pkg/cherry3d/render/error.blood` (`RenderError`, `b3d_id`, `describe`).
- `pkg/cherry3d/render/frame_tests.blood` y `error_tests.blood` (tipos,
  `size_of`, códigos B3D; la semántica con backend se prueba en `render.cpu`).
- `pkg/cherry3d/render/AGENTS.md` (≤ 200 líneas).

Frontera: no nombra `render.cpu`, `gpu`, `std.sys` ni `ui`. `Renderer` es un
servicio y el estado lo aporta la capa que lo provee.

### 5.3 `cherry3d.render.cpu`: rasterizador y capa CPU

Ficheros:

- `pkg/cherry3d/render/cpu/package.blood` con deps
  `cherry3d.render` (`.Path { path: ".." }`), `cherry3d.core`
  (`.Path { path: "../../core" }`) y test_dep `verify`.
- `framebuffer.blood`: `ColorBuffer`, `DepthBuffer`, `Framebuffer` y lectura de
  rect.
- `raster.blood`: `Vertex`, `ScreenVertex`, `RasterState`, `RasterStats`,
  `shade_vertex`, `snap_subpixel`, edge functions, fill rule y
  `raster_triangle`.
- `color.blood`: `srgb_encode`, `srgb_decode`, `srgb_encode_u8`, `encode_rgba8`.
- `shade.blood`: `Fragment` y `shade_fragment` trivial.
- `renderer.blood`: `CpuTape`, `CpuRenderer` y su estado (`Shared<Mutex<...>>`),
  implementando `cherry3d.render.Renderer`.
- Tests: `raster_tests.blood` (snapping, fill, viewport, depth, overflow,
  interpolación), `raster_property_tests.blood` (10k triángulos),
  `frame_tests.blood` (ciclo lineal, poison, readback, 0 allocs), `brdf_tests.blood`
  (tabla ULP) y `raster_bench_tests.blood` (`bench_raster_640x360_10k`).
- `pkg/cherry3d/render/cpu/AGENTS.md` (≤ 200 líneas).

El rasterizador es total: no falla; valida/clampa y devuelve contadores. Los
errores tipados viven en el contrato (`RenderError`).

### 5.4 `cherry3d.testing`: PNG y hash

Ficheros:

- `pkg/cherry3d/testing/frame_golden.blood`:
  `Golden.from_framebuffer`, `Golden.hash`, `hash_framebuffer`.
- `pkg/cherry3d/testing/frame_golden_tests.blood`: fixtures de triángulo y cubo
  indexado, 100 ejecuciones, comparación PNG y hash, y `--dev/--release`.
- `pkg/cherry3d/testing/goldens/m3_triangle.png` y
  `pkg/cherry3d/testing/goldens/m3_cube.png` (RGBA8 lógico; el encoder puede
  emitir RGB si todo alfa es 255, y el comparador lo acepta, invariante ya
  documentada).
- Actualización de `pkg/cherry3d/testing/package.blood` (dep de
  `cherry3d.render.cpu`) y de su `AGENTS.md` (frontera `std.sys` solo en tests
  que leen fixtures bajo `provide { std.sys.Host }`).

No se duplica el rasterizador aquí: `testing` consume el símbolo público de
`render.cpu` y compara píxeles.

### 5.5 Docs, gates y presupuestos

- `docs/determinism.md`: tabla ULP de mathdet, regla de snapping/fill/depth y
  política de hash por target.
- `docs/layouts.md`: filas de `Frame` (8 B), `EncodedFrame` (8 B), `Submitted`
  (8 B), `RenderTarget` (≤ 32 B), `Viewport` (16 B), `ReadRect` (16 B),
  `ClearValue` (20 B), `PassDesc` (≤ 64 B), `Vertex` (≤ 32 B), `Fragment`
  (≤ 32 B) y `Framebuffer` (overhead constante medido). Estados `open` hasta
  M8 salvo los tokens, que se congelan en 8 B.
- `docs/errors.md`: los códigos `B3D` de `RenderError`, con causa, sugerencia,
  primer hito y test.
- `docs/packages.md`: regenerado con `tools/gen-packages.sh` (sin diff).
- `bench/calibration.md`: acta con la medición de M3 (10k triángulos, 640×360,
  p50/p95/p99) y el paso de `B-ALLOC-HOT` a `calibrado` si se mide 0/0.
- `bench/budgets.blood`: `B-ALLOC-HOT` a `.Calibrado` con la medición; el resto
  sin tocar.
- `tools/ai-gates.sh`: `goldens` ejecuta los tests golden en `--dev`,
  `--release` y `--release --guard`; `no-gpu` reutiliza esos pasos.
- `AGENTS.md` raíz: actualizar el mapa de `pkg/cherry3d/` y la tabla de paquetes
  con `render` y `render/cpu`, manteniendo ≤ 300 líneas.
- `size-budget.json`: **sin cambio**; `render.cpu` no entra en el bundle wasm
  mínimo. El gate `size` se ejecuta y se publica.

---

## 6 · Firmas exactas

Solo se listan los campos y funciones públicas; los cuerpos, los campos privados
de estado y los helpers privados son libres. Doc comments en inglés (código);
la prosa del brief, en español.

### 6.1 `Framebuffer` · `cherry3d.render.cpu`

```blood
namespace cherry3d.render.cpu

/// Tightly packed RGBA8 color attachment, row-major, top-left origin.
/// RGB is sRGB-encoded on write; alpha is linear.
pub struct ColorBuffer { priv width: u32, priv height: u32, priv pixels: Vec<u8> }

/// Tightly packed f32 depth attachment in [0, 1] (ZO), row-major,
/// top-left origin. Cleared to 1.0.
pub struct DepthBuffer { priv width: u32, priv height: u32, priv values: Vec<f32> }

/// CPU render target: color and depth share width and height.
pub struct Framebuffer { priv color: ColorBuffer, priv depth: DepthBuffer }

pub fn ColorBuffer.new(width: u32, height: u32) -> ColorBuffer fails { cherry3d.render.RenderError }
pub fn ColorBuffer.width(c: ColorBuffer) -> u32
pub fn ColorBuffer.height(c: ColorBuffer) -> u32
pub fn ColorBuffer.bytes(c: ColorBuffer) -> u64
pub fn ColorBuffer.pixels(c: ColorBuffer) -> [u8]
pub fn ColorBuffer.clear(mut c: ColorBuffer, rgba: [f32; 4])

pub fn DepthBuffer.new(width: u32, height: u32) -> DepthBuffer fails { cherry3d.render.RenderError }
pub fn DepthBuffer.width(d: DepthBuffer) -> u32
pub fn DepthBuffer.height(d: DepthBuffer) -> u32
pub fn DepthBuffer.bytes(d: DepthBuffer) -> u64
pub fn DepthBuffer.values(d: DepthBuffer) -> [f32]
pub fn DepthBuffer.clear(mut d: DepthBuffer, value: f32) requires value >= 0.0f32 && value <= 1.0f32

pub fn Framebuffer.new(width: u32, height: u32) -> Framebuffer fails { cherry3d.render.RenderError }
pub fn Framebuffer.from_target(t: cherry3d.render.RenderTarget) -> Framebuffer fails { cherry3d.render.RenderError }
pub fn Framebuffer.width(f: Framebuffer) -> u32
pub fn Framebuffer.height(f: Framebuffer) -> u32
/// Pixel bytes only: w*h*4 (color) + w*h*4 (depth).
pub fn Framebuffer.pixel_bytes(f: Framebuffer) -> u64
/// std.mem.size_of<Framebuffer>(): the constant overhead.
pub fn Framebuffer.overhead_bytes() -> u64
pub fn Framebuffer.pixels(f: Framebuffer) -> [u8]
pub fn Framebuffer.depth_values(f: Framebuffer) -> [f32]
pub fn Framebuffer.clear(mut f: Framebuffer, rgba: [f32; 4], depth: f32)
    requires depth >= 0.0f32 && depth <= 1.0f32
/// Copies a validated rect, row by row, tightly packed. Returns bytes written.
/// Precondition: rect fits in `f` and `dst.len() >= rect.byte_count()`; the
/// Renderer validates both before calling.
pub fn Framebuffer.read_pixels(f: Framebuffer, rect: cherry3d.render.ReadRect, mut dst: [u8]) -> u64
```

### 6.2 `RenderTarget` · `cherry3d.render`

```blood
namespace cherry3d.render

/// Sub-pixel precision: window positions snap to 1/256 px.
pub const SUBPIXEL_BITS: u32 = 8u32
/// Fixed-point units per pixel.
pub const SUBPIXEL_UNITS: i64 = 256i64
/// Guard-band bound in sub-pixel units (±262144 px). Keeps every i64 edge
/// below 2^56, so no edge can overflow.
pub const MAX_SUBPIXEL_COORD: i64 = 67_108_864i64
/// Largest supported target width or height.
pub const MAX_TARGET_DIM: u32 = 16_384u32
/// Id of the frame's default color+depth target.
pub const DEFAULT_TARGET: u32 = 0u32

@derive(Copy, Eq, Show)
pub enum PixelFormat { Rgba8Srgb }

@derive(Copy, Eq, Show)
pub enum DepthFormat { Depth32Float }

/// Descriptor of a color+depth attachment set. M3 only uses id 0.
@derive(Copy, Eq, Show)
pub struct RenderTarget {
    pub id: u32,
    pub width: u32,
    pub height: u32,
    pub color: PixelFormat,
    pub depth: DepthFormat,
    pub samples: u32,
}
pub fn RenderTarget.default(width: u32, height: u32) -> RenderTarget
/// width/height in 1..=MAX_TARGET_DIM, samples == 1.
pub fn RenderTarget.is_valid(t: RenderTarget) -> bool
/// Color bytes only (w*h*4); 0 if the target is invalid.
pub fn RenderTarget.pixel_bytes(t: RenderTarget) -> u64
```

### 6.3 `Frame` · `cherry3d.render`

```blood
/// Linear token for a frame being encoded. Consumed exactly once by
/// Renderer.finish or Renderer.abort.
pub linear struct Frame { priv id: u64 }

/// Linear token for a finished frame. Consumed by Renderer.submit or
/// Renderer.discard.
pub linear struct EncodedFrame { priv id: u64 }

/// Linear token for a submitted frame. Consumed by Renderer.present;
/// Renderer.wait and Renderer.read_pixels only borrow it.
pub linear struct Submitted { priv id: u64 }

pub fn Frame.id(f: Frame) -> u64
pub fn EncodedFrame.id(e: EncodedFrame) -> u64
pub fn Submitted.id(s: Submitted) -> u64

/// Constructors for Renderer implementations. Ids are opaque and validated
/// lazily: a stale or forged id fails with RenderError.UnknownFrame.
pub fn Frame.from_id(id: u64) -> Frame
pub fn EncodedFrame.from_id(id: u64) -> EncodedFrame
pub fn Submitted.from_id(id: u64) -> Submitted

/// Consumes the token and returns its id. For Renderer implementations.
pub fn Frame.take(move f: Frame) -> u64
pub fn EncodedFrame.take(move e: EncodedFrame) -> u64
pub fn Submitted.take(move s: Submitted) -> u64
```

Semántica lineal (contrato, no método). Las operaciones no son métodos del
token: viven en el servicio `Renderer` (`Renderer.finish(frame)`), como
`Gpu.*` en el resto del proyecto, para que cada backend las implemente.

- `Frame`: `begin_pass`/`end_pass` lo prestan con `mut`; `finish` o `abort` lo
  consumen. Un error en una operación prestada lo deja **envenenado**: `finish`
  devuelve `FramePoisoned` y solo `abort` lo cierra. `abort` siempre termina
  (idempotente ante ids desconocidos).
- `EncodedFrame`: `stats` lo presta; `submit` o `discard` lo consumen.
- `Submitted`: `wait` lo marca esperado; `read_pixels` exige esa espera;
  `present` lo consume. `present` no exige `wait`.
- Un token no cruza `provide` scopes; los ids son locales al scope del
  `Renderer` (misma regla que los handles de `Gpu`).
- `read_pixels` nunca se llama en el bucle de frame: solo capturas y tests
  (`B-READBACK` = 0 en régimen estable).

### 6.4 `Renderer` · `cherry3d.render`

```blood
/// Backend-agnostic frame encoder. The implementation owns the state; the
/// tokens are linear and scope-local.
pub service Renderer {
    fn begin_frame(desc: FrameDesc) -> Frame fails { RenderError }
    fn begin_pass(mut frame: Frame, desc: PassDesc) -> u32 fails { RenderError }
    fn end_pass(mut frame: Frame) fails { RenderError }
    fn finish(move frame: Frame) -> EncodedFrame fails { RenderError }
    fn abort(move frame: Frame)
    fn stats(frame: EncodedFrame, mut out: FrameStats)
    fn submit(move encoded: EncodedFrame) -> Submitted fails { RenderError }
    fn discard(move encoded: EncodedFrame)
    fn wait(mut submitted: Submitted) fails { RenderError }
    fn read_pixels(submitted: Submitted, mut dst: [u8], rect: ReadRect, format: PixelFormat) -> u64 fails { RenderError }
    fn present(move submitted: Submitted)
}
```

Reglas de la firma:

- `finish` consume el `Frame` incluso si falla; por eso el camino recomendado
  ante un frame envenenado es `abort`, no `finish`. `submit` consume el
  `EncodedFrame` incluso si falla: el layer libera el frame antes de devolver el
  error.
- `begin_pass` devuelve el id de pass (0, 1, …) y solo puede haber un pass
  abierto a la vez.
- `read_pixels` solo sobre un `Submitted` ya `wait`eado; devuelve bytes
  escritos. `format` debe ser el formato del target (M3: `Rgba8Srgb`).
- `stats` rellena `out` sin asignar si `out.per_pass` tiene capacidad
  suficiente; el llamador la reserva una vez.
- `abort`, `discard` y `present` no fallan: liberan el recurso y no dejan
  handles vivos.

### 6.5 `FrameDesc` · `cherry3d.render`

```blood
/// Description of one frame's attachments.
@derive(Copy, Eq, Show)
pub struct FrameDesc {
    pub target: RenderTarget,
}

pub fn FrameDesc.new(target: RenderTarget) -> FrameDesc
pub fn FrameDesc.default(width: u32, height: u32) -> FrameDesc
```

### 6.6 `PassDesc` · `cherry3d.render`

```blood
@derive(Copy, Eq, Show)
pub enum LoadOp { Load, Clear }

@derive(Copy, Eq, Show)
pub enum StoreOp { Store, Discard }

/// Attachment clear values. Color is linear RGBA; depth is in [0, 1].
@derive(Copy, Show)
pub struct ClearValue {
    pub color: [f32; 4],
    pub depth: f32,
}

@derive(Copy, Eq, Show)
pub struct Viewport {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// One pass over a target.
@derive(Copy, Show)
pub struct PassDesc {
    pub target: RenderTarget,
    pub viewport: Viewport,
    pub load: LoadOp,
    pub store: StoreOp,
    pub clear: ClearValue,
}

pub fn ClearValue.default() -> ClearValue
pub fn Viewport.full(target: RenderTarget) -> Viewport
pub fn PassDesc.default(target: RenderTarget) -> PassDesc
```

Semántica:

- `LoadOp.Clear` limpia el target **completo** (no solo el viewport), como
  WebGPU; el viewport afecta a los draws (M4) y al rasterizador.
- El primer pass de un frame debe ser `Clear`; `Load` sin contenido previo
  falla con `NothingToLoad`.
- `StoreOp.Discard` marca el target como descartado: un `read_pixels` posterior
  falla con `TargetDiscarded`.
- `clear.depth` fuera de `[0,1]` → `InvalidClear`.

### 6.7 `FrameStats` · `cherry3d.render`

```blood
@derive(Copy, Eq, Show)
pub struct PassStats {
    pub index: u32,
    pub cpu_ns: u64,
    pub draws: u32,
    pub triangles: u64,
}

/// Per-frame counters. Field order mirrors roadmap §2.4.
@derive(Eq, Show)
pub struct FrameStats {
    pub cpu_ns: u64,
    pub gpu_ns: u64,
    pub per_pass: Vec<PassStats>,
    pub draws: u32,
    pub triangles: u64,
    pub passes: u32,
    pub pipeline_switches: u32,
    pub bind_group_binds: u32,
    pub encoders: u32,
    pub bytes_uploaded: u64,
    pub command_buffer_bytes: u64,
    pub readbacks: u32,
}

pub fn FrameStats.new(passes_capacity: u64) -> FrameStats
pub fn FrameStats.reset(mut s: FrameStats)
```

En M3: `gpu_ns = 0`, `draws = 0`, `triangles = 0`, `pipeline_switches = 0`,
`bind_group_binds = 0`, `bytes_uploaded = 0`, `command_buffer_bytes = 0` (los
rellena M4/M7); `passes` y `per_pass` cuentan los `end_pass`; `encoders = 1` tras
`finish`; `readbacks` cuenta las llamadas a `read_pixels`; `cpu_ns` se mide con
`std.perf.now_ns` entre `begin_frame` y `finish`.

### 6.8 `ReadRect` · `cherry3d.render`

```blood
/// Tightly packed rectangle in target pixels, top-left origin.
@derive(Copy, Eq, Show)
pub struct ReadRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// None if width/height are 0 or x+width / y+height overflow u32.
pub fn ReadRect.new(x: u32, y: u32, width: u32, height: u32) -> Option<ReadRect>
pub fn ReadRect.full(target: RenderTarget) -> ReadRect
pub fn ReadRect.pixel_count(r: ReadRect) -> u64
pub fn ReadRect.byte_count(r: ReadRect) -> u64
```

### 6.9 Soporte del contrato

`RenderError` (en `cherry3d.render.error`) hace alcanzable cada fallo del
contrato:

```blood
@derive(Copy, Eq, Show)
pub enum RenderError {
    UnknownFrame { id: u64 },
    FramePoisoned,
    PassOpen,
    NoPass,
    InvalidTarget { width: u32, height: u32, samples: u32 },
    UnsupportedTarget { id: u32 },
    InvalidViewport { x: u32, y: u32, width: u32, height: u32 },
    TargetMismatch { expected: u32, actual: u32 },
    InvalidClear,
    NothingToLoad,
    InvalidReadRect { x: u32, y: u32, width: u32, height: u32 },
    DestinationTooSmall { needed: u64, actual: u64 },
    NotWaited,
    TargetDiscarded,
}
pub fn RenderError.b3d_id(e: RenderError) -> str
pub fn RenderError.describe(e: RenderError, mut out: std.bytes.Bytes)
```

Cada variante recibe un `B3D-XXXX` propio y consecutivo desde `B3D-0005`, con
fila en `docs/errors.md` y test que lo afirma. Si un hito posterior añade una
variante, usa el siguiente código libre; no se reutiliza ninguno.

`CpuTape`, el servicio de inspección que el layer provee junto a `Renderer`:

```blood
/// Test-visible counters and last stats of the CPU renderer in this
/// provide scope.
pub service CpuTape {
    fn live_frames() -> u64
    fn pooled_targets() -> u64
    fn pixel_bytes() -> u64
    fn last_stats() -> cherry3d.render.FrameStats
}

/// The roadmap's Renderer.Cpu layer: software reference backend.
pub layer cherry3d.render.Renderer.Cpu(): cherry3d.render.Renderer, CpuTape
```

`live_frames` cuenta tokens vivos (encoding, finished o submitted);
`pooled_targets` cuenta framebuffers retenidos para reutilizar;
`pixel_bytes` es la suma de bytes de color+depth de esos framebuffers.
`provide { cherry3d.render.Renderer.Cpu }` provee los dos servicios.

### 6.10 API del rasterizador y del color · `cherry3d.render.cpu`

```blood
namespace cherry3d.render.cpu

/// Input vertex in NDC (x, y in [-1, 1], z in [0, 1]) with linear RGBA.
@derive(Copy, Show)
pub struct Vertex { pub position: [f32; 3], pub color: [f32; 4] }

/// Output of the trivial vertex stage: window-space f64 position.
@derive(Copy, Show)
pub struct ScreenVertex { pub x: f64, pub y: f64, pub z: f64, pub color: [f32; 4] }

/// Input of the trivial fragment stage.
@derive(Copy, Show)
pub struct Fragment { pub x: u32, pub y: u32, pub depth: f32, pub color: [f32; 4] }

@derive(Copy, Show)
pub struct RasterState {
    pub viewport: cherry3d.render.Viewport,
    pub depth_test: bool,
    pub depth_write: bool,
}

@derive(Copy, Eq, Show)
pub struct RasterStats {
    pub covered: u64,
    pub shaded: u64,
    pub depth_rejected: u64,
    pub clamped: bool,
}

pub fn RasterState.new(viewport: cherry3d.render.Viewport) -> RasterState
pub fn shade_vertex(v: Vertex, viewport: cherry3d.render.Viewport) -> ScreenVertex
pub fn shade_fragment(f: Fragment) -> [f32; 4]
pub fn raster_triangle(mut fb: Framebuffer, state: RasterState, v0: Vertex, v1: Vertex, v2: Vertex) -> RasterStats

pub fn srgb_encode(x: f32) -> f32
pub fn srgb_decode(x: f32) -> f32
pub fn srgb_encode_u8(x: f32) -> u8
pub fn encode_rgba8(rgba: [f32; 4]) -> [u8; 4]
```

`RasterState.new` activa `depth_test` y `depth_write`. `snap_subpixel`,
`edge` e `is_top_left` son helpers privados del mismo paquete, testeados
directamente desde `raster_tests.blood`.

### 6.11 `mathdet` · `cherry3d.core`

```blood
namespace cherry3d.core

pub fn mathdet.exp(x: f32) -> f32
pub fn mathdet.log(x: f32) -> f32
pub fn mathdet.pow(x: f32, y: f32) -> f32
pub fn mathdet.sin(x: f32) -> f32
pub fn mathdet.cos(x: f32) -> f32
/// Order-preserving ULP distance; NaN vs NaN and +0 vs -0 are 0.
pub fn mathdet.ulp_distance(a: f32, b: f32) -> u32
```

---

## 7 · Algoritmo

Solo lo que la firma no determina. Las reglas son normativas: si una
implementación se desvía, el golden cambia y hay que justificarlo.

### 7.0 ULP

`ulp_distance(a, b)` mapea cada f32 a un entero ordenado:
`bits = std.f32.to_bits(x)`; si el bit de signo es 0, `key = bits ^ 0x8000_0000`,
si no `key = !bits`; devuelve `|key(a) - key(b)|` como u32. Casos especiales:
dos NaN → 0; `+0` y `-0` → 0; infinitos del mismo signo → 0. No se comparan NaN
con número finito en las tablas.

### 7.1 Viewport y snapping

Con `p = [x, y, z]` en NDC (M3 recibe NDC ya dividido, sin cámara ni `w`):

```text
wx = (x * 0.5 + 0.5) * viewport.width  + viewport.x   // f64
wy = (0.5 - y * 0.5) * viewport.height + viewport.y   // f64, Y-down
wz = z                                              // f64, [0, 1]
```

Orden de evaluación fijado: primero `x * 0.5`, luego `+ 0.5`, luego el producto
por el ancho, luego la suma del offset (ídem para `y`). Nada de FMA.

`snap_subpixel(v: f64) -> Snap { value: i64, clamped: bool }`:

```text
s = v * 256.0
si s no es finito: value = 0, clamped = true
si s >= MAX_SUBPIXEL_COORD: value = MAX_SUBPIXEL_COORD, clamped = true
si s <= -MAX_SUBPIXEL_COORD: value = -MAX_SUBPIXEL_COORD, clamped = true
si no: value = half_away_from_zero(s), clamped = false
```

`half_away_from_zero(s) = if s >= 0 { floor(s + 0.5) } else { ceil(s - 0.5) }`,
con `std.f64.floor`/`std.f64.ceil` y conversión a i64 solo tras el clamp. El
redondeo es **half away from zero**, no half-even ni truncado.

Si `x` o `y` del vértice no es finito, el triángulo se rechaza entero:
`RasterStats` a cero y `clamped = true`. `z` no finito se rechaza por píxel en el
test de profundidad.

### 7.2 Edge functions y orientación

Con vértices ya snapped `v0, v1, v2` en subpíxeles (i64):

```text
area2 = edge(v0, v1, v2)
if area2 < 0: swap(v1, v2)      // incluidos sus atributos
if area2 == 0: return zero stats
```

`edge(a, b, p) = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)` en i64
exacto. Para el píxel `(px, py)`, centro fijo `(px*256 + 128, py*256 + 128)`.
Los tres edges por píxel son `e0 = edge(v1, v2, p)`,
`e1 = edge(v2, v0, p)`, `e2 = edge(v0, v1, p)`; con área positiva, interior es
`e0 ≥ 0 ∧ e1 ≥ 0 ∧ e2 ≥ 0` con la regla de borde de §7.3.

El recorrido del bbox actualiza los edges de forma incremental en i64
(`e -= dy` al avanzar x, `e += dx` al avanzar y); la aritmética es exacta y no
se acumula en f32/f64.

### 7.3 Fill rule top-left

Para una edge dirigida `a → b` con `dx = b.x - a.x`, `dy = b.y - a.y`:

```text
is_top_left(dx, dy) = (dy < 0) || (dy == 0 && dx > 0)
include(e, dx, dy) = (e > 0) || (e == 0 && is_top_left(dx, dy))
```

Un píxel está cubierto si `include(e0) && include(e1) && include(e2)`. El
ancla de §3.1 (10/6/16) demuestra la orientación Y-down.

### 7.4 Bbox, scissor y guard band

```text
min_px = floor_div_256(min(v.x))   // floor division, también para negativos
max_px = floor_div_256(max(v.x))
x0 = max(min_px, viewport.x) ; x1 = min(max_px, viewport.x + viewport.width - 1)
y0 = max(min_py, viewport.y) ; y1 = min(max_py, viewport.y + viewport.height - 1)
if x0 > x1 || y0 > y1: return zero stats
```

`floor_div_256(v) = if v >= 0 { v / 256 } else { -(((-v) + 255) / 256) }`. El
bbox se recorta al viewport; el viewport ya está validado dentro del target.

El guard band `±MAX_SUBPIXEL_COORD` es la única "clipping" de M3: un triángulo
con vértices fuera de él se clampa y puede quedar mal recortado; M4 introduce el
clipping homogéneo real. Los tests de M3 usan triángulos dentro del guard.

### 7.5 Profundidad

Para cada píxel cubierto:

```text
z = ((l0 * z0) + (l1 * z1)) + (l2 * z2)   // f64, orden explícito
zf = z.to_f32()
if !zf.is_finite() || zf < 0.0f32 || zf > 1.0f32: depth_rejected += 1; continue
if depth_test && !(zf <= stored): depth_rejected += 1; continue
if depth_write: stored = zf
shade
```

`LessEqual` exacto: `z == stored` pasa y escribe (el último gana). El clear de
depth es `1.0`, así que `z = 1.0` pasa contra el clear. `depth_test == false`
implica ni test ni escritura de profundidad.

### 7.6 Interpolación afín

```text
inv_area = 1.0 / area2.to_f64()
l0 = e0.to_f64() * inv_area
l1 = e1.to_f64() * inv_area
l2 = e2.to_f64() * inv_area
```

Si `a0 == a1 && a1 == a2`, el atributo interpolado es `a0` exacto (atajo para
atributos planos: profundidad y color constante no dependen del redondeo de las
barycentrics). Si no:

```text
a = ((l0 * a0) + (l1 * a1)) + (l2 * a2)   // f64, paréntesis explícitos
```

y se estrecha a f32 **una vez** por atributo antes de `shade_fragment`. No hay
corrección de perspectiva en M3 (lo es M4): `w` no existe en esta etapa.

### 7.7 Color y sRGB

El shader trivial `shade_fragment(f) = f.color` (f32 lineal). Al escribir:

```text
encode_rgba8(c):
    r = srgb_encode_u8(c[0]); g = srgb_encode_u8(c[1]); b = srgb_encode_u8(c[2])
    a = linear_u8(c[3])
srgb_encode(x):
    v = clamp(x, 0, 1)
    if v <= 0.0031308: 12.92 * v
    else: 1.055 * mathdet.pow(v, 1.0 / 2.4) - 0.055
srgb_encode_u8(x):
    s = clamp(srgb_encode(x), 0, 1) * 255.0
    floor(s + 0.5).to_u8()      // half-up
linear_u8(x):
    floor(clamp(x, 0, 1) * 255.0 + 0.5).to_u8()
```

`srgb_decode(x)` (para tests) usa la inversa: `x / 12.92` si
`x <= 0.04045`, si no `mathdet.pow((x + 0.055) / 1.055, 2.4)`.

### 7.8 Estado lineal del Frame

```text
Encoding --begin_pass--> InPass --end_pass--> Encoding
Encoding --finish--> Finished(EncodedFrame)
Encoding --abort--> Dead
InPass --error--> Poisoned
Poisoned --abort--> Dead
Poisoned --finish--> error FramePoisoned (consume)
Finished --submit--> Submitted
Finished --discard--> Dead
Submitted --wait--> Submitted(waited)
Submitted --present--> Dead
```

No hay transición hacia atrás. `begin_pass`/`end_pass` sobre `Poisoned` también
devuelven `FramePoisoned`. `finish` con un pass abierto devuelve `PassOpen` y
consume el frame. Un error nunca deja un recurso vivo: los tests de `CpuTape`
lo afirman.

### 7.9 Cota de overflow (prueba)

Para coordenadas en `[-C, C]` con `C = 2^26`: cada delta `≤ 2C = 2^27`;
cada producto `≤ 2^54`; la diferencia de dos productos `≤ 2^55`. Por tanto
`|edge| ≤ 2^55 < 2^63 - 1` y no hay overflow en i64. `MAX_TARGET_DIM = 2^14`
implica coordenadas de viewport `≤ 2^22` en subpíxeles, muy por debajo de `C`.
El test de §3.3 fija `≤ 2^56` con margen.

---

## 8 · Tests exigidos

Nombres orientativos; el assert es el contrato.

### 8.1 Propiedad de 10 000 triángulos

`pkg/cherry3d/render/cpu/raster_property_tests.blood`:

```text
TrialOptions { seed: 0xB1D3_0003u64, trials: 10_000u64, name: "raster watertight" }
verify.property(options, { mut t =>
    // 32x32 framebuffer, viewport full, color constante [1,1,1,1], clear [0,0,0,1]
    // v0, v1, v2: x,y en [0, 32*256] subpíxeles dibujados con t.int_span; z = 0.5
    // si v1 == v0: v1.x += 1
    // si area2 == 0: if v1.y == v0.y { v2.y += 1 } else { v2.x += 1 }  // área != 0
    // P = ((v0 + v1 + v2) / 3) estrechado a f32 una vez
    // mask_original: clear color+depth; rasterizar (v0,v1,v2); copiar máscara de píxeles != clear
    // count[1024]: por cada subtriángulo: clear color+depth; rasterizar; incrementar count por píxel cubierto
    // si tras el snapping algún subtriángulo tiene area2 == 0:
    //     skipped += 1 y el trial termina con true (triángulo casi plano: no aporta)
    // si no: devolver max(count) <= 1  &&  para todo píxel: (count[i] > 0) == mask_original[i]
})
assert skipped <= 10u64   // los casos casi planos son < 0,1 % y se reportan
```

Asserts exactos: `max(count) <= 1` (ningún píxel sombreado dos veces, tampoco en
bordes compartidos) y `(count[i] > 0) == mask_original[i]` para los 1024 píxeles
(sin huecos). El roadmap permite doble sombreado en bordes compartidos; con la
regla top-left correcta la cota fuerte es 1 y así se exige. Si en el futuro
MSAA por muestras (Q-11) hace que dos muestras del mismo borde se sombreen, ese
caso tendrá su golden y presupuesto separados.

### 8.2 Golden bit-exacto de triángulo y cubo indexado

`pkg/cherry3d/testing/frame_golden_tests.blood` (los tests llevan `golden` en el
nombre para que el filtro existente `blood test ... -k golden` los recoja):

- Fixture triángulo: 64×64, viewport full, clear `[0,0,0,1]`; tres vértices en
  NDC con coordenadas fraccionarias (dentro de `[-1,1]`, z en `[0,1]`) y colores
  RGB distintos con alfa 1.
- Fixture cubo: 64×64, 8 vértices, 36 índices, depth test activo, colores por
  vértice derivados de la posición, z en `[0.1, 0.9]`.
- Cada fixture se rasteriza **100 veces** (mismo framebuffer, clear entre
  ejecuciones) y cada ejecución debe dar el mismo hash BLAKE3:
  `assert Golden.hash(actual) == M3_TRIANGLE_HASH` (y el del cubo).
- El PNG esperado se decodifica con `Golden.from_png`; `Golden.diff` debe dar
  `max_delta == 0 && affected == 0`; `Golden.to_png(actual)` debe ser byte a
  byte igual al PNG versionado.
- Las constantes `M3_TRIANGLE_HASH`/`M3_CUBE_HASH` se congelan en el PR del
  golden tras revisar el PNG; el brief fija la forma exacta del assert, no
  inventa el valor.
- `blood test pkg/cherry3d/testing -k golden` corre en `--dev`, `--release` y
  `--release --guard`; los tres hashes son iguales.

### 8.3 Micro-tests de fill y snapping

`raster_tests.blood`:

- Diagonal 4×4: A = 10, B = 6, unión = 16, `maskA + maskB == 1` por píxel.
- Predicado top-left: los cuatro casos de §3.1.
- Degenerado: 0 píxeles.
- Tabla de `snap_subpixel`: exactamente la de §3.2.
- Viewport 4×4 centrado en un target 8×8: un triángulo que cubre NDC entero
  escribe exactamente 16 píxeles dentro del viewport y 0 fuera.
- `Framebuffer.read_pixels` de un rect `(2,3,4,2)` sobre un framebuffer 8×8 con
  patrón conocido: `dst.len() == 32` y cada fila de 16 B coincide con
  `pixels[(y*8+2)*4 .. +16]`, en orden top-left y sin padding.
- Triángulo con vértice no finito: 0 píxeles, `clamped == true`.

### 8.4 Profundidad monótona

`raster_tests.blood`, framebuffer 1×1, triángulo que cubre el píxel:

| Paso | z del triángulo | Depth esperado | Color esperado |
|---|---:|---:|---|
| clear | — | 1.0 | negro |
| 1 | 1.0 | 1.0 | A |
| 2 | 0.75 | 0.75 | B |
| 3 | 0.25 | 0.25 | C |
| 4 | 0.5 | 0.25 | C |
| 5 | 0.25 | 0.25 | D (LessEqual: igual pasa) |
| 6 | 1.25 | 0.25 | D |
| 7 | -0.25 | 0.25 | D |
| 8 | NaN | 0.25 | D |

Los valores exactos se garantizan por el atajo de atributo constante (§7.6).
Además, un triángulo con z variando monótonamente no produce profundidades
fuera de `[0,1]` ni no monótonas (tolerancia `1e-6` por el redondeo de las
barycentrics).

### 8.5 Ciclo de vida del Frame

`frame_tests.blood`, bajo `provide { cherry3d.render.Renderer.Cpu }`:

- `begin_frame` válido: `live_frames() == 1`.
- Un pass: `begin_pass` devuelve 0; `end_pass`; `finish`; `stats`:
  `passes == 1`, `per_pass.len() == 1`, `per_pass[0].index == 0`, `encoders == 1`,
  `gpu_ns == 0`, `draws == 0`, `triangles == 0`.
- Dos passes: `per_pass.len() == 2`, índices 0 y 1.
- Segundo `begin_pass` sin `end_pass` → `PassOpen`; el frame queda envenenado;
  `finish` → `FramePoisoned`; `live_frames() == 0` tras el finish fallido.
- Otro frame envenenado: `abort` termina y `live_frames() == 0`.
- `end_pass` sin pass → `NoPass`; `abort` lo cierra.
- Primer pass con `Load` → `NothingToLoad`; `abort`.
- `StoreOp.Discard` en el último pass → `read_pixels` (tras wait) da
  `TargetDiscarded`; `present`; `live_frames() == 0`.
- `begin_frame` con target 0×0, con `MAX_TARGET_DIM+1` o con `samples = 2` →
  `InvalidTarget`; con `id = 1` → `UnsupportedTarget`; no crece `live_frames`.
- `PassDesc` con otro target → `TargetMismatch`; viewport fuera del target →
  `InvalidViewport`; `clear.depth = 1.5` → `InvalidClear`.
- `read_pixels` antes de `wait` → `NotWaited`; rect fuera del target →
  `InvalidReadRect`; `dst` corto → `DestinationTooSmall`; tras `wait`, el
  readback válido escribe exactamente `rect.width * rect.height * 4` bytes y
  devuelve ese número; `present` deja `live_frames() == 0`.
- Id forjado/obsoleto (`Frame.from_id(old_id)`): `begin_pass` da
  `UnknownFrame`; `abort` lo consume sin fallar.
- Tras 10 frames de warmup, 100 frames completos (begin/pass/end/finish/submit/
  wait/read/present con `dst` y `FrameStats` preasignados) no mueven
  `std.perf.heap_allocs()`: **0 allocs**. `pooled_targets()` no crece y
  `pixel_bytes()` es constante.

### 8.6 Tabla ULP de `mathdet`

`pkg/cherry3d/core/mathdet_tests.blood`:

- Tabla de bits esperados para casos duros (0, ±inf, NaN, valores de cada rama de
  reducción) y `assert std.f32.to_bits(got) == expected` exacto.
- Propiedad con semilla fija `0xB1D3_0005u64`, 4096 muestras por función dentro
  del dominio: `assert mathdet.ulp_distance(got, oracle_f64_to_f32(x)) <= techo`
  con los techos de §5.1.
- Identidades: `exp(log(x)) ≈ x` (≤ 4 ULP), `sin(x)^2 + cos(x)^2 ≈ 1`
  (≤ 3 ULP), `pow(x, 2) ≈ x*x` (≤ 2 ULP), `pow(x, 0) == 1`, `pow(1, y) == 1`.
- Un cambio de coeficiente o de orden de operaciones debe romper la tabla (test
  de mutación manual: se documenta que la tabla es el golden).

### 8.7 Tabla golden de la BRDF

`pkg/cherry3d/render/cpu/brdf_tests.blood`:

- Helper privado de test `eval_brdf(n_dot_l, n_dot_v, roughness, f0) -> f32` con
  `D_GGX * V_SmithGGXCorrelated * F_Schlick`, `a = roughness²`,
  `F = f0 + (1 - f0) * mathdet.pow(1 - voh, 5)`; sin FMA.
- Tabla de **32 filas** que cubre `n_dot_l, n_dot_v ∈ {0.001, 0.01, 0.1, 0.5, 1.0}`,
  `roughness ∈ {0.05, 0.5, 1.0}` y `f0 ∈ {0.04, 1.0}`; cada fila guarda los bits
  f32 esperados (generados una vez con el oráculo f64 y congelados).
- `assert mathdet.ulp_distance(got, std.f32.from_bits(expected)) <= 4u32` por
  fila. Es un arnés numérico test-only: M9 reutiliza la tabla para el material
  PBR; M3 no entrega un material.

### 8.8 Memoria y layouts

`raster_tests.blood` / `frame_tests.blood`:

- `Framebuffer.new(640, 360)`: `pixel_bytes() == 640*360*4*2 == 1_843_200`.
- `overhead_bytes() == std.mem.size_of<Framebuffer>()` y `<= 128`.
- En un scope propio, `std.perf.heap_bytes()` sube `pixel_bytes + K`, con `K`
  constante medida y documentada (≤ 256 B de metadata del allocator); el
  contrato propio (`w*h*4 + w*h*4`) se afirma con `pixel_bytes()`, no con `K`.
  Al salir del scope vuelve a `inicial + K`.
- `std.mem.size_of<Frame>() == 8`, `EncodedFrame == 8`, `Submitted == 8`,
  `ReadRect == 16`, `Viewport == 16`, `ClearValue == 20`.
- `@budget(max_heap_allocs: 0, max_buffer_copies: 0)` en wrappers privados de
  test que llaman a `raster_triangle` y a `shade_fragment` con los mismos tipos
  que el bucle real (documentados junto al símbolo). El wrapper presupuestado y
  una llamada directa con los mismos vértices producen píxeles idénticos byte a
  byte; el wrapper es una llamada de tres líneas, sin copia del algoritmo.

### 8.9 Bench y presupuestos

- `pub fn bench_raster_640x360_10k(mut b: std.perf.Bencher) -> u64`: 640×360,
  10 000 triángulos pequeños generados con semilla fija, clear + raster por
  iteración. `blood bench` descubre `bench_*` también en ficheros
  `*_tests.blood` (verificado), así que el benchmark es test-only. Un
  `bench_*` no tiene fila `fails`: la creación del framebuffer va en un helper
  que devuelve `Option` y el bench sale con `0` si no hay framebuffer.
- `blood bench -k raster` con el protocolo §5.4 (60 warmup, 300 medida, 3
  ejecuciones, p50/p95/p99). p95 ≤ 33 ms a 1 hilo. Números en
  `bench/calibration.md`.
- `B-ALLOC-HOT` se mide con los wrappers de §8.8; si da 0/0 se pasa a
  `.Calibrado`.
- `tools/ai-gates.sh goldens` y `no-gpu` verdes; `bench` sigue sin suborden en
  `ai-gates.sh` (se usa `blood bench` directo, como en M0).

### 8.10 Comparador de 1 LSB

En `testing`, un test sintético reutiliza `GoldenDiff.within(d, 1, 1)`:
una imagen con +1 LSB en ≤ 0,1 % de píxeles acepta; +2 LSB en un píxel
rechaza; +1 LSB en > 0,1 % rechaza. Es la misma matriz que usará el carril wasm
cuando exista ejecución wasm; los píxeles wasm reales quedan pendientes y
documentados.

---

## 9 · Salida funcional y medible

### 9.1 Funcional (§6 M3)

1. Triángulo correcto, determinista y con hash.
2. Contrato `Renderer` con semántica lineal y de envenenamiento.
3. 10 000 triángulos aleatorios con semilla fija: watertight, sin doble
   sombreado y sin huecos.
4. Goldens bit-exactos de triángulo y cubo indexado, estables 100 ejecuciones y
   entre `--dev`/`--release`.
5. Profundidad monótona sin overflow del z-buffer.
6. Uso tras `finish` cubierto por el tipo lineal y el test de estado envenenado.
7. `tools/ai-gates.sh no-gpu` cubre goldens software.

### 9.2 Medible (§6 M3 + §4)

| Medición | Número | Cómo |
|---|---:|---|
| 640×360, 10k triángulos, 1 hilo | ≤ 33 ms/frame (p95) | `blood bench -k raster`, §5.4 |
| Framebuffer | `w*h*4 + w*h*4` bytes + overhead constante | §8.8 |
| Allocs en wrappers | 0 / 0 | `@budget` en `raster_triangle`/`shade_fragment` |
| Golden nativo | BLAKE3 exacto | §8.2 |
| BRDF | ≤ 4 ULP | §8.7 |
| mathdet | ≤ 2/2/4/2/2 ULP | §8.6 |

`B-SW-640` y `B-SW-MEM` siguen `provisional` (M5). `B-READBACK` sigue
`provisional` (M7, solo hay readback en tests de captura). `B-BENCH` no se
recalibra.

### 9.3 Protocolo

Un solo protocolo, §5.4: warmup 60 frames, medir 300, 3 ejecuciones, p50/p95/p99.
CV < 3 % con 6 ejecuciones solo para benchmarks de decisión. Hardware en
`bench/HARDWARE.md`, gobernador `performance`, semilla fija y sin reloj real en
la lógica (el único reloj es `std.perf.now_ns` para las stats).

### 9.4 Qué se publica

- Números de p50/p95/p99 de M3 en `bench/calibration.md`.
- Estado de `B-ALLOC-HOT`.
- Tamaño del wasm smoke (gate `size`, sin cambio de presupuesto).
- Si el wasm mínimo crece por `mathdet`, se publica como medición provisional;
  no se cambia `size-budget.json` sin acta.

---

## 10 · Riesgos, decisiones abiertas y definition of done

### 10.1 Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Fill/snapping ambiguos | Píxeles perdidos o dobles | Regla top-left explícita, ancla 10/6/16 y propiedad 10k |
| Overflow de punto fijo | Trap o corrupción | Guard band 2^26, cota 2^55 probada, `--release --guard` |
| f32/f64 y orden de operaciones | Golden frágil entre modos/targets | Orden explícito, sin FMA, hash dev/release, golden por target si hace falta |
| Trascendentes no deterministas | Cambia el golden al cambiar mathdet | Tabla ULP, bits congelados y hash del PNG |
| Tokens lineales incómodos | API que no se puede usar | `take`/`from_id` para el layer, estado fuera del token |
| Fuga de frames/targets | Memoria que crece | `CpuTape`, pool reutilizado y test de 0 allocs en 100 frames |
| Scope creep hacia M4 | Hito que no cierra | Clipping/texturas/orden explícitamente fuera |
| Ejecución wasm no disponible | Puerta de 1 LSB sin píxeles reales | Comparador entregado; deuda documentada, no se simula |
| Goldens revisados a ojo | Falsa confianza | `--update` con explicación, hash + PNG y diff exacto |

### 10.2 Decisiones abiertas

- **Q-05 (reverse-Z):** M3 usa ZO estándar `[0,1]` con `LessEqual`; reverse-Z se
  decide en M10 con medición. No se adelanta.
- **Q-08 (hilos wasm):** M3 es monohilo por contrato; la variante escalar es la
  obligatoria. Nada de paralelismo en el rasterizador.
- **Q-11 (patrón MSAA 4×):** M3 fija `samples = 1`; MSAA se decide en M8/M11.
- **Q-12 (ejecución de tests en wasm32):** el carril wasm sigue siendo
  compilación + size gate, no ejecución. La puerta de 1 LSB wasm se entrega como
  comparador y queda pendiente de runtime.
- **Contrato final de `Renderer`:** se re-declara en M8; M3 fija la parte que M3
  y M7 compilan. Cualquier campo nuevo (targets múltiples, readback GPU) se
  añade allí con test de compatibilidad.

### 10.3 Definition of done

- [ ] `blood check`, `blood lint` (0 findings propios) y `blood test` verdes.
- [ ] `blood test pkg/cherry3d/render/cpu` y `pkg/cherry3d/testing` verdes en
      `--dev`, `--release` y `--release --guard` para los goldens.
- [ ] `tools/ai-gates.sh goldens` y `tools/ai-gates.sh no-gpu` verdes.
- [ ] `blood bench -k raster` publicado; p95 ≤ 33 ms con 10k triángulos.
- [ ] `B-ALLOC-HOT` medido 0/0 y en `.Calibrado`.
- [ ] `pixel_bytes()` y el overhead constante medidos y documentados.
- [ ] `AGENTS.md` de `render`, `render.cpu` y actualización de `core`,
      `testing` y raíz; todos ≤ 200/300 líneas.
- [ ] `docs/determinism.md`, `docs/layouts.md`, `docs/errors.md` y
      `docs/packages.md` actualizados; `tools/gen-packages.sh --check` sin diff.
- [ ] Códigos `B3D` de `RenderError` registrados y con test.
- [ ] `render.cpu` no entra en el wasm mínimo; gate de tamaño ejecutado.
- [ ] Sin `std.sys`/`ui`/FFI en `core`, `render` ni `render.cpu`; grep de
      globales mutables verde.
- [ ] Un commit por tarea con el mensaje que fije el plan de M3.

### 10.4 Self-review contra el roadmap

- **§6 M3 entregables:** rasterizador mínimo (`Framebuffer`, viewport, punto
  fijo, top-left, LessEqual, afín, shaders triviales) → §5.3/§7; contrato
  `Renderer` y semántica lineal → §6.3–§6.4/§7.8; `mathdet` → §5.1; PNG/hash en
  `testing` → §5.4. Los cuatro bullets quedan cubiertos.
- **§6 M3 salida funcional:** la propiedad 10k, los goldens, la profundidad, el
  uso tras finish y `--no-gpu` están en §8.
- **§6 M3 salida medible:** 33 ms, framebuffer exacto, `@budget` y BRDF ULP
  están en §9.2.
- **§4:** `B-ALLOC-HOT` (0/0), `B-SW-640` (33/16 ms), `B-SW-MEM` (32 MiB),
  `B-READBACK` (0), `B-BENCH` (1 ms) y `B-TEST-TIME` (10/15 min) citados con su
  estado y su matiz de escena.
- **§5.2:** hash BLAKE3 exacto, 1 LSB/0,1 %, perceptual GPU N/A y espacio de
  color único con encode compartido; MSAA `samples = 1`.
- **§5.4:** protocolo único de bench citado en §9.3.
- **§2.4/§2.5:** `Frame` lineal, `FrameStats` con los 12 campos en orden,
  `read_pixels` solo sobre frame terminado y esperado, sin reloj real en la
  lógica.
- **Dependencia M2:** el rasterizador mínimo recibe NDC y colores; no consume
  todavía `Camera`/`Geometry`/`Material`. M4 conecta `RenderList` y `DrawItem`.
- **Desviaciones declaradas:** (a) `Renderer.Cpu` vive en `render.cpu` por la
  dirección de dependencias y se declara como `cherry3d.render.Renderer.Cpu`
  (verificado que un layer de otro paquete puede extender un servicio ajeno);
  (b) `read_pixels` está en `Submitted` esperado, no en `Frame`, porque en GPU
  exige submit+wait; (c) M3 no tiene `draw` en el contrato: el rasterizador se
  prueba sobre `Framebuffer` y M4 lo conecta a la lista; (d) `ColorBuffer`
  guarda RGBA8 ya codificado en sRGB (alfa lineal) y el encode es la función
  compartida que M8/M9 reutilizan con el target lineal RGBA16F.

---

## Resumen

M3 entrega el rasterizador CPU determinista (RGBA8 sRGB + depth f32, subpíxel 8 bits, top-left, LessEqual, afín) y el contrato lineal de Renderer.
Incluye mathdet con tabla ULP, volcado PNG/hash en testing y goldens bit-exactos de triángulo y cubo indexado.
Los goldens son estables 100 ejecuciones y en --dev/--release.
Puertas: 0 allocs (B-ALLOC-HOT), framebuffer w*h*8 + overhead constante, BLAKE3 exacto.
Y 640×360 con 10k triángulos ≤ 33 ms a un hilo; B-SW-640/B-SW-MEM siguen provisionales hasta M5.
El carril wasm sigue siendo de compilación (Q-12).
Fuera de alcance: clipping completo, texturas, orden de lista, MSAA y GPU (M4+).
Cierre: tools/ai-gates.sh no-gpu verde, errores B3D registrados y AGENTS.md por paquete.
