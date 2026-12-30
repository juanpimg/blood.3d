# M1 · Grafo de escena y modelo de objetos · Brief de hito

**Goal.** Realizar la jerarquía, el transform de mundo, los stores de payload y el
ciclo de vida de nodos de `cherry3d` en `pkg/cherry3d/scene`, cerrando los layouts
v1 de `Node` y `Trs` y dejando el grafo listo para que M2 le enchufe cámaras,
materiales y geometrías sin reabrir su contrato.

**Architecture.** `cherry3d.scene` es un paquete de núcleo puro (solo `std`,
`math` y `cherry3d.core`; sin FFI, `std.sys` ni `ui`). `SceneGraph` es una arena
generacional de `Node` con listas de hermanos intrusivas (`first_child`,
`last_child`, `next_sibling`, `prev_sibling`), profundidad cacheada, matrices de
mundo y tres contadores de revisión. `Scene` es la dueña pública: envuelve el
grafo, un interner `Names`, los stores laterales y el orden de cierre. Los ids son
newtypes generacionales de 8 bytes con la misma forma que
`cherry3d.core.Handle`; un id muerto no resuelve y todos los accesos devuelven
`Option.None`. Los cambios estructurales
durante un recorrido se hacen en dos fases: primero se colecciona el snapshot,
después se muta. El visitante nunca muta el grafo: muta stores laterales pasados
como parámetros separados (fallback adoptado del spike 11).

**Tech Stack.** Blood `0.0.19` (toolchain pinneada), `std`, `math` (`blood pkg add
math`), `cherry3d.core` por `.Path`; `verify` solo como `test_deps`. Targets:
nativo (`linux-x64`) para tests y `wasm32-unknown-unknown` para compilación del
probe. Sin GPU: todo el hito es CPU/software.

**Spec.** `/home/jp/Escritorio/Proyectos/cherry3d/docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md`
§1 (principios), §2.3 (dueños y cierre), §2.5 (revisiones), §3.2 (D-01..D-03),
§4 (`B-FRAME-CPU`, `B-ALLOC-HOT`, `B-TEST-TIME`) y §6 M1.

> **Modo hito.** Este brief se ejecuta en **modo hito**: un implementador hace el
> hito entero con TDD (test rojo primero, luego lo mínimo para verde) y un
> revisor audita el hito contra este documento. No es un plan por tareas: los
> cortes en commits los decide el implementador, un commit por unidad TDD.

---

## 1. Global Constraints

> **Unidades canónicas:** bytes para wasm, siempre con **brotli** como única
> compresión; MiB para binarios nativos y memoria; ms para tiempo; cuentas para
> draw calls, asignaciones, variantes y pipelines. Una cifra sin unidad no entra
> en un presupuesto.

> **Estados de presupuesto:** `provisional` → `calibrado` → `congelado`. La CI
> bloquea los `congelado` y los `calibrado`; los `provisional` se miden y se
> publican, pero no bloquean. El techo absoluto y la jerarquía subconjunto ≤
> superconjunto se respetan desde M0. Cambiar un techo o un estado exige un PR
> con la medición adjunta y un acta en `bench/calibration.md`.

> **Clases de puerta:** `dura` corre en la CI normal (CPU, software, tamaño,
> allocs, handles, goldens CPU, traza de `Gpu.Sim`); `referencia` corre en un
> runner con GPU y se publica como informe con sus números (§5.5).

> "**Debe**" es una puerta de CI. "**Objetivo**" es un número inicial que se
> calibra con la primera medición real y se congela después.

> Toolchain de Blood pinneada a **0.0.19**; ningún hito depende de un spike rojo
> de M0 (§6, M0).

> Cada hito se cierra con código, tests, goldens según §5.2, presupuestos en su
> estado, documentación, `AGENTS.md` del paquete y compilación en los targets que
> le correspondan.

> **Un dueño, muchas vistas.** Arena densa de nodos, `NodeId` de 8 bytes, stores
> laterales con dueño declarado, buffers contiguos y poquísimos handles GPU
> lineales, destruidos con `defer`. Cada recurso tiene un único cierre público
> (§2.3).

> **Cero asignaciones en hot paths.** Arena por frame, buffers persistentes,
> `Vec.clear()`/`truncate()`, scratch retenido y `@budget(max_heap_allocs: 0,
> max_buffer_copies: 0)` en wrappers de test privados que llaman al mismo símbolo
> que el bucle real.

> `@budget(max_heap_allocs: 0, max_buffer_copies: 0)` solo en wrappers privados
> de test que llaman al mismo símbolo público y con los mismos tipos que el
> bucle real; un test de comportamiento/tamaño verifica que no existe una
> variante "de test" del algoritmo. El wrapper se documenta junto al símbolo.

> **Datos compactos y contiguos.** SoA/EoR por defecto; interleaved solo cuando
> la GPU lo pida. Cada tamaño de tipo se documenta y se testea con
> `std.mem.size_of` en el hito que cierra el tipo.

> **Determinismo:** timestep fijo, semilla fija, reloj virtual, MSAA y pipeline
> sRGB fijos, cámara fija; sin fast-math, sin contracción FMA, sin reasociación
> por autovectorización; RNG sembrado. Nada de reloj real ni aleatoriedad del
> sistema en la lógica.

> **Semántica three.js, API Blood.** RH, Y-up, column-major y radianes; pero
> `NodeId`, `Option`, `fails`, `needs`, builders `with_*` y sin setters mágicos.

> **Frontera núcleo/hosts/bindings:** solo `host/*`, `bindings/*`, `loaders.io`
> y las apps nombran FFI, `std.sys` o `ui`. `cherry3d.core` solo nombra `std`.
> `spikes` y `testing` son test-only: no entran en un bundle de producción.

En M1, `cherry3d.scene` solo añade `math` y `cherry3d.core` a esa frontera.

> **Layouts congelados en M0:** `Handle` = 8 B, `StrId` = 8 B, `CoreError` ≤ 24 B.
> Todo tamaño se testea con `std.mem.size_of`.

> Un layout se congela solo cuando tiene sus campos finales, y lo congela su
> dueño con un test de `size_of` en el hito que lo cierra.

En M1 cierran `Node` (≤ 192 B) y `Trs` (40 B).

> **Sin globales mutables ni singletons ocultos** en el núcleo: servicios
> explícitos (`needs`), dueños visibles y cachés declaradas.

> **Naming:** paquetes `cherry3d.*` en `pkg/cherry3d/*`, namespace igual al nombre
> del paquete; ficheros y funciones `snake_case`; tipos `UpperCamel`; tests en
> `*_tests.blood`; carpetas de apps `kebab-case` (`wasm-smoke`). Código y nombres
> en inglés; prosa y documentos en español.

> **Doc comments:** todo item `pub` lleva `///`; `tools/check-docs.sh` lo
> verifica.

> **Errores:** códigos `C3D-XXXX` estables, registrados en `docs/errors.md` y
> documentados; `tools/check-c3d.sh` verifica las dos direcciones.

> **TDD, DRY, YAGNI:** cada cambio empieza por el test que falla, incluye solo lo
> que su hito necesita y termina con `blood check`, `blood lint`, sus tests y un
> commit.

> **No se commitea** `.blood/` ni `dist/` (ya están en `.gitignore`).

Restricciones específicas de M1, además:

- `Node` cierra en M1 con sus campos finales (incluido `render_order`) y
  `std.mem.size_of<Node>() ≤ 192`. `Trs` cierra en M1 con exactamente 40 B.
- El único cambio permitido en `pkg/` fuera de `cherry3d.scene` es
  `Arena.with_mut` en `cherry3d.core` (§5.7 y §6.8) más su test, su doc y su
  bullet de `AGENTS.md`; cualquier otro cambio de core exige un PR aparte.
- Nada de `Msg`/dispatcher de eventos en el grafo: los eventos son mensajes
  tipados de la capa de app (D-03). El grafo no guarda callbacks.
- Nada de M2+: no cámaras con proyección, ni materiales, ni geometría, ni
  `RenderList`, ni culling, ni picking, ni animación, ni host/web.

---

## 2. Review Focus

Los cinco modos de fallo más probables del hito, cada uno con el test que lo
fija. Un fallo en cualquiera bloquea el cierre.

1. **Corrupción de las listas intrusivas con `swap_remove` o al destruir.** La
   arena mueve la última entrada densa al hueco, pero los `NodeId` son slots
   lógicos: si `first_child`/`last_child`/`next_sibling`/`prev_sibling` se
   actualizan con índices densos o se olvida el nodo movido, el árbol se
   corrompe y solo se ve con un test que destruye un nodo intermedio.
   *Test que lo fija:* `graph: swap_remove keeps the moved node id alive` y
   `graph: property - destroy frees exactly the collected subtree`.

2. **Ciclo por `reparent`/`attach`.** Permitir que un nodo cuelgue de su propio
   descendiente (o de sí mismo) crea un ciclo, cuelga `update_world` y rompe el
   cierre. El chequeo debe ser inclusivo (`new_parent == id` también es ciclo) y
   no debe mutar el árbol al rechazar.
   *Test que lo fija:* `graph: reparent into a descendant is rejected` y
   `graph: property - reparent never creates a cycle`.

3. **Propagación de suciedad incompleta o de más.** Si un padre cambia y no se
   fuerzan los descendientes, quedan matrices viejas; si se recalcula todo
   siempre, `update_world` no es "solo lo sucio"; si `reparent` no marca el
   subárbol, el mundo queda pegado al padre viejo; si no se limpian las banderas,
   no es idempotente. También entra aquí el presupuesto de allocs del camino.
   *Test que lo fija:* `transform: update_world recomputes only dirty nodes`,
   `transform: parent change forces descendants`, `transform: update_world is
   idempotent`, `transform: property - world equals the parent chain product` y
   `transform: update_world performs zero heap allocations after warmup`.

4. **Aliasing/borrow checker en el visitante.** El caso natural
   `scene.add_mesh(scene.root(), …)` no compila (id prestado mientras el dueño
   está prestado mut), y destructuring de dos stores está rojo en 0.0.19. Si el
   diseño intenta esconderlo con copias o APIs "de test", el hito se cierra con
   una variante distinta del algoritmo. La forma soportada son funciones libres
   con los stores como parámetros separados y el id sacado a local.
   *Test que lo fija:* `borrow: visitor mutates a lateral store while walking`,
   `borrow: closure captures and updates a counter` y
   `borrow: for_each_mut edits nodes without aliasing the graph`.

5. **Desbordamiento del layout de `Node`.** `Payload` crece con variantes, el
   padding de `@repr(C)` se descontrola o se añade un campo "útil": el techo de
   192 B se rompe y ya no se puede congelar sin un recorte silencioso.
   *Test que lo fija:* `node: node layout v1 fits the 192 byte ceiling` y
   `node: trs layout is exactly 40 bytes`, más la tabla campo a campo de
   `docs/layouts.md`.

---

## 3. Alcance

### Entra

- `pkg/cherry3d/scene` completo de M1: ids, `Node`/`Trs`/`Payload`/`NodeFlags`/
  `NodeDesc`, `Layers`, `SceneGraph`, `Scene`, errores, stores y su cierre.
- `Arena.with_mut` en `cherry3d.core` (acceso mutable por handle; sin él los
  setters serían O(n) o romperían la identidad del id).
- Benchmark de `update_world` y probe de compilación wasm de `scene`.
- Documentación: `AGENTS.md` del paquete, `docs/layouts.md`,
  `docs/errors.md`, `docs/history/m1-closure.md`, `docs/packages.md` regenerado y filas
  de paridad.

### NO entra (M2+)

- `Projection`, `Perspective`, `Orthographic`, `Camera` con proyección,
  `Frustum`, `Clock`, `Timer`, luces con parámetros (`LightKind` y datos),
  materiales, geometría, `resource`, `shader`, `RenderList`, culling, picking,
  sombras, animación, skinning/morph/instancing con datos, loaders, hosts,
  `Msg`/dispatcher de eventos, ejemplos.
- `MaterialStore` y `GeometryStore`: sus tipos los poseen `cherry3d.material` y
  `cherry3d.geometry`, que no existen hasta M2. M1 registra su dueño y su regla
  de cierre en documentación y no los finge con tipos locales.
- Datos de `UserData` tipados: M1 entrega la forma mínima
  `UserData { tag: u32, value: u64 }`; M2 amplía si hace falta.

### Interpretaciones que el hito declara (van a `docs/history/m1-closure.md`)

- **I-1.** `MeshStore`, `CameraStore` y `LightStore` se realizan como
  `Scene.meshes/cameras/lights: Store<Mesh|Camera|Light>`. Los nombres del
  roadmap son nombres de store documentados, no tipos nominales: `type X =
  Store<Y>` está rechazado por 0.0.19 (`unsupported_type: needs a rule after
  where`), así que no se inventan alias imposibles.
- **I-2.** `MaterialStore`/`GeometryStore` llegan con sus paquetes dueños en
  M2; M1 solo deja su contrato de vida y cierre documentado.
- **I-3.** `UserDataStore` es `Scene.user_data: Map<NodeId, UserData>` (no una
  arena): así `user_data` es O(1) por identidad y `Node` no paga un handle más
  en su layout.
- **I-4.** `SceneGraph.destroy` y `SceneGraph.clear` son privados: el único
  cierre/destroy público es `Scene.destroy_node` / `Scene.close` (§2.3).
- **I-5.** `Trs` usa `math.Vec3`/`math.Quat` directamente. Los adaptadores
  `cherry3d.math` de M2 no cambian el layout v1 de `Trs` (congelado en M1).
- **I-6.** `update_world` recorre el árbol de la raíz; un subárbol `detach`ado
  (huérfano) conserva su último mundo y se actualiza al reattacharse
  (`attach`) o cuando el llamador lo reattache y pida update. Es la semántica de
  three.js (`updateMatrixWorld` recorre la raíz) y está documentado.

---

## 4. Entregables

### E-1 · `cherry3d.core`

- `pkg/cherry3d/core/arena.blood`: `Arena.with_mut` con doc `///`.
- `pkg/cherry3d/core/arena_tests.blood`: test
  `arena: with_mut edits a live value and never runs for a stale handle`.
- `pkg/cherry3d/core/AGENTS.md`: bullet de API con `with_mut`.

### E-2 · `pkg/cherry3d/scene` (paquete nuevo)

- `package.blood`: nombre `cherry3d.scene`, deps `.Path ../core` y `math`,
  `test_deps` `verify`.
- `ids.blood`: `NodeId`, `MeshId`, `CameraId`, `LightId`, constantes `*_NONE`,
  `is_none`, `index`/`generation`.
- `node.blood`: `Node`, `Trs`, `Payload`, `NodeFlags`, `NodeDesc`, `Layers`,
  `STR_NONE`.
- `transform.blood`: composición TRS → `math.Mat4`, descomposición three.js,
  look-at con convención de objeto/cámara, utilidades de matriz y quaternion.
- `graph.blood`: `SceneGraph` y su ciclo de vida.
- `stores.blood`: `Store<T>`, records `Mesh`, `Camera`, `Light`, `Skin`, `Morph`,
  `Instance`, `UserData`, `StoreAudit`, `CloseReport`.
- `scene.blood`: `Scene`, nombres, user data y cierre.
- `error.blood`: `SceneError`, `c3d_id`, `describe`.
- `wasm_probe.blood`: `namespace cherry3d.scene.wasm_probe`, `pub fn main() -> u8`
  que construye un grafo mínimo y devuelve 0 (solo compilación; Q-12).
- `AGENTS.md` ≤ 200 líneas; cita D-01 (composición `NodeId`+`Payload`, no
  herencia), D-02 (sin setters mágicos), D-03 (sin callbacks: los eventos son
  `Msg` de la capa de app) y las decisiones I-1..I-6.

### E-3 · Tests del paquete

`node_tests.blood`, `graph_tests.blood`, `transform_tests.blood`,
`stores_tests.blood`, `scene_tests.blood`, `borrow_tests.blood`,
`error_tests.blood` con los tests de §6.

### E-4 · Bench

- `bench/package.blood`: dep `.Path` a `cherry3d.scene`.
- `bench/benchmarks.blood`: `bench_update_world`.
- `bench/AGENTS.md`: actualiza la lista de deps y la descripción de
  `benchmarks.blood` (una línea cada una).
- No se toca `bench/calibration.md` ni `bench/budgets.blood`: no hay cambio de
  techo ni de estado en M1. Si `tools/ci.sh native` reescribe
  `bench/baselines/ci.json` con la entrada nueva, esa regeneración va en el PR
  como hoy; `B-BENCH` sigue `provisional`.

### E-5 · CI wasm

- `tools/ci.sh`: en la rama `wasm`, añade el build del probe de escena a
  `dist/wasm-scene-probe.wasm` (el `wasm-smoke` y su size gate no cambian).

### E-6 · Documentación

- `docs/layouts.md`: `Node` y `Trs` con `congelado (M1)`, tabla campo a campo y
  tamaño medido (`Node` 180 B esperado y ≤ 192 de techo; `Trs` 40 B).
- `docs/errors.md`: los cinco códigos nuevos `C3D-0005`..`C3D-0009`.
- `docs/package-meta.tsv`: fila
  `cherry3d.scene	núcleo	nativo + wasm	std, math` y `docs/packages.md`
  regenerado con `tools/gen-packages.sh --write`.
- `docs/history/m1-closure.md`: criterios de cierre, mediciones, interpretaciones I-1..I-6
  y desviaciones (mismo espíritu que `docs/history/m0-closure.md`).
- `docs/parity-status.json`: `test_id` de M-17, O-01, O-02, O-03, O-13 y O-15;
  el estado sigue `pending` y `example_id` vacío (no hay runner de ejemplos hasta
  M14; `covered` exige test **y** ejemplo).

---

## 5. Firmas exactas

Convención: `pub fn` es API pública; `fn` sin `pub` es privada del paquete
(0.0.19 no tiene `pub(crate)`). Los cuerpos no se muestran: la semántica
contractual va en prosa. Todo item `pub` lleva `///` en la implementación.

### 5.1 Ids, payload, flags y layers

```blood
namespace cherry3d.scene

@derive(Copy, Eq, Hash, Show)
pub struct NodeId { index: u32, generation: u32 }

pub const NODE_NONE: NodeId = NodeId { index: std.u32.MAX, generation: 0u32 }
pub const STR_NONE: StrId = StrId { index: std.u32.MAX, owner: 0u32 }

pub fn NodeId.index(id: NodeId) -> u32
pub fn NodeId.generation(id: NodeId) -> u32
pub fn NodeId.is_none(id: NodeId) -> bool

// MeshId, CameraId y LightId tienen exactamente la misma forma de 8 B,
// con MESH_NONE / CAMERA_NONE / LIGHT_NONE, .index(), .generation() e .is_none().
@derive(Copy, Eq, Hash, Show)
pub struct MeshId { index: u32, generation: u32 }

@derive(Copy, Eq, Hash, Show)
pub struct CameraId { index: u32, generation: u32 }

@derive(Copy, Eq, Hash, Show)
pub struct LightId { index: u32, generation: u32 }

pub const MESH_NONE: MeshId = MeshId { index: std.u32.MAX, generation: 0u32 }
pub const CAMERA_NONE: CameraId = CameraId { index: std.u32.MAX, generation: 0u32 }
pub const LIGHT_NONE: LightId = LightId { index: std.u32.MAX, generation: 0u32 }

@derive(Copy, Eq, Show)
pub enum Payload {
    None
    Group
    Mesh(MeshId)
    Camera(CameraId)
    Light(LightId)
}

pub fn Payload.is_none(p: Payload) -> bool

@derive(Copy, Eq, Show)
pub struct NodeFlags { bits: u32 }

pub const NODE_FLAGS_NONE: NodeFlags = NodeFlags { bits: 0u32 }
pub const NODE_VISIBLE: NodeFlags = NodeFlags { bits: 1u32 }
pub const NODE_DIRTY_LOCAL: NodeFlags = NodeFlags { bits: 2u32 }
pub const NODE_DIRTY_WORLD: NodeFlags = NodeFlags { bits: 4u32 }

pub fn NodeFlags.bits(f: NodeFlags) -> u32
pub fn NodeFlags.has(f: NodeFlags, flag: NodeFlags) -> bool
pub fn NodeFlags.with(f: NodeFlags, flag: NodeFlags) -> NodeFlags
pub fn NodeFlags.without(f: NodeFlags, flag: NodeFlags) -> NodeFlags

@derive(Copy, Eq, Show)
pub struct Layers { bits: u32 }

pub const LAYERS_DEFAULT: Layers = Layers { bits: 1u32 }

pub fn Layers.default() -> Layers
pub fn Layers.new(bits: u32) -> Layers
pub fn Layers.bits(l: Layers) -> u32
pub fn Layers.set(mut l: Layers, channel: u32) requires channel < 32u32
pub fn Layers.enable(mut l: Layers, channel: u32) requires channel < 32u32
pub fn Layers.disable(mut l: Layers, channel: u32) requires channel < 32u32
pub fn Layers.toggle(mut l: Layers, channel: u32) requires channel < 32u32
pub fn Layers.test(l: Layers, other: Layers) -> bool
pub fn Layers.is_empty(l: Layers) -> bool
```

**Semántica.**

- `NodeId`/`MeshId`/`CameraId`/`LightId` son 8 B (`std.mem.size_of`), con
  `index` de slot y `generation`. `is_none` mira solo `index == std.u32.MAX`
  (igual que `Handle.is_none`); un id real usa `generation >= 1`. Los campos son
  privados: un id solo lo emite su store/arena; no se forja desde fuera.
- `Payload.None` es un nodo transform puro; `Group` un grupo sin store;
  `Mesh/Camera/Light` llevan el id tipado del store correspondiente. Estas cinco
  variantes son **finales** en M1: añadir una sexta reabre el layout de `Node` y
  exige decisión escrita.
- `NodeFlags` es una máscara pura. `NODE_VISIBLE` es el bit de visibilidad (no
  se hereda: el culling futuro comprueba ancestros), `NODE_DIRTY_LOCAL` marca
  TRS local sin aplicar y `NODE_DIRTY_WORLD` marca un descendiente cuyo mundo
  debe recalcularse porque cambió un ancestro. Los bits internos de edición de
  `for_each_mut` no se exponen.
- `Layers` replica `three.Layers`: el canal 0 está activo por defecto
  (`LAYERS_DEFAULT.bits == 1`), `set` reemplaza la máscara por `1 << channel`,
  `enable`/`disable`/`toggle` operan un canal y `test` es
  `(l.bits & other.bits) != 0`. `channel >= 32` es un `requires` (bug del
  llamador, trap), no un `fails`.

### 5.2 Trs, Node y layout v1

```blood
@repr(C)
@derive(Copy, Eq, Show)
pub struct Trs {
    pub translation: math.Vec3,
    pub rotation: math.Quat,
    pub scale: math.Vec3,
}

pub const TRS_IDENTITY: Trs = Trs {
    translation: math.Vec3 { x: 0.0, y: 0.0, z: 0.0 },
    rotation: math.Quat { x: 0.0, y: 0.0, z: 0.0, w: 1.0 },
    scale: math.Vec3 { x: 1.0, y: 1.0, z: 1.0 },
}

pub fn Trs.identity() -> Trs
pub fn Trs.from_translation(t: math.Vec3) -> Trs
pub fn Trs.to_mat4(t: Trs) -> math.Mat4
pub fn Trs.from_mat4(m: math.Mat4) -> Option<Trs>

@derive(Copy, Eq, Show)
pub struct NodeDesc {
    pub local: Trs = TRS_IDENTITY,
    pub layers: Layers = LAYERS_DEFAULT,
    pub render_order: i16 = 0i16,
    pub visible: bool = true,
}

@repr(C)
pub struct Node { /* campos privados; tabla v1 abajo */ }

pub fn Node.parent(n: Node) -> NodeId
pub fn Node.first_child(n: Node) -> NodeId
pub fn Node.last_child(n: Node) -> NodeId
pub fn Node.next_sibling(n: Node) -> NodeId
pub fn Node.prev_sibling(n: Node) -> NodeId
pub fn Node.depth(n: Node) -> u32
pub fn Node.local(n: Node) -> Trs
pub fn Node.world(n: Node) -> math.Mat4
pub fn Node.payload(n: Node) -> Payload
pub fn Node.layers(n: Node) -> Layers
pub fn Node.render_order(n: Node) -> i16
pub fn Node.visible(n: Node) -> bool
pub fn Node.name(n: Node) -> StrId

pub fn Node.set_local(mut n: Node, local: Trs) -> bool
pub fn Node.set_visible(mut n: Node, visible: bool) -> bool
pub fn Node.set_render_order(mut n: Node, order: i16) -> bool
pub fn Node.set_layers(mut n: Node, layers: Layers) -> bool
```

**Layout v1 de `Node` (`@repr(C)`, medido en 0.0.19).**

| # | Campo (privado) | Tipo | Bytes | Offset | Contrato |
|---|---|---|---:|---:|---|
| 1 | `parent` | `NodeId` | 8 | 0 | `NODE_NONE` en raíz |
| 2 | `first_child` | `NodeId` | 8 | 8 | cabeza de hijos |
| 3 | `last_child` | `NodeId` | 8 | 16 | cola de hijos (append O(1)) |
| 4 | `next_sibling` | `NodeId` | 8 | 24 | siguiente hermano |
| 5 | `prev_sibling` | `NodeId` | 8 | 32 | hermano anterior |
| 6 | `name` | `StrId` | 8 | 40 | `STR_NONE` o nombre internado en la escena |
| 7 | `payload` | `Payload` | 12 | 48 | 5 variantes finales |
| 8 | `local` | `Trs` | 40 | 60 | TRS local |
| 9 | `world` | `math.Mat4` | 64 | 100 | matriz de mundo (column-major) |
| 10 | `layers` | `Layers` | 4 | 164 | máscara de canales |
| 11 | `flags` | `NodeFlags` | 4 | 168 | visibilidad y suciedad |
| 12 | `depth` | `u32` | 4 | 172 | profundidad cacheada (raíz 0) |
| 13 | `render_order` | `i16` | 2 | 176 | default 0, admite negativos |
|   | padding de cola | | 2 | 178 | relleno de `@repr(C)` |
|   | **Total** | | **180** | | **≤ 192 (techo)** |

Reglas del layout:

- Los offsets de la tabla son el objetivo medido con la toolchain 0.0.19; la
  puerta es `size_of<Node>() ≤ 192` y `docs/layouts.md` recoge los offsets y el
  tamaño finales medidos. Ningún offset se congela por la tabla sin el test.
- El orden de campos es el de la tabla: primero los de 8 B, luego 4, luego 2.
  Cambiar el orden cambia offsets y exige reabrir la decisión.
- `std.mem.size_of<Trs>() == 40` es exacto: `math.Vec3` 12 + `math.Quat` 16 +
  `math.Vec3` 12, sin padding.
- `Payload` no es layout congelado, pero su tamaño medido (12 B en 0.0.19) entra
  en el presupuesto de `Node`. Si un cambio futuro lo sube, el techo de 192 se
  revisa con la tabla campo a campo; nunca se recorta una feature en silencio.
- Orden de fallback si `Node` no cabe (documentado en el PR, nunca silencioso):
  1) sacar `name` a `Scene.node_names: Map<NodeId, StrId>` (−8 B);
  2) empaquetar `Payload` como `kind: u8` + `Handle` con padding explícito;
  3) quitar `depth` cacheada y recalcular (−4 B);
  4) mover `layers` a un `Map<NodeId, Layers>` (−4 B).
  Nunca se quita `render_order`, `parent`, los hermanos, `local` ni `world`.

**Semántica de `Trs` y `Node`.**

- `Trs.to_mat4` compone `T * R * S` (traslación × rotación × escala), la misma
  convención que `three.Matrix4.compose`. `Trs.from_mat4` replica
  `three.Matrix4.decompose` + `Quaternion.setFromRotationMatrix`: extrae longitud
  de cada columna como escala, niega `scale.x` si el determinante es negativo,
  normaliza la rotación y devuelve `.None` si una columna mide 0 o hay
  componentes no finitos (three.js produciría NaN; aquí es error tipado).
- `NodeDesc` es solo datos de alta: no lleva payload ni nombre. Los defaults son
  `TRS_IDENTITY`, `LAYERS_DEFAULT`, `0i16` y visible.
- `Node.set_*` son la superficie de edición **dentro de `for_each_mut`**; el
  grafo agrega sus ediciones y sube cada contador una sola vez por recorrido.
  Fuera de `for_each_mut` no se obtiene un `mut Node`, así que no hay setters
  mágicos sueltos (D-02).

### 5.3 SceneGraph

```blood
pub struct SceneGraph { /* privado */ }

pub fn SceneGraph.new() -> SceneGraph
pub fn SceneGraph.root(g: SceneGraph) -> NodeId
pub fn SceneGraph.len(g: SceneGraph) -> u64
pub fn SceneGraph.contains(g: SceneGraph, id: NodeId) -> bool
pub fn SceneGraph.get(g: SceneGraph, id: NodeId) -> Option<view Node>

pub fn SceneGraph.add(mut g: SceneGraph, parent: NodeId, desc: NodeDesc,
                      payload: Payload) -> NodeId fails { SceneError }
pub fn SceneGraph.detach(mut g: SceneGraph, id: NodeId) -> bool
pub fn SceneGraph.reparent(mut g: SceneGraph, id: NodeId, parent: NodeId)
    fails { SceneError }
pub fn SceneGraph.attach(mut g: SceneGraph, id: NodeId, parent: NodeId)
    fails { SceneError }
pub fn SceneGraph.is_ancestor(g: SceneGraph, ancestor: NodeId, id: NodeId) -> bool

pub fn SceneGraph.set_local(mut g: SceneGraph, id: NodeId, local: Trs) -> bool
pub fn SceneGraph.look_at(mut g: SceneGraph, id: NodeId, target: math.Vec3,
                          up: math.Vec3) -> bool
pub fn SceneGraph.set_visible(mut g: SceneGraph, id: NodeId, visible: bool) -> bool
pub fn SceneGraph.set_render_order(mut g: SceneGraph, id: NodeId, order: i16) -> bool
pub fn SceneGraph.set_layers(mut g: SceneGraph, id: NodeId, layers: Layers) -> bool
pub fn SceneGraph.mark_dirty(mut g: SceneGraph, id: NodeId) -> bool
pub fn SceneGraph.mark_deform_dirty(mut g: SceneGraph, id: NodeId) -> bool
pub fn SceneGraph.update_world(mut g: SceneGraph) -> u64

pub fn SceneGraph.collect_subtree(g: SceneGraph, root: NodeId,
                                  mut out: Vec<NodeId>) -> u64
pub fn SceneGraph.for_each(g: SceneGraph, root: NodeId,
                           f: (NodeId, view Node) -> ())
pub fn SceneGraph.for_each_mut(mut g: SceneGraph, root: NodeId,
                               f: (move NodeId, mut Node) -> ()) -> u64

pub fn SceneGraph.structural_revision(g: SceneGraph) -> u64
pub fn SceneGraph.transform_revision(g: SceneGraph) -> u64
pub fn SceneGraph.deform_revision(g: SceneGraph) -> u64

// Privadas del paquete (no son API pública):
fn SceneGraph.set_name(mut g: SceneGraph, id: NodeId, name: StrId) -> bool
fn SceneGraph.set_payload(mut g: SceneGraph, id: NodeId, payload: Payload) -> bool
fn SceneGraph.destroy(mut g: SceneGraph, id: NodeId) -> u64
fn SceneGraph.clear(mut g: SceneGraph) -> u64
fn SceneGraph.update_subtree(mut g: SceneGraph, seed: NodeId) -> u64
```

**Semántica.**

- `SceneGraph.new()` crea exactamente un nodo raíz (`Payload.Group`, nombre
  `STR_NONE`, `Trs` identidad, depth 0, visible, `DIRTY_LOCAL`) y lo devuelve
  `root`. La raíz no se puede `detach`, `reparent`, `attach` como hijo ni
  `destroy`; `Scene.close` la vacía con `clear`.
- `add` exige un `parent` vivo de este grafo y appendea al final de la lista de
  hijos (orden de inserción estable). Devuelve `NodeId` y sube
  `structural_revision` en 1. El nodo nuevo nace `DIRTY_LOCAL`.
- `detach` desengancha el subárbol y lo deja huérfano (parent `NODE_NONE`), con
  la misma identidad y profundidades relativas recalculadas (raíz del huérfano
  depth 0). Devuelve `false` para id muerto o raíz. Sube `structural_revision`
  en 1 si cambió.
- `reparent(id, parent)` preserva el `Trs` local, mueve el subárbol, recalcula
  `depth` de todo el subárbol y lo marca sucio (`DIRTY_LOCAL` en su raíz).
  Errores: `NodeNotFound`, `ParentNotFound`, `WouldCycle` (parent dentro del
  subárbol, incluido `parent == id`) y `RootImmutable`. Reparent al mismo padre
  es no-op (sin bump).
- `attach(id, parent)` preserva la **matriz de mundo** (semántica
  `three.Object3D.attach`): actualiza mundos, calcula
  `local = inverse(parent.world) * id.world`, descompone y reparenta. Si la
  matriz no se puede descomponer (escala 0 o no finita) devuelve
  `SceneError.DegenerateTransform` sin mutar. Attach al mismo padre es no-op
  (sin bump). Si cambia de padre, sube `structural_revision` (+1) y
  `transform_revision` (+1 por `set_local`); si antes había suciedad, su
  `update_world` interno puede sumar su propio +1.
- `is_ancestor` es **inclusivo**: `is_ancestor(a, a)` es `true`; recorre la cadena
  de padres y no cruza huérfanos.
- `set_local` compara `Trs` (Eq) y solo muta si cambió: marca `DIRTY_LOCAL` y
  sube `transform_revision` en 1. `look_at` fija solo la rotación (preserva
  traslación y escala) con la convención de three.js descrita en §5.8 y usa
  `set_local`; devuelve `false` para id muerto, target/up no finitos o padre no
  invertible. Antes de leer el mundo, `look_at`/`attach` actualizan el árbol del
  nodo: si su ancestro superior es la raíz, `update_world`; si es un huérfano,
  `update_subtree` de ese ancestro.
- `set_visible`, `set_render_order` y `set_layers` solo mutan si cambió y suben
  `structural_revision` en 1. `mark_dirty` marca `DIRTY_LOCAL` y sube
  `transform_revision` en 1 siempre que el id viva. `mark_deform_dirty` sube
  `deform_revision` en 1 (los datos de deform llegan en M10/M18).
- `update_world` recorre el árbol de la raíz sin recursión con una **pila
  explícita retenida** (`Vec<NodeId>` en `SceneGraph`: `clear`/`push`/`pop`,
  capacidad reusada, 0 allocs tras warmup): un nodo se recalcula si tiene
  `DIRTY_LOCAL`/`DIRTY_WORLD`; al recalcular, marca a sus hijos `DIRTY_WORLD`
  (fuerza descendientes). Devuelve cuántos nodos recalculó y sube
  `transform_revision` en 1 si el conteo es > 0. Es idempotente: la segunda
  llamada sin cambios devuelve 0 y no toca las matrices. Los huérfanos no se
  recorren (I-6). `collect_subtree` y `for_each` pueden usar un walk de punteros
  o una pila local (no son hot path); la regla dura es la pila retenida en
  `update_world`. En el walk se copian los campos escalares del nodo antes de
  mutarlo: nunca se retiene un `view Node` a través de un `with_mut` (0.0.19 lo
  rechaza o lo hace inseguro).
- `collect_subtree` appendea a `out` los ids en pre-orden (raíz incluida, hijos
  en orden de inserción) y devuelve cuántos añadió; `out` no se limpia. Es el
  snapshot de la fase 1.
- `for_each` recorre en pre-orden con `view Node`; `for_each_mut` permite editar
  con `mut Node` y devuelve el número de visitados. En `for_each_mut`, los
  `Node.set_*` se agregan: `structural_revision` sube como máximo 1 y
  `transform_revision` como máximo 1 por llamada, nunca una por nodo.
- Las tres revisiones empiezan en 0 y solo crecen (nunca decrecen ni vuelven a
  0 salvo que se cree otra escena/grafo).
- Los `NodeId`/`MeshId`… son locales a su grafo/store y no llevan `SceneId`:
  pasar un id de otra escena es un error del llamador y puede colisionar por
  slot/generación. La comprobación multi-escena de §2.3 llega con `RenderList` y
  `GpuResources` (M8). `StrId` sí lleva `owner` y no cruza nunca.
- Las privadas: `set_name` fija el `StrId` del nodo sin tocar revisiones;
  `set_payload` fija el payload sin subir revisiones (el llamador
  `Scene.add_*` ya contó la transición estructural); `destroy` libera solo
  nodos (no payloads: eso es de `Scene`) y devuelve cuántos; `clear` vacía todo
  el grafo incluida la raíz y deja `root == NODE_NONE`; `update_subtree(seed)`
  aplica el mismo walk tratando `seed` como raíz (para huérfanos en `attach`).

**Tabla de revisiones (contrato).** Cada operación sube exactamente lo indicado;
las no-op y las fallidas no suben nada.

| Operación | `structural` | `transform` | `deform` |
|---|---:|---:|---:|
| `add` (y `Scene.add_*`) | +1 | 0 | 0 |
| `detach` (cambió) | +1 | 0 | 0 |
| `destroy` / `Scene.destroy_node` (≥1 nodo) | +1 | 0 | 0 |
| `reparent` (cambió) | +1 | 0 | 0 |
| `attach` (cambió) | +1 | +1 (más el update previo) | 0 |
| `set_local` (cambió) | 0 | +1 | 0 |
| `look_at` (cambió) | 0 | +1 (más el update previo) | 0 |
| `set_visible` / `set_render_order` / `set_layers` (cambió) | +1 | 0 | 0 |
| `set_name` | 0 | 0 | 0 |
| `mark_dirty` | 0 | +1 | 0 |
| `mark_deform_dirty` | 0 | 0 | +1 |
| `update_world` (recalculó > 0) | 0 | +1 | 0 |
| `for_each_mut` (con ediciones) | máx. +1 | máx. +1 | 0 |

La tabla es la que testean `scene: structural revision…`, `scene: transform
revision…`, `scene: deform revision…` y `scene: no-op setters…`.

### 5.4 Stores y records

```blood
pub struct Store<T: Discard> { /* privado: Arena<T> */ }

pub fn Store.new<T>() -> Store<T>
pub fn Store.insert<T>(mut s: Store<T>, move value: T) -> Handle
pub fn Store.remove<T>(mut s: Store<T>, h: Handle) -> Option<T>
pub fn Store.get<T>(s: Store<T>, h: Handle) -> Option<view T>
pub fn Store.contains<T>(s: Store<T>, h: Handle) -> bool
pub fn Store.len<T>(s: Store<T>) -> u64
pub fn Store.clear<T>(mut s: Store<T>) -> u64

@derive(Copy, Eq, Show)
pub struct Mesh { pub node: NodeId }
@derive(Copy, Eq, Show)
pub struct Camera { pub node: NodeId }
@derive(Copy, Eq, Show)
pub struct Light { pub node: NodeId }
@derive(Copy, Eq, Show)
pub struct Skin { pub node: NodeId }
@derive(Copy, Eq, Show)
pub struct Morph { pub node: NodeId }
@derive(Copy, Eq, Show)
pub struct Instance { pub node: NodeId }
@derive(Copy, Eq, Show)
pub struct UserData { pub tag: u32, pub value: u64 }

@derive(Copy, Eq, Show)
pub struct StoreAudit {
    pub nodes: u64,
    pub meshes: u64,
    pub cameras: u64,
    pub lights: u64,
    pub skins: u64,
    pub morphs: u64,
    pub instances: u64,
    pub user_data: u64,
}

pub fn StoreAudit.total(a: StoreAudit) -> u64
pub fn StoreAudit.is_empty(a: StoreAudit) -> bool

@derive(Copy, Eq, Show)
pub struct CloseReport {
    pub freed: StoreAudit,
    pub remaining: StoreAudit,
}
```

**Semántica.**

- `Store<T>` es la arena tipada de un dueño: reusa la generación y el
  `swap_remove` de `Arena<T>` y valida handles muertos. `clear` devuelve cuántas
  entradas liberó. `Mesh/Camera/Light/Skin/Morph/Instance` guardan en M1 solo el
  nodo dueño (8 B); sus campos de dominio llegan en M2/M10/M18 y su layout sigue
  `open`. `UserData` es la forma mínima tipada de `userData`.
- Los nombres del roadmap se realizan así (I-1/I-2): `MeshStore` =
  `Scene.meshes: Store<Mesh>`, `CameraStore` = `Scene.cameras`,
  `LightStore` = `Scene.lights`, `SkinStore` = `Scene.skins`, `MorphStore` =
  `Scene.morphs`, `InstanceStore` = `Scene.instances` y `UserDataStore` =
  `Scene.user_data: Map<NodeId, UserData>` (I-3). `MaterialStore` y
  `GeometryStore` se registran como dueños `cherry3d.material`/`cherry3d.geometry`
  y se instancian en M2.
- `StoreAudit` cuenta entradas vivas por store y nodos. `CloseReport` devuelve
  lo liberado y lo que queda: `remaining.is_empty()` es la auditoría de cierre.
  El interner `Names` no es un store y no entra en la auditoría: vive y muere con
  la escena (core `AGENTS.md`), así que `close` no lo resetea ni reutiliza sus
  índices.

### 5.5 Scene

```blood
pub struct Scene { /* privado */ }

pub fn Scene.new(owner: u32) -> Scene
pub fn Scene.owner(s: Scene) -> u32
pub fn Scene.root(s: Scene) -> NodeId
pub fn Scene.len(s: Scene) -> u64
pub fn Scene.node(s: Scene, id: NodeId) -> Option<view Node>

pub fn Scene.add_group(mut s: Scene, parent: NodeId, name: str,
                       desc: NodeDesc) -> NodeId fails { SceneError }
pub fn Scene.add_mesh(mut s: Scene, parent: NodeId, name: str,
                      desc: NodeDesc) -> NodeId fails { SceneError }
pub fn Scene.add_camera(mut s: Scene, parent: NodeId, name: str,
                        desc: NodeDesc) -> NodeId fails { SceneError }
pub fn Scene.add_light(mut s: Scene, parent: NodeId, name: str,
                       desc: NodeDesc) -> NodeId fails { SceneError }

pub fn Scene.mesh(s: Scene, id: MeshId) -> Option<view Mesh>
pub fn Scene.camera(s: Scene, id: CameraId) -> Option<view Camera>
pub fn Scene.light(s: Scene, id: LightId) -> Option<view Light>

pub fn Scene.destroy_node(mut s: Scene, id: NodeId) -> u64
pub fn Scene.detach(mut s: Scene, id: NodeId) -> bool
pub fn Scene.reparent(mut s: Scene, id: NodeId, parent: NodeId)
    fails { SceneError }
pub fn Scene.attach(mut s: Scene, id: NodeId, parent: NodeId) fails { SceneError }
pub fn Scene.set_local(mut s: Scene, id: NodeId, local: Trs) -> bool
pub fn Scene.look_at(mut s: Scene, id: NodeId, target: math.Vec3,
                     up: math.Vec3) -> bool
pub fn Scene.set_visible(mut s: Scene, id: NodeId, visible: bool) -> bool
pub fn Scene.set_render_order(mut s: Scene, id: NodeId, order: i16) -> bool
pub fn Scene.set_layers(mut s: Scene, id: NodeId, layers: Layers) -> bool
pub fn Scene.mark_dirty(mut s: Scene, id: NodeId) -> bool
pub fn Scene.mark_deform_dirty(mut s: Scene, id: NodeId) -> bool
pub fn Scene.update_world(mut s: Scene) -> u64
pub fn Scene.collect_subtree(s: Scene, root: NodeId, mut out: Vec<NodeId>) -> u64
pub fn Scene.for_each(s: Scene, root: NodeId, f: (NodeId, view Node) -> ())
pub fn Scene.for_each_mut(mut s: Scene, root: NodeId,
                          f: (move NodeId, mut Node) -> ()) -> u64

pub fn Scene.intern_name(mut s: Scene, text: str) -> StrId
pub fn Scene.resolve_name(s: Scene, id: StrId) -> Option<view str>
pub fn Scene.name(s: Scene, id: NodeId) -> Option<view str>
pub fn Scene.set_name(mut s: Scene, id: NodeId, text: str) -> bool

pub fn Scene.set_user_data(mut s: Scene, id: NodeId, move data: UserData) -> bool
pub fn Scene.user_data(s: Scene, id: NodeId) -> Option<view UserData>
pub fn Scene.remove_user_data(mut s: Scene, id: NodeId) -> bool

pub fn Scene.structural_revision(s: Scene) -> u64
pub fn Scene.transform_revision(s: Scene) -> u64
pub fn Scene.deform_revision(s: Scene) -> u64
pub fn Scene.audit(s: Scene) -> StoreAudit
pub fn Scene.close(mut s: Scene) -> CloseReport
```

**Semántica.**

- `Scene.new(owner)` crea el grafo (raíz incluida), `Names.new(owner)` y los
  stores vacíos. `owner` debe ser único entre escenas vivas: es el `owner` de
  `StrId`, y los ids de nombres de una escena no resuelven en otra.
- `add_*` valida el padre **antes** de internar el nombre o insertar en el
  store: si el padre no resuelve, devuelve `ParentNotFound` y ningún store ni
  nombre crece (rollback probado). El alta es una sola transición estructural
  (+1), aunque internamente inserte el payload y fije el `Payload`.
- `destroy_node` colecciona el subárbol, libera sus payloads (incluido
  `user_data` de cada nodo) y lo elimina del grafo; devuelve cuántos nodos
  liberó (0 para id muerto o raíz). El orden interno es grafo → payloads →
  stores, el único orden de cierre de §2.3.
- `close` vacía el grafo (raíz y huérfanos), libera todos los payloads, limpia
  todos los stores y devuelve `CloseReport`. No resetea el interner: `Names`
  vive y muere con la escena (core `AGENTS.md`). Tras `close`, la escena es
  inerte: `root` es `NODE_NONE`, `audit` es todo ceros y `add_*` falla con
  `ParentNotFound`; `close` es idempotente. No se recalibra ningún presupuesto
  por este hito.
- `set_name` interna el texto en el `Names` de la escena solo si el nodo vive
  (un id muerto devuelve `false` sin efecto); no sube ninguna revisión (el
  nombre no es estructura, transform ni deform).
- `set_user_data` es `Map.insert` por `NodeId` (reemplaza); `remove_user_data`
  devuelve si existía. `destroy_node` y `close` los borran.

### 5.6 Errores

```blood
@derive(Copy, Eq, Show)
pub enum SceneError {
    NodeNotFound { id: NodeId }
    ParentNotFound { id: NodeId }
    WouldCycle { node: NodeId, parent: NodeId }
    DegenerateTransform { node: NodeId }
    RootImmutable
}

pub fn SceneError.c3d_id(e: SceneError) -> str
pub fn SceneError.describe(e: SceneError, mut out: std.bytes.Bytes)
```

Códigos estables (se registran en `docs/errors.md`):

| Code | Variante | Causa | Sugerencia |
|---|---|---|---|
| `C3D-0005` | `NodeNotFound` | El `NodeId` no resuelve (slot libre o generación vieja). | Comprueba el id o usa `Scene.node` antes de mutar. |
| `C3D-0006` | `ParentNotFound` | El padre de un alta/reparent no resuelve. | Usa un `NodeId` vivo de la misma escena. |
| `C3D-0007` | `WouldCycle` | El reparent/attach crearía un ciclo. | Elige un padre fuera del subárbol del nodo. |
| `C3D-0008` | `DegenerateTransform` | `attach` no puede descomponer una matriz con escala 0 o no finita. | Usa escala distinta de 0 y finita. |
| `C3D-0009` | `RootImmutable` | La raíz no se puede detach/reparent/attach/destroy. | Crea un hijo o cierra la escena con `Scene.close`. |

`describe` escribe `C3D-000N: <causa> (<campo>=<valor> ...) · suggestion:
<hint>` en `out`, igual que `CoreError.describe`, sin asignar más de lo que el
`Bytes` del llamador ya posee.

### 5.7 `Arena.with_mut` (cherry3d.core)

```blood
pub fn Arena.with_mut<T, U>(mut a: Arena<T>, h: Handle, f: (mut T) -> U) -> Option<U>
```

Presta mutablemente el valor vivo detrás de `h` durante `f` y devuelve su
resultado; `.None` si `h` no resuelve (fuera de rango, generación vieja o slot
libre), en cuyo caso `f` **no se ejecuta**. Es el acceso mutable por handle que
el grafo necesita para sus setters O(1); sin él `for_each_mut` sería la única
vía y los setters serían O(n). No cambia el layout de `Arena`.

### 5.8 Semántica three.js de `look_at` y `attach`

- **`look_at(id, target, up)`** replica `Object3D.lookAt` de r188:
  - se actualiza el mundo antes de leer la posición;
  - nodo normal (`Payload.None/Group/Mesh`): el eje **+Z local** apunta de la
    posición al target;
  - cámara o luz (`Payload.Camera/Light`): el eje **−Z local** apunta al target;
  - si `target == posición`, se usa `z = (0,0,1)`; si `up` es paralelo a `z`,
    se suma `0.0001` a `z` del eje X antes de normalizar (fallback exacto de
    `Matrix4.lookAt`), de modo que nunca salen NaN;
  - con padre, la rotación local se obtiene premultiplicando por la inversa de
    la rotación del mundo del padre (extraída normalizando sus columnas, como
    `Matrix4.extractRotation`), no por su escala; padre con escala 0 o no
    finita devuelve `false`;
  - preserva traslación y escala; solo cambia `rotation`.
- **`attach(id, parent)`** replica `Object3D.attach`: preserva la matriz de mundo
  del nodo al cambiar de padre, con `local = inverse(parent.world) * id.world` y
  `Trs.from_mat4`. Matriz de mundo singular o no descomponible → error
  `DegenerateTransform`, sin mutación.

---

## 6. Tests exigidos

Todos los tests van en su `*_tests.blood` con `namespace cherry3d.scene` (salvo
el de core). Las properties usan semilla fija `20261223` y terminan en `true` o
en una expresión `bool` (el cuerpo de `verify.property` debe devolver `bool`).

Las tablas son resúmenes de contrato: citan funciones por nombre (UFCS) y
omiten el receptor cuando es obvio. En el código real, un argumento que el
callee toma por `mut` se marca `mut` en el call site (p. ej.
`g.collect_subtree(a, mut out)`, `Scene.close(mut s)`); los receptores de
método no lo necesitan.

### 6.1 `node_tests.blood`

| Test | Asserts exactos (resumen) |
|---|---|
| `node: trs layout is exactly 40 bytes` | `assert std.mem.size_of<Trs>() == 40u64` |
| `node: node layout v1 fits the 192 byte ceiling` | `assert std.mem.size_of<Node>() <= 192u64`; `assert std.mem.size_of<NodeId>() == 8u64`; `MeshId/CameraId/LightId` también 8; `assert NODE_NONE.is_none()`; `assert MESH_NONE.is_none()`; `assert CAMERA_NONE.is_none()`; `assert LIGHT_NONE.is_none()`; `assert !(NodeId { index: 0u32, generation: 1u32 }).is_none()` |
| `node: layers follow three.js channel semantics` | `assert Layers.default().bits() == 1u32`; `assert Layers.default().test(Layers.default())`; `assert !Layers.new(1u32).test(Layers.new(2u32))`; un `set(3u32)` da `bits() == 8u32`; `enable(3)` sobre default da 9; `disable(0)` deja 8; `toggle(2)` dos veces deja igual; `assert Layers.new(0u32).is_empty()` |
| `node: flags are a pure bitmask` | `let f = NODE_FLAGS_NONE.with(NODE_VISIBLE).with(NODE_DIRTY_LOCAL)`; `assert f.has(NODE_VISIBLE)`; `assert f.has(NODE_DIRTY_LOCAL)`; `assert !f.without(NODE_VISIBLE).has(NODE_VISIBLE)`; `assert NODE_FLAGS_NONE.bits() == 0u32` |
| `node: desc defaults are identity, layer 0, order 0 and visible` | `let d = NodeDesc {}`; `assert d.local == TRS_IDENTITY`; `assert d.layers == LAYERS_DEFAULT`; `assert d.render_order == 0i16`; `assert d.visible` |

### 6.2 `graph_tests.blood`

| Test | Asserts exactos (resumen) |
|---|---|
| `graph: add appends intrusive siblings` | `SceneGraph.len(SceneGraph.new()) == 1u64`; root `r`; `assert Node.payload(rootn) == .Group`; `assert Node.world(rootn) == math.Mat4.IDENTITY`; `a=add(r, Payload.None)`, `b=add(r, Payload.None)`, `c=add(r, Payload.None)`; `Node.first_child(rn) == a`; `Node.next_sibling(an) == b`; `Node.prev_sibling(bn) == a`; `Node.next_sibling(cn).is_none()`; `Node.last_child(rn) == c`; `Node.parent(an) == r`; `Node.depth(an) == 1u32`; `assert Node.payload(an) == .None`; `SceneGraph.len(g) == 4u64` |
| `graph: destroy subtree returns the freed count and invalidates ids` | root-a con b,c; `destroy(a) == 3u64`; `get(a/b/c).is_none()`; `Node.first_child(root).is_none()`; `len == 1u64` |
| `graph: swap_remove keeps the moved node id alive` | hijos a,b,c; `destroy(b)`; `get(b).is_none()`; `get(a).is_some()`; `get(c).is_some()`; `Node.next_sibling(an) == c`; `Node.prev_sibling(cn) == a`; `Node.last_child(root) == c` |
| `graph: detach leaves an orphan subtree` | a con b,c; `detach(a)`; `len` no cambia; `Node.parent(an).is_none()`; `Node.first_child(root).is_none()`; `Node.depth(an) == 0u32`; `collect_subtree(a, out) == 3u64`; attach de vuelta |
| `graph: reparent refreshes depth for the whole subtree` | root-a-b-c y root-d; `reparent(b, d)`; depths d=1, b=2, c=3; `Node.first_child(an).is_none()`; `Node.first_child(dn) == b` |
| `graph: reparent into a descendant is rejected` | `reparent(a, c)` produce `SceneError.WouldCycle`; `Node.parent(an) == r`; `Node.parent(cn) == b`; `reparent(a, a)` también `WouldCycle` |
| `graph: root is immutable` | `detach(root) == false`; `reparent(root, a)` → `RootImmutable`; `destroy(root) == 0u64`; `len` igual |
| `graph: stale ids never resolve after slot reuse` | `old=add(r)`; `destroy(old)`; `fresh=add(r)`; `fresh.index() == old.index()`; `fresh.generation() != old.generation()`; `get(old).is_none()`; `get(fresh).is_some()` |
| `graph: is_ancestor is inclusive` | `is_ancestor(a,a)`; `is_ancestor(root,c)`; `!is_ancestor(c,root)`; tras `detach(a)`: `!is_ancestor(root,b)`; `is_ancestor(a,b)` |
| `graph: collect_subtree is pre-order and appends` | `out` con un `NODE_NONE` sentinela; cadena root-a-b; `collect == 3u64`; `out[0].is_none()`; `out[1]==root`; `out[2]==a`; `out[3]==b`; `collect` de id muerto == 0 |
| `graph: for_each and for_each_mut keep one revision bump` | `for_each` ve el mismo orden que `collect_subtree`; `let sb = structural_revision(g)`, `let tb = transform_revision(g)`; `for_each_mut(... { n.set_render_order(2) })` devuelve 4; `structural == sb+1`; `transform == tb`; después, `for_each_mut(... { n.set_local(...) })` sube `transform` exactamente 1 y deja `structural` igual |
| `graph: structural changes apply in two phases` | fase 1: `collect_subtree(sub, ids) == 3`; `len` sigue igual; fase 2: destruir en orden inverso de `ids`; suma de liberados == 3; todos los ids quedan muertos; ningún id se visitó dos veces (comprobar unicidad lineal) |
| `graph: property - reparent never creates a cycle` | `verify.property(seed: 20261223, trials: 300)`: árbol aleatorio; reparents aleatorios (algunos rechazados); tras cada uno, para todo nodo vivo la cadena de padres termina y no vuelve a empezar; `true` |
| `graph: property - stale ids never resolve` | `verify.property(seed: 20261223, trials: 400)`: modelo `Map<NodeId,bool>` de vivos; ops add/destroy/reparent; `get(id).is_some() == modelo[id]`; `true` |
| `graph: property - destroy frees exactly the collected subtree` | `verify.property(seed: 20261223, trials: 200)`: `sub` no raíz; `ids = collect_subtree(sub)`; `destroy(sub) == ids.len()`; todo `ids[i]` muerto; `len` baja exactamente `ids.len()`; `true` |
| `graph: model - add detach reparent destroy conform to the reference tree` | Modelo de referencia con estado canónico `SceneShape { parent: Vec<i32>, depth: Vec<u32>, order: Vec<i16>, visible: Vec<bool> }`, acciones `Add`, `Detach`, `Reparent`, `Destroy`, `SetOrder`, `SetVisible`; `Sut` sobre `SceneGraph`; `verify.spec(model).explore(ExploreOptions { max_states: .Some(5000u64), max_depth: .Some(12u64) })` y `.conform(space, sut, ConformOptions { name: "graph: model - …" })` sin violación. Normalización idéntica en modelo y `observe`: raíces ordenadas por `NodeId.index()` ascendente, pre-orden, hijos en orden de inserción; índices canónicos 0..n. |

### 6.3 `transform_tests.blood`

Helpers del fichero: `const EPS: f32 = 0.0001`; `fn close(a: f32, b: f32) -> bool`;
`fn close_mat(a: math.Mat4, b: math.Mat4) -> bool` compara los 16 componentes.

| Test | Asserts exactos (resumen) |
|---|---|
| `transform: trs to mat4 matches math` | TRS con traslación `(1,2,3)`, rotación 90° en Y y escala `(2,2,2)`; oráculo `T * R * S` con `math.Mat4.mul(from_translation, mul(from_quat, from_scale))`; `assert close_mat(Trs.to_mat4(trs), expected)`; caso solo traslación: `w_axis == (1,2,3,1)`; `if Trs.from_mat4(expected) is .Some(back) { assert close_mat(Trs.to_mat4(back), expected) } else { assert false }`; `Trs.from_mat4(Mat4 con columna X a cero).is_none()` |
| `transform: update_world recomputes only dirty nodes` | root + 9999 hijos; primer `update_world == 10000u64`; `set_local` en 1000 hojas; segundo `== 1000u64`; tercero `== 0u64` |
| `transform: parent change forces descendants` | cadena root-a-b-c; primer update 4; `set_local(a)`; siguiente update `== 3u64` (a,b,c); el mundo de b y c cambia; después `reparent(b, root)` sobre limpio; siguiente update `== 2u64` (b,c) |
| `transform: update_world is idempotent` | snapshot de `world` por nodo; segundo update `== 0u64`; cada `world` es `==` al snapshot (Mat4 Eq) |
| `transform: update_world performs zero heap allocations after warmup` | wrapper privado `@budget(max_heap_allocs: 0) fn budget_update_world(mut g: SceneGraph) -> u64 { SceneGraph.update_world(mut g) }` documentado junto al símbolo; grafo de 10k construido y actualizado fuera; `set_local` en 1k; `let _ = budget_update_world(mut g)` |
| `transform: look_at matches three.js object and camera conventions` | objeto en origen, target `(0,0,1)`, up `(0,1,0)`: `transform_vector3(world, (0,0,1)) ≈ (0,0,1)`; cámara (via `Scene.add_camera`) en origen, mismo target: `transform_vector3(world, (0,0,-1)) ≈ (0,0,1)`; escala y traslación locales intactas; repetir el objeto bajo un padre rotado 90° en Y y comprobar la misma propiedad en mundo (la rotación local se ajusta por el padre) |
| `transform: look_at is finite on degenerate inputs` | target == posición: devuelve `true` y `math.Mat4.is_finite(world)`; up paralelo a la dirección: idem; up cero: idem; target no finito: devuelve `false` y el `Trs` local no cambia |
| `transform: attach preserves the world matrix` | padre A rotado/escalado uniforme, hijo con TRS; `w0 = world(child)` tras update; `attach(child, B)`; `update_world`; `close_mat(w0, world(child))`; `Node.parent(child) == B`; `Node.local(child)` cambió |
| `transform: attach rejects a degenerate transform` | hijo con `scale = (0,0,0)`; `attach` → `DegenerateTransform`; padre del hijo no cambia; `world` no cambia |
| `transform: property - world equals the parent chain product` | `verify.property(seed: 20261223, trials: 200)`: árbol aleatorio ≤ 32 nodos, traslación en `[-1,1]`, escala en `[0,9, 1,1]`, rotación normalizada; update; para cada nodo, producto de locales desde la raíz comparado con `world` vía `close_mat`; `true` |
| `transform: property - world matrices stay finite` | `verify.property(seed: 20261223, trials: 200)`: mismos rangos acotados generados desde `t.uint_span` convertidos a f32 (nada de valores enormes que desborden a inf); `math.Mat4.is_finite(world)` para todo nodo; `true` |

### 6.4 `stores_tests.blood`

| Test | Asserts exactos (resumen) |
|---|---|
| `stores: generations and reuse keep ids honest` | `Store<u64>`: `a=insert(10)`, `remove(a)`, `b=insert(20)`; `b.index == a.index`; `b.generation == a.generation + 1`; `get(a).is_none()`; `if get(b) is .Some(v) { assert v == 20u64 } else { assert false }` |
| `stores: swap_remove keeps the moved entry reachable` | insert 10,20,30; `remove(segundo)`; `if get(primero) is .Some(v) { assert v == 10u64 } else { assert false }`; `if get(tercero) is .Some(v) { assert v == 30u64 } else { assert false }` (se movió denso pero su id lógico sigue) |
| `stores: clear returns the freed count` | 3 inserts; `clear == 3u64`; `len == 0`; los 3 handles viejos `is_none` |
| `stores: user data is keyed by node identity` | `Scene.set_user_data(n, UserData { tag: 7, value: 42 })`; `user_data(n) is .Some(d)` con `d.tag == 7` y `d.value == 42`; `remove_user_data(n)`; `user_data(n).is_none()`; `set_user_data` sobre id muerto == false |

### 6.5 `scene_tests.blood`

| Test | Asserts exactos (resumen) |
|---|---|
| `scene: names are per scene and never cross` | `a=Scene.new(1)`, `b=Scene.new(2)`; `assert Scene.owner(a) == 1u32`; `let root_a = Scene.root(a)`; `let root_b = Scene.root(b)`; `na=add_group(mut a, root_a, "sun")?`, `nb=add_group(mut b, root_b, "moon")?`; `if name(a,na) is .Some(x) { assert x == "sun" } else { assert false }`; `if name(b,nb) is .Some(y) { assert y == "moon" } else { assert false }`; `x=intern_name(mut a,"shared")`; `resolve_name(b,x).is_none()` (owner distinto); `if resolve_name(a,x) is .Some(y) { assert y == "shared" } else { assert false }`; `name(a, root_a).is_none()` |
| `scene: add_mesh stores its payload and rolls back on a bad parent` | `let r = Scene.root(s)`; `n=add_mesh(mut s, r, "m", NodeDesc {})?`; `if node(s,n) is .Some(nd) { if nd.payload() is .Mesh(mid) { assert !mid.is_none() } else { assert false } } else { assert false }`; `audit(s).meshes == 1u64`; `add_mesh(mut s, NODE_NONE, "bad", NodeDesc {})` → `ParentNotFound`; `audit(s).meshes == 1u64`; `len(s) == 2u64` |
| `scene: destroy_node frees the payloads of the subtree` | grupo g con mesh, camera y user_data; `destroy_node(g) == 3u64`; `audit(s).meshes == 0`, `cameras == 0`, `user_data == 0`; `audit(s).nodes == 1`; ids muertos |
| `scene: close empties every store and leaves zero remaining` | un nodo de cada payload + inserciones directas de test en `skins/morphs/instances` + user_data; `let before = audit(s)`; `let report = close(mut s)`; `report.freed == before`; `report.remaining.is_empty()`; `audit(s).is_empty()`; `root(s).is_none()` |
| `scene: close is idempotent` | segundo `close` devuelve `freed` y `remaining` vacíos |
| `scene: add after close fails with ParentNotFound` | tras close, `let r = Scene.root(s)`; `add_group(mut s, r, "x", NodeDesc {})` → `ParentNotFound` |
| `scene: structural revision follows the operation table` | +1 por `add_group`, `detach`, `reparent` cambiado, `set_visible` cambiado, `set_render_order` cambiado, `set_layers` cambiado, `destroy_node`; +0 por `set_name`, setter igual y op fallida |
| `scene: transform revision follows the operation table` | +1 por `set_local` cambiado, `mark_dirty`, `look_at` cambiado y `update_world` con sucio; +0 por setter igual y `update_world` limpio |
| `scene: deform revision only follows mark_deform_dirty` | +1 por `mark_deform_dirty`; +0 por cualquier op de estructura/transform |
| `scene: no-op setters and failed ops do not bump revisions` | `set_local` igual, `set_visible` igual, `reparent` al mismo padre, `reparent` con ciclo y `mark_dirty` sobre id muerto no cambian contadores |
| `scene: render_order survives reparent and defaults to zero` | b con orden −3; reparent bajo a; `render_order(b) == -3i16`; nodo nuevo == 0 |
| `scene: payload ids survive store swap_remove` | m1,m2,m3; destroy m1; `mesh(m2).is_some()`; `mesh(m1).is_none()`; payload del nodo m2 sigue `.Mesh(m2)`; nuevo m4 reusa slot de m1 con generación mayor |
| `scene: two scenes have independent stores and names` | mesh en a; `audit(a).meshes == 1u64`; `audit(b).meshes == 0u64`; un `StrId` de a no resuelve en b (`owner` distinto); los `NodeId` son locales al store y la validación multi-escena llega con `RenderList` (§2.3) |
| `scene: property - destroy_node leaves no payload behind` | `verify.property(seed: 20261223, trials: 150)`: modelo de vivos por tipo; adds y destroys aleatorios; `audit(s).meshes == modelo_meshes` etc.; al final `close(mut s).remaining.is_empty()`; `true` |

### 6.6 `borrow_tests.blood`

| Test | Asserts exactos (resumen) |
|---|---|
| `borrow: visitor mutates a lateral store while walking` | `fn visit(g: SceneGraph, mut counts: Store<u64>) -> u64 { SceneGraph.for_each(g, SceneGraph.root(g), { _, _ => { let _ = Store.insert(mut counts, 1u64) } }); Store.len(counts) }`; grafo de 4 nodos; `visit(g, mut counts) == 4u64`; `Store.len(counts) == 4u64` |
| `borrow: closure captures and updates a counter` | `let seen = 0u64`; `for_each(g, r, { _, _ => seen += 1u64 })`; `assert seen == 4u64` |
| `borrow: for_each_mut edits nodes without aliasing the graph` | `visited = for_each_mut(g, r, { move _, mut n => { let _ = n.set_render_order(2i16) } })`; `visited == 4u64`; todo nodo tiene `render_order == 2i16`; una sola subida de `structural_revision` |

La forma soportada y documentada es la de `visit`: **funciones libres con los
stores como parámetros separados**, nunca destructuring (`let Pair { a, b } =
p` está rojo en 0.0.19) y nunca `scene.add_mesh(scene.root(), …)` (el id se saca
a un local).

### 6.7 `error_tests.blood`

| Test | Asserts exactos (resumen) |
|---|---|
| `error: every scene code has a stable C3D id` | `assert (SceneError.NodeNotFound { id: NODE_NONE }).c3d_id() == "C3D-0005"`; `assert (SceneError.ParentNotFound { id: NODE_NONE }).c3d_id() == "C3D-0006"`; `assert (SceneError.WouldCycle { node: NODE_NONE, parent: NODE_NONE }).c3d_id() == "C3D-0007"`; `assert (SceneError.DegenerateTransform { node: NODE_NONE }).c3d_id() == "C3D-0008"`; `assert SceneError.RootImmutable.c3d_id() == "C3D-0009"` |
| `error: describe names the code, the path and the suggestion` | `let out = std.bytes.Bytes.new()`; `let id = NODE_NONE`; `(SceneError.ParentNotFound { id }).describe(mut out)`; `let text = out.to_str() ?? ""`; `text.contains("C3D-0006")`, `text.contains("suggestion:")`, `text.contains("index=")`, `text.contains("generation=")` |

### 6.8 `arena_tests.blood` (core)

| Test | Asserts exactos (resumen) |
|---|---|
| `arena: with_mut edits a live value and never runs for a stale handle` | `h=insert(1u64)`; `with_mut(h, { mut v => v += 1u64 }).is_some()`; `if get(h) is .Some(v) { assert v == 2u64 } else { assert false }`; `remove(h) == .Some(2u64)`; `let ran = false`; `with_mut(h, { mut v => ran = true }).is_none()`; `assert !ran` |

### 6.9 Bench

```blood
// bench/benchmarks.blood
pub fn bench_update_world(mut b: std.perf.Bencher) -> u64
```

Construye una vez 10 000 nodos (root + hijos), hace un `update_world` de
warmup, y en cada `b.step()` marca 1 000 hojas con `mark_dirty` y llama
`update_world`, sumando los nodos recalculados al contador de retorno (trabajo
real, no eliminable). Comando:
`blood bench -k update_world`. El número se publica en `docs/history/m1-closure.md`
(sección de mediciones) con el hardware de `bench/HARDWARE.md`; no se toca
`bench/calibration.md` porque el estado de `B-FRAME-CPU` no cambia.

---

## 7. Salida funcional y salida medible

### 7.1 Salida funcional (roadmap §6 M1, literal)

> Property tests: `reparent` a un descendiente es imposible; un `NodeId` viejo
> devuelve `Option.None`; `destroy` de un subárbol devuelve cuántos nodos liberó;
> los cambios estructurales durante un recorrido se difieren en dos fases;
> `update_world` recalcula solo lo sucio y fuerza descendientes si el padre
> cambió; `look_at` y `attach` coinciden con la semántica documentada de
> three.js; `render_order` sobrevive al reparent y por defecto es 0.

Cobertura: `graph: property - reparent never creates a cycle` + `graph: reparent
into a descendant is rejected`; `graph: property - stale ids never resolve`;
`graph: property - destroy frees exactly the collected subtree`; `graph:
structural changes apply in two phases`; `transform: update_world recomputes
only dirty nodes` + `transform: parent change forces descendants`; `transform:
look_at matches three.js object and camera conventions` + `transform: attach
preserves the world matrix`; `scene: render_order survives reparent and defaults
to zero`.

### 7.2 Salida medible (roadmap §6 M1, literal)

> `std.mem.size_of<Node>() ≤ 192` con tabla campo a campo (layout v1 cerrado en
> M1); 10 000 nodos con 1 000 transforms sucios: `update_world` < 0,5 ms nativo
> (parte de `B-FRAME-CPU`); 0 asignaciones tras warmup con `@budget` en el
> wrapper; `AGENTS.md` del paquete `scene` presente y ≤ 200 líneas.

Cobertura y números:

| Métrica | Número / unidad | Clase | Cómo se demuestra |
|---|---|---|---|
| `Node` | 180 B medidos, **≤ 192 B** de techo | dura (layout) | `node: node layout v1 fits the 192 byte ceiling` + tabla en `docs/layouts.md` |
| `Trs` | **40 B** exactos | dura (layout) | `node: trs layout is exactly 40 bytes` |
| `update_world`, 10k nodos / 1k sucios | **< 0,5 ms** nativo | medición provisional; `B-FRAME-CPU` es `dura` con gate desde M10 | `bench_update_world` con `blood bench -k update_world`; p50 de 3 ejecuciones en el hardware de referencia |
| Allocs tras warmup | **0 heap allocs / 0 buffer copies** | `dura` (`B-ALLOC-HOT`, gate desde M3/M4) | wrapper `@budget(max_heap_allocs: 0)` + `transform: update_world performs zero heap allocations after warmup` |
| `AGENTS.md` de scene | **≤ 200 líneas** | `dura` (contexto) | `tools/check-context.sh` |
| Suite completa | **< 10 min nativo** (`B-TEST-TIME`) | `dura`, estado `provisional` | `blood test` cronometrado; se publica, no se congela |
| Wasm | compila `cherry3d.scene.wasm_probe.main` para `wasm32-unknown-unknown` | dura (compilación) | `tools/ci.sh wasm` |

No se recalibra ningún `B-*` en M1: `B-FRAME-CPU` sigue `provisional` hasta M10
(la slice de M1 no es la métrica completa del ledger), `B-ALLOC-HOT` es evidencia
temprana y `B-TEST-TIME` sigue `provisional`. Cualquier cifra publicada lleva su
unidad.

---

## 8. Riesgos y mitigaciones

| Riesgo | Por qué es real | Mitigación en M1 |
|---|---|---|
| `Arena` no tiene acceso mutable por handle | `get` devuelve `Option<view T>`; sin `with_mut` los setters serían O(n) o romperían ids | E-1: `Arena.with_mut` con test; único cambio de core |
| Borrow checker/aliasing | `scene.add_mesh(scene.root(), …)` no compila; destructuring de dos stores rojo | Ids a locales en tests; funciones libres con stores como parámetros; `borrow_tests` |
| Listas intrusivas mal enlazadas con `swap_remove` | el valor movido conserva slot lógico, no denso | `swap_remove` test, property de destroy y modelo de árbol |
| Ciclos por reparent | un padre descendiente cuelga el walk y el cierre | chequeo inclusivo + error tipado + property |
| Propagación de suciedad | matrices viejas o recálculo completo; no idempotencia | `DIRTY_WORLD` forzando hijos, conteo devuelto, tests de idempotencia y property de producto de cadena |
| `Node` se infla | `Payload` + padding + campos "útiles" | tabla de 13 campos con offsets, techo 192, fallback ordenado y documentado |
| Layout de `Payload` cambia con el compilador | enum no congelado en docs | margen de 12 B (180 vs 192) y tabla; si sube, se decide por escrito |
| `attach`/`look_at` no son exactamente three.js | descomposición de matrices y convención de ejes | tests geométricos, tolerancia 1e-4, documentación de la convención y error en degenerados |
| Timing inestable en CI | 0,5 ms es sensible a la máquina | bench (no assert unitario), p50 de 3 ejecuciones, hardware declarado, clase provisional |
| `math` cambia `package.lock` | nueva dep externa | `pkg add math` + `pkg lock` en el PR que explica §2.2; toolchain no se toca |
| Se cuela M2+ | ganas de "completar" Camera/Material | alcance explícito y checklist final de grep |

---

## 9. Definition of Done

El hito está cerrado cuando **todo** esto es cierto y está en el PR:

- [ ] `blood check` verde en el workspace.
- [ ] `blood test pkg/cherry3d/scene` verde (todos los tests de §6, properties con
      shrinking y semilla fija).
- [ ] `blood test pkg/cherry3d/core -k arena` verde con `with_mut`.
- [ ] `blood test bench` verde (la tabla de presupuestos no cambia).
- [ ] `blood lint pkg examples` con 0 findings en código propio.
- [ ] `tools/ai-gates.sh no-gpu` verde.
- [ ] `tools/ai-gates.sh check`, `tools/ai-gates.sh lint`, `tools/ai-gates.sh
      test` y `tools/ai-gates.sh docs` verdes (una suborden por invocación).
- [ ] `tools/check-context.sh` verde (scene `AGENTS.md` ≤ 200 líneas).
- [ ] `tools/check-c3d.sh` verde con C3D-0005..0009 registrados y testeados.
- [ ] `tools/gen-packages.sh --check` verde (meta de scene y packages.md).
- [ ] `tools/parity/check.sh` verde con los `test_id` nuevos y las filas aún
      `pending` (sin ejemplo hasta M14).
- [ ] `tools/ci.sh wasm` verde, incluido `dist/wasm-scene-probe.wasm`.
- [ ] `docs/layouts.md` con `Node` (180 B, ≤192) y `Trs` (40 B) congelados y
      tabla campo a campo.
- [ ] `docs/errors.md` con los cinco códigos y su test.
- [ ] `docs/history/m1-closure.md` escrito (criterios, mediciones, I-1..I-6).
- [ ] Medición de `update_world` publicada con unidad y hardware; si p50 ≥ 0,5
      ms, el hito no se cierra (se optimiza o se abre decisión escrita).
- [ ] `@budget(max_heap_allocs: 0)` verde en el wrapper de `update_world`.
- [ ] Ningún símbolo de M2+: grep de `Projection`, `Perspective`, `Orthographic`,
      `Frustum`, `Material`, `Geometry`, `RenderList`, `PickIndex`, `Mixer`,
      `std.sys`, `ui` en `pkg/cherry3d/scene` sin resultados (salvo los nombres
      documentados de stores que se instancian en M2 dentro de comentarios).
- [ ] Sin globales mutables ni singletons (`tools/no-mutable-globals.sh`).
- [ ] Commits TDD por unidad, mensajes claros; `.blood/` y `dist/` fuera.

---

## Anexo A · Self-review de cobertura del roadmap M1

| Salida del roadmap | Entregable | Test |
|---|---|---|
| `NodeId`, `Node` (`@repr(C)`, `render_order: i16`), `Trs`, `Payload`, `NodeFlags`, `NodeDesc` | E-2 §5.1/§5.2 | `node: node layout v1…`, `node: desc defaults…`, `graph: render_order survives reparent…` |
| `SceneGraph` (`add`, `detach`, `destroy`, `reparent`, `is_ancestor`, `set_local`, `look_at`, `attach`, `set_visible`, `set_render_order`, `mark_dirty`, `update_world`, `collect_subtree`, `for_each`, `for_each_mut`) | E-2 §5.3 | todas las de §6.2 y §6.3 |
| `Scene` raíz con nombres y revisiones | E-2 §5.5 | §6.5 (nombres y revisiones) |
| Stores `MeshStore`, `CameraStore`, `LightStore`, `MaterialStore`, `GeometryStore`, `SkinStore`, `MorphStore`, `InstanceStore`, `UserDataStore` con dueño y cierre | E-2/E-6 (I-1..I-3; `MaterialStore`/`GeometryStore` quedan documentados y se instancian en M2) | `stores: …`, `scene: close empties…` |
| `Layers` como máscara en `Node` | §5.1 | `node: layers follow…`, `scene: …` (filtro de culling llega en M4) |
| Sin callbacks: mensajes `Msg` de app (D-03) | §5.3 (Node sin campos closure) + AGENTS | revisión de código; no hay API de eventos |
| Listas de hermanos intrusivas, `depth` cacheada, pila explícita | §5.2/§5.3 | `graph: add appends…`, `graph: reparent refreshes depth…`, propiedad de árbol |
| Tres contadores con tabla de operaciones | §5.3 (tabla de revisiones) | `scene: structural/transform/deform revision…`, `scene: no-op…` |
| Stress test de préstamos | §6.6 | `borrow: visitor mutates a lateral store…` |
| Tests de reuso de arena, generaciones, `swap_remove`, ciclos, huérfanos, suciedad | §6.2/§6.4 | `graph: swap_remove…`, `graph: detach…`, `graph: property - reparent…`, `transform: parent change…` |
| `size_of<Node>() ≤ 192` con tabla | E-6 | `node: node layout v1…` |
| 10k nodos / 1k sucios < 0,5 ms | E-4 | `bench_update_world` |
| 0 allocs con `@budget` | §6.3 | `transform: update_world performs zero…` |
| `AGENTS.md` de scene ≤ 200 | E-2 | `tools/check-context.sh` |
| Paridad M-17, O-01, O-02, O-03, O-13, O-15 | E-6 | `docs/parity-status.json` + partición |
