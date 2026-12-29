# M2 · Datos de render: recursos, geometría, materiales, cámaras y luces

**Goal:** modelar todo lo que se dibuja y todo lo que lo describe antes de escribir render: recursos CPU con presupuesto de memoria y ciclo de vida, geometría indexada con builders y utilidades, un vocabulario único de materiales, cámaras y luces tipadas, y los descriptores de shader que los conectan. M2 termina con los datos completos, deterministas y medibles, sin rasterizar un solo píxel.

**Architecture:** paquetes de núcleo puro bajo `pkg/cherry3d/` (`resource`, `geometry`, `material`, `shader`) más las extensiones de datos de `scene` y `core`. Cada tipo tiene un dueño de *layout* y de *vida* (§2.3): el paquete de dominio define el tipo, la `Scene` posee los stores laterales y `Scene.close()` es el único cierre público. Los ids son `Handle` generacionales de 8 B; nada se libera por su cuenta. `math` y `color` se usan tal cual 0.0.19 los publica; lo que three.js tiene y `math` no, lo posee cherry.3d con dueño explícito.

**Tech Stack:** Blood 0.0.19 · `pkg/math` del tag `v0.0.19` (Vec2/3/4, Mat3/4, Quat, EulerRot, Transform, Aabb, Ray) · `pkg/color` del tag `v0.0.19` (Rgb/Rgba, Transfer, ColorSpace, Primaries) · `pkg/shader` para `cherry3d.shader` · `pkg/verify` (property tests) como test-dep · `cherry3d.core` (Handle, StrId, Names, Arena, CoreError).

**Spec:** `docs/superpowers/plans/2026-12-23-cherry-3d-roadmap.md` §1, §2.2, §2.3, §3.2 (D-01..D-08), §3.3 (familias P0 de M2), §3.4 (P1 de M2), §4 (presupuestos), §5.2 (determinismo), §5.6 (cierre de hito), §5.7 (AI-readiness) y §6 M2.

> **Modo hito.** Este brief describe un hito completo (qué se entrega, con qué contrato y cómo se verifica), no un plan por tareas. El plan por tareas de M2 se genera a partir de él con superpowers:writing-plans y se ejecuta con subagent-driven-development o executing-plans.

---

## 0. Contexto verificado (no re-descubrir)

### 0.1 Lo que M0 dejó cerrado

- `pkg/cherry3d/core`: `Handle { index: u32, generation: u32 }` (8 B), `ID_NONE`, `StrId` (8 B), `Names`, `Arena<T>` (insert/remove/get/with/for_each/for_each_mut/clear), `CoreError` (B3D-0001..0004). Layouts congelados en `docs/layouts.md`.
- `pkg/cherry3d/testing`: escena canónica `SceneDesc` (JSON), goldens PNG con tolerancia en LSB y arnés de bench. `pkg/cherry3d/spikes`: 12 features de compilador probadas o con fallback.
- `bench/` (paquete `cherry3d.bench`) + `bench/budgets.blood`: 42 presupuestos `B-*` provisionales; `B-WASM-BASE` publicado.
- `tools/ai-gates.sh no-gpu` verde; registro `B3D` en `docs/errors.md`; manifiesto y partición de paridad en `docs/parity-*.json`.

### 0.2 Hechos del compilador 0.0.19 que M2 respeta

| Hecho | Consecuencia en M2 |
|---|---|
| `let mut` no existe: `rejected old_syntax: 'let mut' was removed; write 'let' instead (locals are mutable until borrowed)` | Todo el código y los snippets del plan usan `let`; los parámetros mutables se declaran `mut x` en la firma. |
| En cabeceras de `fn`, `<T: Discard>` se rechaza (`fn type parameters already require Discard by default; write <T>`) | Las firmas genéricas de M2 escriben `<T>` (o `<T: ?Discard>` si debe aceptar lineales). |
| `Option<view T>` funciona, pero devolver la vista de una variable de `for x in xs` escapa (`view_escapes`); se devuelve `xs[i]` con bucle por índice | Los stores devuelven `Option<view T>` iterando por índice, nunca la variable de un `for`. |
| `std.Json` no tiene impls para arrays fijos (`[f64; 3]`, `[u8; 4]`) ni tuplas | `Material`, `Camera`, `Light` y `Mesh` no derivan `std.Json`; si hace falta serializar, se usan DTOs explícitos como `testing.SceneDesc`. |
| No hay destructuring de dos stores mutables (`let Pair { a, b } = p` falla) | Las APIs que mutan dos stores reciben los campos por separado (`fill(mut p.a, mut p.b)`) o se diseñan con un solo store por llamada. |
| Tabla de punteros a función: el tipo `[fn(u64) -> u64; N]` funciona, llamar `table[0](3)` no; hay que enlazar `let f = table[0]` | M2 elige `LoaderKind` cerrado + `match` (sin tabla de fn); el spike documenta la tabla como disponible con ese rodeo. |
| `@budget(max_heap_allocs: 0)` funciona en `priv fn` de test | Los wrappers de test del push de vértices/índices lo llevan. |
| `std.mem.size_of<T>() -> u64` existe | Todos los techos de layout se testean con él. |

### 0.3 Lo que `math` y `color` 0.0.19 realmente traen

Verificado leyendo la fuente de los paquetes en la caché del toolchain (tag `v0.0.19`):

`math`:
- `Vec2` (8 B), `Vec3` (12 B), `Vec4` (16 B) con `new/splat/add/sub/mul/scale/dot/cross/length/try_normalize/normalize_or_zero/lerp/min/max/clamp/...` (`vec.blood`).
- `Mat3` (36 B), `Mat4` (64 B) column-major con `x_axis/y_axis/z_axis/w_axis`, `mul`, `mul_vec4`, `transform_point3`, `try_inverse`, `perspective_rh_zo`, `perspective_rh_no`, `perspective_infinite_reverse_rh`, `orthographic_rh_zo`, `orthographic_rh_no`, `look_at_rh`, `look_to_rh` (`mat.blood`).
- `Quat` (16 B), `EulerRot` (`Zyx, Zxy, Yxz, Yzx, Xyz, Xzy`), `from_euler`, `to_mat3/4`, `slerp`, `try_normalize`, `normalize_or_identity` (`quat.blood`).
- `Transform` (48 B) afín, `Aabb` (24 B), `Ray` (24 B), `ClosestPoints` (`transform.blood`, `geom.blood`).
- **No trae**: `Mat2`, `Euler`, `Sphere`, `Plane`, `Frustum`, `Box2`, `Line3`, `Triangle`, `Spherical`, `Cylindrical`, `MathUtils`, curvas (`Curve`, `CurvePath`, `Path`, `Shape`) ni `Interpolant`.

`color`:
- `Rgb` (12 B), `Rgba` (16 B), `Transfer { Linear, Srgb, Rec709, Gamma22, Gamma24, Pq, Hlg }`, `from_srgb_u8`, `to_srgb_u8`, `from_rgba_u32`, `to_rgba_u32`, `Rgba.premultiply/unpremultiply` (`color.blood`).
- `Primaries`, `ColorSpace { LinearRec709, LinearSrgb, LinearDisplayP3, LinearRec2020, Aces2065_1, AcesCg }`, `convert_space(rgb, from, to)`, `ColorMatrix`, `white_balance` (`primaries.blood`).
- `exposure`, `LiftGammaGain`, `Levels`, `Perceptual` (`correction.blood`), `Curve` de corrección y `CubeLut` (no son las curvas de three.js).

**Regla de M2:** se usan los símbolos reales de arriba; lo que no existe no se finge: se implementa en cherry.3d con dueño y test. La tabla de mapeo está en §5.8.

---

## 1. Global Constraints (las que aplican a M2)

- **Toolchain pinneada:** Blood 0.0.19 (`workspace.blood`). No se actualiza versión ni lock sin PR que lo explique. `package.lock` se regenera al añadir `math`, `color` y `shader` y se versiona.
- **Frontera núcleo/hosts/bindings:** `resource`, `geometry`, `material`, `shader` y `scene` son núcleo: solo nombran `std`, `math`, `color`, `shader` y otros paquetes `cherry3d.*` de núcleo. Nada de FFI, `std.sys`, `ui` ni bindings. El grep de CI debe dar 0.
- **Sin globales mutables ni singletons ocultos:** stores explícitos, servicios inyectados, cachés declaradas.
- **Unidades canónicas:** bytes (memoria de recursos y buffers), cuentas (vértices, índices, triángulos, draw groups, handles), B para layouts, radianes para ángulos y unidades de mundo para geometría. Una cifra sin unidad no entra en presupuesto.
- **Presupuestos:** M2 no crea `B-*` nuevos. `B-WASM-BASE` se vuelve a medir si el conjunto enlazado de `wasm-smoke` cambia y se publica como provisional. Los techos de layout (Material ≤ 112 B, Camera ≤ 256 B, Light ≤ 36 B, Mesh ≤ 64 B, vértice 32 B) son puertas duras de test.
- **Determinismo:** sin reloj real ni aleatoriedad del sistema en la lógica. `Clock`/`Timer` avanzan solo con el tiempo que les pasa el host. Los builders son deterministas: mismos parámetros → mismos bytes. Nada de iterar un `Map` para producir datos.
- **Convenciones:** RH, Y-up, column-major, radianes; estado `ZO` por defecto (D-07) con variante `NO` para WebGL2. Nombres de tipos `UpperCamel`, funciones `snake_case`, paquetes `cherry3d.*`, tests `*_tests.blood`.
- **Documentación:** todo item `pub` lleva `///`; cada error `B3D` emitido se registra en `docs/errors.md` con su test; cada paquete nuevo tiene `AGENTS.md` ≤ 200 líneas.
- **TDD/DRY/YAGNI:** el plan de tareas empieza cada cambio por el test que falla; nada que M2 no necesite; sin refactors oportunistas.
- **No se commitea** `.blood/` ni `dist/`.

---

## 2. Review Focus (5 modos de fallo probables y el test que los fija)

1. **Contabilidad de memoria y ciclo de vida (leaks, doble release, underflow).**
   Es el punto donde `retain`/`release`/`gc` y `MemoryBudget` se cruzan. Test que lo fija: `resource_tests.blood` · "release at users == 0 waits for gc": crear 64 B, `retain` → users 2, `release` → 1, `gc` → 0 bytes, `release` → 0, `gc` → 64 bytes, id irresoluble, `used == 0`; segundo `release` → `None` sin tocar el presupuesto.

2. **Deriva de índices/ancho/topología en los builders.**
   Un índice `u16` colado, un vértice fuera de rango, winding invertido o triángulos degenerados en polos. Test que lo fija: `builders_tests.blood` · "every builder is u32, in range and watertight-or-documented": para cada builder y 2 juegos de parámetros, `index < vertex_count`, `max_index` correcto, `index_format()` coherente, sin NaN, y box/esfera con los conteos exactos de §7 y bordes compartidos por exactamente 2 triángulos donde la topología es cerrada.

3. **Crecimiento de layout por encima del techo (o padding accidental).**
   `Material`, `Camera`, `Light` y el vértice típico están a pocos bytes de su techo; un campo nuevo o un enum más ancho lo rompe. Test que lo fija: `layout_tests.blood` · "ceilings": `size_of<Material>() <= 112`, `size_of<Camera>() <= 256`, `size_of<Light>() <= 36`, `size_of<Mesh>() <= 64`, y `VertexLayout.interleaved_32().stride() == 32` con offsets 0/12/24. `Camera` además se congela en M2 (campos finales + tabla).

4. **Deriva del mapeo de enums (MaterialKind → ShadingModel, Semantic, TextureFormat).**
   Un `MaterialKind` nuevo sin rutina, un mapeo duplicado, un formato sin tamaño. Test que lo fija: `material_tests.blood` · "every MaterialKind has exactly one ShadingModel": recorre `MATERIAL_KINDS`, marca el índice de cada `ShadingModel.of(k)`, falla si un índice se repite o queda sin marcar, y `count()` de ambos enums coincide.

5. **No determinismo o asignación escondida (reloj real, orden de hash, copias intermedias).**
   Un builder que itera un `Map`, un `Clock` que llama a `std.perf.now_ns`, un `Vec` que crece por vértice. Test que lo fija: `determinism_tests.blood` · "builders are pure and pre-reserved": el mismo builder 10 veces produce el mismo hash BLAKE3; `Clock.tick(now_ns)` con la misma secuencia da el mismo resultado y sin llamada no avanza; cada builder con `reserve` exacto tiene `growths == 0`; el wrapper `@budget(max_heap_allocs: 0)` de push no asigna.

> Riesgo transversal que no es un modo de fallo de datos pero sí de compilación: préstamos. `store.get(id)` devuelve `Option<view T>` y mientras vive no se puede mutar el store. La API copia descriptores pequeños (`Material` es `Copy`) y expone vistas solo para inspección; las mutaciones van por `with_mut`/métodos dedicados. El plan de tareas incluye un test de préstamo por paquete.

---

## 3. Alcance

### 3.1 Entra

- `cherry3d.resource`: ids de buffer/textura, descriptores, formatos, usos, `MemoryBudget` y `ResourceStore` CPU con `retain`/`release`/`gc`/revisiones/auditoría.
- `cherry3d.geometry`: `GeometryId`, `Semantic`, `VertexFormat`, `VertexLayout`, `Geometry`, `Triangle`, `DrawGroup`, `Topology`, `IndexFormat`, los 10 builders pedidos (+ `torus_knot` de G-07), `compute_bounds`, utilidades mínimas (merge, to_non_indexed, compute_normals, edges, wireframe), `InstancedBufferGeometry` e `InterleavedBuffer`/`InterleavedAttribute`.
- Los tipos de math de three.js que `math` no trae: `Mat2`, `Euler`, `Sphere`, `Plane`, `Triangle`, `Box2`, `Line3`, `Spherical`, `Cylindrical`, curvas (`Curve`, `CurvePath`, `Path`, `Shape`, `ShapePath`), `ShapeUtils` e `Interpolant`.
- `cherry3d.material`: `MaterialKind`, `ShadingModel`, `AlphaMode`, `Blend`, `Cull`, `Maps`, `Material` (≤ 112 B), `MaterialExt`/`MaterialExtStore`, `MaterialStore`, `Color` (adaptador de `color`), builders `pbr/unlit/depth/line/points`.
- `cherry3d.shader`: `Uniform`/`UniformsGroup` como descriptores de datos (D-04), `Program` sobre `pkg/shader`, prelude WGSL mínimo.
- `cherry3d.scene`: `Projection`, `Perspective`, `Orthographic`, `Camera` (layout final, ≤ 256 B), `Frustum`, `Light`, `LightKind`, `LightShadowStore` con sus campos, y los métodos de `CameraStore`/`LightStore`/`Scene` que M1 no tenga.
- `cherry3d.core`: `MathUtils` escalar, `Clock`, `Timer` (familias M-10, M-21, M-22; no necesitan `math`) y `Arena.with_mut` si M1 no lo añadió.
- Tests unitarios y de propiedad, ejemplos ejecutables, `AGENTS.md` por paquete, filas de paridad y documentación (`docs/layouts.md`, `docs/errors.md`, `docs/packages.md`).

### 3.2 No entra (frontera explícita)

- Render de cualquier tipo: `RenderList`, `DrawItem` final, rasterizador, shading, passes, goldens de imagen. M3/M4.
- Recursos GPU reales, upload, pipelines, bind groups, samplers. M7.
- PBR shading, IBL, PMREM, gestión de color de salida, tonemap. M9.
- Sombreado de sombras, atlas de sombras y render de luces. M10.
- Decodificadores y loaders de textura/geometría, `AssetStore`, streaming. M15–M21. Solo se declara el *vocabulario* `LoaderKind`/`TextureSource` que el roadmap pide decidir en M2.
- Instancing en render, skinning, morph, animación, controles, helpers de debug, UI/host/FFI.
- Cierre de layouts de `Material` (M9), `Mesh` (M10), `Light` (M10) y `DrawItem` (M10): en M2 solo se declaran y se testean sus techos. `Camera` sí cierra.

---

## 4. Entregables por paquete

> Los `package.blood` de abajo declaran **solo** dependencias usadas. La tabla §2.2 del roadmap es un resumen: si un paquete no usa `math` en M2, no lo declara; `docs/packages.md` (generado) es la verdad y la CI falla si difiere.

### 4.1 `pkg/cherry3d/resource` → `cherry3d.resource`

Ficheros: `package.blood`, `AGENTS.md`, `ids.blood`, `usage.blood`, `format.blood`, `desc.blood`, `buffer.blood`, `texture.blood`, `budget.blood`, `store.blood`, `source.blood`, `*_tests.blood`.

```blood
Package {
    name: "cherry3d.resource"
    version: "0.1.0"
    deps: [
        Dep { name: "cherry3d.core", source: .Path { path: "../core" } }
    ]
    test_deps: [
        Dep { name: "verify", source: .Blood }
    ]
}
```

Responsabilidad: memoria CPU de buffers y texturas con dueño único (`ResourceStore`) y presupuesto contable. `TextureSource` y `LoaderKind` fijan el vocabulario de origen de textura; no hacen I/O.

### 4.2 `pkg/cherry3d/geometry` → `cherry3d.geometry`

Ficheros: `package.blood`, `AGENTS.md`, `ids.blood`, `layout.blood`, `geometry.blood`, `builders.blood`, `utils.blood`, `store.blood`, `mathx.blood`, `curves.blood`, `shape_utils.blood`, `interpolant.blood`, `instanced.blood`, `*_tests.blood`.

```blood
Package {
    name: "cherry3d.geometry"
    version: "0.1.0"
    deps: [
        Dep { name: "cherry3d.core", source: .Path { path: "../core" } }
        Dep { name: "cherry3d.resource", source: .Path { path: "../resource" } }
        Dep { name: "math", source: .Blood }
    ]
    test_deps: [
        Dep { name: "verify", source: .Blood }
    ]
}
```

### 4.3 `pkg/cherry3d/material` → `cherry3d.material`

Ficheros: `package.blood`, `AGENTS.md`, `color.blood`, `kind.blood`, `maps.blood`, `material.blood`, `ext.blood`, `store.blood`, `*_tests.blood`.

```blood
Package {
    name: "cherry3d.material"
    version: "0.1.0"
    deps: [
        Dep { name: "cherry3d.core", source: .Path { path: "../core" } }
        Dep { name: "cherry3d.resource", source: .Path { path: "../resource" } }
        Dep { name: "color", source: .Blood }
    ]
    test_deps: [
        Dep { name: "verify", source: .Blood }
    ]
}
```

### 4.4 `pkg/cherry3d/shader` → `cherry3d.shader`

Ficheros: `package.blood`, `AGENTS.md`, `program.blood`, `uniform.blood`, `prelude.blood`, `error.blood`, `*_tests.blood`.

```blood
Package {
    name: "cherry3d.shader"
    version: "0.1.0"
    deps: [
        Dep { name: "shader", source: .Blood }
    ]
    test_deps: [
        Dep { name: "verify", source: .Blood }
    ]
}
```

> M-20 (`Uniform`, `UniformsGroup`) figura en `docs/parity-status.json` con owner `cherry3d.render`. El tipo vive en `cherry3d.shader` porque §6 M2 lo entrega ahí; `cherry3d.render` lo usará (y podrá reexportarlo) en M3/M4. La fila del manifiesto se actualiza con una nota, no se duplica el tipo.

### 4.5 `pkg/cherry3d/scene` → `cherry3d.scene` (extensiones de M1)

Ficheros nuevos: `camera.blood`, `light.blood`, `frustum.blood`, `camera_store.blood`, `light_store.blood`, `light_shadow.blood` + tests. `package.blood` añade `cherry3d.geometry`, `cherry3d.material` y `cherry3d.resource` (la `Scene` posee la vida de los stores y llama a `ResourceStore.release`/`gc` en su cierre; ya estaba `math` en M1). Si M1 dejó `MaterialStore`/`GeometryStore` como placeholders en `scene`, M2 los mueve a su paquete dueño (`material`/`geometry`) y `Scene` los compone: no se duplican tipos.

### 4.6 `pkg/cherry3d/core` → `cherry3d.core` (extensiones)

Ficheros nuevos: `mathx.blood`, `clock.blood` + tests. `Arena.with_mut` solo si M1 no lo añadió.

### 4.7 Ejemplos ejecutables

- `examples/data-smoke`: app de workspace (como `wasm-smoke`, `main() -> u8`) que construye un cubo, una esfera, un material de cada `MaterialKind`, una cámara perspectiva y una luz direccional; comprueba bounds, conteos y proyección; devuelve 0 o el número del check que falla. Sin GPU.
- `examples/geometry-gallery`: recorre todos los builders, imprime/valida conteos y topología (sin render) y devuelve 0.

Ambos se ejecutan con `blood run data_smoke.main` y `blood run geometry_gallery.main` (entradas declaradas en su `package.blood`) y son el `example_id` de las filas P0/P1 del hito mientras no exista el runner de M14.

---

## 5. Firmas exactas

> Convención: los bloques `blood` son el contrato. Los tipos de `math`/`color`/`shader` se citan con su ruta real (`math.Vec3`, `color.Rgb`, `shader.Shader`). Nada que no exista en el paquete real se inventa: lo que falta es tipo de cherry.3d y está marcado como tal.

### 5.1 `cherry3d.core` · MathUtils, Clock, Timer, `Arena.with_mut`

```blood
// pkg/cherry3d/core/mathx.blood
namespace cherry3d.core

/// Constantes y funciones escalares de three.js MathUtils sobre std.f32 (sin `math`).
pub const DEG2RAD: f32 = 0.017453292
pub const RAD2DEG: f32 = 57.295776
pub const EPSILON: f32 = 1.1920929e-7

pub fn deg_to_rad(degrees: f32) -> f32
pub fn rad_to_deg(radians: f32) -> f32
pub fn clamp(x: f32, lo: f32, hi: f32) -> f32 requires lo <= hi
pub fn lerp(a: f32, b: f32, t: f32) -> f32
pub fn inverse_lerp(a: f32, b: f32, x: f32) -> f32 requires a != b
pub fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 requires edge0 < edge1
pub fn ping_pong(x: f32, length: f32) -> f32 requires length > 0.0
pub fn euclidean_mod(a: f32, n: f32) -> f32 requires n > 0.0
pub fn is_power_of_two(n: u64) -> bool
pub fn next_power_of_two(n: u64) -> u64
pub fn approximate_eq(a: f32, b: f32, epsilon: f32) -> bool
```

```blood
// pkg/cherry3d/core/clock.blood
namespace cherry3d.core

/// Reloj virtual: nunca lee el reloj del sistema; el host aporta `now_ns`.
pub struct Clock {
    start_ns: u64
    last_ns: u64
    elapsed_ns: u64
    running: bool
    auto_start: bool
}

pub fn Clock.new() -> Clock
pub fn Clock.with_auto_start(auto: bool) -> Clock
pub fn Clock.start(mut c: Clock, now_ns: u64) -> u64
pub fn Clock.stop(mut c: Clock) -> u64
/// Avanza el reloj hasta `now_ns` y devuelve el delta en ns. Si `auto_start`,
/// arranca en el primer tick; si está parado, devuelve 0 y no muta `elapsed`.
pub fn Clock.tick(mut c: Clock, now_ns: u64) -> u64
pub fn Clock.elapsed_ns(c: Clock) -> u64
pub fn Clock.running(c: Clock) -> bool

/// Temporizador de duración fija; `tick` devuelve true exactamente al cruzar
/// la duración y queda agotado hasta `reset`.
pub struct Timer {
    elapsed_ns: u64
    duration_ns: u64
    running: bool
}

pub fn Timer.new(duration_ns: u64) -> Timer requires duration_ns > 0
pub fn Timer.tick(mut t: Timer, dt_ns: u64) -> bool
pub fn Timer.progress(t: Timer) -> f32
pub fn Timer.finished(t: Timer) -> bool
pub fn Timer.reset(mut t: Timer)
```

```blood
// pkg/cherry3d/core/arena.blood (solo si M1 no lo añadió)
namespace cherry3d.core

/// Mutación in situ del valor vivo detrás de `h`, sin sacarlo de la arena.
/// Devuelve `.None` cuando `h` no resuelve.
pub fn Arena.with_mut<T, U>(mut a: Arena<T>, h: Handle, f: (mut T) -> U) -> Option<U>
```

### 5.2 `cherry3d.resource`

```blood
// pkg/cherry3d/resource/ids.blood
namespace cherry3d.resource

@derive(Copy, Eq, Show)
pub struct BufferId { pub h: cherry3d.core.Handle }

@derive(Copy, Eq, Show)
pub struct TextureId { pub h: cherry3d.core.Handle }

pub const BUFFER_ID_NONE: BufferId = BufferId { h: cherry3d.core.ID_NONE }
pub const TEXTURE_ID_NONE: TextureId = TextureId { h: cherry3d.core.ID_NONE }

pub fn BufferId.is_none(id: BufferId) -> bool
pub fn TextureId.is_none(id: TextureId) -> bool
```

```blood
// pkg/cherry3d/resource/usage.blood
namespace cherry3d.resource

/// Bits alineados con gpu.BufferUsage de 0.0.19 (M7 solo los traduce).
@derive(Copy, Eq)
pub struct BufferUsage { pub bits: u32 }

pub const BufferUsage.VERTEX: BufferUsage = BufferUsage { bits: 0x0010 }
pub const BufferUsage.INDEX: BufferUsage = BufferUsage { bits: 0x0020 }
pub const BufferUsage.UNIFORM: BufferUsage = BufferUsage { bits: 0x0040 }
pub const BufferUsage.STORAGE: BufferUsage = BufferUsage { bits: 0x0080 }
pub const BufferUsage.INDIRECT: BufferUsage = BufferUsage { bits: 0x0100 }
pub const BufferUsage.COPY_SRC: BufferUsage = BufferUsage { bits: 0x0004 }
pub const BufferUsage.COPY_DST: BufferUsage = BufferUsage { bits: 0x0008 }

pub fn BufferUsage.from_bits(bits: u32) -> BufferUsage
pub fn BufferUsage.has(usage: BufferUsage, bit: BufferUsage) -> bool

/// Bits alineados con gpu.TextureUsage de 0.0.19.
@derive(Copy, Eq)
pub struct TextureUsage { pub bits: u32 }

pub const TextureUsage.COPY_SRC: TextureUsage = TextureUsage { bits: 0x0001 }
pub const TextureUsage.COPY_DST: TextureUsage = TextureUsage { bits: 0x0002 }
pub const TextureUsage.SAMPLED: TextureUsage = TextureUsage { bits: 0x0004 }
pub const TextureUsage.STORAGE: TextureUsage = TextureUsage { bits: 0x0008 }
pub const TextureUsage.RENDER_ATTACHMENT: TextureUsage = TextureUsage { bits: 0x0010 }

pub fn TextureUsage.from_bits(bits: u32) -> TextureUsage
pub fn TextureUsage.has(usage: TextureUsage, bit: TextureUsage) -> bool
```

```blood
// pkg/cherry3d/resource/format.blood
namespace cherry3d.resource

@derive(Copy, Eq, Show)
pub enum TextureFormat {
    R8Unorm
    Rg8Unorm
    Rgba8Unorm
    Rgba8UnormSrgb
    Rgba16Float
    Rgba32Float
    Depth16Unorm
    Depth24Plus
    Depth32Float
}

pub fn TextureFormat.bytes_per_pixel(f: TextureFormat) -> u32
pub fn TextureFormat.is_depth(f: TextureFormat) -> bool
pub fn TextureFormat.is_srgb(f: TextureFormat) -> bool
```

```blood
// pkg/cherry3d/resource/desc.blood
namespace cherry3d.resource

@derive(Copy, Eq)
pub struct BufferDesc {
    pub size: u64
    pub usage: BufferUsage
}

@derive(Copy, Eq)
pub struct TextureDesc {
    pub width: u32
    pub height: u32
    pub format: TextureFormat
    pub usage: TextureUsage
    pub mip_levels: u32 = 1
    pub samples: u32 = 1
}

/// width/height > 0; mip_levels en 1..=mip_count; samples potencia de dos;
/// samples > 1 exige mip_levels == 1 y usage RENDER_ATTACHMENT.
pub fn TextureDesc.validate(d: TextureDesc) -> bool
/// Suma de niveles (y samples en el nivel 0 si samples > 1), en bytes.
pub fn TextureDesc.byte_size(d: TextureDesc) -> u64
pub fn TextureDesc.mip_count(d: TextureDesc) -> u32
```

```blood
// pkg/cherry3d/resource/buffer.blood · texture.blood
namespace cherry3d.resource

pub struct Buffer {
    data: Vec<u8>
    usage: BufferUsage
    users: u32
    revision: u32
}

pub fn Buffer.bytes(b: Buffer) -> [u8]
pub fn Buffer.usage(b: Buffer) -> BufferUsage
pub fn Buffer.users(b: Buffer) -> u32
pub fn Buffer.revision(b: Buffer) -> u32

pub struct Texture {
    desc: TextureDesc
    data: Vec<u8>
    users: u32
    revision: u32
}

pub fn Texture.desc(t: Texture) -> TextureDesc
pub fn Texture.bytes(t: Texture) -> [u8]
pub fn Texture.users(t: Texture) -> u32
pub fn Texture.revision(t: Texture) -> u32
```

```blood
// pkg/cherry3d/resource/budget.blood
namespace cherry3d.resource

@repr(C)
@derive(Copy, Eq)
pub struct MemoryBudget {
    limit: u64
    used: u64
    peak: u64
}

pub fn MemoryBudget.new(limit: u64) -> MemoryBudget
pub fn MemoryBudget.limit(b: MemoryBudget) -> u64
pub fn MemoryBudget.used(b: MemoryBudget) -> u64
pub fn MemoryBudget.peak(b: MemoryBudget) -> u64
pub fn MemoryBudget.remaining(b: MemoryBudget) -> u64
/// Cobra `bytes` si caben; devuelve el nuevo `used`. Si no caben devuelve
/// `.None` sin mutar nada (nunca trapa).
pub fn MemoryBudget.try_charge(mut b: MemoryBudget, bytes: u64) -> Option<u64>
/// Descobra `bytes`; false y sin mutar si `bytes > used` (nunca underflow).
pub fn MemoryBudget.uncharge(mut b: MemoryBudget, bytes: u64) -> bool
```

```blood
// pkg/cherry3d/resource/store.blood
namespace cherry3d.resource

/// Dueño único de la memoria CPU de buffers y texturas. `create` carga el
/// presupuesto; `release` baja `users` pero no descarga; solo `gc` descarga y
/// libera las entradas con users == 0.
pub struct ResourceStore {
    buffers: cherry3d.core.Arena<Buffer>
    textures: cherry3d.core.Arena<Texture>
    budget: MemoryBudget
    revision: u32
}

pub fn ResourceStore.new(budget: MemoryBudget) -> ResourceStore
/// `.None` si size == 0 o no cabe en el presupuesto; el store no cambia.
pub fn ResourceStore.create_buffer(mut s: ResourceStore, desc: BufferDesc) -> Option<BufferId>
/// `.None` si el descriptor no valida o no cabe; el store no cambia.
pub fn ResourceStore.create_texture(mut s: ResourceStore, desc: TextureDesc) -> Option<TextureId>
pub fn ResourceStore.buffer(s: ResourceStore, id: BufferId) -> Option<view Buffer>
pub fn ResourceStore.texture(s: ResourceStore, id: TextureId) -> Option<view Texture>
/// Copia dentro del buffer ya asignado; `.None` (sin mutar) si offset+len > size.
pub fn ResourceStore.write_buffer(mut s: ResourceStore, id: BufferId, offset: u64, bytes: [u8]) -> Option<()>
/// Libera solo entradas con users == 0 y devuelve los bytes descargados.
pub fn ResourceStore.gc(mut s: ResourceStore) -> u64
pub fn ResourceStore.used_bytes(s: ResourceStore) -> u64
pub fn ResourceStore.revision(s: ResourceStore) -> u32
/// Vacía el store y devuelve lo que quedaba vivo para auditar (el caller exige 0).
pub fn ResourceStore.close(mut s: ResourceStore) -> ResourceAudit

@repr(C)
@derive(Copy, Eq)
pub struct ResourceAudit {
    pub buffers: u64
    pub textures: u64
    pub bytes: u64
    pub budget_used: u64
}
```

```blood
// pkg/cherry3d/resource/store.blood (unión tipada para retain/release)
namespace cherry3d.resource

@derive(Copy, Eq, Show)
pub enum ResourceId { Buffer(BufferId), Texture(TextureId) }

/// Sube `users`; `.None` si el id no resuelve o ya está en 0 (no resucita).
pub fn ResourceStore.retain(mut s: ResourceStore, id: ResourceId) -> Option<u32>
/// Baja `users`; `.None` si el id no resuelve o ya era 0 (no underflow).
pub fn ResourceStore.release(mut s: ResourceStore, id: ResourceId) -> Option<u32>
```

```blood
// pkg/cherry3d/resource/source.blood
namespace cherry3d.resource

/// Origen de una textura. El núcleo solo transporta el dato: resolver `File`,
/// `DomImage` o `GpuTexture` es trabajo de un host. `File` usa el interner de
/// la escena (`StrId`), nunca un `str` prestado que pueda sobrevivir a su fuente.
pub enum TextureSource {
    Memory(TextureId)
    File(cherry3d.core.StrId)
    DomImage(u32)
    GpuTexture(u32)
}

/// Vocabulario cerrado de loaders (sin tabla de fn: el spike 9 exige enlazar
/// la entrada antes de llamarla). Las implementaciones llegan en M15–M21.
pub enum LoaderKind {
    Png
    Jpeg
    Ktx2
    Exr
    Hdr
    Dds
    Gltf
    Obj
    Ply
    Stl
}

pub fn LoaderKind.mime(k: LoaderKind) -> str
pub fn LoaderKind.extension(k: LoaderKind) -> str
```

### 5.3 `cherry3d.geometry`

```blood
// pkg/cherry3d/geometry/ids.blood
namespace cherry3d.geometry

@derive(Copy, Eq, Show)
pub struct GeometryId { pub h: cherry3d.core.Handle }

pub const GEOMETRY_ID_NONE: GeometryId = GeometryId { h: cherry3d.core.ID_NONE }

pub fn GeometryId.is_none(id: GeometryId) -> bool
```

```blood
// pkg/cherry3d/geometry/layout.blood
namespace cherry3d.geometry

@derive(Copy, Eq, Show)
pub enum Semantic {
    Position
    Normal
    Tangent
    Uv0
    Uv1
    Color
    Joints
    Weights
    Custom
}

@derive(Copy, Eq, Show)
pub enum VertexFormat {
    F32
    F32x2
    F32x3
    F32x4
    U8x4
    U16x2
    U16x4
    U32
    U32x2
    U32x3
    U32x4
}

pub fn VertexFormat.byte_size(f: VertexFormat) -> u32
pub fn VertexFormat.components(f: VertexFormat) -> u8

@repr(C)
@derive(Copy, Eq)
pub struct VertexAttribute {
    pub semantic: Semantic
    pub format: VertexFormat
    pub offset: u32
    pub shader_location: u32
}

/// Layout interleaved: un solo stride y atributos con offsets crecientes.
pub struct VertexLayout {
    stride: u32
    attrs: Vec<VertexAttribute>
}

pub fn VertexLayout.new(stride: u32) -> VertexLayout requires stride > 0
/// position f32x3 @0 + normal f32x3 @12 + uv0 f32x2 @24 = 32 B (vértice típico).
pub fn VertexLayout.interleaved_32() -> VertexLayout
pub fn VertexLayout.push(mut l: VertexLayout, a: VertexAttribute) fails { GeometryError }
pub fn VertexLayout.stride(l: VertexLayout) -> u32
pub fn VertexLayout.count(l: VertexLayout) -> u64
pub fn VertexLayout.attribute(l: VertexLayout, i: u64) -> Option<VertexAttribute>
pub fn VertexLayout.offset_of(l: VertexLayout, s: Semantic) -> Option<u32>
```

```blood
// pkg/cherry3d/geometry/geometry.blood
namespace cherry3d.geometry

@derive(Copy, Eq, Show)
pub enum Topology { Triangles, Lines, Points }

@derive(Copy, Eq, Show)
pub enum IndexFormat { U16, U32 }

@repr(C)
@derive(Copy, Eq)
pub struct Triangle {
    pub a: math.Vec3
    pub b: math.Vec3
    pub c: math.Vec3
}

pub fn Triangle.normal(t: Triangle) -> math.Vec3
pub fn Triangle.area(t: Triangle) -> f32
pub fn Triangle.barycentric(t: Triangle, p: math.Vec3) -> Option<math.Vec3>

@repr(C)
@derive(Copy, Eq)
pub struct DrawGroup {
    pub index_start: u32
    pub index_count: u32
    pub material_slot: u16
    pub flags: u16
}

/// Vértices interleaved contiguos + índices u32 canónicos en CPU + grupos +
/// bounds + contadores. No posee memoria del sistema: es un valor que la
/// `Scene` guarda en su store.
pub struct Geometry {
    vertices: Vec<u8>
    indices: Vec<u32>
    layout: VertexLayout
    groups: Vec<DrawGroup>
    bounds: math.Aabb
    topology: Topology
    vertex_count: u32
    max_index: u32
    users: u32
    revision: u32
    growths: u32
}

pub fn Geometry.new(move layout: VertexLayout) -> Geometry
/// Garantiza capacidad para `vertices` vértices y `indices` índices en total
/// (no-op si ya la hay).
pub fn Geometry.reserve(mut g: Geometry, vertices: u32, indices: u32)
pub fn Geometry.push_vertex(mut g: Geometry, bytes: [u8]) fails { GeometryError }
pub fn Geometry.push_index(mut g: Geometry, i: u32) fails { GeometryError }
pub fn Geometry.add_group(mut g: Geometry, group: DrawGroup) fails { GeometryError }
pub fn Geometry.vertex_count(g: Geometry) -> u32
pub fn Geometry.index_count(g: Geometry) -> u32
/// `index_count / 3` si `topology == Triangles`; 0 en Lines/Points.
pub fn Geometry.triangle_count(g: Geometry) -> u32
pub fn Geometry.vertices(g: Geometry) -> [u8]
pub fn Geometry.indices(g: Geometry) -> [u32]
pub fn Geometry.layout(g: Geometry) -> view VertexLayout
pub fn Geometry.bounds(g: Geometry) -> math.Aabb
pub fn Geometry.topology(g: Geometry) -> Topology
pub fn Geometry.set_topology(mut g: Geometry, t: Topology)
pub fn Geometry.recompute_bounds(mut g: Geometry) -> math.Aabb
pub fn Geometry.index_format(g: Geometry) -> IndexFormat
pub fn Geometry.position(g: Geometry, i: u32) -> Option<math.Vec3>
pub fn Geometry.normal(g: Geometry, i: u32) -> Option<math.Vec3>
pub fn Geometry.uv0(g: Geometry, i: u32) -> Option<math.Vec2>
pub fn Geometry.users(g: Geometry) -> u32
pub fn Geometry.revision(g: Geometry) -> u32
/// Número de pushes que tuvieron que crecer el `Vec` interno (el `reserve`
/// explícito no cuenta). Un builder que reserva exacto deja 0.
pub fn Geometry.growths(g: Geometry) -> u32
pub fn Geometry.retain(mut g: Geometry) -> u32
pub fn Geometry.release(mut g: Geometry) -> u32

/// Bounds del stream interleaved leyendo el atributo Position del layout.
pub fn compute_bounds(vertices: [u8], layout: VertexLayout) -> math.Aabb
```

```blood
// pkg/cherry3d/geometry/builders.blood
namespace cherry3d.geometry

// Cada builder calcula sus conteos exactos, reserva una vez y escribe directo
// en los Vec finales (growths == 0). Winding CCW, normales unitarias, UVs finitas.

pub fn box(size: math.Vec3, width_segments: u32, height_segments: u32, depth_segments: u32) -> Geometry
    requires size.x > 0.0 && size.y > 0.0 && size.z > 0.0 && width_segments >= 1 && height_segments >= 1 && depth_segments >= 1
pub fn plane(width: f32, height: f32, width_segments: u32, height_segments: u32) -> Geometry
    requires width > 0.0 && height > 0.0 && width_segments >= 1 && height_segments >= 1
pub fn sphere(radius: f32, width_segments: u32, height_segments: u32) -> Geometry
    requires radius > 0.0 && width_segments >= 3 && height_segments >= 2
pub fn cylinder(radius_top: f32, radius_bottom: f32, height: f32, radial_segments: u32, height_segments: u32, open_ended: bool) -> Geometry
    requires radius_top >= 0.0 && radius_bottom >= 0.0 && (radius_top > 0.0 || radius_bottom > 0.0) && height > 0.0 && radial_segments >= 3 && height_segments >= 1
pub fn cone(radius: f32, height: f32, radial_segments: u32, height_segments: u32, open_ended: bool) -> Geometry
    requires radius > 0.0 && height > 0.0 && radial_segments >= 3 && height_segments >= 1
pub fn circle(radius: f32, segments: u32, theta_start: f32, theta_length: f32) -> Geometry
    requires radius > 0.0 && segments >= 3 && theta_length > 0.0 && theta_length <= std.f32.TAU
pub fn ring(inner_radius: f32, outer_radius: f32, theta_segments: u32, phi_segments: u32, theta_start: f32, theta_length: f32) -> Geometry
    requires inner_radius >= 0.0 && outer_radius > inner_radius && theta_segments >= 3 && phi_segments >= 1 && theta_length > 0.0 && theta_length <= std.f32.TAU
pub fn torus(radius: f32, tube: f32, radial_segments: u32, tubular_segments: u32, arc: f32) -> Geometry
    requires radius > 0.0 && tube > 0.0 && radial_segments >= 3 && tubular_segments >= 3 && arc > 0.0 && arc <= std.f32.TAU
pub fn torus_knot(radius: f32, tube: f32, tubular_segments: u32, radial_segments: u32, p: u32, q: u32) -> Geometry
    requires radius > 0.0 && tube > 0.0 && tubular_segments >= 3 && radial_segments >= 3 && p >= 1 && q >= 1
pub fn capsule(radius: f32, length: f32, cap_segments: u32, radial_segments: u32) -> Geometry
    requires radius > 0.0 && length >= 0.0 && cap_segments >= 1 && radial_segments >= 3
pub fn polyhedron(vertices: [math.Vec3], indices: [u32], radius: f32, detail: u32) -> Geometry fails { GeometryError }
    requires vertices.len() >= 3 && indices.len() % 3 == 0 && radius > 0.0
```

```blood
// pkg/cherry3d/geometry/utils.blood
namespace cherry3d.geometry

/// Fusiona geometrías con el mismo layout y topología; desplaza índices.
pub fn merge(geometries: [Geometry]) -> Geometry fails { GeometryError }
/// Expande a no indexado preservando orden de triángulos.
pub fn to_non_indexed(g: Geometry) -> Geometry
/// Recalcula normales por área (acumuladas y normalizadas) sobre el layout.
pub fn compute_normals(mut g: Geometry)
/// Aristas donde el ángulo entre caras adyacentes supera `threshold_angle` (rad).
pub fn edges(g: Geometry, threshold_angle: f32) -> Geometry
/// Todas las aristas únicas de los triángulos (dedup por posición), topología Lines.
pub fn wireframe(g: Geometry) -> Geometry
```

```blood
// pkg/cherry3d/geometry/store.blood
namespace cherry3d.geometry

pub struct GeometryStore {
    items: cherry3d.core.Arena<Geometry>
    revision: u32
}

pub fn GeometryStore.new() -> GeometryStore
pub fn GeometryStore.insert(mut s: GeometryStore, move g: Geometry) -> GeometryId
pub fn GeometryStore.get(s: GeometryStore, id: GeometryId) -> Option<view Geometry>
pub fn GeometryStore.retain(mut s: GeometryStore, id: GeometryId) -> Option<u32>
pub fn GeometryStore.release(mut s: GeometryStore, id: GeometryId) -> Option<u32>
/// Libera las entradas con users == 0 y devuelve cuántas liberó.
pub fn GeometryStore.gc(mut s: GeometryStore) -> u64
pub fn GeometryStore.revision(s: GeometryStore) -> u32
pub fn GeometryStore.close(mut s: GeometryStore) -> GeometryAudit

@repr(C)
@derive(Copy, Eq)
pub struct GeometryAudit {
    pub live: u64
    pub users: u64
}
```

```blood
// pkg/cherry3d/geometry/instanced.blood
namespace cherry3d.geometry

/// Atributo sobre un buffer interleaved (equivalente a InterleavedBufferAttribute).
@repr(C)
@derive(Copy, Eq)
pub struct InterleavedAttribute {
    pub offset: u32
    pub stride: u32
    pub format: VertexFormat
}

pub struct InterleavedBuffer {
    data: Vec<u8>
    stride: u32
    count: u32
    revision: u32
}

pub fn InterleavedBuffer.new(stride: u32) -> InterleavedBuffer requires stride > 0
pub fn InterleavedBuffer.push(mut b: InterleavedBuffer, bytes: [u8]) fails { GeometryError }
pub fn InterleavedBuffer.stride(b: InterleavedBuffer) -> u32
pub fn InterleavedBuffer.count(b: InterleavedBuffer) -> u32
pub fn InterleavedBuffer.revision(b: InterleavedBuffer) -> u32
pub fn InterleavedBuffer.attribute(b: InterleavedBuffer, offset: u32, format: VertexFormat) -> Option<InterleavedAttribute>

/// Atributo respaldado por un buffer de recursos (equivalente a GLBufferAttribute).
@repr(C)
@derive(Copy, Eq)
pub struct GpuAttribute {
    pub buffer: cherry3d.resource.BufferId
    pub offset: u32
    pub stride: u32
    pub format: VertexFormat
}

pub struct InstancedBufferGeometry {
    base: Geometry
    instance_count: u32
    attributes: Vec<(Semantic, GpuAttribute)>
}

pub fn InstancedBufferGeometry.new(move base: Geometry) -> InstancedBufferGeometry
pub fn InstancedBufferGeometry.set_instance_count(mut g: InstancedBufferGeometry, n: u32)
pub fn InstancedBufferGeometry.instance_count(g: InstancedBufferGeometry) -> u32
/// false si `attr.buffer` es `BUFFER_ID_NONE`; no toca la geometría base.
pub fn InstancedBufferGeometry.set_attribute(mut g: InstancedBufferGeometry, semantic: Semantic, attr: GpuAttribute) -> bool
pub fn InstancedBufferGeometry.base(g: InstancedBufferGeometry) -> view Geometry
```

```blood
// pkg/cherry3d/geometry/error.blood
namespace cherry3d.geometry

@derive(Copy, Eq, Show)
pub enum GeometryError {
    LayoutMismatch { expected: u32, found: u32 }
    InvalidIndex { index: u32, vertex_count: u32 }
    AttributeOverflow { max: u8 }
}

pub fn GeometryError.b3d_id(e: GeometryError) -> str
```

### 5.4 `cherry3d.geometry` · math que `math` no trae (adaptadores)

```blood
// pkg/cherry3d/geometry/mathx.blood
namespace cherry3d.geometry

// math 0.0.19 ya trae: Vec2/3/4, Mat3/4, Quat, EulerRot, Transform, Aabb, Ray.
// Aquí se implementa lo que three.js tiene y math no: Mat2, Euler, Sphere, Plane,
// Triangle, Box2, Line3, Spherical, Cylindrical.

@repr(C)
@derive(Eq, Copy)
pub struct Mat2 {
    pub x_axis: math.Vec2 = math.Vec2 { x: 1.0, y: 0.0 }
    pub y_axis: math.Vec2 = math.Vec2 { x: 0.0, y: 1.0 }
}

pub fn Mat2.from_rotation(radians: f32) -> Mat2
pub fn Mat2.mul(a: Mat2, b: Mat2) -> Mat2
pub fn Mat2.mul_vec2(a: Mat2, v: math.Vec2) -> math.Vec2
pub fn Mat2.try_inverse(m: Mat2) -> Option<Mat2>
pub fn Mat2.determinant(m: Mat2) -> f32

@repr(C)
@derive(Eq, Copy)
pub struct Euler {
    pub x: f32 = 0.0
    pub y: f32 = 0.0
    pub z: f32 = 0.0
    pub order: math.EulerRot = math.EulerRot.Xyz
}

pub fn Euler.to_quat(e: Euler) -> math.Quat
pub fn Euler.from_quat(q: math.Quat, order: math.EulerRot) -> Euler

// Puentes con math: los tipos reales se usan tal cual (no se envuelven).
pub fn vec2_from_array(a: [f32; 2]) -> math.Vec2
pub fn vec2_to_array(v: math.Vec2) -> [f32; 2]
pub fn vec3_from_array(a: [f32; 3]) -> math.Vec3
pub fn vec3_to_array(v: math.Vec3) -> [f32; 3]
pub fn mat4_to_columns(m: math.Mat4) -> [f32; 16]      // column-major
pub fn mat4_from_columns(a: [f32; 16]) -> math.Mat4
pub fn aabb_to_sphere(b: math.Aabb) -> Sphere
pub fn sphere_contains_aabb(s: Sphere, b: math.Aabb) -> bool

@repr(C)
@derive(Eq, Copy)
pub struct Sphere {
    pub center: math.Vec3 = math.Vec3.ZERO
    pub radius: f32 = 0.0
}

pub fn Sphere.contains_point(s: Sphere, p: math.Vec3) -> bool
pub fn Sphere.intersects_aabb(s: Sphere, b: math.Aabb) -> bool
pub fn Sphere.from_points(points: [math.Vec3]) -> Sphere

@repr(C)
@derive(Eq, Copy)
pub struct Plane {
    pub normal: math.Vec3 = math.Vec3.Y
    pub constant: f32 = 0.0
}

@derive(Copy, Eq, Show)
pub enum PlaneSide { Back, On, Front }

pub fn Plane.distance_to_point(p: Plane, point: math.Vec3) -> f32
/// `distance > epsilon` → Front; `< -epsilon` → Back; si no, On.
pub fn Plane.classify(p: Plane, point: math.Vec3, epsilon: f32) -> PlaneSide
pub fn Plane.from_points(a: math.Vec3, b: math.Vec3, c: math.Vec3) -> Option<Plane>

@repr(C)
@derive(Eq, Copy)
pub struct Box2 {
    pub min: math.Vec2 = math.Vec2 { x: std.f32.INFINITY, y: std.f32.INFINITY }
    pub max: math.Vec2 = math.Vec2 { x: std.f32.NEG_INFINITY, y: std.f32.NEG_INFINITY }
}

pub fn Box2.contains(b: Box2, p: math.Vec2) -> bool
pub fn Box2.union(a: Box2, b: Box2) -> Box2

@repr(C)
@derive(Eq, Copy)
pub struct Line3 {
    pub start: math.Vec3 = math.Vec3.ZERO
    pub end: math.Vec3 = math.Vec3.ZERO
}

pub fn Line3.closest_point(l: Line3, p: math.Vec3) -> math.Vec3
pub fn Line3.distance_to_point(l: Line3, p: math.Vec3) -> f32

@repr(C)
@derive(Eq, Copy)
pub struct Spherical {
    pub radius: f32 = 1.0
    pub phi: f32 = 0.0
    pub theta: f32 = 0.0
}

pub fn Spherical.to_vec3(s: Spherical) -> math.Vec3
pub fn Spherical.from_vec3(v: math.Vec3) -> Spherical

@repr(C)
@derive(Eq, Copy)
pub struct Cylindrical {
    pub radius: f32 = 1.0
    pub theta: f32 = 0.0
    pub y: f32 = 0.0
}

pub fn Cylindrical.to_vec3(c: Cylindrical) -> math.Vec3
pub fn Cylindrical.from_vec3(v: math.Vec3) -> Cylindrical
```

> `Triangle` es el mismo tipo que usa la malla (a, b, c) y cubre la familia M-06 de three.js: no se duplica.

```blood
// pkg/cherry3d/geometry/curves.blood
namespace cherry3d.geometry

@derive(Copy, Eq, Show)
pub enum CurveKind { Line, QuadraticBezier, CubicBezier, CatmullRom }

pub struct Curve {
    kind: CurveKind
    points: Vec<math.Vec3>
    closed: bool
    tension: f32
}

pub fn Curve.line(a: math.Vec3, b: math.Vec3) -> Curve
pub fn Curve.quadratic(a: math.Vec3, b: math.Vec3, c: math.Vec3) -> Curve
pub fn Curve.cubic(a: math.Vec3, b: math.Vec3, c: math.Vec3, d: math.Vec3) -> Curve
pub fn Curve.catmull_rom(points: [math.Vec3], closed: bool, tension: f32) -> Curve
pub fn Curve.point(c: Curve, t: f32) -> math.Vec3
pub fn Curve.get_points(c: Curve, divisions: u32) -> Vec<math.Vec3>
pub fn Curve.length(c: Curve, divisions: u32) -> f32

pub struct CurvePath {
    curves: Vec<Curve>
    auto_close: bool
}

pub fn CurvePath.new() -> CurvePath
pub fn CurvePath.add(mut p: CurvePath, move c: Curve)
pub fn CurvePath.point(p: CurvePath, t: f32) -> math.Vec3
pub fn CurvePath.get_points(p: CurvePath, divisions: u32) -> Vec<math.Vec3>

/// Camino 2D por comandos (move/line/quad/cubic/close) que materializa puntos.
@derive(Copy, Eq, Show)
pub enum PathCommand {
    MoveTo { x: f32, y: f32 }
    LineTo { x: f32, y: f32 }
    QuadraticTo { cx: f32, cy: f32, x: f32, y: f32 }
    CubicTo { c1x: f32, c1y: f32, c2x: f32, c2y: f32, x: f32, y: f32 }
    Close
}

pub struct Path {
    commands: Vec<PathCommand>
    closed: bool
}

pub fn Path.new() -> Path
pub fn Path.move_to(mut p: Path, x: f32, y: f32)
pub fn Path.line_to(mut p: Path, x: f32, y: f32)
pub fn Path.quadratic_curve_to(mut p: Path, cx: f32, cy: f32, x: f32, y: f32)
pub fn Path.bezier_curve_to(mut p: Path, c1x: f32, c1y: f32, c2x: f32, c2y: f32, x: f32, y: f32)
pub fn Path.close_path(mut p: Path)
pub fn Path.get_points(p: Path, divisions: u32) -> Vec<math.Vec2>

pub struct Shape {
    path: Path
    holes: Vec<Path>
}

pub fn Shape.new() -> Shape
pub fn Shape.add_hole(mut s: Shape, move hole: Path)
pub fn Shape.extract_points(s: Shape, divisions: u32) -> Vec<math.Vec2>

/// Equivalente a ShapePath: registra sub-caminos con curvas y produce Shapes.
pub struct ShapePath { sub_paths: Vec<Path> }

pub fn ShapePath.new() -> ShapePath
pub fn ShapePath.move_to(mut s: ShapePath, x: f32, y: f32)
pub fn ShapePath.line_to(mut s: ShapePath, x: f32, y: f32)
pub fn ShapePath.quadratic_curve_to(mut s: ShapePath, cx: f32, cy: f32, x: f32, y: f32)
pub fn ShapePath.bezier_curve_to(mut s: ShapePath, c1x: f32, c1y: f32, c2x: f32, c2y: f32, x: f32, y: f32)
pub fn ShapePath.to_shapes(s: ShapePath) -> Vec<Shape>
```

```blood
// pkg/cherry3d/geometry/shape_utils.blood
namespace cherry3d.geometry

pub fn area(contour: [math.Vec2]) -> f32
pub fn is_clockwise(contour: [math.Vec2]) -> bool
/// Ear clipping determinista con puenteo de agujeros; devuelve triángulos como
/// índices sobre `contour ++ holes` en el orden de entrada.
pub fn triangulate(contour: [math.Vec2], holes: [[math.Vec2]]) -> Vec<[u32; 3]>
```

```blood
// pkg/cherry3d/geometry/interpolant.blood
namespace cherry3d.geometry

@derive(Copy, Eq, Show)
pub enum InterpolantKind { Linear, Cubic, Discrete }

/// Interpolación 1D sobre tiempos crecientes y valores de `stride` componentes.
pub struct Interpolant {
    kind: InterpolantKind
    times: Vec<f32>
    values: Vec<f32>
    stride: u32
}

pub fn Interpolant.new(kind: InterpolantKind, times: [f32], values: [f32], stride: u32) -> Interpolant
    requires times.len() >= 1 && stride >= 1
pub fn Interpolant.sample(i: Interpolant, t: f32, mut out: [f32])
pub fn Interpolant.component_count(i: Interpolant) -> u32
```

> `Interpolant` se entrega en M2 como tipo de datos con muestreo lineal/cúbico/discreto; la fila M-11 (Interpolant de three.js) sigue asignada a M18, donde el mixer lo usa. M2 no adelanta animación: solo provee el interpolador puro y sus tests.

### 5.5 `cherry3d.material`

```blood
// pkg/cherry3d/material/color.blood
namespace cherry3d.material

/// Color lineal recto (sin alfa) de 12 B. La codificación sRGB solo existe en
/// la frontera (I/O, swapchain); dentro del material siempre es lineal.
@repr(C)
@derive(Copy, Eq)
pub struct Color {
    pub r: f32 = 0.0
    pub g: f32 = 0.0
    pub b: f32 = 0.0
}

pub fn Color.linear(r: f32, g: f32, b: f32) -> Color
pub fn Color.srgb_u8(r: u8, g: u8, b: u8) -> Color
pub fn Color.to_srgb_u8(c: Color) -> [u8; 3]
pub fn Color.from_rgba_u32(bits: u32) -> Color
pub fn Color.to_rgba_u32(c: Color) -> u32
pub fn Color.convert(c: Color, from: color.ColorSpace, to: color.ColorSpace) -> Color
pub fn Color.lerp(a: Color, b: Color, t: f32) -> Color
pub fn Color.to_rgb(c: Color) -> color.Rgb
pub fn Color.from_rgb(c: color.Rgb) -> Color
```

```blood
// pkg/cherry3d/material/kind.blood
namespace cherry3d.material

/// Enum cerrado: las variantes se resuelven en compile-time (D-05) y el
/// `match` exhaustivo es la tabla de despacho.
@derive(Copy, Eq, Show)
pub enum MaterialKind { Unlit, Pbr, Phong, Lambert, Normal, Depth, Line, Points }

/// Nombre de la rutina de shading del rasterizador. 1:1 con MaterialKind en M2.
@derive(Copy, Eq, Show)
pub enum ShadingModel { Unlit, Pbr, Phong, Lambert, Normal, Depth, Line, Points }

pub const MATERIAL_KINDS: [MaterialKind; 8] = [
    MaterialKind.Unlit, MaterialKind.Pbr, MaterialKind.Phong, MaterialKind.Lambert,
    MaterialKind.Normal, MaterialKind.Depth, MaterialKind.Line, MaterialKind.Points,
]
pub const SHADING_MODELS: [ShadingModel; 8] = [
    ShadingModel.Unlit, ShadingModel.Pbr, ShadingModel.Phong, ShadingModel.Lambert,
    ShadingModel.Normal, ShadingModel.Depth, ShadingModel.Line, ShadingModel.Points,
]

pub fn MaterialKind.count() -> u8
pub fn ShadingModel.count() -> u8
pub fn ShadingModel.of(kind: MaterialKind) -> ShadingModel
pub fn ShadingModel.to_index(s: ShadingModel) -> u8
pub fn ShadingModel.from_index(i: u8) -> Option<ShadingModel>

@derive(Copy, Eq, Show)
pub enum AlphaMode { Opaque, Mask, Blend }

@derive(Copy, Eq, Show)
pub enum Blend { None, Normal, Additive, Subtractive, Multiply, Premultiplied }

@derive(Copy, Eq, Show)
pub enum Cull { None, Front, Back }
```

```blood
// pkg/cherry3d/material/maps.blood
namespace cherry3d.material

@derive(Copy, Eq, Show)
pub enum MapSlot { BaseColor, Normal, RoughnessMetalness, Emissive, Occlusion, Alpha }

pub const MAP_SLOT_COUNT: u64 = 6

@repr(C)
@derive(Copy, Eq)
pub struct Maps {
    slots: [cherry3d.resource.TextureId; 6]
}

pub const Maps.EMPTY: Maps = Maps { slots: [cherry3d.resource.TEXTURE_ID_NONE; 6] }

pub fn Maps.new() -> Maps
pub fn Maps.get(m: Maps, slot: MapSlot) -> cherry3d.resource.TextureId
pub fn Maps.with(m: Maps, slot: MapSlot, id: cherry3d.resource.TextureId) -> Maps
pub fn Maps.has(m: Maps, slot: MapSlot) -> bool
pub fn Maps.count(m: Maps) -> u8
```

```blood
// pkg/cherry3d/material/material.blood
namespace cherry3d.material

@derive(Copy, Eq, Show)
pub struct MaterialId { pub h: cherry3d.core.Handle }

pub const MATERIAL_ID_NONE: MaterialId = MaterialId { h: cherry3d.core.ID_NONE }

pub const FLAG_DEPTH_TEST: u32 = 1
pub const FLAG_DEPTH_WRITE: u32 = 2
pub const FLAG_VERTEX_COLORS: u32 = 4
pub const FLAG_FLAT_SHADING: u32 = 8

/// Datos de material (≤ 112 B; cierra layout en M9). `Copy`: los stores y la
/// escena lo pasan por valor, nunca por préstamo.
@repr(C)
@derive(Copy, Eq)
pub struct Material {
    pub kind: MaterialKind = MaterialKind.Unlit
    pub alpha_mode: AlphaMode = AlphaMode.Opaque
    pub blend: Blend = Blend.None
    pub cull: Cull = Cull.Back
    pub color: Color = Color { r: 1.0, g: 1.0, b: 1.0 }
    pub emissive: Color = Color { r: 0.0, g: 0.0, b: 0.0 }
    pub roughness: f32 = 1.0
    pub metalness: f32 = 0.0
    pub opacity: f32 = 1.0
    pub point_size: f32 = 1.0
    pub alpha_cutoff: f32 = 0.5
    pub maps: Maps = Maps.EMPTY
    pub flags: u32 = FLAG_DEPTH_TEST | FLAG_DEPTH_WRITE
}

pub fn Material.shading(m: Material) -> ShadingModel
pub fn Material.with_color(m: Material, c: Color) -> Material
pub fn Material.with_alpha_mode(m: Material, mode: AlphaMode) -> Material
pub fn Material.with_blend(m: Material, b: Blend) -> Material
pub fn Material.with_cull(m: Material, c: Cull) -> Material
pub fn Material.with_map(m: Material, slot: MapSlot, id: cherry3d.resource.TextureId) -> Material
pub fn Material.with_flag(m: Material, flag: u32, on: bool) -> Material
pub fn Material.validate(m: Material) -> bool

pub fn pbr() -> Material
pub fn pbr_colored(color: Color, roughness: f32, metalness: f32) -> Material
pub fn unlit(color: Color) -> Material
pub fn depth() -> Material
pub fn line(color: Color) -> Material
pub fn points(color: Color, size: f32) -> Material
```

```blood
// pkg/cherry3d/material/ext.blood
namespace cherry3d.material

/// Parámetros extendidos que no caben en Material (cierra en M9).
@repr(C)
@derive(Copy, Eq)
pub struct MaterialExt {
    pub ior: f32 = 1.5
    pub transmission: f32 = 0.0
    pub thickness: f32 = 0.0
    pub attenuation_color: Color = Color { r: 1.0, g: 1.0, b: 1.0 }
    pub attenuation_distance: f32 = 0.0
    pub clearcoat: f32 = 0.0
    pub clearcoat_roughness: f32 = 0.0
    pub iridescence: f32 = 0.0
}

pub struct MaterialExtStore {
    values: Vec<Option<MaterialExt>>
    owners: Vec<MaterialId>
    revision: u32
}

pub fn MaterialExtStore.new() -> MaterialExtStore
/// Guarda/actualiza la extensión de `id`. Los slots se indexan por el índice
/// del `MaterialId` y validan la generación; un id muerto no resuelve.
pub fn MaterialExtStore.set(mut s: MaterialExtStore, id: MaterialId, e: MaterialExt) -> Option<MaterialExt>
pub fn MaterialExtStore.get(s: MaterialExtStore, id: MaterialId) -> Option<MaterialExt>
pub fn MaterialExtStore.remove(mut s: MaterialExtStore, id: MaterialId) -> Option<MaterialExt>
pub fn MaterialExtStore.revision(s: MaterialExtStore) -> u32
pub fn MaterialExtStore.close(mut s: MaterialExtStore) -> u64
```

```blood
// pkg/cherry3d/material/store.blood
namespace cherry3d.material

pub struct MaterialStore {
    items: cherry3d.core.Arena<Material>
    revision: u32
}

pub fn MaterialStore.new() -> MaterialStore
pub fn MaterialStore.insert(mut s: MaterialStore, m: Material) -> MaterialId
pub fn MaterialStore.get(s: MaterialStore, id: MaterialId) -> Option<view Material>
pub fn MaterialStore.retain(mut s: MaterialStore, id: MaterialId) -> Option<u32>
pub fn MaterialStore.release(mut s: MaterialStore, id: MaterialId) -> Option<u32>
pub fn MaterialStore.gc(mut s: MaterialStore) -> u64
pub fn MaterialStore.revision(s: MaterialStore) -> u32
pub fn MaterialStore.close(mut s: MaterialStore) -> MaterialAudit

@repr(C)
@derive(Copy, Eq)
pub struct MaterialAudit { pub live: u64, pub users: u64 }
```

### 5.6 `cherry3d.shader`

```blood
// pkg/cherry3d/shader/uniform.blood
namespace cherry3d.shader

@derive(Copy, Eq, Show)
pub enum UniformKind {
    F32
    F32x2
    F32x3
    F32x4
    Mat3
    Mat4
    U32
    I32
    Texture2D
    Sampler
}

/// Tamaño en bytes del tipo WGSL (mat3 = 48, mat4 = 64).
pub fn UniformKind.byte_size(k: UniformKind) -> u32
/// Alineación uniform de WGSL: 4 escalares, 8 vec2, 16 vec3/vec4/matrices.
pub fn UniformKind.alignment(k: UniformKind) -> u32

/// Descriptor de un parámetro escalar/vectorial/matricial de un uniform buffer.
@derive(Eq)
pub struct Uniform {
    pub name: str
    pub kind: UniformKind
    pub offset: u32
    pub size: u32
}

/// Grupo de uniforms de una frecuencia (D-04): datos puros, sin estado mutable
/// global ni objetos Uniform de three.js.
pub struct UniformsGroup {
    binding: u32
    uniforms: Vec<Uniform>
    size: u32
}

/// Tamaño máximo de un uniform buffer (límite de binding de WebGPU): 64 KiB.
pub const MAX_UNIFORM_BYTES: u32 = 65536

pub fn UniformsGroup.new(binding: u32) -> UniformsGroup
/// Añade con el offset alineado que toque y devuelve ese offset. El nombre se
/// copia una vez (owned str). El tamaño del grupo queda siempre redondeado a
/// 16; falla con `TooLarge` si excede `MAX_UNIFORM_BYTES`.
pub fn UniformsGroup.add(mut g: UniformsGroup, name: str, kind: UniformKind) -> u32 fails { ShaderError }
/// Añade con offset explícito; falla si no está alineado, solapa o el nombre
/// se repite.
pub fn UniformsGroup.add_at(mut g: UniformsGroup, move u: Uniform) fails { ShaderError }
pub fn UniformsGroup.offset_of(g: UniformsGroup, name: str) -> Option<u32>
pub fn UniformsGroup.len(g: UniformsGroup) -> u64
pub fn UniformsGroup.size(g: UniformsGroup) -> u32
pub fn UniformsGroup.binding(g: UniformsGroup) -> u32
```

```blood
// pkg/cherry3d/shader/error.blood
namespace cherry3d.shader

@derive(Copy, Eq, Show)
pub enum ShaderError {
    Misaligned { offset: u32, alignment: u32 }
    DuplicateName { name_len: u32 }
    TooLarge { size: u32 }
}

pub fn ShaderError.b3d_id(e: ShaderError) -> str
```

```blood
// pkg/cherry3d/shader/program.blood
namespace cherry3d.shader

/// WGSL como dato: el módulo vivo de pkg/shader más los valores del schema.
pub struct Program {
    sh: shader.Shader
    values: Vec<shader.V>
}

pub fn load(id: str, source: str) -> Program fails { shader.Error }
pub fn gpu(id: str, source: str) -> Program fails { shader.Error }
pub fn Program.values(p: Program) -> [shader.V]
pub fn Program.set(mut p: Program, name: str, v: shader.V) -> bool
pub fn Program.render_cpu(p: Program, w: u64, h: u64, time: f32, mut out: Vec<u8>) fails { shader.Error }
```

```blood
// pkg/cherry3d/shader/prelude.blood
namespace cherry3d.shader

/// Prelude mínimo de cherry.3d sobre el de pkg/shader: saturación, transferencia
/// sRGB lineal y luminancia Rec.709. Funciones puras, sin estado.
pub const PRELUDE_VERSION: u32 = 1
pub const PRELUDE: str = "
fn b3d_saturate(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn b3d_srgb_to_linear(c: vec3f) -> vec3f { ... }
fn b3d_linear_to_srgb(c: vec3f) -> vec3f { ... }
fn b3d_luminance(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
"
```

### 5.7 `cherry3d.scene`

```blood
// pkg/cherry3d/scene/camera.blood
namespace cherry3d.scene

@derive(Copy, Eq)
pub enum Projection { Perspective(Perspective), Orthographic(Orthographic) }

@derive(Copy, Eq, Show)
pub enum DepthRange { ZeroToOne, NegativeOneToOne }

@repr(C)
@derive(Copy, Eq)
pub struct Perspective {
    pub fov_y: f32 = 0.8726646
    pub aspect: f32 = 1.0
    pub z_near: f32 = 0.1
    pub z_far: f32 = 1000.0
}

@repr(C)
@derive(Copy, Eq)
pub struct Orthographic {
    pub left: f32 = -1.0
    pub right: f32 = 1.0
    pub bottom: f32 = -1.0
    pub top: f32 = 1.0
    pub z_near: f32 = 0.1
    pub z_far: f32 = 1000.0
}

pub fn Perspective.validate(p: Perspective) -> bool
pub fn Orthographic.validate(o: Orthographic) -> bool

@derive(Copy, Eq, Show)
pub enum CameraError { InvalidProjection }

pub fn CameraError.b3d_id(e: CameraError) -> str

/// ≤ 232 B esperados (techo 256 B): Projection (≤32) + 3 Mat4 (192) + revisión/flags (8).
/// Layout v1 final en M2.
@repr(C)
pub struct Camera {
    projection: Projection
    view: math.Mat4
    proj: math.Mat4
    view_proj: math.Mat4
    revision: u32
    flags: u32
}

pub const Camera.LAYOUT_VERSION: u32 = 1

pub fn Camera.perspective(p: Perspective) -> Camera fails { CameraError }
pub fn Camera.orthographic(o: Orthographic) -> Camera fails { CameraError }
pub fn Camera.projection(c: Camera) -> Projection
pub fn Camera.depth_range(c: Camera) -> DepthRange
pub fn Camera.set_depth_range(mut c: Camera, r: DepthRange)
pub fn Camera.set_perspective(mut c: Camera, p: Perspective) fails { CameraError }
pub fn Camera.set_orthographic(mut c: Camera, o: Orthographic) fails { CameraError }
/// view = inverse(world); false y sin cambios si world es singular.
pub fn Camera.set_world(mut c: Camera, world: math.Mat4) -> bool
pub fn Camera.view(c: Camera) -> math.Mat4
pub fn Camera.projection_matrix(c: Camera) -> math.Mat4
pub fn Camera.view_projection(c: Camera) -> math.Mat4
pub fn Camera.frustum(c: Camera) -> Frustum
pub fn Camera.revision(c: Camera) -> u32
```

```blood
// pkg/cherry3d/scene/frustum.blood
namespace cherry3d.scene

pub const FRUSTUM_PLANE_COUNT: u64 = 6

@derive(Copy, Eq, Show)
pub enum FrustumPlane { Left, Right, Bottom, Top, Near, Far }

/// Seis planos con normal hacia dentro; un punto está dentro si su distancia
/// firmada a todos es >= 0.
@repr(C)
@derive(Copy, Eq)
pub struct Frustum {
    planes: [cherry3d.geometry.Plane; 6]
}

pub fn Frustum.from_view_projection(vp: math.Mat4) -> Frustum
pub fn Frustum.plane(f: Frustum, which: FrustumPlane) -> cherry3d.geometry.Plane
pub fn Frustum.contains_point(f: Frustum, p: math.Vec3) -> bool
pub fn Frustum.intersects_aabb(f: Frustum, b: math.Aabb) -> bool
pub fn Frustum.intersects_sphere(f: Frustum, s: cherry3d.geometry.Sphere) -> bool
```

```blood
// pkg/cherry3d/scene/light.blood
namespace cherry3d.scene

@derive(Copy, Eq, Show)
pub enum LightKind { Ambient, Directional, Point, Spot }

@derive(Copy, Eq, Show)
pub enum LightError { InvalidCone, NegativeIntensity, InvalidRange }

pub fn LightError.b3d_id(e: LightError) -> str

/// ≤ 36 B (cierra en M10). color lineal; intensidad en las unidades
/// documentadas por kind; range 0 = infinito; conos en radianes.
@repr(C)
@derive(Copy, Eq)
pub struct Light {
    pub kind: LightKind
    pub color: cherry3d.material.Color
    pub intensity: f32
    pub range: f32
    pub inner_cone: f32
    pub outer_cone: f32
    pub flags: u16
}

pub fn Light.ambient(color: cherry3d.material.Color, intensity: f32) -> Light fails { LightError }
pub fn Light.directional(color: cherry3d.material.Color, intensity: f32) -> Light fails { LightError }
pub fn Light.point(color: cherry3d.material.Color, intensity: f32, range: f32) -> Light fails { LightError }
pub fn Light.spot(color: cherry3d.material.Color, intensity: f32, range: f32, inner_cone: f32, outer_cone: f32) -> Light fails { LightError }
pub fn Light.kind(l: Light) -> LightKind
pub fn Light.intensity(l: Light) -> f32
```

```blood
// pkg/cherry3d/scene/light_shadow.blood
namespace cherry3d.scene

/// Campos de sombra de una luz; se pueblan y usan en M5/M10.
@repr(C)
@derive(Copy, Eq)
pub struct LightShadow {
    pub atlas_page: u16
    pub flags: u16
    pub bias: f32
    pub normal_bias: f32
    pub radius: f32
    pub map_size: u32
}

/// Sidecar keyed by `LightId` (valida generación); la sombra nunca vive en `Light`.
pub struct LightShadowStore {
    values: Vec<Option<LightShadow>>
    owners: Vec<LightId>
    revision: u32
}

pub fn LightShadowStore.new() -> LightShadowStore
pub fn LightShadowStore.set(mut s: LightShadowStore, id: LightId, v: LightShadow) -> Option<LightShadow>
pub fn LightShadowStore.get(s: LightShadowStore, id: LightId) -> Option<LightShadow>
pub fn LightShadowStore.remove(mut s: LightShadowStore, id: LightId) -> Option<LightShadow>
pub fn LightShadowStore.revision(s: LightShadowStore) -> u32
pub fn LightShadowStore.close(mut s: LightShadowStore) -> u64
```

```blood
// pkg/cherry3d/scene/camera_store.blood · light_store.blood
namespace cherry3d.scene

@derive(Copy, Eq, Show)
pub struct CameraId { pub h: cherry3d.core.Handle }

@derive(Copy, Eq, Show)
pub struct LightId { pub h: cherry3d.core.Handle }

pub struct CameraStore { items: cherry3d.core.Arena<Camera> }
pub struct LightStore { items: cherry3d.core.Arena<Light> }

pub fn CameraStore.new() -> CameraStore
pub fn CameraStore.insert(mut s: CameraStore, move c: Camera) -> CameraId
pub fn CameraStore.get(s: CameraStore, id: CameraId) -> Option<view Camera>
pub fn CameraStore.with_mut(mut s: CameraStore, id: CameraId, f: (mut Camera) -> ()) -> bool
pub fn CameraStore.close(mut s: CameraStore) -> u64

pub fn LightStore.new() -> LightStore
pub fn LightStore.insert(mut s: LightStore, move l: Light) -> LightId
pub fn LightStore.get(s: LightStore, id: LightId) -> Option<view Light>
pub fn LightStore.with_mut(mut s: LightStore, id: LightId, f: (mut Light) -> ()) -> bool
pub fn LightStore.close(mut s: LightStore) -> u64
```

```blood
// pkg/cherry3d/scene/trs.blood (frontera con math.Transform)
namespace cherry3d.scene

/// El grafo guarda `Trs` (40 B); `math.Transform` (48 B, afín) solo se usa en
/// la frontera. `from_transform` devuelve .None si hay shear o escala singular.
pub fn Trs.to_transform(t: Trs) -> math.Transform
pub fn Trs.from_transform(t: math.Transform) -> Option<Trs>
```

```blood
// pkg/cherry3d/scene/scene.blood (M2 añade a la Scene de M1)
namespace cherry3d.scene

pub fn Scene.add_camera(mut s: Scene, parent: NodeId, move c: Camera) -> CameraId fails { SceneError }
pub fn Scene.add_light(mut s: Scene, parent: NodeId, move l: Light) -> LightId fails { SceneError }
pub fn Scene.camera(s: Scene, id: CameraId) -> Option<view Camera>
pub fn Scene.light(s: Scene, id: LightId) -> Option<view Light>
pub fn Scene.update_camera(mut s: Scene, id: CameraId, f: (mut Camera) -> ()) -> bool
pub fn Scene.update_light(mut s: Scene, id: LightId, f: (mut Light) -> ()) -> bool
/// Orden único de cierre (§2.3): grafo → payloads → material/geometría →
/// skin/morph/instance → release/gc de ResourceStore → auditoría (todo 0).
pub fn Scene.close(mut s: Scene) -> SceneAudit

/// Extensión de M2 al `SceneAudit` de M1 (si existe, se añaden campos; la
/// forma de `close()` no cambia). Todos los contadores deben ser 0 al cerrar.
@repr(C)
@derive(Copy, Eq)
pub struct SceneAudit {
    pub nodes: u64
    pub cameras: u64
    pub lights: u64
    pub materials: u64
    pub geometries: u64
    pub resources: cherry3d.resource.ResourceAudit
}
```

### 5.8 Tabla de adaptadores math/color (qué es real y qué añade cherry.3d)

| Familia three.js | ID | Proveedor M2 | Estado |
|---|---|---|---|
| `Vector2/3/4` | M-01 | `math.Vec2/3/4` | real de `math` |
| `Matrix2` | M-02 | `cherry3d.geometry.Mat2` | nuevo (math no lo trae) |
| `Matrix3/4` | M-02 | `math.Mat3/4` | real de `math` |
| `Quaternion` | M-03 | `math.Quat` (+ `math.EulerRot`) | real de `math` |
| `Euler` | M-04 | `cherry3d.geometry.Euler` | nuevo (math solo trae `EulerRot`) |
| `Color`, `ColorManagement` | M-05 | `cherry3d.material.Color` sobre `color.Rgb`/`ColorSpace` | adaptador |
| `Box3` | M-06 | `math.Aabb` | real de `math` |
| `Sphere`, `Plane`, `Triangle` | M-06 | `geometry.Sphere`, `geometry.Plane`, `geometry.Triangle` | nuevos (Triangle vive en geometry.blood) |
| `Ray` | M-06 | `math.Ray` | real de `math` |
| `Frustum` | M-06 | `cherry3d.scene.Frustum` | nuevo (usa `geometry.Plane`) |
| `MathUtils` | M-10 | `cherry3d.core` (§5.1) | adaptador sobre `std.f32` |
| `Clock` | M-21 | `cherry3d.core.Clock` | nuevo, reloj virtual |
| `Timer` | M-22 | `cherry3d.core.Timer` | nuevo |
| `Curve`, `CurvePath` | M-23 | `cherry3d.geometry.Curve/CurvePath` | nuevos |
| `Shape`, `ShapePath`, `Path` | M-24 | `cherry3d.geometry.Shape/ShapePath/Path` | nuevos |
| `Interpolant` | (M18) | `cherry3d.geometry.Interpolant` | nuevo |
| `Box2`, `Line3`, `Spherical`, `Cylindrical` | M-06/M-10 | `cherry3d.geometry` (§5.4) | nuevos |

> Las filas M-01..M-06, M-10, M-21..M-24 figuran en el manifiesto con owner `cherry3d.core`. Por la regla dura "`cherry3d.core` solo nombra `std`" (§2.2 y AGENTS.md raíz), los adaptadores que usan `math`/`color` viven en `geometry`, `material` o `scene`; el owner del manifiesto se corrige con una nota en `docs/parity-decisions.md`. No se mete `math` en `core`.

---

## 6. Semántica contractual

### 6.1 Por qué `MaterialKind` es cerrado y `ShadingModel` 1:1

- **Closures no viven en datos.** En Blood una closure no puede guardarse en un campo de struct ni en un local (lo confirma la recon de 0.0.19 y lo asume D-04). Un material que "sepa sombrearse" no puede llevar una función. El equivalente seguro es un enum cerrado + `match` exhaustivo.
- **Compile-time de verdad (D-05).** `MaterialKind` se conoce al compilar; el rasterizador elige rutina con un `match` que el compilador verifica. No hay grafo de nodos ni objetos `Node` por frame.
- **`ShadingModel` es la rutina, no el dato.** `MaterialKind` describe qué material *es*; `ShadingModel` nombra qué rutina lo sombrea. En M2 el mapeo es 1:1 (identidad) a propósito: es el contrato más simple y comprobable. Si M9/M10 necesita separar variantes (p. ej. `Pbr` opaco vs `Pbr` con alpha test), se cambia el mapeo a 1:N con test y decisión escrita; el dato del material no cambia.
- **No existe `ShadeId`.** Un id numérico de sombreado sin tabla cerrada sería un índice mágico sin garantías. `ShadingModel` es el enum y `to_index`/`from_index` existen solo para la tabla del rasterizador.
- **Test que lo fija.** `MATERIAL_KINDS` (8) → `ShadingModel.of` → marcar `to_index` en un bitmap; si dos kinds comparten rutina o una no la tiene, el test falla. `count()` de ambos coincide. Añadir una variante a un enum rompe el `match` exhaustivo hasta actualizar la tabla.

### 6.2 Por qué el índice canónico es `u32`

- **Un solo camino en CPU.** three.js admite `u16` y `u32`; tener dos caminos duplica builders, utilidades y tests. cherry.3d almacena siempre `u32` en CPU y decide el formato de subida en el borde GPU.
- **Sin truncación silenciosa.** Con `u16`, una malla de más de 65 535 vértices desborda o se rechaza. `Geometry` guarda `max_index` y `index_format()` devuelve `U16` solo cuando `max_index < 65536`; si no, `U32`. Un test con esfera de 66 049 vértices lo fija.
- **La GPU decide.** WebGPU soporta `u32`; WebGL2 lo soporta con extensión y tiene fallback documentado en M11. La conversión a `u16` (si se pide) es una optimización de subida medida, no una decisión del núcleo.
- **Invariante.** `push_index(i)` exige `i < vertex_count`; un índice inválido es `GeometryError.InvalidIndex`, no un trap.

### 6.3 Invariantes de los builders

Todos los builders garantizan:

1. `vertices.len() == vertex_count * layout.stride` y `vertex_count` es exacto.
2. `indices.len() % 3 == 0` (Triangles) y cada índice `< vertex_count`.
3. `growths == 0`: reservan sus conteos exactos antes de escribir.
4. Winding CCW con cara frontal por defecto; normales unitarias (salvo el polo documentado) y UVs finitas.
5. `bounds` contiene todos los vértices de posición y es ajustado (min/max exactos).
6. Deterministas: mismos parámetros → mismos bytes (hash BLAKE3 idéntico).
7. Topología declarada: cerrada y watertight en box/sphere/cylinder/cone/torus/capsule; abierta documentada en plane/circle/ring y en `open_ended`.
8. Sin triángulos degenerados (los polos de la esfera se omiten en vez de emitir triángulos de área cero; el ápice del cono es un vértice repetido con normal propia documentada).
9. `index_format()` es `U16` si `max_index < 65536` y `U32` si no.
10. Un grupo `DrawGroup` por defecto cubre `[0, index_count)` exactamente una vez.

Por builder:

| Builder | Garantía específica |
|---|---|
| `box` | 6 caras con normales planas ±axis, 4 vértices por cara en segmentos 1; watertight. |
| `plane` | Normal +Z, UV 0..1, mira +Z; sin índice fuera de rango. |
| `sphere` | Polos con un vértice por anillo de longitud; seam de u duplicado (u=0 y u=1) para evitar interpolación de vuelta; normales = posición normalizada. |
| `cylinder` | Tapas solo si `!open_ended` y radio > 0; normales laterales radiales, tapas ±Y. |
| `cone` | Caso base con `radius_top == 0`; ápice con vértices repetidos y normal documentada; tapa inferior opcional. |
| `circle` | Centro + anillo; normal +Z; `theta_length` recorta. |
| `ring` | Todos los vértices entre `inner_radius` y `outer_radius`; normal +Z. |
| `torus` | UV completa (u por tubular, v por radial); `arc` recorta el tubular. |
| `torus_knot` | Curva (p,q) normalizada; mismo esquema UV que torus. |
| `capsule` | Semiesferas superior/inferior unidas por el cilindro; normales desde el eje; UV sin costura visible. |
| `polyhedron` | Cada nivel de `detail` multiplica caras por 4; todos los vértices a radio `radius`; caras CCW. |

### 6.4 Semántica de recursos y presupuesto

- `create_*` es el único punto que **carga** el presupuesto. `retain`/`release` solo mueven `users`. `gc` es el único punto que **descarga**.
- Un id con `users == 0` sigue resolviendo (`buffer(id)`/`texture(id)`) hasta el `gc`; no se puede `retain` (no resucita) y no se puede volver a liberar (no underflow).
- `create_*` sobre presupuesto insuficiente devuelve `Option.None` y **no muta** nada: ni bytes usados, ni revisión, ni arena. Nunca trapa.
- `create_*` es transaccional: reserva la memoria del valor y cobra el presupuesto con `defer` de rollback; si cualquiera de los dos falla, el store queda exactamente como estaba y la revisión no sube.
- `MemoryBudget.try_charge`/`uncharge` son atómicos: o mutan y devuelven el nuevo estado, o no mutan.
- `revision` sube con create, write y gc que libera algo; no sube con lecturas, retain, release ni operaciones fallidas.
- `close` es el cierre público: vacía las arenas y devuelve la auditoría de lo que quedaba vivo. `Scene.close()` exige `buffers == 0 && textures == 0 && bytes == 0 && budget_used == 0`; si no, es un bug de la escena, no del store.

### 6.5 Semántica de cámara y frustum

- RH, Y-up, column-major, radianes. `view = inverse(world)`; delante de la cámara es `-Z`.
- `Camera.flags` bit 0 = `DepthRange.NegativeOneToOne` (0 = `ZeroToOne`); el resto reservado y debe ser 0.
- `DepthRange.ZeroToOne` (D-07, por defecto) usa `math.Mat4.perspective_rh_zo` / `orthographic_rh_zo`; `NegativeOneToOne` usa las variantes `_no` para WebGL2.
- `Perspective.validate`: `0 < fov_y < PI`, `aspect > 0`, `0 < z_near < z_far`. `Orthographic.validate`: `left < right`, `bottom < top`, `0 < z_near < z_far`.
- Un `world` singular no cambia la cámara (`set_world` → false).
- La `Scene` no recalcula la cámara en M2: `Camera.set_world` queda expuesto y testeado; `update_world` (M1) y el render (M3) conectarán el world del nodo con la cámara.
- `Frustum.from_view_projection` extrae 6 planos con normal hacia dentro (test de un punto dentro y otro detrás). Convención exacta con `vp = proj.mul(view)` column-major: la fila `i` es `Vec4 { x: vp.x_axis[i], y: vp.y_axis[i], z: vp.z_axis[i], w: vp.w_axis[i] }`; `left = row3 + row0`, `right = row3 - row0`, `bottom = row3 + row1`, `top = row3 - row1`, `far = row3 - row2` y `near = row2` en `ZeroToOne` (o `row3 + row2` en `NegativeOneToOne`). Cada plano se normaliza y se orienta hacia dentro.
- `Camera` cierra layout en M2: campos finales, `LayoutVersion` v1 y tabla en `docs/layouts.md`. `Projection` es cerrado en M2: añadir una proyección nueva es un cambio de layout (`LayoutVersion + 1`), no un campo opcional.

### 6.6 Semántica de luces

- Color lineal (nunca sRGB). `intensity >= 0`; `range >= 0` (0 = infinito); `0 <= inner_cone <= outer_cone <= PI/2` para spot.
- `Ambient` y `Directional` ignoran `range`/conos (se documenta, no se valida en contra).
- Errores tipados con `B3D`: `InvalidCone`, `NegativeIntensity`, `InvalidRange`.
- `Light` no cierra layout en M2: queda el techo ≤ 36 B y la tabla provisional; M10 lo cierra o mueve campos a `LightShadowStore`.

### 6.7 Color

- `Color` almacena **lineal** (`r,g,b` f32) y no alfa. La alfa vive en `Material.opacity`/`TextureDesc`.
- La codificación sRGB solo existe en la frontera: `srgb_u8` al entrar, `to_srgb_u8` al salir, `convert` para cambiar de primarios. Nunca se guarda sRGB en un material.
- `Color.from_rgba_u32`/`to_rgba_u32` usan el mismo empaquetado que `color.from_rgba_u32`/`to_rgba_u32` (`0xRRGGBBAA`, sRGB).
- Las conversiones delegan en `color` y por tanto evalúan en `f64` y redondean a f32 una vez.

### 6.8 Shader

- `Uniform`/`UniformsGroup` son **datos** (D-04): nombre, tipo, offset y tamaño. No hay objeto uniform mutable ni estado global.
- Reglas de layout WGSL: escalar 4, vec2 8, vec3/vec4/matrices 16; `mat3` 48 B (3 columnas de 16), `mat4` 64 B. El tamaño del grupo se redondea a 16 en cada `add`.
- `add_at` rechaza offset no alineado, solape y nombre duplicado (`ShaderError`).
- `Program` no reimplementa el intérprete: delega en `pkg/shader` (`load_source`, `render_cpu`).

---

## 7. Tests exigidos (con asserts exactos)

> Todos los tests son `test "..." { ... }` en `*_tests.blood` con `namespace` del paquete. Las propiedades usan `verify.property(seed:, trials:)` de `pkg/verify`. Los helpers `near_identity`, `near_mat4`, `near_color`, `packed_vertex`, `triangle_positions_eq` y `all_positions_on_unit_cube` son funciones privadas del propio fichero de test.

### T1 · Recursos: release con users == 0 no libera hasta gc

```blood
test "resource: release at users == 0 waits for gc" {
    let s = ResourceStore.new(MemoryBudget.new(64))
    let id = s.create_buffer(BufferDesc { size: 64, usage: BufferUsage.VERTEX }) ??
        BufferId { h: cherry3d.core.ID_NONE }
    let rid = ResourceId.Buffer(id)
    assert !id.is_none()
    assert s.used_bytes() == 64
    assert s.retain(rid) == .Some(2)
    assert s.release(rid) == .Some(1)
    assert s.gc() == 0                      // users == 1: no es basura
    assert s.release(rid) == .Some(0)
    assert s.used_bytes() == 64             // release no descarga
    assert s.release(rid) == .None          // no underflow
    assert s.buffer(id).is_some()           // resoluble hasta gc
    assert s.retain(rid) == .None           // no resucita
    assert s.gc() == 64
    assert s.used_bytes() == 0
    assert s.buffer(id).is_none()           // generación invalidada
}
```

### T2 · MemoryBudget → Option.None sin trap

```blood
test "resource: over budget returns None and never traps" {
    let b = MemoryBudget.new(64)
    assert b.try_charge(64) == .Some(64)
    assert b.try_charge(1) == .None         // sin trap y sin mutar
    assert b.used() == 64
    assert b.remaining() == 0
    assert b.peak() == 64
    assert !b.uncharge(65)                  // no underflow
    assert b.used() == 64
    assert b.uncharge(64)
    assert b.used() == 0
    let s = ResourceStore.new(MemoryBudget.new(8))
    let a = s.create_buffer(BufferDesc { size: 8, usage: BufferUsage.VERTEX }) ?? BufferId { h: cherry3d.core.ID_NONE }
    assert !a.is_none()
    assert s.create_buffer(BufferDesc { size: 1, usage: BufferUsage.VERTEX }).is_none()
    assert s.used_bytes() == 8
    let r0 = s.revision()
    assert s.write_buffer(a, 6, [1u8, 2u8]).is_some()
    assert s.revision() == r0 + 1
    assert s.write_buffer(a, 7, [1u8, 2u8]).is_none()   // offset + len > size
    assert s.revision() == r0 + 1
    assert s.used_bytes() == 8
}
```

### T3 · Property de bounds

```blood
test "geometry: bounds contain every vertex and are tight" {
    verify.property(seed: 20261223, trials: 200) { mut t =>
        let g = Geometry.new(VertexLayout.interleaved_32())
        let n = t.uint_span(3, 64).to_u32()
        let ok = true
        for _ in 0..n {
            let p = math.Vec3.new(t.draw<f32>(), t.draw<f32>(), t.draw<f32>())
            let pushed: bool = try {
                g.push_vertex(packed_vertex(p, math.Vec3.Y, math.Vec2.ZERO))?; true
            } catch { _ => false }
            if !pushed { ok = false }
        }
        let b = g.recompute_bounds()
        for i in 0..n {
            if g.position(i) is .Some(p) {
                if !b.contains(p) { ok = false }
            } else { ok = false }
        }
        ok
    }
}
```
Además: `box(...).bounds()` es exactamente `Aabb { min: -size/2, max: size/2 }` y `merge([box, esfera trasladada]).bounds()` contiene ambos.

### T4 · Conteos exactos de primitivas

```blood
test "geometry: primitive counts are exact" {
    let b = box(math.Vec3.new(2.0, 2.0, 2.0), 1, 1, 1)
    assert b.vertex_count() == 24
    assert b.index_count() == 36
    assert b.triangle_count() == 12
    assert b.growths() == 0

    let p = plane(2.0, 2.0, 1, 1)
    assert p.vertex_count() == 4
    assert p.index_count() == 6

    let s = sphere(1.0, 8, 6)
    assert s.vertex_count() == 63       // (8+1)*(6+1)
    assert s.index_count() == 240       // 8*(6-1)*6
    assert s.triangle_count() == 80     // 8*(6-1)*2

    let c = cylinder(1.0, 1.0, 2.0, 8, 1, false)
    assert c.vertex_count() == 38       // 18 torso + 10 tapa + 10 tapa
    assert c.index_count() == 96        // 48 + 24 + 24

    let co = cone(1.0, 2.0, 8, 1, false)
    assert co.vertex_count() == 28
    assert co.index_count() == 72

    let ci = circle(1.0, 8, 0.0, std.f32.TAU)
    assert ci.vertex_count() == 10
    assert ci.index_count() == 24

    let r = ring(1.0, 2.0, 8, 1, 0.0, std.f32.TAU)
    assert r.vertex_count() == 18
    assert r.index_count() == 48

    let t = torus(1.0, 0.4, 8, 12, std.f32.TAU)
    assert t.vertex_count() == 117
    assert t.index_count() == 576

    let k = torus_knot(1.0, 0.2, 12, 8, 2, 3)
    assert k.vertex_count() == 117
    assert k.index_count() == 576
}
```
Cada builder con `growths == 0` en sus dos juegos de parámetros.

### T5 · u32 canónico y rango de índices

```blood
test "geometry: u32 is canonical and index_format narrows only for upload" {
    let small = box(math.Vec3.ONE, 1, 1, 1)
    assert small.index_format() == IndexFormat.U16
    let big = sphere(1.0, 256, 256)
    assert big.vertex_count() == 66049
    assert big.vertex_count() > 65535
    assert big.index_format() == IndexFormat.U32
    for i in 0..big.index_count() {
        assert big.indices()[i.to_u64()] < big.vertex_count()
    }
}
```

### T6 · Property de inversa de matrices

```blood
test "mathx: matrix inverse round-trips" {
    verify.property(seed: 20261223, trials: 200) { mut t =>
        let q = math.Quat.normalize_or_identity(math.Quat.from_xyzw(
            t.draw<f32>(), t.draw<f32>(), t.draw<f32>(), t.draw<f32>()))
        let m = math.Mat4.from_scale_rotation_translation(
            math.Vec3.new(t.uint_span(1, 8).to_f32(), t.uint_span(1, 8).to_f32(), t.uint_span(1, 8).to_f32()),
            q,
            math.Vec3.new(t.draw<f32>(), t.draw<f32>(), t.draw<f32>()))
        if math.Mat4.try_inverse(m) is .Some(inv) {
            let p = m.mul(inv)
            near_identity(p, 1.0e-4)
        } else {
            t.assume(false)
            true
        }
    }
}
```
Y para `Mat2`/`Mat3`: `m.mul(try_inverse(m)?)` ≈ identidad; `determinant == 0` → `.None`.

### T7 · Quat normalizado

```blood
test "mathx: quaternions normalize" {
    verify.property(seed: 20261223, trials: 200) { mut t =>
        let q = math.Quat.from_xyzw(t.draw<f32>(), t.draw<f32>(), t.draw<f32>(), t.draw<f32>())
        let n = math.Quat.normalize_or_identity(q)
        cherry3d.core.approximate_eq(n.length(), 1.0, 1.0e-5)
    }
}
```

### T8 · Color ida/vuelta

```blood
test "material: srgb round-trips for every byte" {
    for i in 0..256 {
        let v = i.to_u8()
        let c = Color.srgb_u8(v, v, v)
        assert Color.to_srgb_u8(c)[0] == v
        assert c.to_rgba_u32() == Color.from_rgba_u32(c.to_rgba_u32()).to_rgba_u32()
    }
}

test "material: color space round-trips within tolerance" {
    let c = Color.srgb_u8(64, 128, 255)
    let ap1 = c.convert(color.ColorSpace.LinearSrgb, color.ColorSpace.AcesCg)
    let back = ap1.convert(color.ColorSpace.AcesCg, color.ColorSpace.LinearSrgb)
    assert near_color(back, c, 1.0e-5)
}
```

### T9 · Topología de edges/wireframe

```blood
test "geometry: edges and wireframe topology" {
    let b = box(math.Vec3.ONE, 1, 1, 1)
    let e = edges(b, 0.0174533)            // 1°
    assert e.topology() == Topology.Lines
    assert e.index_count() == 12 * 2       // 12 aristas del cubo
    let w = wireframe(b)
    assert w.topology() == Topology.Lines
    assert w.index_count() == 18 * 2       // 12 aristas + 6 diagonales de cara
    // posición de cada extremo coincide con un vértice del cubo
    assert all_positions_on_unit_cube(e)
    assert all_positions_on_unit_cube(w)
}
```

### T10 · Cada MaterialKind tiene ShadingModel

```blood
test "material: every MaterialKind has exactly one ShadingModel" {
    assert MaterialKind.count() == 8
    assert ShadingModel.count() == 8
    let seen: [bool; 8] = [false; 8]
    for ki in 0..8 {
        let k = MATERIAL_KINDS[ki]
        let s = ShadingModel.of(k)
        let i = ShadingModel.to_index(s).to_u64()
        assert !seen[i]
        seen[i] = true
        assert ShadingModel.from_index(i.to_u8()) == .Some(s)
        assert SHADING_MODELS[i] == s
    }
    for i in 0..8 { assert seen[i] }
}

test "material: alpha mode and blend agree" {
    assert Material.validate(pbr())
    assert Material.validate(unlit(Color.linear(1.0, 1.0, 1.0)).with_alpha_mode(AlphaMode.Blend).with_blend(Blend.Normal))
    assert !Material.validate(unlit(Color.linear(1.0, 1.0, 1.0)).with_alpha_mode(AlphaMode.Opaque).with_blend(Blend.Normal))
}
```

### T11 · Tamaños `std.mem.size_of`

```blood
test "layout: M2 ceilings" {
    assert std.mem.size_of<Material>() <= 112
    assert std.mem.size_of<Camera>() <= 256
    assert std.mem.size_of<Light>() <= 36
    assert std.mem.size_of<Mesh>() <= 64        // provisional: cierra en M10
    let l = VertexLayout.interleaved_32()
    assert l.stride() == 32
    assert l.offset_of(Semantic.Position) == .Some(0)
    assert l.offset_of(Semantic.Normal) == .Some(12)
    assert l.offset_of(Semantic.Uv0) == .Some(24)
}
```
`docs/layouts.md` registra además el tamaño medido exacto de cada uno (Material, Camera, Light) y la tabla campo a campo; el techo es el assert, el exacto es documentación.

### T12 · Escritura sin copias intermedias

```blood
@budget(max_heap_allocs: 0)
priv fn push_one(mut g: Geometry, v: [u8]) fails { GeometryError } {
    g.push_vertex(v)?
}

test "geometry: push allocates nothing and reserves exactly" {
    let g = Geometry.new(VertexLayout.interleaved_32())
    g.reserve(1000, 3000)
    for i in 0..1000 { push_one(mut g, packed_vertex(...))? }
    for i in 0..3000 { g.push_index(0)? }
    assert g.growths() == 0
    assert g.vertices().len() == 1000 * 32
    assert g.indices().len() == 3000
}
```
`buffer_copies == 0` se demuestra así: 0 allocs en el push (wrapper `@budget`), 0 crecimientos tras `reserve`, y los bytes finales son exactamente `count * stride` (no hay buffer lateral).

### T13 · Cámara: proyección, inversa y frustum

```blood
test "camera: projection matches math and round-trips" {
    let p = Perspective { fov_y: std.f32.PI / 3.0, aspect: 16.0 / 9.0, z_near: 0.1, z_far: 100.0 }
    let c = Camera.perspective(p)?
    assert near_mat4(c.projection_matrix(), math.Mat4.perspective_rh_zo(p.fov_y, p.aspect, p.z_near, p.z_far), 1.0e-6)
    let _ = c.set_world(math.Mat4.look_at_rh(math.Vec3.new(0.0, 1.0, 5.0), math.Vec3.ZERO, math.Vec3.Y))
    let vp = c.view_projection()
    let inv = math.Mat4.try_inverse(vp) ?? math.Mat4.IDENTITY
    assert near_identity(vp.mul(inv), 1.0e-4)

    let f = c.frustum()
    assert f.contains_point(math.Vec3.new(0.0, 0.0, 0.0))
    assert !f.contains_point(math.Vec3.new(0.0, 0.0, 10.0))     // detrás en RH
    assert f.intersects_aabb(math.Aabb.new(math.Vec3.new(-1.0, -1.0, -1.0), math.Vec3.new(1.0, 1.0, 1.0)))
    assert !f.intersects_aabb(math.Aabb.new(math.Vec3.new(-1.0, -1.0, 10.0), math.Vec3.new(1.0, 1.0, 12.0)))
}

test "camera: invalid projections fail with a B3D code" {
    let bad: Option<CameraError> = try { Camera.perspective(Perspective { z_near: 10.0, z_far: 1.0 })?; Option.None }
        catch { e => Option.Some(e) }
    assert bad == .Some(CameraError.InvalidProjection)
    assert CameraError.InvalidProjection.b3d_id() == "B3D-0008"
}
```

### T14 · Luz: tamaño, conos y errores

```blood
test "light: fits the ceiling and validates cones" {
    assert std.mem.size_of<Light>() <= 36
    let l = Light.spot(Color.linear(1.0, 1.0, 1.0), 10.0, 5.0, 0.2, 0.4)?
    assert l.kind == LightKind.Spot
    assert l.inner_cone == 0.2
    assert l.outer_cone == 0.4
    let bad = try { Light.spot(Color.linear(1.0, 1.0, 1.0), 10.0, 5.0, 0.5, 0.2)?; false }
        catch { LightError.InvalidCone => true }
    assert bad
}
```

### T15 · Shader: layout de uniforms

```blood
test "shader: uniform offsets follow WGSL alignment" {
    let g = UniformsGroup.new(1)
    assert g.add("time", UniformKind.F32)? == 0
    assert g.add("resolution", UniformKind.F32x2)? == 8
    assert g.add("eye", UniformKind.F32x3)? == 16
    assert g.add("bias", UniformKind.F32)? == 28
    assert g.add("model", UniformKind.Mat4)? == 32
    assert g.size() == 96
    assert g.size() % 16 == 0
    assert g.offset_of("model") == .Some(32)

    let dup: Option<ShaderError> = try { g.add("time", UniformKind.F32)?; Option.None }
        catch { e => Option.Some(e) }
    assert dup == .Some(ShaderError.DuplicateName { name_len: 4 })
}

test "shader: explicit misaligned uniform is rejected" {
    let g = UniformsGroup.new(0)
    let r: Option<ShaderError> = try {
        g.add_at(Uniform { name: "bad", kind: UniformKind.Mat4, offset: 2, size: 64 })?; Option.None
    } catch { e => Option.Some(e) }
    assert r == .Some(ShaderError.Misaligned { offset: 2, alignment: 16 })
}
```

### T16 · Store de geometría: generaciones y auditoría

```blood
test "geometry store: dead ids do not resolve and close audits zero" {
    let s = GeometryStore.new()
    let id = s.insert(box(math.Vec3.ONE, 1, 1, 1))
    assert s.get(id).is_some()
    assert s.release(id) == .Some(0)
    assert s.gc() == 1
    assert s.get(id).is_none()
    assert s.retain(id).is_none()
    let audit = s.close()
    assert audit.live == 0
    assert audit.users == 0
}
```

### T17 · Clock y Timer virtuales

```blood
test "clock: virtual time only advances with the host timestamp" {
    let c = Clock.new()
    assert c.tick(1_000) == 0            // parado y sin auto-start
    assert c.elapsed_ns() == 0
    let c2 = Clock.with_auto_start(true)
    assert c2.tick(1_000) == 0           // arranca en el primer tick
    assert c2.tick(1_016_000) == 1_000_000
    assert c2.elapsed_ns() == 1_000_000
    let t = Timer.new(500)
    assert !t.tick(250)
    assert t.tick(250)
    assert t.finished()
    assert !t.tick(1)
}
```

### T18 · Determinismo de builders

```blood
test "geometry: builders are deterministic byte for byte" {
    let a = sphere(1.0, 16, 12)
    for _ in 0..10 {
        let b = sphere(1.0, 16, 12)
        assert std.hash.blake3(a.vertices()) == std.hash.blake3(b.vertices())
        assert std.hash.blake3(a.indices()) == std.hash.blake3(b.indices())
    }
}
```

### T19 · Merge, to_non_indexed y normales

```blood
test "geometry utils: merge and to_non_indexed preserve triangles" {
    let a = box(math.Vec3.ONE, 1, 1, 1)
    let b = box(math.Vec3.new(2.0, 2.0, 2.0), 2, 1, 1)
    let m = merge([a, b])?
    assert m.vertex_count() == a.vertex_count() + b.vertex_count()
    assert m.index_count() == a.index_count() + b.index_count()
    assert m.triangle_count() == a.triangle_count() + b.triangle_count()

    let e = to_non_indexed(a)
    assert e.index_count() == 0
    assert e.vertex_count() == a.index_count()
    for i in 0..a.triangle_count() {
        assert triangle_positions_eq(e, i, a, i)
    }

    let s = sphere(1.0, 16, 12)
    compute_normals(mut s)
    for i in 0..s.vertex_count() {
        if s.position(i) is .Some(p) {
            if p.length() > 0.5 {
                if s.normal(i) is .Some(n) {
                    assert math.Vec3.dot(n, math.Vec3.normalize_or_zero(p)) > 0.999
                } else { assert false }
            }
        } else { assert false }
    }
}
```
`merge` de layouts distintos falla con `GeometryError.LayoutMismatch` (test negativo con `box` + `plane`).

### T20 · ShapeUtils

```blood
test "shape utils: area, winding and triangulation" {
    let square: [math.Vec2] = [
        math.Vec2.new(0.0, 0.0), math.Vec2.new(1.0, 0.0),
        math.Vec2.new(1.0, 1.0), math.Vec2.new(0.0, 1.0),
    ]
    assert area(square) == 1.0
    assert !is_clockwise(square)
    let tris = triangulate(square, [])
    assert tris.len() == 2
    assert cherry3d.core.approximate_eq(triangle_area_sum(square, tris), 1.0, 1.0e-6)
    let reversed: [math.Vec2] = [square[3], square[2], square[1], square[0]]
    assert is_clockwise(reversed)
}
```

---

## 8. P1 del hito

Cada fila se marca en `docs/parity-status.json` con `milestone: M2`, `test_id` y `example_id`; el gate de partición debe seguir verde.

| ID | Familia three.js | Entregable M2 | Test | Ejemplo |
|---|---|---|---|---|
| M-07 | `InterleavedBuffer`, `InterleavedBufferAttribute` | `InterleavedBuffer`, `InterleavedAttribute` (§5.3) | `instanced_tests.blood` · stride/offset/round-trip | `data-smoke` |
| M-13 | `GLBufferAttribute` | `GpuAttribute` (BufferId + offset/stride/format), sin GPU | `instanced_tests.blood` · `set_attribute` con `BUFFER_ID_NONE` → `false` | `data-smoke` |
| M-22 | `Timer` | `cherry3d.core.Timer` (§5.1) | `clock_tests.blood` · T17 | `data-smoke` |
| M-23 | `Curve`, `CurvePath` | `geometry.Curve`, `CurvePath` (§5.4) | `curves_tests.blood` · punto/longitud | `geometry-gallery` |
| M-24 | `Shape`, `ShapePath`, `Path` | `geometry.Shape`, `ShapePath`, `Path` (§5.4) | `curves_tests.blood` · puntos y agujero | `geometry-gallery` |
| G-06 | `TorusGeometry` | `torus` | `builders_tests.blood` · T4 | `geometry-gallery` |
| G-07 | `TorusKnotGeometry` | `torus_knot` | `builders_tests.blood` · T4 | `geometry-gallery` |
| G-08 | `CapsuleGeometry` | `capsule` | `builders_tests.blood` · conteos y bounds | `geometry-gallery` |
| G-09 | `CircleGeometry` | `circle` | `builders_tests.blood` · T4 | `geometry-gallery` |
| G-10 | `ConeGeometry` | `cone` | `builders_tests.blood` · T4 | `geometry-gallery` |
| G-11 | `RingGeometry` | `ring` | `builders_tests.blood` · T4 | `geometry-gallery` |
| U-03 | `BufferGeometryUtils` | `merge`, `to_non_indexed`, `compute_normals`, `edges`, `wireframe` | `utils_tests.blood` · T9/T19 | `geometry-gallery` |
| U-14 | `ShapeUtils` | `area`, `is_clockwise`, `triangulate` | `shape_utils_tests.blood` · T20 | `geometry-gallery` |

> `ShapeUtils.triangulate` entrega el triangulador (ear clipping determinista con agujeros); `ShapeGeometry`/`ExtrudeGeometry` siguen siendo C1-07. Así U-14 queda cubierto sin adelantar el hito de cola.

---

## 9. Salida funcional y medible, riesgos y definición de done

### 9.1 Salida funcional (§6 M2) → prueba

| Salida del roadmap | Prueba en M2 |
|---|---|
| Property de bounds | T3 + bounds exactos de box/merge |
| Inversa de matrices | T6 (`Mat2/3/4`), T13 (`view_projection`) |
| Normalización de quaternions | T7 |
| Espacio de color ida/vuelta | T8 |
| Primitivas con conteos, normales y UVs correctos | T4 + normales/UVs finitas y unitarias en cada builder |
| `release` con `users == 0` no libera hasta `gc` | T1 |
| `MemoryBudget` → `Option.None` sin trap | T2 |
| `edges`/`wireframe` con la topología esperada | T9 |
| Cada `MaterialKind` tiene `ShadingModel` | T10 |

### 9.2 Salida medible (§6 M2 + §4) → prueba

| Medida | Techo/objetivo | Prueba |
|---|---|---|
| `Material` | ≤ 112 B (layout abierto hasta M9) | T11 + tabla en `docs/layouts.md` |
| `Camera` | ≤ 256 B y layout final | T11 + tabla final v1 |
| `Light` | ≤ 36 B (abierto hasta M10) | T11/T14 |
| `Mesh` | ≤ 64 B (abierto hasta M10) | T11 provisional |
| `DrawItem` | ≤ 56 B, versión v1 en M4 | **No en M2**: se documenta en `docs/layouts.md` como `open (M4)` y no se testea |
| Vértice típico | 32 B interleaved | T11 (offsets 0/12/24) |
| Escritura de buffers | 0 copias intermedias | T12 (0 allocs, 0 growths, bytes exactos) |
| Reallocs en escena canónica | 0 con reserve verificado | T4/T12: el `box` de `canonical.json` y todos los builders tienen `growths == 0` |
| Presupuesto excedido | `Option.None`, sin trap | T2 |
| Handles vivos al cerrar | 0 | T16 + `Scene.close().audit == 0` |
| wasm | compila y size gate verde | `blood check`, build de `wasm-smoke`, `tools/size-check.sh` |

M2 no mueve ningún `B-*` de estado: no es un hito de calibración. Si el conjunto enlazado de `wasm-smoke` cambia, `B-WASM-BASE` se mide y se publica (provisional) con acta en `bench/calibration.md`.

### 9.3 Riesgos y mitigación

| Riesgo | Mitigación |
|---|---|
| `math` no trae los tipos que el roadmap le atribuye (Sphere, Plane, Frustum, curvas…) | Tabla de dueños §5.8: cherry3d los implementa con test; el manifiesto de paridad se corrige con nota, no se finge la API. |
| `Material`/`Light`/`Camera` no caben en su techo | Campos ordenados y medidos desde el primer commit; parámetros extra a `MaterialExtStore`/`LightShadowStore`; decisión escrita en `docs/layouts.md`, nunca recorte silencioso. Si el tamaño de un enum de campo infla `Material` por encima de 112 B, los cuatro enums de 1 byte se empaquetan en un bitset `u8`/`u32` con accessors. |
| `Light` pegado al techo de 36 B sin margen para M10 | Documentado: M10 puede mover `range`/conos a `LightShadowStore` o empaquetar flags; el test de M2 solo exige ≤ 36. |
| `Option<view T>` con patrones que escapan | Bucle por índice (spike 1) y test de préstamo por paquete. |
| `let mut` o `<T: Discard>` colados en el plan | Checklist del plan y `blood check`; los snippets de este brief ya usan la forma válida. |
| `std.Json` sin arrays fijos | Nada de `@derive(std.Json)` en tipos de layout; DTOs explícitos si hace falta serializar. |
| Borrow checker al mutar un store con una vista viva | Descriptores `Copy` para datos pequeños; vistas solo de lectura; `with_mut` para mutación; funciones libres con stores separados (fallback del spike 11). |
| Slice anidado `[[math.Vec2]]` en `triangulate` no soportado | Se valida en el primer commit; fallback `Vec<[math.Vec2]>` o `Vec<Vec<math.Vec2>>` sin cambiar la semántica. |
| Dependencias nuevas (`math`, `color`, `shader`) no previstas en la tabla §2.2 | Se documentan en `package.blood` y `docs/packages.md`; todas son núcleo y la dirección sigue siendo acíclica. `core` no depende de `math`. |
| Ausencia de runner de ejemplos hasta M14 | `data-smoke`/`geometry-gallery` son apps de workspace ejecutables con `blood run`; cuando M14 llegue, se integran en `examples/INDEX.md`. |
| Divergencia f32/f64 en color | `Color` guarda f32; las conversiones delegan en `color` (f64) y se redondea una vez; tolerancia 1e-5 en ida/vuelta. |
| Defaults de campo con consts de otro paquete o `[const; N]` no aceptados por 0.0.19 | Se validan en el primer commit; fallback: constructor explícito (`Material.new()`) y `Maps` inicializado en función, sin cambiar el layout. |
| Ciclo de vida en la frontera material/scene | `Scene.close()` es el único cierre público; los stores devuelven auditoría y el test exige 0. |

### 9.4 Definition of Done

Los 9 criterios de §5.6, aplicados a M2:

1. Los 4 paquetes nuevos + las extensiones de `scene`/`core` compilan en `linux-x64` y `wasm32-unknown-unknown` (`blood check`).
2. Tests unitarios y properties (T1–T20) verdes; `blood test` completo verde.
3. Presupuestos: ningún `B-*` cambia de estado; si `B-WASM-BASE` se mide, se publica; techos de layout verdes.
4. `@budget(max_heap_allocs: 0)` en los wrappers de push y 0 allocs tras warmup; `growths == 0` en todos los builders.
5. Documentación: `AGENTS.md` de cada paquete ≤ 200 líneas, `AGENTS.md` raíz con los paquetes nuevos en su mapa, doc comments en todo `pub`, `docs/layouts.md` con las tablas de Material/Mesh/Camera/Light/vertex/DrawItem (DrawItem "no en M2"), `docs/errors.md` con B3D-0005..0014 y sus tests, `docs/packages.md` regenerado.
6. Sin dependencias de host en los paquetes de núcleo (grep de `std.sys`/`ui`/`bindings` en 0).
7. Partición de paridad verde; las 13 filas P1 del hito con `test_id`/`example_id`; las filas P0 de M2 actualizadas a su estado real.
8. AI-readiness: cada paquete nuevo tiene su `AGENTS.md`; cada código B3D emitido está registrado y testeado; `tools/ai-gates.sh no-gpu` verde en una máquina sin GPU.
9. Layouts: `Camera` congelada en M2 con su test de `size_of`; `Material`, `Mesh` y `Light` siguen abiertos con su test de techo.

Y además: un commit por tarea con el mensaje que fije el plan; `blood check`, `blood lint` y los tests del paquete verdes antes de cada commit.

---

## 10. Self-review contra el roadmap

- §6 M2 entregables: `resource` ✅ (BufferId/TextureId/ResourceStore/MemoryBudget/BufferUsage/TextureFormat/TextureDesc/revisiones/retain/release/gc) · `geometry` ✅ (GeometryId, Semantic, VertexFormat, VertexLayout, Geometry con vértices interleaved, índices u32, DrawGroup, bounds, users, revision, Triangle, los 10 builders, compute_bounds, utils merge/to_non_indexed/compute_normals/edges/wireframe, InstancedBufferGeometry e InterleavedBuffer) · `material` ✅ (MaterialKind único de 8, AlphaMode, Blend, Cull, Maps, Material ≤112 con builders pbr/unlit/depth/line/points, ShadingModel 1:1 sin ShadeId) · `scene` ✅ (Projection, Perspective, Orthographic, Camera, Frustum, Light, LightKind, Clock, Timer con la reconciliación documentada de que Clock/Timer viven en core) · adaptadores ✅ (tabla §5.8 con lo real y lo nuevo) · `shader` ✅ (WGSL como dato vía pkg/shader, Uniform/UniformsGroup, prelude) · MaterialExtStore y LightShadowStore ✅ · TextureSource/LoaderKind ✅ · P1 del hito ✅ (§8).
- §6 M2 salida funcional: los 9 puntos están mapeados en §9.1.
- §6 M2 salida medible: layout tables ✅, Camera size test sí / DrawItem no ✅, buffer copies ✅, 0 reallocs ✅.
- §6 M2 depende de: M0, M1, math, color ✅ (math/color se añaden al lock; M1 es prerequisito).
- §6 M2 riesgos: cubiertos y ampliados en §9.3.
- §2.3 dueños: GeometryStore/MaterialStore/MaterialExtStore/LightShadowStore/CameraStore/LightStore con dueño de tipo y vida en Scene ✅; `Scene.close()` como único cierre público ✅.
- §5.6/§5.7: DoD y AI-readiness ✅.
- §3.2 decisiones: D-01/D-02/D-04/D-05/D-07 citadas donde aplican ✅.
- Desviaciones declaradas: owner de paridad `cherry3d.core` corregido porque core no puede nombrar `math`; `Clock/Timer` en core (no en scene) por la misma regla; `ShapeUtils.triangulate` cubre el triangulador y C1-07 conserva shape/extrude.

---

## Resumen

M2 modela los datos de render sin render: recursos CPU con presupuesto y ciclo de vida, geometría u32 con builders y utilidades, materiales de un solo enum cerrado, cámaras/luces tipadas y descriptores de shader. Se apoyan en `math` y `color` 0.0.19 tal cual son; lo que three.js tiene y `math` no se implementa en cherry.3d con dueño explícito. Los contratos duros son: `release` no libera hasta `gc`, presupuesto excedido da `Option.None`, cada `MaterialKind` tiene un `ShadingModel`, y los techos de layout (Material ≤112 B, Camera ≤256 B, Light ≤36 B, Mesh ≤64 B, vértice 32 B) se testean con `std.mem.size_of`. Los builders reservan exacto (`growths == 0`), son deterministas y garantizan índices en rango, bounds ajustados y winding CCW. M2 cierra la `Camera` y deja abiertos Material/Mesh/Light hasta M9/M10. La verificación es `tools/ai-gates.sh no-gpu` más el build wasm y el size gate, sin tocar ningún presupuesto `B-*`.
