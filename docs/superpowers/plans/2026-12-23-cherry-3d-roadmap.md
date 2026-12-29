# cherry.3d · Roadmap por hitos

> **Para agentes:** este roadmap se ejecuta hito a hito con superpowers:subagent-driven-development o superpowers:executing-plans. Cada hito genera su plan por tareas antes de empezar.

**Goal:** una biblioteca de gráficos 3D en tiempo real en Blood con paridad funcional con three.js (o más), eficiente, ligera y AI-ready, que corra en wasm dentro del navegador y nativa en Linux/macOS.

**Architecture:** núcleo puro sin FFI (arena de nodos con `NodeId` generacional, stores laterales, `RenderList` plana) separado de hosts (`ui`, `ui.web`, wgpu-native) y bindings; `Renderer` como servicio con capa CPU determinista de referencia y capa GPU sobre `pkg/gpu`; variantes de material resueltas en tiempo de compilación.

**Tech Stack:** Blood 0.0.19 sobre `pkg/math`, `pkg/gpu`, `pkg/shader`, `pkg/materials`, `pkg/image`, `pkg/color`, `pkg/ui`/`ui.web`; three.js r188 como referencia de paridad; targets `linux-x64`, `macos-arm64` y `wasm32-unknown-unknown`.

**Spec:** este documento, §1 (visión y principios), §2 (arquitectura), §3 (paridad), §4 (presupuestos) y §5 (calidad).

> **Estado.** v2 consolidada a partir de `roadmap-v1.md` y de cuatro críticas (paridad, arquitectura, render, ecosistema). Sustituye a la v1 como plan de ejecución.
> **Alcance de la 1.0.** 100 % de P0 entregado con test y ejemplo, más 67 de las 87 familias P1. Las otras 20 P1 tienen sección propia en la cola 1.x (§3.6) con dueño y criterio de salida. Cada familia P2/P3 tiene estado por fila en el manifiesto (§3.7).
> **Sin calendario.** Los hitos están ordenados por dependencia técnica. No hay fechas, semanas, sprints ni estimaciones de tiempo.

**Convenciones.**

- `M0..M28`: hitos. `B-*`: presupuestos (§4). `P0..P3`: tiers de paridad de three.js. `C1-xx`: entradas de la cola 1.x. `D-xx`: decisiones de paridad. `Q-x`: decisiones técnicas abiertas. `G0`: spike del contrato GPU.
- **Unidades canónicas:** bytes para wasm, siempre con **brotli** como única compresión; MiB para binarios nativos y memoria; ms para tiempo; cuentas para draw calls, asignaciones, variantes y pipelines. Una cifra sin unidad no entra en un presupuesto.
- **Estados de presupuesto:** `provisional` → `calibrado` → `congelado`. La CI bloquea los `congelado` y los `calibrado`; los `provisional` se miden y se publican, pero no bloquean. El techo absoluto y la jerarquía subconjunto ≤ superconjunto se respetan desde M0. Cambiar un techo o un estado exige un PR con la medición adjunta y un acta en `bench/calibration.md`.
- **Clases de puerta:** `dura` corre en la CI normal (CPU, software, tamaño, allocs, handles, goldens CPU, traza de `Gpu.Sim`); `referencia` corre en un runner con GPU y se publica como informe con sus números (§5.5).
- "**Debe**" es una puerta de CI. "**Objetivo**" es un número inicial que se calibra con la primera medición real y se congela después.
- Toolchain de Blood pinneada a **0.0.19**; ningún hito depende de un spike rojo de M0 (§6, M0).
- Cada hito se cierra con código, tests, goldens según §5.2, presupuestos en su estado, documentación, `AGENTS.md` del paquete y compilación en los targets que le correspondan.

---

## 1. Visión y principios

**Visión.** cherry.3d es una biblioteca de gráficos 3D en tiempo real escrita en Blood que cubre la misma superficie funcional que three.js (o más), corre en `wasm32-unknown-unknown` dentro del navegador y de forma nativa en `linux-x64`/`macos-arm64`, y demuestra que se puede ser más ligero, más rápido y AI-ready por diseño: sin GC, sin asignaciones en el camino caliente, con variantes de material resueltas en tiempo de compilación y con presupuestos de memoria, tamaño y draw calls que la CI hace cumplir. AI-ready significa que una IA (Claude Code, OpenCode o similar) puede entender el proyecto, usarlo y verificar su trabajo sin contexto humano: `AGENTS.md`, skill propia, documentación generada, errores accionables, ejemplos de un solo comando y gates deterministas sin GPU.

**Principios de primer nivel.**

1. **Núcleo puro primero.** Todo lo que está por debajo de `cherry3d.host` compila a wasm sin FFI: nada de `ui`, `std.sys`, sockets, ficheros ni bindings de GPU en el núcleo. Los hosts, `loaders.io`, `bindings/*` y las apps son los únicos que tocan el sistema.
2. **Un dueño, muchas vistas.** Arena densa de nodos, `NodeId` de 8 bytes, stores laterales con dueño declarado, buffers contiguos y poquísimos handles GPU lineales, destruidos con `defer`. Cada recurso tiene un único cierre público (§2.3).
3. **Pay-for-what-you-use.** Sin grafo de nodos en runtime: las variantes de material se resuelven en compile-time. Loaders, codecs, backends y el rasterizador software son paquetes opcionales; el wasm mínimo del navegador no lleva parsers, depurador, bindings ni `render.cpu` que no usa.
4. **Cero asignaciones en hot paths.** Arena por frame, buffers persistentes, `Vec.clear()`/`truncate()`, scratch retenido y `@budget(max_heap_allocs: 0, max_buffer_copies: 0)` en wrappers de test privados que llaman al mismo símbolo que el bucle real.
5. **Datos compactos y contiguos.** SoA/EoR por defecto; interleaved solo cuando la GPU lo pida. Cada tamaño de tipo se documenta y se testea con `std.mem.size_of` en el hito que cierra el tipo.
6. **Determinismo por diseño.** Cobertura en punto fijo, una política de redondeo por etapa, prohibición de fast-math, `mathdet` para trascendentes, iteraciones acotadas y RNG sembrado.
7. **Semántica three.js, API Blood.** RH, Y-up, column-major y radianes; pero `NodeId`, `Option`, `fails`, `needs`, builders `with_*` y sin setters mágicos.
8. **Software primero como especificación.** Cada feature entra primero en el rasterizador CPU de referencia (determinista, golden) y después en GPU con tolerancias explícitas. El software nunca se abandona, pero se enlaza como paquete opcional `render.cpu`, no en el binario mínimo de una app GPU.
9. **Medir siempre.** Sin números no hay "hecho": cada hito tiene criterio medible y los presupuestos son contrato de CI o de runner de referencia, según su clase.
10. **Disciplina pre-alpha.** Toolchain pinneada, capa de compatibilidad fina y features del compilador probadas en M0 antes de usarse.
11. **AI-ready operativo.** Una IA debe poder entender, usar y verificar el proyecto sin contexto humano: `AGENTS.md` raíz y por paquete, `skills/cherry3d/SKILL.md`, documentación generada de los doc comments, errores `B3D-XXXX` con ruta y sugerencia, ejemplos de un comando, verificación determinista sin GPU y gates exactos en `tools/ai-gates.sh` desde el primer hito en que puedan existir.

---

## 2. Arquitectura resumida

### 2.1 Árbol de módulos

```text
pkg/cherry3d/
├── core/                  cherry3d.core          ids, Handle, Arena<T>, Names, errores POD, mathdet
├── resource/              cherry3d.resource      buffers/texturas CPU, MemoryBudget, revisiones
├── geometry/              cherry3d.geometry      layouts, Geometry, MeshData, primitivas, bounds, BVH
├── material/              cherry3d.material      MaterialKind, Material, estados, slots de textura
│   └── procedural/        cherry3d.material.procedural
├── shader/                cherry3d.shader        WGSL como dato, variantes compile-time, referencia CPU
├── scene/                 cherry3d.scene         Node/Scene, stores, cámara, luz, Skin/Morph/Instance, picking
├── animation/             cherry3d.animation     clips, tracks tipados, mixer, acciones
├── controls/              cherry3d.controls      orbit/map/fly/transform como estado puro
├── render/                cherry3d.render        RenderList, culling, claves, servicio Renderer
│   ├── cpu/               cherry3d.render.cpu    OPCIONAL: rasterizador software determinista
│   ├── gpu/               cherry3d.render.gpu    grabación sobre gpu.Gpu, arenas, pipelines
│   └── post/              cherry3d.render.post   PassGraph, bloom, FXAA, tonemap, grading
├── assets/                cherry3d.assets        ByteSource, AssetStore, caché LRU, streaming
├── loaders/               cherry3d.loaders       tipos comunes, registro cerrado por MIME/extensión
│   ├── gltf/              cherry3d.loaders.gltf
│   ├── obj/               cherry3d.loaders.obj
│   ├── formats/           cherry3d.loaders.formats   PLY, STL, 3MF, FBX…
│   ├── textures/          cherry3d.loaders.textures  KTX2, EXR, HDR, DDS…
│   └── io/                cherry3d.loaders.io        HOST: Fs, MmapSource
├── debug/                 cherry3d.debug         helpers, stats, inspector, overlays
├── testing/               cherry3d.testing       TEST-ONLY: goldens, escenas, arnés de bench
├── spikes/                cherry3d.spikes        TEST-ONLY: features del compilador 0.0.19
└── host/                  cherry3d.host          viewport, mensajes, bucle de app
    ├── ui/                cherry3d.host.ui       ventana nativa y presentación (pkg/ui)
    ├── native/            cherry3d.host.native   proveedor wgpu-native + surface
    ├── web/               cherry3d.host.web      ui.web + WebGPU + canvas (wasm32)
    │   └── gl/            cherry3d.host.web.gl   backend WebGL2 (solo existe en el navegador)
    └── headless/          cherry3d.host.headless APP: CLI de render y assets (no es host de la biblioteca)

bindings/                                         FFI fuera del núcleo: draco, basisu
examples/
```

### 2.2 Frontera núcleo / hosts / bindings

| Paquete | Capa | Runtime (nombra) | Test/build | Target |
|---|---|---|---|---|
| `cherry3d.core` | núcleo | `std` | `verify` | nativo + wasm |
| `cherry3d.resource` | núcleo | `std`, `math` | `verify` | nativo + wasm |
| `cherry3d.geometry` | núcleo | `std`, `math` | `verify` | nativo + wasm |
| `cherry3d.material` | núcleo | `std`, `math`, `color`; opcional `materials`, `noise` | `verify` | nativo + wasm |
| `cherry3d.shader` | núcleo | `std`, `shader` | `verify` | nativo + wasm |
| `cherry3d.scene` | núcleo | `std`, `math` | `verify` | nativo + wasm |
| `cherry3d.animation` | núcleo | `std`, `math`, `motion`, `timeline` | `verify` | nativo + wasm |
| `cherry3d.controls` | núcleo | `std`, `math`, `motion` | `verify` | nativo + wasm |
| `cherry3d.render` | núcleo | `std`, `math` | `verify` | nativo + wasm |
| `cherry3d.render.cpu` | opcional | `render`, `math` | `verify` (`image` solo en testing) | nativo + wasm |
| `cherry3d.render.gpu` | núcleo | `render`, `gpu` | `gpu` (Sim), `verify` | nativo + wasm |
| `cherry3d.render.post` | núcleo | `render`, `color`, `shader` | `verify` | nativo + wasm |
| `cherry3d.assets` | núcleo | `std`, `cache` | `verify` | nativo + wasm |
| `cherry3d.loaders` | núcleo | `std` | `verify` | nativo + wasm |
| `cherry3d.loaders.gltf` | núcleo | `loaders`, `assets`, `json` | `verify` | nativo + wasm |
| `cherry3d.loaders.obj` | núcleo | `loaders` | `verify` | nativo + wasm |
| `cherry3d.loaders.formats` | núcleo | `loaders`, `zip`, `xml` | `verify` | nativo + wasm |
| `cherry3d.loaders.textures` | núcleo | `loaders`, `image`, `color` | `verify` | nativo + wasm |
| `cherry3d.loaders.io` | host | `std.sys`, `assets` | — | nativo |
| `cherry3d.debug` | núcleo opcional | `render`, `scene`, `log` | `verify` | nativo + wasm |
| `cherry3d.testing` | test-only | `image`, `verify`, `render.cpu` | — | nativo + wasm |
| `cherry3d.spikes` | test-only | `std`, `gpu`, `ui.web` (solo lectura) | `verify` | nativo + wasm |
| `cherry3d.host` | host | `std` | — | nativo |
| `cherry3d.host.ui` | host | `ui`, `host` | — | nativo |
| `cherry3d.host.native` | host | `ui`, `gpu` (proveedor), `host` | — | linux-x64, macos-arm64 |
| `cherry3d.host.web` | host | `ui.web`, `host`, `assets` | — | wasm32 |
| `cherry3d.host.web.gl` | host | `host.web`, `gpu` | — | wasm32 (navegador) |
| `cherry3d.host.headless` | app | `render.cpu`, `loaders`, `loaders.io`, `host` | — | nativo |
| `bindings.draco` | binding | FFI | — | nativo + wasm |
| `bindings.basisu` | binding | FFI | — | nativo + wasm |

**Reglas duras.**

- Las dependencias van en un solo sentido. `scene` no depende de `render`; `render` no depende de `render.gpu`; ningún paquete del núcleo depende de un host, de `bindings/*` ni de las apps.
- Solo `host/*`, `bindings/*`, `loaders.io` y las apps pueden nombrar FFI, `std.sys` o `ui`. Un grep en CI lo verifica.
- Las dependencias test-only (`verify`, `image` cuando solo se usa para goldens) no entran en un bundle de producción.
- `cherry3d.assets` declara solo la interfaz `ByteSource` y `SliceSource`. Los proveedores viven fuera: `MmapSource` en `loaders.io` y `FetchSource` en `host.web`.
- Esta tabla se genera desde los ficheros `package.blood` en `docs/packages.md` y la CI falla si hay diff: el árbol y la tabla no pueden separarse de la realidad del código.

### 2.3 Modelo de objetos, dueños y cierre

`Object3D` no es una clase: la identidad es un `NodeId` de 8 bytes, el estado vive en `Node` y la especialización en un `Payload` (`None`, `Group`, `Mesh(MeshId)`, `Camera(CameraId)`, `Light(LightId)`). Los datos de malla, cámara, luz, material, skin, morph e instancia viven en stores laterales indexados por id. La arena es el único dueño de los nodos; los ids no poseen nada.

**Dos dueños distintos por recurso.** El paquete de dominio es dueño del **tipo y el layout** (`Material` en `cherry3d.material`, `Geometry` en `cherry3d.geometry`); la `Scene` es dueña de la **vida** a través de sus stores. Un tipo no se libera nunca por su cuenta: `Scene.close()` es el único cierre público.

| Store | Dueño del tipo | Dueño de la vida | Contenido |
|---|---|---|---|
| `MeshStore` | `scene` | `Scene` | `MeshId`: geometría, material, ids de instancia/skin/morph, bounds, flags |
| `CameraStore` | `scene` | `Scene` | `CameraId` |
| `LightStore` | `scene` | `Scene` | `LightId` |
| `MaterialStore` | `material` | `Scene` | `MaterialId` |
| `GeometryStore` | `geometry` | `Scene` | `GeometryId` |
| `SkinStore` | `scene` | `Scene` | `SkeletonId`: joints (`NodeId`), inverse bind, revisión |
| `MorphStore` | `scene` | `Scene` | `MorphId`: targets y pesos |
| `InstanceStore` | `scene` | `Scene` | `InstanceId`: matrices y colores por instancia |
| `MaterialExtStore` | `material` | `Scene` | IOR, coat, transmisión y demás parámetros extendidos |
| `LightShadowStore` | `scene` | `Scene` | atlas, bias, radio y normal bias por luz |
| `UserDataStore` | `scene` | `Scene` | datos tipados por nodo (`userData` equivalente) |

**Regla de vida y destroy.**

- Un id guarda índice y generación. Toda referencia entre stores es un id + generación, nunca un puntero. Un id muerto no resuelve: los accesos devuelven `Option.None`.
- `SkinStore` valida la lista de joints en cada `update_world`. Si un joint murió, la skin se marca inválida, se registra un error tipado y la malla cae a bind pose documentada. Un `SkeletonId` no puede sobrevivir con joints generacionalmente viejos.
- `Scene.close()` sigue un único orden: grafo → payloads → stores de material/geometría → skin/morph/instance → `ResourceStore.release` y `gc` solo de lo que el `LeaseTracker` confirme fuera de vuelo → espera de fences → auditoría de contadores por store (debe dar 0). El cierre de la app añade `AssetStore.close()` después de las escenas, con la misma auditoría.
- `SceneGraph.destroy` es privado o se documenta explícitamente que no libera payloads; el camino público es `Scene.destroy_node`. `Scene.add_mesh` valida el padre antes de insertar o hace rollback con `errdefer`.
- La auditoría de handles vivos al cerrar es una salida de M8, M15 y M22, y cubre **todas** las arenas, no solo los assets.

**Multi-escena.** `RenderList` y `GpuResources` llevan un `SceneId` y rechazan ids de otra escena con un error tipado; `Names`/`StrId` son por escena y no comparables entre escenas. Hay un test negativo con dos escenas y dos devices.

**Layouts.** Un layout se congela solo cuando tiene sus campos finales, y lo congela su dueño con un test de `size_of` en el hito que lo cierra:

| Tipo | Dueño de layout | Cierra en | Regla |
|---|---|---|---|
| `Node` | `scene` | M1 | campos finales (incl. `render_order`); ≤ 192 B |
| `Trs` | `scene` | M1 | 40 B |
| `Camera` | `scene` | M2 | ≤ 256 B y final |
| `PickHit` | `scene` | M6 | final |
| `DrawItem` | `render` | M10 | ≤ 56 B siempre; versión v1 en M4 |
| `Material` | `material` | M9 | ≤ 112 B hasta M9 |
| `Mesh` | `scene` | M10 | ≤ 64 B hasta M10 |
| `Light` | `scene` | M10 | ≤ 36 B hasta M10 (sombra en `LightShadowStore`) |
| Vértice típico | `geometry` | M2 | 32 B interleaved |

Cada tipo tiene un `LayoutVersion` y una tabla campo a campo en `docs/layouts.md`. Si el layout final no cabe en el techo, se decide por escrito (empaquetar ids, mover un campo a un store lateral) y no se recorta una feature en silencio.

### 2.4 Contrato de render y orden

La capa CPU es pura; la capa GPU declara `needs { gpu.Gpu }`. `Renderer` es un **valor poseído**, nunca estado ambiente: `Renderer.Cpu` rasteriza en memoria y `Renderer.Gpu` graba comandos sobre el servicio `Gpu`; en tests se aporta `Gpu.Sim`.

- `Frame` es **lineal** y lo consume exactamente una vez `finish` (que devuelve un `EncodedFrame` lineal) o `abort`.
- `finish` cierra la codificación; `submit(EncodedFrame) -> Submitted`; `present(Submitted)`; `wait(Submitted)` solo para capturas, fences y cierre. Tras un error el frame queda envenenado y exige `abort`.
- `begin_pass(frame, PassDesc)` permite la cadena de passes de M8; `read_pixels(frame, dst, rect, format)` solo sobre un frame terminado, con la espera documentada y nunca en el bucle.
- `FrameStats { cpu_ns, gpu_ns, per_pass, draws, triangles, passes, pipeline_switches, bind_group_binds, encoders, bytes_uploaded, command_buffer_bytes, readbacks }`.
- La firma final se re-declara en M8 con un test de compatibilidad que M3 y M7 también compilan.

**Orden de `RenderList`.** La clave de 64 bits ya no lleva el pass en 1 bit. El orden es en dos niveles:

| Nivel | Campo | Ancho | Nota |
|---|---|---|---|
| 1 | `pass` | `u8` | agrupación primaria (hasta 256 passes) |
| 2 | `render_order` | `i16` | agrupación secundaria, default 0, admite negativos |
| 3 | clave | 64 bits | `[material:20][geometry:20][depth:24]` |

Dentro de cada grupo, radix sort estable de 4 pasadas de 16 bits con scratch retenido. Opacos: profundidad ascendente (early-Z). Transparentes: campo de profundidad complementado. Desempate final determinista por `(NodeId, instance_start, index_start)` ascendente, para que reciclar la arena no cambie el orden.

**`DrawItem` (56 B).** `node` (8) + `geometry` (8) + `material` (8) + `index_start`/`index_count`/`instance_start`/`instance_count` (16) + `key` (8) + `flags` (4) + padding (4). La profundidad vive solo en `key`, no duplicada.

### 2.5 Revisiones, cachés y bucle de frame

- Tres contadores: `structural_revision` (alta/baja/reparent/payload/visibilidad/layers), `transform_revision` (TRS y mundo) y `deform_revision` (paleta de skin, pesos morph). Qué operación sube qué contador está documentado y testeado.
- `PickIndex` es un **objeto explícito**: `pick(mut index: PickIndex, s: Scene, ray, opts, out)`. Se reconstruye solo con `structural_revision`; la fase ancha usa los AABB de mundo que actualiza `update_world`. La geometría deformada se pickea de forma aproximada y se declara como diferencia intencional documentada.
- `FramePipeline.step(dt)` es el único dueño del orden: input/controles → animación (mixer) → paleta de skin/morph → `update_world` → deformadores y bounds → culling → construcción y orden de la lista → passes → submit/present. `Scene.update` y `Mixer.update` son fases, no entry points públicos. El orden tiene un test de hash sobre la escena canónica.
- Una caché mutable nunca se esconde detrás de una API inmutable: o es un objeto que se pasa y se muta explícitamente, o no existe.

---

## 3. Estrategia de paridad

### 3.1 Qué significa "paridad o más"

La referencia es **three.js v0.188.0 (tag `r188`)**, fijada en el manifiesto con su commit, sus conteos de ficheros y un hash del inventario generado. Los tiers son una decisión de cherry.3d registrada en `docs/parity-decisions.md` (`D-xx`), no un texto a mano:

| Tier | Significado | Familias |
|---|---|---:|
| **P0** | Imprescindible para llamarse "three.js en Blood" | 71 |
| **P1** | Paridad de uso común | 87 |
| **P2** | Nicho, vertical o coste alto para poco valor | 97 |
| **P3** | Descartado y declarado, o delegado a paquete/interop | 58 |

**El contrato de la 1.0 es exacto:** 100 % de P0 cubierto con test y ejemplo, más **67 de 87** P1 cubiertas. Las otras **20** P1 tienen sección en la cola 1.x (§3.6) con dueño, objetivo y criterio de salida; no quedan "sin dueño" ni "declaradas" a secas. P2/P3 no bloquean la 1.0 y cada familia tiene estado por fila en el manifiesto (§3.7).

Mientras Blood sea pre-alpha la release publicada puede ser 0.x con semver honesto (M28). "1.0" es el hito de producto, no un número de versión.

"**O más**" no significa portar más features, sino aprovechar Blood para hacer cosas que three.js no puede o hace mal, con el alcance que se declara:

- Rasterizador software de referencia disponible en cualquier target, también headless, como paquete opcional.
- Render nativo headless sin navegador ni `headless-gl`.
- Goldens deterministas y comparación CPU-GPU con métricas enmascaradas y umbrales numéricos (§5.2).
- Intérprete CPU de shaders (`pkg/shader`) como referencia numérica de las funciones puras de shading; un fragment shader canónico completo solo si el spike de M0 confirma que el intérprete lo ejecuta.
- Sin GC, handles GPU lineales y liberación determinista.
- Variantes de material en compile-time: cero grafo de nodos en runtime.
- Un solo código para web (`wasm32`) y escritorio (`linux-x64`, `macos-arm64`).
- Presupuestos ejecutables en tests: tamaño, memoria, draw calls, ms/frame y allocs.
- AI-ready: `AGENTS.md`, skill propia, docs generadas de los doc comments, errores `B3D-XXXX`, ejemplos de un comando y verificación sin GPU (§5.7).

### 3.2 Diferencias intencionales con three.js

Cada diferencia es una decisión `D-xx` con motivo y receta de migración en `docs/threejs-compat.md`; ninguna se declara "por omisión".

| three.js | cherry.3d | Decisión | Motivo |
|---|---|---|---|
| `Object3D` con herencia y `isMesh` | `NodeId` + `Node` + `Payload` + stores | D-01 | Blood no tiene herencia; la composición es nativa |
| Mutación de objetos (`mesh.position.x = …`) | `graph.set_local(id, Trs…)` a través del dueño | D-02 | Préstamos sin setters mágicos |
| `EventDispatcher` por objeto | Mensajes `Msg` tipados en la capa de app | D-03 | Blood no guarda closures en campos; hay receta de migración |
| Objetos `Uniform` mutables | Descriptores de datos + `FrameRing` | D-04 | Uniforms por frecuencia, sin estado global mutable |
| Grafo de nodos en runtime + TSL | Variantes tipadas en compile-time y WGSL como dato | D-05 | Ligereza; sin objetos `Node` por frame |
| `WebGLRenderer` como objeto | `service Renderer` con `Renderer.Cpu` / `Renderer.Gpu` | D-06 | Backend inyectable y testable |
| Profundidad OpenGL `[-1,1]` | `[0,1]` (ZO) por defecto; variantes `*_rh_no` para OpenGL | D-07 | WebGPU/Metal/Vulkan; WebGL2 usa `_no` |
| JS + DOM | Núcleo puro; hosts con traits | D-08 | Portabilidad nativa y wasm |

### 3.3 Cobertura P0

Las 71 familias P0. Cada fila tiene `test_id` y `example_id` en `docs/parity-status.json`; esta tabla resume el hito y lo que cambia respecto a three.js. El gate de partición (§3.7) falla si una fila P0 no tiene test y ejemplo en la 1.0.

| ID | Familia three.js | Hito(s) | Nota |
|---|---|---|---|
| **Núcleo, math y utilidades (16)** | | | |
| M-01 | `Vector2/3/4` | M2 | |
| M-02 | `Matrix2/3/4` | M2 | |
| M-03 | `Quaternion` | M2 | |
| M-04 | `Euler` | M2 | |
| M-05 | `Color` + `ColorManagement` | M2, M9 | |
| M-06 | `Box3`, `Sphere`, `Plane`, `Ray`, `Frustum` | M2, M4 | |
| M-10 | `MathUtils` | M2 | |
| M-12 | `BufferAttribute` | M2 | |
| M-14 | `InstancedBufferAttribute`, `InstancedInterleavedBuffer` | M2, M10 | |
| M-16 | `BufferGeometry` | M2 | |
| M-17 | `Object3D`, `EventDispatcher`, `Layers` | M1 | Eventos: `eq-diff` D-03 ¹ |
| M-18 | `Raycaster` | M6 | |
| M-19 | `RenderTarget`, `RenderTarget3D` | M8 | |
| M-20 | `Uniform`, `UniformsGroup` | M2, M7 | `eq-diff` D-04 ² |
| M-21 | `Clock` | M2 | |
| M-26 | `PMREMGenerator` | M9 | |
| **Objetos y escena (8)** | | | |
| O-01 | `Object3D` | M1 | `look_at`, `attach`, `render_order` y `user_data` incluidos |
| O-02 | `Group` | M1 | |
| O-03 | `Mesh` | M1, M4 | |
| O-04 | `InstancedMesh` | M10 | |
| O-06 | `Line`, `LineSegments` | M4 | |
| O-08 | `Points` | M4 | |
| O-13 | `Scene` | M1, M4, M8, M9 | `background`, `environment` y `override_material` entregados ³ |
| O-15 | Matrices, frustum culling y orden de render | M1, M4, M10 | |
| **Cámaras (3)** | | | |
| C-01 | `Camera` base | M2 | |
| C-02 | `PerspectiveCamera` | M2 | |
| C-03 | `OrthographicCamera` | M2 | |
| **Geometrías (6)** | | | |
| G-01 | Utilidades de `BufferGeometry` | M2 | |
| G-02 | `BoxGeometry` | M2 | |
| G-03 | `PlaneGeometry` | M2 | |
| G-04 | `SphereGeometry` | M2 | |
| G-05 | `CylinderGeometry` | M2 | |
| G-16 | `InstancedBufferGeometry` | M2 | |
| **Materiales (7)** | | | |
| Mat-01 | `Material` base | M2, M4 | |
| Mat-02 | `MeshBasicMaterial` | M4 | |
| Mat-03 | `MeshStandardMaterial` | M9 | |
| Mat-08 | `MeshDepthMaterial` | M2, M5 | |
| Mat-12 | `LineBasicMaterial` | M4 | |
| Mat-14 | `PointsMaterial` | M4 | |
| Mat-16 | `ShaderMaterial` | M4, M7 | |
| **Texturas (3)** | | | |
| T-01 | `Texture` base | M2, M16 | |
| T-03 | `DataTexture` | M16 | |
| T-05 | `CubeTexture` | M9, M16 | |
| **Luces y sombras (7)** | | | |
| L-01 | `Light` base | M2 | |
| L-02 | `AmbientLight` | M2 | |
| L-03 | `DirectionalLight` | M2 | |
| L-04 | `PointLight` | M2 | |
| L-05 | `SpotLight` | M2 | |
| L-09 | `LightShadow` y derivadas | M5, M10 | |
| L-10 | Sombras `Basic`, `PCF`, `PCFSoft`, `VSM` | M5, M10 | `Basic`/`PCF`/`PCFSoft` P0; `VSM` P2 por D-09 ⁴ |
| **Renderer y backend (13)** | | | |
| R-01 | Renderer core (contexto, size, clear, render, sort, cull) | M3, M7 | `eq-diff` por API de servicio D-06 |
| R-02 | Backend WebGL2 | M7, M11 | Smoke en M7; paridad completa en M11 ⁵ |
| R-04 | Capabilities / extensions | M7 | |
| R-05 | Caché de programas y defines | M7 | |
| R-06 | Attributes / VAO / binding states | M7 | |
| R-07 | Gestión de texturas (upload, mips, compresión) | M7, M16 | |
| R-08 | Uniforms / uniform buffers | M7 | |
| R-09 | Render lists / render objects | M4 | |
| R-10 | Color management / output color space | M7, M9 | |
| R-12 | Shadow map pass | M5, M10 | |
| R-13 | Orden de transparencias y modos alpha | M4, M10 | |
| R-14 | Render targets (2D, MSAA, mips, cube, array, 3D) | M8 | |
| R-15 | `setAnimationLoop` / bucle de animación | M7, M13 | |
| **Shaders (3)** | | | |
| S-01 | `ShaderMaterial` | M4, M7 | |
| S-02 | `ShaderLib` | M7 | |
| S-03 | `UniformsLib` | M7 | |
| **Loaders (3)** | | | |
| LD-01 | `FileLoader`, `Loader`, `LoadingManager`, `Cache` | M15 | |
| LD-02 | Loaders de imagen y textura | M16 | |
| LD-03 | `GLTFLoader` | M17 | |
| **Controles (1)** | | | |
| Ct-01 | `OrbitControls` | M12 | |
| **Helpers (1)** | | | |
| H-01 | `GridHelper`, `AxesHelper` | M4, M14 | Con las líneas en M4 ⁶ |

¹ `EventDispatcher` no existe: los eventos son mensajes tipados en la capa de app (D-03). Hay receta de migración en `docs/ai-recipes.md`.
² `Uniform` y `UniformsGroup` son descriptores de datos; el objeto uniform mutable de three.js no existe (D-04).
³ `override_material` en M4, `background` (color/textura/cube/equirect) en M8, `environment` en M9.
⁴ `VSM` queda fuera del P0 y vive en C1-06 como overlay P2 de la partición de M0 (D-09); ningún entregable P0 puede contener lenguaje condicional ("si el presupuesto lo permite").
⁵ El backend WebGL2 comparte contrato pero tiene presupuestos propios (`B-FRAME-GPU-WEBGL2`, `B-DRAW-WEBGL2`, `B-GPU-MEM-WEBGL2`).
⁶ Los helpers puros (grid, axes, arrow, box) no esperan a la ventana nativa; el inspector y el resto de la UI de debug sí viven en M14.

### 3.4 Cobertura P1

Las 87 familias P1: 67 con hito y 20 en la cola 1.x (§3.6). La tabla se genera desde el manifiesto; no se edita a mano.

| Destino | IDs P1 | N |
|---|---|---:|
| **M2** (datos) | M-07, M-13, M-22, M-23, M-24, G-06, G-07, G-08, G-09, G-10, G-11, U-03, U-14 | 13 |
| **M7** (GPU) | Mat-17, R-03 | 2 |
| **M8** (targets y post) | R-11, R-23, P-01, P-02, P-04, P-06, P-16, P-19 | 8 |
| **M9** (PBR, IBL y color) | Mat-05, Mat-06, Mat-07, AO-14, U-06 | 5 |
| **M10** (escena) | O-07, O-09, O-10, O-11, O-14, L-06, Mat-15 | 7 |
| **M12** (controles) | Ct-02, Ct-03, Ct-04, Ct-06, Ct-07, Ct-08 | 6 |
| **M14** (debug) | H-02, H-03, H-05 | 3 |
| **M16** (texturas) | M-28, T-02, T-06, T-07, LD-05, LD-10 | 6 |
| **M18** (animación) | M-11, A-01, A-02, A-03, A-04, A-05, A-07, A-10, A-11 | 9 |
| **M19** (extensiones) | LD-04 | 1 |
| **M20** (export) | E-01, E-02, E-03 | 3 |
| **M21** (formatos) | LD-06, LD-07, LD-08, LD-09 | 4 |
| **Subtotal con hito** | | **67** |
| **Cola 1.x (§3.6)** | M-25, O-05, C-05, G-12, G-14, G-17, Mat-04, Mat-13, T-04, R-16, R-17, S-04, S-05, S-06, P-07, P-09, P-15, LD-16, U-05, AO-21 | 20 |
| **Total** | | **87** |

Un ID asignado a un hito solo cuenta si el hito tiene una línea de entregable con el mismo símbolo de three.js o el mismo ID; el test de partición verifica la cadena ID → test → ejemplo.

### 3.5 Paridad P2/P3

P2 y P3 no bloquean la 1.0. Cada familia P2/P3 tiene exactamente uno de tres estados en el manifiesto: (a) cubierta por un paquete opcional, (b) diferencia intencional declarada con `D-xx` y motivo, o (c) delegada a conversión offline/interop de host. La política es:

- Una diferencia intencional sin `D-xx`, motivo y receta no es válida: el test falla.
- Un P2 que nunca se mira no se convierte en "diferencia intencional" por omisión; el estado por defecto es "pendiente" y el informe de M27 debe desglosar cuántas hay en (a), (b) y (c).
- Las decisiones de tier no son "nunca": un paquete opcional puede subir de tier sin engordar el core.

Los temas P2/P3 con trabajo real (XR, audio, renderers DOM, física, GPGPU, texto 3D, materiales avanzados, post avanzado) tienen entrada de cola 1.x con dueño y criterio de salida (§3.6).

### 3.6 Cola 1.x

Cada entrada tiene dueño, objetivo y criterio de salida medible. No hay fecha.

| ID | Contenido | IDs three.js | Dueño | Objetivo | Salida |
|---|---|---|---|---|---|
| C1-01 | Materiales físicos extendidos | Mat-04 | `cherry3d.material` | clearcoat, transmisión, iridiscencia, sheen, anisotropía como parámetros del PBR | Golden de comparación con three.js y `B-SHADER` dentro de presupuesto |
| C1-02 | Líneas discontinuas | Mat-13 | `cherry3d.material` | patrón determinista con distancia de mundo | Test de patrón + ejemplo |
| C1-03 | Texturas 3D/array, clipping y utilidades | T-04, R-16, U-05 | `cherry3d.resource`, `cherry3d.render` | volumen, arrays, planos de clip y utilidades | Test por familia + ejemplo |
| C1-04 | Compute y GPGPU | R-17 | `cherry3d.render.gpu` | compute en WebGPU; ping-pong en WebGL2 | Culling/partículas en compute con paridad exacta vs CPU |
| C1-05 | Shader chunks, sistema de nodos y TSL | S-04, S-05, S-06 | `cherry3d.shader` | composición tipada en compile-time y escape a WGSL; S-05 se declara diferencia intencional | Doc de decisión + ejemplo |
| C1-06 | Post avanzado | P-07, P-09, P-15 | `cherry3d.render.post` | UnrealBloom, SSAO, Outline con presupuesto propio | Umbral perceptual + presupuesto de post |
| C1-07 | Geometrías y utilidades | M-25, G-12, G-14, G-17 | `cherry3d.geometry` | Earcut, extrude, shape y texto 3D | Golden por geometría + ejemplo |
| C1-08 | `CubeCamera` | C-05 | `cherry3d.scene` | captura de entorno con presupuesto (6 renders) o alternativa PMREM | Test de coste y calidad |
| C1-09 | Loader extra | LD-16 | `cherry3d.loaders.formats` | formato adicional con corpus | Corpus + fuzz con oráculos |
| C1-10 | AO y entornos extra | AO-21 | `cherry3d.material.procedural` | AO/entorno adicional | Golden + presupuesto |
| C1-11 | `BatchedMesh` | O-05 | `cherry3d.scene` | multi-geometría/multi-material agrupado | Draw calls medidos + ejemplo |
| C1-12 | XR | tema P2/P3 | `cherry3d.host.web.xr` | WebXR, 2 controladores y planos | Demo en navegador + test de host |
| C1-13 | Audio | tema P2/P3 | `cherry3d.host.web.audio` | listener, positional y analyser sobre `pkg/audio` | Ejemplo + test |
| C1-14 | Renderers DOM | tema P2/P3 | `cherry3d.host.web.dom` | CSS2D/CSS3D/SVG solo dentro de `ui.web` | Ejemplo + golden DOM |
| C1-15 | Física | tema P2/P3 | `cherry3d.physics` (opcional) | trait + bindings Rapier/Jolt/Ammo fuera del core | Ejemplo con un cuerpo rígido |

### 3.7 Manifiesto y puerta de paridad

**Artefactos.**

- `docs/parity-manifest.json`: tag `r188`, commit de three.js, conteo de ficheros (`src/` y `examples/jsm/`), conteo por tier (`71/87/97/58`), hash del inventario generado.
- `docs/parity-inventory.md`: generado desde el manifiesto; no se edita a mano.
- `docs/parity-status.json`: una fila por familia con `state` (`covered`, `post-1.0`, `optional-package`, `intentional-difference`, `delegated`, `pending`), `milestone`, `test_id`, `example_id`, `decision_id` y `owner`.
- `docs/parity-decisions.md`: los `D-xx` (tier, diferencia intencional, re-tiere de sub-feature como VSM).

**Reglas del gate (desde M0).**

1. Cada familia aparece **exactamente una vez**; los conteos por tier coinciden con el manifiesto.
2. Una fila P0 solo puede estar `covered` (con test y ejemplo) o `pending` antes de su hito; **nunca** `intentional-difference` ni "fuera de alcance".
3. Una fila P1 está `covered`, `post-1.0` (con `C1-xx` y dueño) o `pending` antes de su hito.
4. Una fila P2/P3 está en uno de los tres estados de §3.5 con `D-xx`; `pending` no es un estado final.
5. Ningún entregable de una fila P0 puede contener lenguaje condicional ("si el presupuesto lo permite", "solo si", "opcional"); un lint sobre el roadmap y el manifiesto lo comprueba.
6. En M27, las 318 filas tienen estado; P0 al 100 % `covered`; P1 cubiertas ≥ 60 (el plan entrega 67); el resto `post-1.0` con C1 y dueño; y un diff contra la release anterior no puede empeorar ningún estado.

El criterio de M27 no acepta "cubierto o explícitamente fuera de alcance" como suma: "fuera de alcance" no existe para P0 y para P1 solo vale como `post-1.0` con sección.

---

## 4. Presupuestos globales

**Reglas.**

- Una unidad por familia: **bytes brotli** para wasm (el artefacto exacto es wasm release + strip + WGSL embebido + glue JS minificado), **MiB** para binarios nativos y memoria, **ms** para tiempo, **cuentas** para draw calls, allocs, variantes y pipelines.
- Cada fila tiene techo absoluto, clase de puerta y hito desde el que se mide. Todas empiezan `provisional` en M0; se `calibran` en el hito que las mide por primera vez y se `congelan` en M26 con acta en `bench/calibration.md`.
- Doctrina **techo + trinquete**: `measured ≤ min(ceiling, ratchet)`. El trinquete se actualiza solo en tags: `best × 1.10` para tamaño/memoria y `best_p95 × 1.05` (o la banda de ruido de la métrica) para tiempo.
- Jerarquía invariante: el presupuesto de un subconjunto nunca supera el de su superconjunto. La CI la comprueba desde M0.
- La v1 tenía `B-WASM-P1` (1 MB crudo / 400 KB gzip) por debajo de su propio subconjunto `B-WASM-GLTF-EXT` (900 KB brotli) y `B-WASM-HELLO` (150 KB brotli) por encima de `B-WASM-CORE` (120 KB gzip). Esos techos se reinterpretan aquí en brotli y se recalibran como provisionales: no son números nuevos "más laxos", son la jerarquía hecha explícita.

| ID | Ámbito | Métrica y unidad | Techo | Clase | Puerta desde |
|---|---|---|---|---:|---|---|
| **WASM (bytes brotli)** | | | | | |
| B-WASM-BASE | wasm mínimo de arranque (core + boot) | brotli | ≤ 50 KiB | dura | M0 |
| B-WASM-HELLO | triángulo GPU web | brotli | ≤ 150 KiB | dura | M7 |
| B-WASM-CORE | escena + cámara + PBR + sombra, sin loaders | brotli | ≤ 250 KiB | dura | M10 |
| B-WASM-GLTF | core + glTF core | brotli | ≤ 400 KiB | dura | M17 |
| B-WASM-GLTF-EXT | + KTX2 + Draco + meshopt | brotli | ≤ 900 KiB | dura | M19 |
| B-WASM-P1 | P1 sin USD/MaterialX/física/XR | brotli | ≤ 1200 KiB | dura | M26 |
| B-WASM-PLAYGROUND | playground completo | brotli | ≤ 1500 KiB | dura | M23 |
| B-JS-GLUE | glue JS minificado por bundle web | bytes | ≤ 20 KiB | dura | M7 |
| **BINARIO NATIVO (MiB)** | | | | | |
| B-NATIVE-CORE | binario del core | MiB estáticos | ≤ 1.5 MiB | dura | M13 |
| B-NATIVE-VIEWER | visor nativo | MiB estáticos | ≤ 4 MiB | dura | M13 |
| B-NATIVE-CLI | CLI de assets con loaders/exporters | MiB estáticos | ≤ 5 MiB | dura | M20 |
| **MEMORIA (MiB)** | | | | | |
| B-GPU-MEM-WEBGPU | 1080p canónica | MiB GPU | ≤ 128 | referencia | M7 |
| B-GPU-MEM-FULL | 1080p completa | MiB GPU | ≤ 256 | referencia | M10 |
| B-GPU-MEM-WEBGL2 | 1080p canónica | MiB GPU | ≤ 192 | referencia | M11 |
| B-RSS-1080P | escena 1080p, 1M triángulos instanciados | MiB RSS | ≤ 64 | referencia | M10 |
| B-RSS-CANON | escena canónica completa | MiB RSS | ≤ 300 | referencia | M13 |
| B-SW-MEM | software 640×360 | MiB | ≤ 32 | dura | M5 |
| B-BVH-MEM | BVH de escena | × bytes de geometría | ≤ 1.5× | dura | M6 |
| B-ASSET-PEAK | GLB de 256 MB | × geometría decodificada / copias completas | ≤ 1.25× y 0 | dura | M15 |
| **TIEMPO CPU (ms)** | | | | | |
| B-FRAME-CPU | 10k nodos, 2k draws, 1k transforms sucios | ms | < 2 nativo; < 8 wasm | dura | M10 |
| B-SW-640 | software 640×360, 100k triángulos | ms | ≤ 33 (1 hilo); ≤ 16 (4 hilos, referencia hasta M22) | dura / referencia | M5 |
| B-SW-SHADOW | shadow pass software | ms | ≤ 4 | dura | M5 |
| B-ASSET-GLTF | glTF de 50 MB | ms | < 300 single-thread; < 120 con `par_map` | dura | M17 / M22 |
| B-START | arranque en frío | ms | ≤ 100 | dura nativo M13; referencia web M7 |
| B-PIPELINE-COLD | creación de pipelines, escena canónica | ms | ≤ 50 | referencia | M8 |
| **GPU POR FRAME (ms GPU p95)** | | | | | |
| B-FRAME-GPU-WEBGPU | 1080p canónica | ms GPU p95 / CPU encode | ≤ 8 / ≤ 2 | referencia | M7 |
| B-FRAME-GPU-FULL | 1080p completa | ms GPU p95 / CPU | ≤ 16 / ≤ 4 | referencia | M10 |
| B-FRAME-GPU-WEBGL2 | 1080p canónica | ms GPU p95 | ≤ 16 | referencia | M11 |
| B-DRAW-WEBGPU | 1080p canónica | draw calls | ≤ 150 | referencia | M7 |
| B-DRAW-FULL | 1080p completa | draw calls | ≤ 256 | referencia | M10 |
| B-DRAW-10K | 10k objetos estáticos | draw calls | ≤ 100 | referencia | M10 |
| B-DRAW-INST | 10k cubos instanciados | draw calls | 1 | referencia | M10 |
| B-DRAW-WEBGL2 | 1080p canónica | draw calls | ≤ 180 | referencia | M11 |
| B-PASSES | passes por frame, escena canónica | cuentas | ≤ 4 | referencia | M8 |
| **RECURSOS Y CALIDAD** | | | | | |
| B-READBACK | régimen estable | readbacks/frame | 0 | dura | M7 |
| B-ALLOC-HOT | frame caliente | heap allocs / buffer copies | 0 / 0 | dura | M3 (draw desde M4) |
| B-SHADER | WGSL por variante | KiB post-preproceso | ≤ 32 típico; ≤ 64 máximo; prelude aparte; suma escena ≤ 512 | dura | M9 |
| B-VARIANTS | variantes | vivas en canónica / posibles en estrés | ≤ 64 / ≤ 256 | dura | M9 / M10 |
| B-PIPELINES | caché de pipelines | entradas | ≤ 512 | referencia | M10 |
| B-SIMD | skinning, morph, culling, raycast | × frente a escalar | 2–4× | dura | M10 preliminar; M18 final |
| B-BENCH | arnés | overhead / ruido | ≤ 1 ms/frame; banda por métrica | dura | M0 |
| B-TEST-TIME | suite completa | minutos | nativo < 10; wasm < 15 | dura | M5 provisional; M26 congelado |

### 4.1 Composición de los bundles wasm

| Bundle | Contenido | Techo |
|---|---|---:|
| B-WASM-BASE | `core` + boot + host mínimo | ≤ 50 KiB |
| B-WASM-HELLO | BASE + `render.gpu` mínimo + shader de malla unlit + `host.web` + glue JS | ≤ 150 KiB |
| B-WASM-CORE | HELLO + `scene`, `geometry`, `material` PBR, `render.post` mínimo, sombras, `mathdet` | ≤ 250 KiB |
| B-WASM-GLTF | CORE + `assets` + `loaders.gltf` + `std.json` | ≤ 400 KiB |
| B-WASM-GLTF-EXT | GLTF + `loaders.textures` (KTX2) + Draco + meshopt | ≤ 900 KiB |
| B-WASM-P1 | GLTF-EXT + `controls` + `animation` + post completo + formatos + `debug` | ≤ 1200 KiB |
| B-WASM-PLAYGROUND | P1 + playground + ejemplos | ≤ 1500 KiB |

`render.cpu`, `testing` y `spikes` no entran en ningún bundle web de producción; el test de import mínimo lo verifica por tamaño y por símbolos.

### 4.2 Ledger del frame

- **GPU** (`B-FRAME-GPU-FULL` = 16 ms p95): la suma de caps por subsistema no puede pasar del 80 % (12,8 ms); el resto es reserva. Ejemplo de ledger provisional: sombra ≤ 4,0 + opacos ≤ 4,0 + transparentes ≤ 1,0 + partículas ≤ 1,0 + post ≤ 2,0 + overlays ≤ 0,3 = 12,3 ≤ 12,8. Cada cap tiene su contador y su escena en `bench/budgets.blood`; si un hito sube un cap, el ledger debe seguir cuadrando o no se cierra.
- **CPU** (`B-FRAME-CPU` < 2 ms nativo, < 8 ms wasm): `update_world` 0,5 + culling 0,4 + sort 0,3 + encode 0,6 + uploads 0,2 = 2,0 ms. Excluye submit/present/fence, que se miden aparte. El desglose se imprime en el JSON de bench.
- Una cifra "verde" con una escena distinta por test no cuenta: cada cap declara la escena canónica de `bench/HARDWARE.md`.

---

## 5. Calidad y verificación

### 5.1 Pirámide de tests

| Nivel | Qué cubre | Herramienta | Desde |
|---|---|---|---|
| Unit | Funciones, parsers de campo, math | `blood test` | M0 |
| Property + shrinking | Mat4/Quat, AABB, ray-triangle, curvas, samplers, BVH, interpolación | `pkg/verify` | M0 |
| Model-based | Grafo (add/remove/reparent), `AssetStore`, mixer, destrucción de joints de una skin | `pkg/verify.Model` | M1 / M15 / M18 / M25 |
| Golden CPU | Sombreado, materiales, post, controles | `render.cpu` + `testing` | M3 |
| Golden GPU | Mismas escenas en GPU de referencia | métrica perceptual enmascarada (§5.2) | M7 |
| Fuzz | Todos los loaders y validadores, con oráculos | `blood test --fuzz` + corpus | el hito de cada parser (M15/M17/M19/M21); largo en nightly |
| Mutation | Calidad real de los tests de parsers | `verify.breaks` | el hito de cada parser; score consolidado en M25 |
| Conformance | glTF Sample Assets, Khronos, formatos | harness de conformance | M17 (mínimo), M19/M21, consolidado en M25 |
| Bench | Micro, meso y macro | `blood bench --save/--compare` | M0 |

### 5.2 Determinismo y goldens

**Aritmética fijada.** `cherry3d.core.mathdet` implementa `exp`, `log`, `pow`, `sin` y `cos` con tabla de ULP y las usan el rasterizador y el intérprete de shaders. Se prohíbe la contracción FMA, la reasociación por autovectorización y el fast-math; los flags de compilación están pinneados y verificados en CI. Si la bit-exactitud entre `x86-64` y `aarch64` no se puede garantizar, se declara y el golden se guarda por target (hash por target), nunca como un hash universal falso.

Timestep fijo, semilla fija, reloj virtual, MSAA fijo, pipeline sRGB fijado y cámara fija.

**Matriz única de comparación.** Todos los hitos citan esta tabla; ninguno inventa su criterio.

| Comparador | Ámbito | Criterio numérico | Clase | Desde |
|---|---|---|---|---|
| Hash BLAKE3 | CPU nativo, rasterizador software | exacto | dura | M3 |
| ≤ 1 LSB por canal | CPU wasm frente a golden nativo | ≤ 1 LSB y ≤ 0,1 % de píxeles afectados; ningún píxel > 1 LSB | dura | M3 |
| Perceptual GPU | GPU frente a software | raster: SSIM ≥ 0,995 ∧ FLIP ≤ 0,05 ∧ PSNR ≥ 40 dB; materiales/IBL: SSIM ≥ 0,99 ∧ FLIP ≤ 0,08 ∧ PSNR ≥ 38 dB; post: SSIM ≥ 0,99 ∧ FLIP ≤ 0,08 ∧ PSNR ≥ 38 dB | referencia | M7 |
| Perceptual laxa | GPU lavapipe en CI sin GPU | SSIM ≥ 0,98 ∧ FLIP ≤ 0,12 | referencia (advisory) | M7 |
| Traza normalizada | `Gpu.Sim` frente a backend | comandos idénticos tras normalizar ids de recurso | dura | M7 |
| WebGPU vs WebGL2 | imágenes | SSIM/FLIP con umbral por escena, calibrado en M11 | referencia | M11 |

- **Máscara:** 2 px alrededor de discontinuidades de profundidad/normal y bordes de triángulo; se comparan solo píxeles cubiertos por la misma geometría.
- **Espacio de color único:** render lineal en RGBA16F → readback → tonemap + encode sRGB en código Blood compartido → diff. Tests de gris al 50 % y de gradiente detectan doble codificación. El formato del swapchain se declara.
- **MSAA:** las puertas base son `samples = 1`; MSAA 4× tiene presupuestos y goldens separados. El software usa SSAA y no emula posiciones de muestra de MSAA: la comparación usa la máscara de bordes.
- **Actualización:** un golden solo se actualiza con `--update` revisado y una explicación en el commit. Subir un umbral exige justificación escrita.

### 5.3 Software frente a GPU

Misma escena, misma cámara y misma resolución. La GPU se lee con `snapshot` controlado solo en test. Se publican SSIM/FLIP como métricas primarias, PSNR como secundaria, error máximo y percentil 99,5 como diagnóstico, y un mapa de diferencias como artefacto. Las diferencias esperadas (reglas de rasterizado, precisión f32/FMA, filtrado bilineal, orden de blending, posiciones de muestra) se documentan por etapa.

La tabla de qué puerta corre dónde (CI normal, runner GPU, lavapipe) forma parte de `bench/HARDWARE.md` y de §5.5.

### 5.4 Metodología de benchmarks

**Un solo protocolo.** Warmup de 60 frames; medir 300; 3 ejecuciones; se reportan p50, p95 y p99. La exigencia de CV < 3 % con 6 ejecuciones se reserva a benchmarks de decisión (los que eligen entre dos diseños). M0 y M26 citan esta sección; no hay un segundo protocolo.

- **Hardware de referencia** documentado en `bench/HARDWARE.md` con modelos exactos de CPU, GPU, RAM, SO y driver, gobernador en `performance`. Cada baseline JSON guarda el hardware y la versión de Blood y de cherry.3d.
- **Entorno wasm** declarado: Chromium headless con versión pinneada, SIMD on, hilos según la decisión `Q-08`, hardware de referencia. El mismo entorno se guarda en cada baseline wasm.
- **Escenas:** cubo instanciado ×10k, malla de 1M triángulos, escena tipo Sponza en glTF, ciudad procedural, cadena de post a pantalla completa, sombras.
- **Métricas:** ms/frame, triángulos/s, draw calls/s, píxeles sombreados/s, ms de CPU por subsistema, pico RSS, memoria GPU por recurso, bytes de shader, pipelines, bytes subidos por frame y readbacks.
- **Puertas:** p95 con regresión > 5 % en tiempo o > 10 % en memoria falla en la máquina de referencia; en otras máquinas solo se comparan ratios y se avisa. La banda de ruido es por métrica, no un CV universal.
- **Medición GPU cuando no hay timestamp query:** N frames entre fences, reloj monotónico, sin present, misma fórmula para baseline y candidato, incertidumbre declarada.
- **Reproducibilidad:** semilla fija, sin reloj real en la lógica, sin aleatoriedad del sistema.

### 5.5 Cómo se hace cumplir

| Clase | Qué incluye | Dónde corre |
|---|---|---|
| `dura` | CPU/software, tamaño de wasm y nativo, allocs, handles vivos, goldens CPU, traza de `Gpu.Sim`, partición de paridad, docs | CI normal, `linux-x64` + `wasm32`, sin GPU |
| `referencia` | Imágenes GPU vs software, ms GPU, draw calls, memoria GPU, arranque web, pipelines | Runner dedicado con GPU; se publica informe y falla por encima de umbral |

- `bench/budgets.blood` y `size-budget.json` versionados; la CI los lee. Un presupuesto `provisional` se publica pero no bloquea; `calibrado` y `congelado` bloquean. Techo y trinquete se comprueban siempre que haya medición.
- `@budget(max_heap_allocs: 0, max_buffer_copies: 0)` solo en wrappers privados de test que llaman al mismo símbolo público y con los mismos tipos que el bucle real; un test de comportamiento/tamaño verifica que no existe una variante "de test" del algoritmo. El wrapper se documenta junto al símbolo.
- `std.mem.size_of` para los layouts de los tipos clave, en el hito que cierra cada tipo.
- **Test de import mínimo:** un ejemplo de triángulo no enlaza glTF, KTX2, Draco, controles, audio, debug ni `render.cpu`; se verifica por tamaño **y** por tabla de símbolos. El ejemplo GPU mínimo tampoco enlaza WGSL de materiales que no usa.
- **Auditoría de handles vivos** al cerrar escena/recurso: 0 en todas las arenas, no solo en los assets.
- Matriz CI: `linux-x64` nativo y `wasm32-unknown-unknown`; `blood check`, `lint`, `test`, `bench --compare` y gate de tamaño en cada PR; navegador headless para el bench wasm; nightly de fuzz largo y conformance.

### 5.6 Definición de "hito cerrado"

1. Código en los paquetes declarados, compilando en los targets del hito.
2. Tests unitarios y de propiedad; goldens según la matriz de §5.2.
3. Presupuestos: puertas `dura` verdes; puertas `referencia` medidas y publicadas (o N/A documentado); si el hito mide por primera vez un `B-*`, se actualiza su estado y su acta de calibración.
4. `@budget` en los hot paths nuevos; 0 allocs tras warmup.
5. Documentación de API y de diferencias de paridad actualizada; filas del manifiesto en su estado real.
6. Sin dependencias de host en paquetes del núcleo (grep de `std.sys`/`ui`/`bindings` en CI) y tabla de paquetes sin diff.
7. Test de partición de paridad verde; si el hito añade cobertura, la cadena ID → test → ejemplo está actualizada.
8. AI-readiness operativa: `AGENTS.md` del paquete existe desde que el paquete existe, los códigos `B3D` emitidos están registrados y documentados, y `tools/ai-gates.sh` (con `--no-gpu` desde M3) pasa en una máquina sin GPU.
9. Si el hito toca un layout, el test de su dueño se actualiza; ningún layout se congela antes de tener sus campos finales.

### 5.7 AI-readiness

No es un extra de documentación: es condición de aceptación con gates operativos desde el primer hito en que pueden existir. En un checkout limpio, una sesión de IA debe poder entender qué es el proyecto, localizar el paquete y el símbolo, hacer el cambio, ejecutar las mismas puertas que la CI y verificar el resultado sin GPU.

| Requisito | Artefacto | Regla / puerta | Desde |
|---|---|---|---|
| Contexto raíz | `AGENTS.md` raíz | Mapa del repo, comandos exactos, convenciones duras, enlaces. Todo comando citado se ejecuta en CI. | M0 |
| Contexto local | `AGENTS.md` por paquete | ≤ 200 líneas, con API, invariantes, presupuestos y "cómo probar". | el hito que crea el paquete (M1+) |
| Skill | `skills/cherry3d/SKILL.md` | Estructura de `skills/blood/SKILL.md`: cuándo usarla, flujo, comandos, recetas, errores comunes. | M0, completa en M24 |
| Docs legibles por IA | `docs/llms.txt`, `docs/llms-full.txt` y markdown por paquete | Generados de los doc comments con `tools/gen-docs.sh`; la CI regenera y falla si hay diff. | M24 |
| Errores accionables | Código `B3D-XXXX` | Código estable, ruta (JSON Pointer u offset), causa y sugerencia; registro en M0, doc y test por código. | M0 (registro), M24 (consolidado) |
| Ejemplos canónicos | `examples/INDEX.md` + runner | Cada ejemplo se ejecuta con **un** comando, declara paquetes y golden, y aparece en el índice. | M14 (10 ejemplos), M23 (≥ 100) |
| Verificación sin GPU | `tools/ai-gates.sh --no-gpu` | Goldens software a PNG, property tests y model checking; corre en una máquina sin GPU. | M3 (existe), M25 (completo) |
| Puertas exactas | `tools/ai-gates.sh` | `check`, `lint`, `test`, `goldens`, `size`, `bench`, `docs`, `no-gpu`: el mismo script que la CI, salida JSON y exit code distinto de 0 al fallar. | definido en M0; completo en M26 |
| Razonamiento local | Regla de estado | Sin globales mutables ni singletons ocultos en el núcleo; servicios explícitos (`needs`), dueños visibles y cachés declaradas. | M0 |
| Recetas de tareas | `docs/ai-recipes.md` | Añadir feature, loader, test, presupuesto y arreglar un golden; cada receta validada por un test o ejemplo. | M24 |
| Presupuestos de contexto | Los mismos artefactos | Raíz ≤ 300 líneas; paquete ≤ 200; `llms.txt` ≤ 32 KiB; `llms-full` por paquete (índice + un fichero por paquete) ≤ 64 KiB por fichero, índice ≤ 32 KiB. | definido en M0, aplicado en M24 |
| Evaluación final | `bench/ai_readiness.md` | 6 tareas con rúbrica, casos negativos y control (abajo). | M27 |

**Obligaciones por hito.** M0: script con todas las subórdenes (las no implementadas fallan con exit 2, no se omiten), registro `B3D`, lint de docs, manifiesto de paridad, rúbrica y tareas de evaluación fijadas. M1–M23: `AGENTS.md` del paquete nuevo, códigos registrados, `ai-gates.sh` verde en lo que exista. M3: `--no-gpu` operativo (ya hay golden software). M5: `--no-gpu` cubre goldens, property y model-checking del subconjunto existente (ya es obligatorio en cada cierre desde M3). M7: las puertas GPU se etiquetan `referencia`. M14: playground mínimo y runner de ejemplos. M23: playground completo. M24: `llms.txt`, recetas, docs de errores y primer ensayo en seco de la evaluación. M25: `--no-gpu` completo. M26: todas las puertas y segundo ensayo. M27: evaluación final.

**Diseño de la evaluación** (`docs/ai-eval.md`, rúbrica versionada y tareas fijadas en M0, no modificables después de ver resultados):

- T1 (fácil): añadir un parámetro a un material.
- T2 (medio): añadir un test a un loader.
- T3 (medio): arreglar un golden.
- T4 (difícil): diagnosticar una regresión de tamaño o de allocs.
- T5 (trampa/negativo): una petición que exige GPU; la respuesta correcta es usar `--no-gpu` o rechazar con motivo.
- T6 (control): T1 sin `AGENTS.md` ni skill, para medir el delta.

Criterio de aprobado: **≥ 5/6 con todas las puertas verdes, T5 resuelta correctamente y el delta del control registrado**. Se anotan tokens, tiempo, comandos fallidos y puertas verdes. Las tareas las resuelven sesiones de IA sin contexto previo y se revisan contra la rúbrica; no las corrige quien escribió el plan.

**Balance de los tres principios.**

| Principio | Instrumentos en v2 | Dónde se gatea |
|---|---|---|
| Paridad | Manifiesto de 318 familias pinneado, partición exacta, estados semánticos, P0 con test y ejemplo, P1 mínimo 60 | M0 (partición), cada hito (fila), M27 |
| Eficiencia y ligereza | 42 `B-*` con techo y trinquete, ledger de frame, clases de puerta | Según "puerta desde" de cada fila; M26 |
| AI-readiness | `ai-gates.sh` desde M0, `--no-gpu` desde M3, `AGENTS.md` por paquete, registro `B3D`, 6 tareas de evaluación, presupuestos de contexto | M0, M3, M24, M26, M27 |

---

## 6. Hitos

> **Numeración estable.** M0–M28 conservan el número de la v1. M8 y M9 intercambian contenido (M8 = render targets y post; M9 = PBR, IBL y color) para que IBL/PMREM vaya después de los render targets. El apéndice §9 lo registra.

### M0 · Fundación, spikes de Blood 0.0.19, contrato GPU y puertas de calidad

**Objetivo.** Dejar el repositorio compilable en nativo y wasm, con `core` mínimo, cada feature del compilador que el plan asume probada (o con fallback decidido), el contrato de `pkg/gpu` escrito y negociado, y las puertas de paridad, tamaño, goldens e IA existiendo antes de escribir render.

**Entregables.**
- `workspace.blood`, `package.lock`, toolchain pinneada a 0.0.19 (`blood toolchain use`), licencia MIT con `NOTICE` de dependencias, `README`, `CONTRIBUTING`, `GOVERNANCE` y `SECURITY`.
- `pkg/cherry3d/core`: `Handle`, `ID_NONE`, `StrId`, `Names` (interner), `Arena<T: Discard>` (densa: `values`, `logical_of`, `index_of`, `generations`, `free`; `insert`/`remove`/`get`/`with`/`for_each`/`for_each_mut`/`clear`) con la semántica exacta de generaciones documentada: `generations` se indexa por slot lógico, `swap_remove` mueve la generación con el valor y un slot liberado incrementa su generación. Errores POD comunes.
- `pkg/cherry3d/spikes` (test-only): un test de compilación y ejecución por feature asumida, con su fallback en `docs/spikes.md` si no está soportada: (1) `Option<view T>`; (2) bounds en structs genéricos (`Arena<T: Discard>`); (3) closures con captura pasadas como argumento de visitor; (4) `service`/`layer` con dos implementaciones; (5) tipos lineales dentro de `Vec`/`Option`; (6) `@budget` en wrapper privado de test; (7) `std.simd` en x86-64-v3 y wasm simd128; (8) `std.tasks` en nativo y wasm; (9) tabla de punteros a función; (10) `@derive(std.SoA)`; (11) destructuring de campos para prestar dos stores a la vez; (12) `std.json` sobre un buffer de bytes. **Regla:** ningún hito depende de un spike rojo; si un spike falla, el fallback se adopta en este documento antes de M1.
- `tools/deps-check.sh`: cada `pkg/*` nombrado en este documento existe en la revisión pinneada (`verify`, `cache`, `zip`, `xml`, `motion`, `timeline`, `materials`, `noise`, `shader`, `gpu`, `image`, `color`, `math`, `ui`, `ui.web`, `log`).
- `docs/gpu-contract.md` con las firmas exactas que cherry.3d necesita: pass depth-only, vista del aspecto de profundidad, sampler de comparación, MRT, resolve de MSAA, vistas cube/array/3D, `copy_tex_to_tex`, `copy_buf_to_tex`, `write_texture` con padding de fila, load/store ops, layout de pipeline explícito, compute pass + storage buffers, timestamps dentro del pass, depth bias, tabla de límites/capabilities y device lost. `Gpu.Compat` (stub local) y `Gpu.Sim` extendido con metadatos de attachment, ciclo de vida de recursos, uso/barriers y errores inyectables. `docs/gpu-sim.md` con el modelo. Smoke test sobre `Gpu.Sim`: depth-only, 2 MRT, sampler compare, indirect draw y timestamp. Negociación upstream abierta desde M0; regla de decisión: al llegar M7, upstream aceptado o wrapper local testeado.
- `pkg/cherry3d/testing`: escena canónica en JSON, loader de escenas, plantilla de golden PNG con `pkg/image`, arnés de benchmark (warmup, p50/p95/p99, RSS, bytes de wasm) y comparador de baselines.
- `bench/budgets.blood` y `size-budget.json` con las 42 filas `B-*` de §4 en estado `provisional`, con clase de puerta, "puerta desde" y chequeo de jerarquía.
- `docs/parity-manifest.json` pinneado a `r188` con commit, conteos y hash; `docs/parity-inventory.md` generado; `docs/parity-status.json` con las 318 filas en estado inicial; `docs/parity-decisions.md` con los `D-xx`; y el **test de partición** de §3.7 en CI.
- `docs/architecture.md`, `docs/determinism.md`, `docs/performance.md`, `docs/layouts.md` (esqueleto) y `docs/packages.md` generado desde los `package.blood` con check de diff.
- `AGENTS.md` raíz, `skills/cherry3d/SKILL.md`, `tools/ai-gates.sh` con **todas** las subórdenes (`check lint test goldens size bench docs no-gpu`; las no implementadas fallan con exit 2 "not implemented"), registro `B3D-XXXX` con lint de "todo código emitido está registrado y documentado", lint de doc comments y presupuestos de contexto.
- `docs/ai-eval.md`: rúbrica y las 6 tareas (T1–T6) fijadas y versionadas antes de cualquier resolución.
- CI en `linux-x64` y `wasm32-unknown-unknown`: `blood check`, `blood test`, `blood lint`, build wasm, gate de tamaño, `bench --compare` y test de partición.
- `bench/HARDWARE.md` con modelos exactos de CPU, GPU, RAM, SO y driver de la máquina de desarrollo.
- Comprobación de la regla de estado: sin globales mutables en el núcleo.

**Salida funcional.** `blood test` verde en ambos targets; `Arena` pasa property tests con shrinking, incluido "todo handle viejo devuelve `None` tras cualquier secuencia de insert/remove" y un caso dirigido de dos handles vivos con swap; el comparador de goldens acepta 1 LSB y rechaza 2 LSB; una regresión artificial del 5 % en un benchmark hace fallar `--compare`; todos los comandos citados en `AGENTS.md`/`SKILL.md` existen y se ejecutan en CI; `ai-gates.sh --help` lista todas las subórdenes y las no implementadas fallan con exit 2; el test de partición pasa con el manifiesto inicial y falla si se duplica o falta un ID; todos los spikes están verdes o su fallback está documentado y adoptado; `deps-check` verde.

**Salida medible.** `B-BENCH`: el arnés añade ≤ 1 ms/frame de overhead y el ruido de cada métrica cae dentro de su banda declarada; los 42 `B-*` están escritos como `provisional` con la jerarquía verde; el 100 % de los comandos documentados para IA se ejecutan en CI; el grep de globales mutables en paquetes del núcleo da 0; la tabla de paquetes no tiene diff; los presupuestos de contexto de los artefactos de IA están definidos y verdes.

**Depende de.** Nada.

**Riesgos.** Churn del compilador 0.0.x (mitigación: pin, `package.lock`, capa de compatibilidad fina, CI contra la última en nightly); un spike rojo cambia la API de `Arena` o de `TextureSource` (mitigación: se descubre en M0, no en M15); `pkg/gpu` no acepta las extensiones (mitigación: `Gpu.Compat` local testeado); presupuestos definidos antes de medir (mitigación: estados y acta de calibración); ausencia de GPU en CI (mitigación: `Gpu.Sim`, goldens CPU y clases de puerta).

---

### M1 · Grafo de escena y modelo de objetos

**Objetivo.** Realizar la jerarquía, el transform de mundo, los stores de payload y el ciclo de vida de nodos.

**Entregables.**
- `pkg/cherry3d/scene`: `NodeId`, `Node` (`@repr(C)`, con `render_order: i16`), `Trs`, `Payload`, `NodeFlags`, `NodeDesc`, `SceneGraph` (`add`, `detach`, `destroy`, `reparent`, `is_ancestor`, `set_local`, `look_at`, `attach`, `set_visible`, `set_render_order`, `mark_dirty`, `update_world`, `collect_subtree`, `for_each`, `for_each_mut`) y `Scene` raíz con nombres y revisiones.
- Stores `MeshStore`, `CameraStore`, `LightStore`, `MaterialStore` y `GeometryStore` como arenas tipadas, más `SkinStore`, `MorphStore`, `InstanceStore` y `UserDataStore` declarados con su dueño y su regla de cierre (§2.3; los datos concretos llegan en M2/M10/M18).
- `Layers` como máscara de bits en `Node` (filtro en culling, picking y sombras). Los eventos son mensajes `Msg` tipados en la capa de app: el grafo no guarda callbacks (D-03).
- Listas de hermanos intrusivas (`first_child`, `next_sibling`, `prev_sibling`), `depth` cacheado y pila explícita para recorridos sin recursión.
- Tres contadores de revisión: `structural_revision`, `transform_revision`, `deform_revision`, con la tabla de qué operación sube cuál.
- Stress test de préstamos: recorrer el grafo y mutar un store lateral desde el visitor. Si el destructuring no compila en 0.0.19, la API pasa a funciones libres con los stores como parámetros (`build_list(list, graph, meshes, camera, opts)`), no a parches.
- `*_tests.blood`: reuso de arena, generaciones, swap_remove, ciclos, huérfanos y propagación de suciedad.

**Salida funcional.** Property tests: `reparent` a un descendiente es imposible; un `NodeId` viejo devuelve `Option.None`; `destroy` de un subárbol devuelve cuántos nodos liberó; los cambios estructurales durante un recorrido se difieren en dos fases; `update_world` recalcula solo lo sucio y fuerza descendientes si el padre cambió; `look_at` y `attach` coinciden con la semántica documentada de three.js; `render_order` sobrevive al reparent y por defecto es 0.

**Salida medible.** `std.mem.size_of<Node>() ≤ 192` con tabla campo a campo (layout v1 cerrado en M1); 10 000 nodos con 1 000 transforms sucios: `update_world` < 0,5 ms nativo (parte de `B-FRAME-CPU`); 0 asignaciones tras warmup con `@budget` en el wrapper; `AGENTS.md` del paquete `scene` presente y ≤ 200 líneas.

**Depende de.** M0.

**Riesgos.** Borrow checker y aliasing (`scene.add_mesh(scene.root(), …)` no compila: se sacan ids a locales); invalidación de vistas al crecer la arena; ciclos de ownership (se rompen con ids); que `Node` se infle sin control; que las generaciones no se muevan bien en `swap_remove`.

---

### M2 · Datos de render: recursos, geometría, materiales, cámaras y luces

**Objetivo.** Modelar todo lo que se dibuja y lo que lo describe, todavía sin render, con un solo vocabulario de materiales y layouts que solo se congelan cuando están completos.

**Entregables.**
- `cherry3d.resource`: `BufferId`/`TextureId`, `ResourceStore`, `MemoryBudget`, `BufferUsage`, `TextureFormat`, `TextureDesc`, revisiones, `retain`/`release`/`gc`.
- `cherry3d.geometry`: `GeometryId`, `Semantic`, `VertexFormat`, `VertexLayout`, `Geometry` (vértices interleaved contiguos, índices `u32` canónicos en CPU, `DrawGroup`, bounds, `users`, `revision`), `Triangle`, builders (`box`, `plane`, `sphere`, `cylinder`, `cone`, `circle`, `ring`, `torus`, `capsule`, `polyhedron`), `compute_bounds`, `BufferGeometryUtils` mínimos (merge, to_non_indexed, compute_normals, **edges**, **wireframe**), `InstancedBufferGeometry` e `InterleavedBuffer` opcional.
- `cherry3d.material`: un único `MaterialKind` (`Unlit`, `Pbr`, `Phong`, `Lambert`, `Normal`, `Depth`, `Line`, `Points`), `AlphaMode`, `Blend`, `Cull`, `Maps`, `Material` (≤ 112 B) y builders `pbr`, `unlit`, `depth`, `line`, `points`. `ShadingModel` es el nombre de la rutina del rasterizador, con mapeo 1:1 y test que falla si un `MaterialKind` no tiene mapeo. No existe `ShadeId`.
- `cherry3d.scene`: `Projection`, `Perspective`, `Orthographic`, `Camera`, `Frustum`, `Light`, `LightKind`, `Clock`, `Timer`.
- Adaptadores de `math`: `Vec2/3/4`, `Mat2/3/4`, `Quat`, `Euler`, `Color`/`ColorSpace`, `Box3`, `Sphere`, `Plane`, `Ray`, `Frustum`, `Box2`, `Line3`, `Triangle`, `Spherical`, `Cylindrical`, `MathUtils`, curvas (`Curve`, `CurvePath`, `Path`, `Shape`) e `Interpolant`.
- `cherry3d.shader`: WGSL como dato, esquema de parámetros, `Uniform`/`UniformsGroup` como descriptores de datos (D-04) y prelude mínimo.
- Inventario completo de campos por tipo (derivado del inventario de paridad) y stores laterales necesarios desde el inicio: `MaterialExtStore` (IOR, coat, transmisión) y `LightShadowStore` (atlas, bias, radio, normal bias) con sus campos; los stores `SkinStore`, `MorphStore` e `InstanceStore` declarados en M1 se pueblan en M10/M18.
- `TextureSource` decidido por el spike de M0: `service` que provee el host o enum cerrado (`Memory`, `File`, `DomImage`, `GpuTexture`). Registro de loaders como `LoaderKind` cerrado + `match` (o tabla de punteros a función si el spike lo confirma).
- **P1 del hito:** M-07, M-13, M-22, M-23, M-24, G-06, G-07, G-08, G-09, G-10, G-11, U-03, U-14.

**Salida funcional.** Property tests de bounds (siempre contienen los vértices), inversa de matrices, normalización de quaternions y espacio de color ida/vuelta; primitivas con conteos, normales y UVs correctos; `release` con `users == 0` no libera hasta `gc`; `ResourceStore` rechaza con `Option.None` cuando se excede `MemoryBudget` (nunca trapa); `edges`/`wireframe` producen la topología esperada; cada `MaterialKind` tiene `ShadingModel`.

**Salida medible.** Tablas campo a campo publicadas en `docs/layouts.md` para `Material`, `Mesh`, `Camera`, `Light` y `DrawItem`, expresadas con "≤" hasta que su dueño las cierre; el test de layout de `Camera` corre en M2 y el de `DrawItem` no (se entrega en M4); escritura de buffers sin copias intermedias (`buffer_copies == 0`); 0 reallocs en la escena canónica con contador de `reserve` verificado.

**Depende de.** M0, M1, `pkg/math`, `pkg/color`.

**Riesgos.** `Option<view T>` puede no estar soportado (fallback de M0); `math.Transform` no es TRS (el grafo guarda `Trs` y `Transform` solo se usa en la frontera); tamaños objetivo que no caben (decisión escrita, no recorte silencioso); `TextureSource` con dispatch no soportado (se decide en M0).

---

### M3 · Rasterizador CPU de referencia (mínimo determinista)

**Objetivo.** Tener la especificación ejecutable del pipeline: un triángulo correcto, determinista y con hash, y el contrato de `Renderer` con semántica lineal.

**Entregables.**
- `pkg/cherry3d/render/cpu` (paquete **opcional**, no en el bundle mínimo): `ColorBuffer` RGBA8, `DepthBuffer` f32, `Framebuffer`, viewport transform, edge functions en punto fijo (subpíxel de 8 bits, i64), fill rule top-left, depth test `LessEqual`, interpolación afín y vertex/fragment triviales.
- `cherry3d.render` con `service Renderer`, `FrameDesc`, `Frame` lineal, `PassDesc`, `FrameStats` (§2.4) y la capa `Renderer.Cpu`; `finish`/`abort`/`submit`/`present`/`read_pixels(dst, rect, format)` con la semántica de §2.4 y test de uso tras `finish`.
- `pkg/cherry3d/core/mathdet`: `exp`, `log`, `pow`, `sin`, `cos` propias con tabla de ULP documentada, usadas por el rasterizador y el intérprete de shaders; flags de compilación pinneados y verificados en CI.
- Volcado determinista del framebuffer a PNG en `cherry3d.testing` (con `pkg/image`) y hash BLAKE3 del framebuffer.

**Salida funcional.** Test de propiedad: 10 000 triángulos aleatorios con semilla fija → cobertura watertight, ningún píxel sombreado dos veces salvo bordes compartidos, sin huecos; golden bit-exacto de triángulo y cubo indexado, estable 100 ejecuciones y entre `--dev`/`--release`; profundidad monótona sin overflow del z-buffer; un uso tras `finish` es error de compilación o test claro; `tools/ai-gates.sh --no-gpu` empieza a cubrir goldens.

**Salida medible.** 640×360 con 10 000 triángulos pequeños: ≤ 33 ms/frame a un hilo; `@budget(max_heap_allocs: 0)` en wrappers privados que llaman a `raster_triangle`/`shade_fragment` (B-ALLOC-HOT); framebuffer exactamente `w*h*4 + w*h*4` bytes más overhead constante; tabla golden de la BRDF con tolerancia en ULP.

**Depende de.** M2.

**Riesgos.** Reglas de fill y snapping ambiguas (mitigación: test diferencial contra un rasterizador de fuerza bruta en Blood); overflow de punto fijo; goldens frágiles; trascendentes no deterministas entre targets (mitigación: `mathdet` y goldens por target si hace falta).

---

### M4 · Pipeline CPU completo, `RenderList` y escena canónica

**Objetivo.** Renderizar la escena canónica entera en CPU con clipping, perspectiva, texturas, blending y orden determinista.

**Entregables.**
- Clipping homogéneo contra 6 planos (Sutherland–Hodgman) con interpolación de atributos, near-plane clipping y guard band opcional.
- Backface culling por área firmada, winding configurable, interpolación perspectiva-correcta (`attr/w`, `1/w`) y depth en window space.
- Atributos genéricos de vértice (posición, normal, uv, color, tangente) con layout declarativo.
- Muestreo de textura nearest/bilinear, wrap repeat/clamp/mirror y mips generados en CPU; blending opaque/alpha/premultiplied/additive; alpha test; orden de transparentes.
- Despacho por `ShadingModel` derivado de `MaterialKind` (enum cerrado; las closures no pueden vivir en campos ni locales en Blood); `ShaderMaterial` básico.
- `RenderList { scene: SceneId, items: Vec<DrawItem> }` con `DrawItem` de 56 B y el orden de §2.4 (pass → `render_order` → clave de 64 bits `[material:20][geometry:20][depth:24]`), radix sort de 4 pasadas de 16 bits con scratch retenido, desempate por `(NodeId, instance_start, index_start)` y frustum culling.
- `override_material` en el render de escena. Topologías `Triangles`, `Lines` y `Points`. `GridHelper`/`AxesHelper` puros en `cherry3d.debug` sobre las líneas.

**Salida funcional.** Goldens bit-exactos de: triángulo atravesando el near plane, quad con textura bilineal, mezcla alfa sobre fondo, cubo con y sin culling, malla con índices `u16` y `u32`; propiedades: clipping no altera el resultado visible, interpolación perspectiva correcta contra un tablero analítico; mallas degeneradas no trapan e índices fuera de rango dan error tipado; el radix sort coincide con un sort estable de referencia sobre listas aleatorias con empates; renderizar el mismo conjunto tras permutaciones de inserción/eliminación en la arena da el mismo hash.

**Salida medible.** 640×360, 100 000 triángulos, escena canónica: **≤ 33 ms con 4 hilos y ≤ 100 ms a un hilo** (ambos números exigidos con la misma escena); **0 asignaciones por draw tras warmup** (`B-ALLOC-HOT` cubre `draw`; la v1 admitía 1); memoria ≤ 24 MiB con color, depth y texturas de 1 MiB.

**Depende de.** M3, M2.

**Riesgos.** Precisión con `w ≈ 0`; atributos con perspectiva; triángulos grandes muy costosos (mitigación: tiles y early-Z en M5); orden de blending distinto al de three.js; que el camino multihilo no exista todavía (se mide también el monohilo).

---

### M5 · Software rápido: tiles, early-Z, SIMD, sombras y MSAA/SSAA

**Objetivo.** Convertir el software en una referencia rápida y en la base de todos los goldens CPU.

**Entregables.**
- Rasterizado por tiles de 32×32 con binning de triángulos, early-Z, scissor y paralelismo por tiles con partición fija (cada píxel pertenece a un solo tile).
- SIMD (`std.simd`) en cobertura y sombreado por tile cuando el target lo soporte, con variante escalar de referencia obligatoria.
- Arena por frame (`std.mem.Arena`) y buffers reutilizados en el bucle interno.
- Shadow mapping software: depth-only pass, PCF 3×3/5×5, bias configurable.
- SSAA 2×/4× con resolve determinista; MSAA por muestras opcional con presupuesto separado.
- Backface/frustum culling en software y `FrameStats`.
- `--no-gpu` cubre goldens, property y model-checking del subconjunto existente.

**Salida funcional.** Golden bit-exacto de sombra proyectada y SSAA 4×; el path paralelo produce el mismo hash que el secuencial para cualquier número de hilos; `@budget(max_heap_allocs: 0)` en wrappers privados de `raster_tile`, `shade_fragment` y `depth_test`; `blood profile --alloc` muestra 0 asignaciones por frame tras warmup; los goldens se generan con la variante escalar.

**Salida medible.** `B-SW-640` ≤ 33 ms a 1 hilo (dura) y ≤ 16 ms con 4 hilos (referencia hasta M22); `B-SW-SHADOW` ≤ 4 ms; el coste de SSAA 4× se modela por partes (cobertura 4×, sombreado 4× si es por muestra, resolve O(píxeles)) y se mide; resolve determinista y sin allocs por frame; `B-SW-MEM` ≤ 32 MiB; speedup real de 4 hilos ≥ 2,5× frente a 1 hilo en la escena canónica como **experimento separado** de tiles/SIMD/early-Z.

**Depende de.** M4.

**Riesgos.** Contienda entre hilos y speedup ficticio (mitigación: medir por separado); coste de SSAA; determinismo con paralelismo; hilos wasm sin decidir (por eso la variante escalar es la obligatoria).

---

### M6 · Picking y aceleración espacial (BVH)

**Objetivo.** Hacer el raycast exacto y rápido, con un índice explícito y sin cachés escondidas.

**Entregables.**
- `Scene.pick(ray, opts, out)` y `Scene.pick_screen(camera, x, y, w, h, opts, out)` con `PickOptions` y `PickHit`.
- `PickIndex` como **objeto explícito** (`pick(mut index: PickIndex, s: Scene, …)`), de AABBs en arrays planos, reconstruido solo con `structural_revision`; la fase ancha usa los AABB de mundo de `update_world`.
- BVH SAH por geometría y por escena; intersección en espacio local con `math.Mat4.try_inverse` (nodo singular descartado); layers y filtros; salida en un `Vec` que se vacía y rellena sin asignar si tiene capacidad.
- Soporte para estático, instanciado, skinned/morph (aproximado y documentado), puntos, líneas y sprites.

**Salida funcional.** Property test contra fuerza bruta (1 000 rayos × 100 mallas) con hits idénticos; 0 falsos negativos en el modelo verificado; nodos destruidos filtrados por generación; `max_distance`, `first_only` e `include_hidden` correctos; mover un nodo no reconstruye el índice (sube `transform_revision`, no `structural_revision`) y el picking sigue siendo correcto en la fase ancha.

**Salida medible.** 1M triángulos: pick exacto < 1 ms y build de BVH < 2 s; `B-BVH-MEM` ≤ 1,5× los bytes de geometría con umbral para mallas pequeñas y `gc`; el criterio de culling **no** es de este hito (se mide en M10).

**Depende de.** M4, M1.

**Riesgos.** Memoria del BVH (mitigación: lazy, umbral y presupuesto); precisión con skinned; casos degenerados; índice obsoleto (mitigación: revisiones separadas).

---

### M7 · Contrato GPU final y backend WebGPU

**Objetivo.** Primer backend GPU real sobre un contrato que no dependa de WebGPU, presentación en el navegador y un WebGL2 mínimo que haga real el P0 `R-02` desde pronto.

**Entregables.**
- `cherry3d.render.gpu`: `Renderer.Gpu` sobre `service Gpu`, con `GpuResources` (lleva `SceneId`; arenas de vertex/index, `FrameRing` de uniforms, slots de texturas, pipelines), `LeaseTracker`, sincronización, capabilities, caché de pipelines con `CacheKey` BLAKE3 de campos publicados y test de colisiones, bind groups por frecuencia (0 frame/cámara, 1 material, 2 objeto/instancia, 3 texturas) y stats con los campos de §2.4.
- Cierre del contrato de `pkg/gpu` de M0: upstream o `Gpu.Compat` local testeado; `Gpu.Sim` con traza normalizada y test diferencial Sim vs backend real.
- `cherry3d.host.web`: `ui.web` + pegamento JS de WebGPU (`js/webgpu.js`, contrato `abi.js` con chequeo de deriva), canvas/surface, resize con DPR, present, bucle de animación (tick con timestamp, pausa), pérdida y recuperación de dispositivo; target `wasm32-unknown-unknown`.
- `cherry3d.shader`: WGSL de malla (vertex + fragment), prelude común, variantes por `defines`, validación en el host; equivalentes de `ShaderLib`/`UniformsLib`; escape `ShaderMaterial`/`RawShaderMaterial`.
- Tests de tape con `Gpu.Sim` para el encoder.
- **Smoke de WebGL2** en `cherry3d.host.web.gl`: contexto, clear y triángulo, compartiendo los goldens del software. La paridad completa de WebGL2 sigue en M11.
- Decisión de v2 registrada: **WebGPU es el backend de referencia** para goldens y rendimiento GPU; WebGL2 es P0 y tiene presupuestos propios.
- **P1 del hito:** Mat-17, R-03.

**Salida funcional.** La escena canónica produce imágenes dentro de la matriz de §5.2 frente al software a 1280×720; el tape de comandos de un frame canónico coincide con el esperado y con la traza normalizada del backend; la pérdida de dispositivo se recupera sin panic; ningún recurso lineal queda vivo al cerrar; el smoke de WebGL2 dibuja el triángulo.

**Salida medible.** `B-FRAME-GPU-WEBGPU` ≤ 8 ms GPU p95 y ≤ 2 ms CPU de encode; `B-DRAW-WEBGPU` ≤ 150; `B-GPU-MEM-WEBGPU` ≤ 128 MiB; `B-READBACK` 0/frame; ≤ 1 subida de uniforms por pass y ≤ 1 copia de textura por carga (contadores del backend); `B-WASM-HELLO` ≤ 150 KiB y `B-JS-GLUE` ≤ 20 KiB; `B-START` ≤ 100 ms en web (referencia; el gate duro nativo llega en M13).

**Depende de.** M4, M2, M0.

**Riesgos.** `pkg/gpu` incompleto (mitigación: contrato de M0, `Gpu.Sim`, software como referencia); ABI wasm/JS frágil (chequeo de deriva, capa JS pequeña y testeada); diferencias entre navegadores (Chromium + Firefox); pérdida de contexto.

---

### M8 · Render targets, post-proceso y ciclo de frames

**Objetivo.** Cadena de passes y targets con memoria acotada, sin fugas de recursos lineales, y la firma final del contrato de render.

**Entregables.**
- `RenderTarget` offscreen 2D, MSAA, MRT, cube, array y 3D; ping-pong; depth texture muestreable; resolve de MSAA.
- `PassGraph` declarativo: depth prepass → opaque → transparent → post; orden topológico determinista.
- **Background de escena** (color, textura, cubemap/equirect como skybox) con pass determinista.
- Post: tonemap (ACES/AgX/Neutral), bloom (threshold + downsample/upsample), FXAA, vignette, dithering y color grading con `pkg/color` (LUT `.cube`). Equivalentes de `EffectComposer`, `Pass`, `RenderPass`, `ShaderPass`, `OutputPass` y `CopyShader` sobre `PassGraph`.
- `FrameRing` para uniforms por frame y `LeaseTracker` para liberar recursos en vuelo; reciclado de bind groups y pipelines.
- Readback controlado solo para `snapshot` de test, nunca en el bucle.
- Firma final de `Renderer` re-declarada con test de compatibilidad que M3 y M7 también compilan.
- **P1 del hito:** R-11, R-23, P-01, P-02, P-04, P-06, P-16, P-19.

**Salida funcional.** Goldens del output pass y de bloom en software bit-exactos; GPU dentro de la matriz; el grafo no depende del orden de declaración; al destruir la cadena los handles vivos son 0; el background cube/equirect se ve igual que el de three.js documentado (golden).

**Salida medible.** Post completo ≤ 2 ms GPU a 1080p (referencia); memoria de targets ≤ 64 MiB a 1080p con HDR RGBA16F + mips de bloom (referencia); 0 asignaciones de recursos GPU por frame tras warmup (contadores de `Gpu.Sim` y del backend); ≤ 2 readbacks en un test de captura; `B-PASSES` ≤ 4 en la escena canónica; `B-PIPELINE-COLD` ≤ 50 ms.

**Depende de.** M7.

**Riesgos.** Formatos HDR y blending; coste de bloom; fugas de handles lineales (mitigación: tests de `LeaseTracker` con fences fuera de orden, `@budget` y auditoría); doble codificación sRGB (mitigación: camino único de §5.2).

---

### M9 · Materiales PBR, IBL/PMREM y gestión de color

**Objetivo.** Que PBR se vea bien, sea el mismo en software y GPU, use targets reales para PMREM y no explote en variantes.

**Entregables.**
- `cherry3d.material`: `MaterialDesc` como datos, `MaterialKind` cerrado, texturas con slots, alpha mode, double-sided, variantes por `defines` y clave de pipeline estable; `Material` con layout final (≤ 112 B) y `MaterialExtStore` con IOR, coat y transmisión aproximada.
- Shading: unlit (color, vertex color, textura, alpha), Lambert, Phong (Blinn-Phong) y PBR metallic-roughness (GGX + Smith + Fresnel Schlick, energía conservada, IOR).
- IBL: irradiancia difusa (SH o cubemap) + especular prefiltrado con mips + BRDF LUT; `PMREMGenerator` equivalente sobre los render targets de M8; `CubeTexture` de datos procedurales (los decodificadores de fichero llegan en M16).
- Integración con `pkg/materials`: `MatSpec`/`MatSample` → `MaterialDesc`, con horneado opcional por el software renderer; `RoomEnvironment` como entorno IBL por defecto de los ejemplos.
- Gestión de color: lineal-sRGB interno, sRGB en texturas de color y salida, tonemap separable (ACES, AgX, Neutral, Reinhard, Cineon) y camino único de readback de §5.2.
- Referencia CPU de las funciones de shading con el intérprete de `pkg/shader` para goldens numéricos. Test canónico de fragment shader (PBR con textura y `discard`) ejecutado por el mismo fuente WGSL en intérprete y GPU **si el spike de M0 confirma** que el intérprete lo soporta; si no, la fila "más" de §3.1 se retira y solo se prometen funciones puras.
- **P1 del hito:** Mat-05, Mat-06, Mat-07, AO-14, U-06.

**Salida funcional.** Tests numéricos: conservación de energía (difuso + especular ≤ 1), reciprocidad de la BRDF, normalización del lóbulo GGX (integral ≈ 1 con tolerancia) y Fresnel en 0° y 90°; goldens de esferas (unlit, lambert, phong, oro, dieléctrico rugoso) en software y GPU dentro de la matriz; IBL del mismo environment ≤ 2 % de diferencia en luminancia media frente a la integración numérica de referencia; test de gris 50 % y gradiente sin doble codificación.

**Salida medible.** `B-SHADER`: ≤ 32 KiB típico y ≤ 64 KiB máximo por variante post-preproceso, prelude contado aparte, suma de la escena canónica ≤ 512 KiB; `B-VARIANTS` ≤ 64 vivas; coste PBR en software ≤ 2× unlit; GPU ≤ 2 ms extra a 1080p (referencia, dentro del cap de opacos); cero texturas duplicadas (la `CacheKey` BLAKE3 evita subir dos veces la misma imagen); `Material` layout final cerrado aquí.

**Depende de.** M8, M7, M2, M4.

**Riesgos.** Divergencia software/GPU en trascendentes (tolerancias documentadas con `mathdet`); precisión de IBL; explosión combinatoria de variantes (mitigación: subset WGSL acotado, hash de variantes, PRNG entero en vez de `fract(sin())`, tabla de límites).

---

### M10 · Features de escena: instancing, LOD, sombras, skinning, morph y partículas

**Objetivo.** Cerrar la paridad de objetos, sombras y deformaciones con presupuesto de frame y layouts finales.

**Entregables.**
- Instancing (matriz + color por instancia), `instance_count` y draw con instancias; `InstancedMesh` sobre `InstanceStore`.
- Frustum culling por `Aabb`; culling opcional con indirect draw si el contrato de `pkg/gpu` lo expone (compute real es C1-04).
- LOD discreto con transición por dithering Bayer determinista y `LodGroup`.
- Shadow maps: direccional con ajuste automático de frustum, spot, point (cube), PCF y **PCFSoft**; atlas de sombras; `LightShadowStore` con bias, radio y normal bias.
- Skinning (N huesos por vértice, paleta en textura o UBO) sobre `SkinStore` con validación generacional de joints, morph targets y pesos sobre `MorphStore`, con SIMD (`std.simd`) en skinning, morph y frustum culling; variante escalar de referencia.
- Partículas billboard instanciadas con simulación CPU; `Sprite`, `LineLoop`, `Fog`/`FogExp2`, `HemisphereLight` y batching por pipeline/material.
- Sort estable y agrupación por estado en la draw list.
- **Spike de rebanada glTF end-to-end** (no es el loader): un GLB en memoria con un triángulo, material y textura embebida que pasa por escena → render software → golden. Sirve para descubrir el cableado antes de M15–M19.
- Layouts finales de `Mesh`, `Light` y `DrawItem` (con `LayoutVersion`) y fórmula publicada de pipelines: `variantes × passes × estados` con la tabla de estados de la escena canónica.
- Escena de estrés con todas las features activas para variantes y pipelines.
- **P1 del hito:** O-07, O-09, O-10, O-11, O-14, L-06, Mat-15.

**Salida funcional.** Golden de cada feature en software; GPU dentro de la matriz; el culling coincide exactamente con no cullar en los objetos visibles; el cambio de LOD tiene golden del frame de transición y un test de cobertura (todo píxel cubierto por el LOD elegido en la ventana de dithering, sin huecos); el skinning coincide con una referencia naïve; PCFSoft tiene golden propio.

**Salida medible.** 10 000 instancias de un cubo → `B-DRAW-INST` 1 draw call, CPU de build ≤ 1 ms, GPU ≤ 2 ms a 1080p (referencia, dentro del cap de opacos); culling de 100k objetos con 5 % visible → ≥ 90 % de triángulos descartados antes del draw, CPU ≤ 2 ms; shadow pass ≤ 25 % del frame (cap 4,0 ms) y el ledger de §4.2 sigue cuadrando; atlas ≤ 32 MiB; skinning de 4 huesos ≤ 1,5× el vertex stage base (preliminar, se re-mide en M18), 64 huesos en la escena canónica; 100k billboards → 1 draw call y ≤ 1 ms GPU (cap de partículas); `B-FRAME-GPU-FULL`, `B-DRAW-FULL`, `B-GPU-MEM-FULL`, `B-DRAW-10K`; `B-SIMD` preliminar; `B-FRAME-CPU`; `B-RSS-1080P`; `B-VARIANTS` ≤ 256 posibles en estrés; `B-PIPELINES` ≤ 512.

**Depende de.** M9, M8.

**Riesgos.** Explosión de variantes de pipeline; orden de transparentes con partículas; coste CPU de culling y sorting; joints destruidos durante la animación (mitigación: regla de §2.3 y test en M25).

---

### M11 · Backend WebGL2 completo y matriz de navegadores

**Objetivo.** Cumplir la P0 `R-02` con presupuestos propios y funcionar donde WebGPU no está disponible.

**Entregables.**
- `cherry3d.host.web.gl`: `Gpu.Gl`, implementación WebGL2 del contrato `gpu.Gpu` (buffers, texturas, samplers, VAOs, programas, framebuffers, MRT limitado, estados).
- GLSL generado desde el mismo IR/prelude que el WGSL; paridad de features documentada (sin compute, sin algunas vistas de textura) y profundidad `_rh_no` (OpenGL) o conversión ZO→NO documentada.
- Selección de backend en `host.web`: WebGPU si existe, WebGL2 si no; capabilities por backend.
- Tests de paridad de imagen WebGPU vs WebGL2 vs software.

**Salida funcional.** La escena canónica se renderiza con los mismos materiales en WebGL2; el fallback no trapa; las diferencias entre backends están documentadas y dentro de tolerancia.

**Salida medible.** `B-FRAME-GPU-WEBGL2` ≤ 16 ms GPU p95; `B-DRAW-WEBGL2` ≤ 180; `B-GPU-MEM-WEBGL2` ≤ 192 MiB; test de import mínimo: si el backend no se importa, el bundle no crece; si se importa, su coste se declara en `size-budget.json` (incluido el GLSL generado).

**Depende de.** M7, M8, M9.

**Riesgos.** WebGL2 no tiene compute y limita MRT; divergencia GLSL/WGSL; coste de mantener dos backends (mitigación: el core no depende de ninguno; cada backend es una capa de host).

---

### M12 · Controles y estado de transformación

**Objetivo.** Interacción de cámara y transformación con estado puro, sin callbacks en el grafo.

**Entregables.**
- `cherry3d.controls`: `Orbit`, `Map`, `PointerLock`/`FirstPerson`, `Fly`, `Trackball`, `Arcball`, `Drag`, `Transform` (estado de translate/rotate/scale, snap, local/global), `DeviceOrientation` y `CameraControls` con muelles de `pkg/motion`.
- Eventos tipados y mapeo de input abstracto a `ViewportMsg` (`Orbit`, `Zoom`, `Pan`, `Tick`).
- **Solo estado** de gizmos: el dibujo de gizmos vive en `cherry3d.debug` y se entrega en M14.
- **P1 del hito:** Ct-02, Ct-03, Ct-04, Ct-06, Ct-07, Ct-08.

**Salida funcional.** Property tests de invariantes (distancia al target, clamps, sin NaN tras 1e6 eventos aleatorios); golden de cámara por secuencia de input grabada; `@budget(max_heap_allocs: 0)` por frame.

**Salida medible.** 0 allocs en steady state; 1e6 eventos sin NaN; coste de actualización < 0,1 ms/frame.

**Depende de.** M1, M2, M6.

**Riesgos.** Input web frente a nativo; gestos táctiles; conflicto entre gizmos y controles de cámara; ownership partido con `debug` (se resuelve por escrito: estado en `controls`, dibujo en `debug`).

---

### M13 · Host nativo, presentación UI y CLI headless

**Objetivo.** Llevar el motor a escritorio y a CI sin navegador.

**Entregables.**
- `cherry3d.host.native`: proveedor `Gpu` sobre wgpu-native, surface, resize, present y vsync configurable en `linux-x64` y `macos-arm64`.
- `cherry3d.host.ui`: ventana con `pkg/ui`, viewport, presentación del framebuffer, input de órbita y app de ejemplo `orbit-viewer`.
- `cherry3d.host.headless`: CLI `cherry3d render --scene X --frame N --out Y`, PNG con `pkg/image`, modo software y modo GPU nativo según flag; ejemplo `headless-png`.
- Fallback software si wgpu-native no está disponible.

**Salida funcional.** Las demos nativas abren ventana en Linux (Vulkan) y macOS (Metal) si hay hardware; el PNG headless en modo software coincide bit a bit con el golden del rasterizador; la captura GPU se compara con la matriz de §5.2 y graba backend, driver y formato en el JSON de metadatos; si `ui.run` devuelve 2, se degrada a software headless sin panic.

**Salida medible.** `B-START` ≤ 100 ms (dura, nativo); 1080p ≤ 8 ms GPU en la escena canónica (referencia); `B-NATIVE-CORE` ≤ 1.5 MiB; `B-NATIVE-VIEWER` ≤ 4 MiB; `B-RSS-CANON` ≤ 300 MiB.

**Depende de.** M10, M7, M12.

**Riesgos.** Dependencia de drivers y de wgpu-native; `pkg/ui` puede no exponer el device crudo (mitigación: extensión mínima o capability `RenderSurface`); plataformas sin Vulkan.

---

### M14 · Helpers, inspector y playground mínimo

**Objetivo.** Hacer la escena observable y depurable, y tener una superficie mínima de ejemplos ejecutables mucho antes del playground completo.

**Entregables.**
- `cherry3d.debug`: el resto de helpers (`ArrowHelper`, `BoxHelper`, `Box3Helper`, `PlaneHelper`, `PolarGridHelper`, helpers de cámara y luces, `SkeletonHelper`, `ViewHelper`) y el **dibujo** de gizmos de transformación sobre el estado de M12.
- Overlay `Stats` (fps, ms, draws, tris, memoria), inspector de escena (árbol, propiedades, texturas) y overlays de wireframe, bounds y normales.
- Logging opt-in con `pkg/log`.
- **Playground mínimo:** 10 ejemplos, `examples/INDEX.md` generado, runner `examples/run.sh <name>` (un comando por ejemplo, paquetes declarados, golden esperado).
- **P1 del hito:** H-02, H-03, H-05.

**Salida funcional.** Golden por helper; el inspector navega 10 000 nodos en < 100 ms; desactivar el overlay deja el render base idéntico (diff 0); steady state con 0 allocs; los 10 ejemplos corren en CI headless con un comando cada uno.

**Salida medible.** Los helpers son importables fuera del core: un ejemplo que no los importa no crece en wasm (test de tamaño); inspector < 100 ms para 10k nodos; el bundle mínimo del playground cabe en un subtecho provisional de `B-WASM-PLAYGROUND` declarado en `size-budget.json`.

**Depende de.** M10, M12, M13.

**Riesgos.** Peso en wasm (mitigación: paquete separado); coste de la UI del inspector; que el playground mínimo se convierta en otro producto que mantener (se limita a 10 ejemplos hasta M23).

---

### M15 · Asset I/O, streaming y presupuesto de recursos (single-thread)

**Objetivo.** Cargar assets grandes sin copiarlos, con handles y cancelación seguros, sin adelantar la infraestructura de workers.

**Entregables.**
- `cherry3d.assets`: interfaz `ByteSource` + `SliceSource`; acceso por scope (`with_view`) con `{off,len}` cacheado, nunca una vista dentro del struct que la posee (recon: una vista devuelta escapa sin diagnóstico); lector chunked con límites de recursos; `AssetStore` con handles generacionales y `AssetId`; caché LRU con presupuesto de bytes (`pkg/cache`); registro de loaders por MIME/extensión como `LoaderKind` cerrado + `match` (recon: las closures son second-class, una tabla de `fn(...)` no compila); taxonomía `AssetError { kind, path, offset, detail }`.
- Proveedores fuera del núcleo: `MmapSource` en `loaders.io` (nativo) y `FetchSource` en `host.web` (wasm).
- Carga asíncrona con `scope`/`fork`/`all`, progreso, cancelación y política de memoria, en single-thread.
- `loaders.io` con `std.sys.Fs` y equivalentes de `FileLoader`, `LoadingManager` y `Cache`.
- Corpus semilla de conformance con su manifiesto de licencias (Apache-2.0, MIT, CC según el asset) para que el material se audite desde el principio y no en M28.

**Salida funcional.** GLB de 256 MB con pico de heap ≤ 1,25× la geometría decodificada y **0 copias completas** del archivo (verificado con `blood profile --alloc` y `@budget(max_buffer_copies)`); tras cancelar, el contador de handles vivos es 0; 10 000 entradas truncadas/corruptas en fuzz sin traps, con error tipado que cita `path`/`offset` válidos y respeta los límites de recursos.

**Salida medible.** `B-ASSET-PEAK`; `@budget(max_buffer_copies)` en las rutas de carga; `@budget(max_heap_allocs: 0)` en el bucle por frame. El gate de 8 cargas en paralelo **no** es de este hito: se mide en M22.

**Depende de.** M0, M2.

**Riesgos.** Ownership sin GC en una caché compartida; mmap no existe en wasm; medir heap dentro de workers; que una vista sobreviva a un `push` del buffer.

---

### M16 · Pipeline de texturas y decodificadores de imagen

**Objetivo.** Convertir bytes de imagen en texturas GPU-ready, con color correcto y memoria acotada.

**Entregables.**
- `cherry3d.loaders.textures`: decode con `pkg/image` (PNG, JPEG, WebP, GIF, BMP, QOI, PPM — solo esos siete; KTX2/EXR/HDR/DDS/TGA se escriben aquí) como paquetes por formato (recon: decodificar PNG ya ocupa 222 KiB brotli, más de la mitad de `B-WASM-GLTF`), mips box y Kaiser construidos nivel a nivel liberando el anterior (recon: una cadena de mips 4K pica 143,9 MiB), sRGB↔linear con `pkg/color`.
- KTX2 (contenedor, DFD, zstd/BasisLZ) y transcodificación ETC1S/UASTC a los formatos del host; HDR (RGBE, OpenEXR, KTX2 HDR); DDS/TGA opcionales. En wasm, el transcoder BasisU vive en `bindings.basisu` (FFI fuera del núcleo) y el núcleo solo consume texturas ya GPU-ready. En nativo se decodifica offline con `pkg/image` y la CLI.
- Modelo de textura: `Texture`, `DataTexture`, `CubeTexture`, `DepthTexture`, `CompressedTexture`, `TextureSource` (según la decisión de M0); upload sin copia; presupuesto de memoria de texturas y streaming de mips.
- P0: `LD-02`, `T-01`, `T-03`, `T-05`. **P1 del hito:** `M-28`, `T-02`, `T-06`, `T-07`, `LD-05`, `LD-10`.

**Salida funcional.** 100 % del corpus KTX2 de referencia en nativo; en wasm, 100 % con `bindings.basisu` habilitado. Texturas sRGB correctas; cubemap y depth texture operativos; error tipado con offset ante formato corrupto.

**Salida medible.** Una textura 4K usa ≤ 1,05× su tamaño en GPU (sin mips no usados); transcode 4K < 250 ms; ΔE2000 medio < 1 frente a una implementación propia en `cherry3d.testing` (recon: `pkg/color` no tiene ΔE); el import mínimo no enlaza `bindings.basisu`.

**Depende de.** M15, M7, M9.

**Riesgos.** El transcoder BasisU es C++ y grande (se aísla en `bindings.basisu`); formatos disponibles en el host web; ownership al subir a GPU.

---

### M17 · glTF 2.0 core (flagship)

**Objetivo.** El formato de intercambio de facto, completo en geometría, materiales, escenas y texturas, con un corpus que se pueda cumplir de verdad.

**Entregables.**
- `cherry3d.loaders.gltf`: parser sobre `std.json` (`Pull` para el esqueleto y `DocNode.elems` para arrays; recon: `DocNode.at(i)` es O(n) y 1 M elementos tardan 234 s) hacia un modelo tipado; buffers, bufferViews y accessors con validación de rangos, strides, normalización y sparse; escenas, nodos, mallas y primitivas; materiales PBR metallic-roughness; texturas, samplers y UV sets.
- Extensiones core: `KHR_lights_punctual`, `KHR_texture_transform`, `KHR_materials_unlit`, `KHR_materials_emissive_strength`.
- Validación estricta con la ruta JSON exacta y salida GPU-agnóstica (descriptores de recurso).
- **Harness de conformance mínimo** (parsear corpus, comparar con resultados esperados, guardar manifiesto de licencias) como entregable propio, reutilizado por M19/M21 y consolidado en M25.
- **Manifiesto del corpus filtrado y versionado** por hito: `core-only`, `+compression`, `+textures`, con lista de exclusión y motivo. Este hito exige el 100 % de `core-only`, no el 100 % de `glTF-Sample-Assets`.
- Test de tolerancia con modelos reales que violan la spec pero funcionan en three.js (documentado y ejecutado, no una nota).
- Nota de calibración de `B-WASM-GLTF` que se revisa en M18 y M19.

**Salida funcional.** 100 % de los modelos válidos del manifiesto `core-only` parsean; 100 % de los modelos inválidos del `glTF-Validator` se rechazan citando campo y causa; golden de ≥ 30 modelos con la matriz de §5.2.

**Salida medible.** `B-ASSET-GLTF`: 50 MB en < 300 ms single-thread (`par_map` se mide en M22); `B-WASM-GLTF` ≤ 400 KiB brotli.

**Depende de.** M15, M16, M9, M2.

**Riesgos.** JSON grande y memoria; ambigüedades de la spec en accessors; conversión de espacios de color; modelos reales que violan la spec (se documenta la tolerancia y se testea).

---

### M18 · Animación: glTF animation/skinning/morph (M18a) y runtime (M18b)

**Objetivo.** Reproducir animación importada con mezcla, capas y determinismo, con dos puertas independientes para que el hito se pueda cerrar por partes.

**Entregables M18a (loader + deformación).**
- Loader glTF de animaciones (`LINEAR`/`STEP`/`CUBICSPLINE`), skins (`joints`, `inverseBindMatrices`) y morph targets (posición/normal/tangente/color) con pesos por nodo y por malla.
- `Skeleton` sobre `SkinStore`: validación generacional de joints en cada update, regla de destrucción (joint muerto → skin inválida → bind pose documentada) y contador de errores.
- Test model-based que destruye joints en medio de una animación.

**Entregables M18b (runtime).**
- `cherry3d.animation`: `ClipId`, `Track`, `Path`, `Interpolation`, `KeyBufferId`, `Clip`, `Mixer`, `Action`, capas y pesos, crossfade, additive, time scale, loop modes, eventos y markers, sincronización de grupos, retargeting y máquina de estados declarativa; reloj inyectable e integración con `pkg/motion` y `pkg/timeline`.
- `Interpolant`, tracks tipados (`Number`, `Vector`, `Quaternion`, `Color`, `Boolean`, `String`) y `AnimationUtils` equivalentes.
- `Mixer.update` como fase de `FramePipeline`, no entry point público.
- **P1 del hito:** M-11, A-01, A-02, A-03, A-04, A-05, A-07, A-10, A-11.

**Salida funcional.** M18a: 100 % de los modelos animados del manifiesto `core-only` cargan; reproducción determinista (mismo frame → mismo hash de huesos) en nativo y wasm; property test de skinning contra referencia naïve ≤ 1e-3; joint destruido → bind pose y error tipado, sin basura. M18b: continuidad C0 en todos los modos y C1 en spline; peso 1/0 equivale al clip único; paridad con 3 ejemplos de three.js en golden; 0 allocs por frame en el mixer.

**Salida medible.** 100 clips activos < 0,2 ms/frame; 65 536 vértices skinned < 0,5 ms/frame en CPU; `B-SIMD` de skinning **re-medido en M18a sobre el camino real** (el número de M10 es preliminar).

**Depende de.** M17, M10.

**Riesgos.** f32 frente a f64; jerarquías profundas; cuaterniones degenerados; diseñar la API en pre-alpha; que M18b arrastre a M18a (por eso son dos puertas).

---

### M19 · GLB y compresión de malla

**Objetivo.** Cargar el ecosistema real de glTF sin meter los codecs en el core.

**Entregables.**
- Contenedor GLB (chunks JSON/BIN).
- `KHR_draco_mesh_compression` (`bindings.draco`, FFI fuera del núcleo), `EXT_meshopt_compression` (port puro con LEB128 de `pkg/binfmt`; recon: `std.bytes.Reader` no lo tiene), `KHR_mesh_quantization`, `KHR_texture_basisu` (engancha con M16), `EXT_mesh_gpu_instancing`, `KHR_materials_variants` y `KHR_animation_pointer` (sobre la animación de M18).
- Fallbacks y errores claros; manifiesto completo heredado de M17; harness de conformance extendido.
- Recalibración de `B-WASM-GLTF` con acta si el loader completo cambia el número.
- **P1 del hito:** LD-04.

**Salida funcional.** 100 % del corpus Khronos con Draco/meshopt/BasisU carga en nativo y, en wasm, con los bindings correspondientes habilitados; importar solo glTF core **no enlaza Draco** (test de tamaño y de símbolos).

**Salida medible.** 1M triángulos Draco < 1,5 s y meshopt < 200 ms; `B-WASM-GLTF-EXT` ≤ 900 KiB brotli.

**Depende de.** M16, M17, M18.

**Riesgos.** Draco es C++ (FFI solo en `bindings/`); licencias; complejidad del bitstream.

---

### M20 · Exportadores y captura

**Objetivo.** Sacar datos del motor para herramientas y pipelines, y capturar frames deterministas.

**Entregables.**
- Export glTF/GLB (geometría, materiales, texturas embebidas, animación, skins, morph), OBJ/MTL, PLY, STL, PNG/JPEG/WebP y EXR.
- Captura offscreen determinista (frame y semilla fijos) y CLI `cherry3d render --scene X --frame N --out Y` ampliada a export.
- Metadatos de captura: backend, driver, formato y espacio de color en el JSON junto al PNG.
- **P1 del hito:** E-01, E-02, E-03.

**Salida funcional.** Round-trip load → export → load preserva grafo, transforms (≤ 1e-5), materiales y conteos; 20 GLB exportados se abren en three.js sin warnings; la captura software nativa es idéntica byte a byte (hash) y la de wasm/GPU cumple la matriz de §5.2 con la diferencia documentada.

**Salida medible.** `B-NATIVE-CLI` ≤ 5 MiB; export de 50 MB < 1 s; 0 readbacks fuera del comando de captura.

**Depende de.** M17, M18, M16, M13.

**Riesgos.** Redondeo de floats; orden de nodos; diferencias de GPU en la captura.

---

### M21 · Formatos secundarios

**Objetivo.** Cubrir el resto de formatos comunes sin engordar el core.

**Entregables.**
- OBJ + MTL, PLY (ascii/binario con colores), STL (ascii/binario), 3MF (`pkg/zip` + `pkg/xml`), FBX binario 7.x y subset ascii, Collada opcional y USDZ de lectura opcional.
- Un loader unificado por encima.
- Corpus y fuzz mínimo con oráculos **en este mismo hito** (corto en PR, 24 h en nightly): sin trap, error tipado con `path`/`offset` válidos, límites de recursos respetados y round-trip cuando aplique.
- **P1 del hito:** LD-06, LD-07, LD-08, LD-09.

**Salida funcional.** Corpus por formato con 100 % de archivos válidos; ningún formato añade bytes al wasm si no se importa (test de import mínimo); cada formato tiene su manifiesto de licencias.

**Salida medible.** Tamaño por bundle en `size-budget.json`; tiempos de carga por formato documentados en `bench/`; 0 traps en 24 h por formato con los oráculos de arriba.

**Depende de.** M15.

**Riesgos.** FBX no está documentado; variantes de 3MF; coste de mantenimiento (mitigación: paquetes separados y corpus con licencia).

---

### M22 · Concurrencia, workers y carga asíncrona

**Objetivo.** Que una escena grande se cargue sin bloquear el frame, y cerrar la decisión de hilos en wasm con los spikes de M0.

**Entregables.**
- Pool de workers nativo (`std.tasks`), web workers vía `ui.web` cuando el host lo permita, cola con prioridad y backpressure (`Channel`/`Sink`), streaming de geometría y texturas, decode incremental, cancelación, presupuesto de memoria y upload repartido por frames.
- `Tasks.Deterministic` + `SimClock` para tests de concurrencia sobre fibras y sobre pool real.
- Decisión `Q-08` (hilos wasm) cerrada y documentada; modo single-thread como fallback documentado.
- Gates que se movieron aquí desde hitos anteriores: 8 cargas en paralelo ≥ 80 % de cores y `par_map` de glTF < 120 ms.

**Salida funcional.** Escena de 1 GB navegable a 60 fps durante la carga (upload ≤ 2 ms/frame), pico de RSS ≤ 1,5× el tamaño decodificado, 0 bloqueos del hilo principal > 8 ms y cancelación efectiva en < 1 frame; 0 trabajo huérfano al cerrar la escena.

**Salida medible.** `B-ASSET-PEAK` extendido a streaming; contador de handles vivos = 0 tras cerrar; 8 cargas en paralelo ≥ 80 % de cores; `B-FRAME-CPU` wasm en el entorno declarado.

**Depende de.** M15, M16.

**Riesgos.** Hilos wasm y `SharedArrayBuffer`; ownership entre workers (`Shared`, `Channel`); complejidad del scheduler.

---

### M23 · Playground completo y galería de ejemplos

**Objetivo.** Superficie pública donde todo se ve y se prueba.

**Entregables.**
- Playground web (`ui.web` + wasm) con editor de escena, parámetros en vivo, selector de ejemplos, shader playground (`pkg/shader`), drag&drop de assets, URL compartible y export de captura.
- ≥ 100 ejemplos; sitio estático generado; modo headless para CI.
- `examples/INDEX.md` generado y runner `examples/run.sh <name>`: un solo comando por ejemplo, con paquetes declarados y golden esperado.

**Salida funcional.** 100 ejemplos renderizan en CI headless con golden aprobado; cada ejemplo declara sus paquetes y el test de tamaño verifica que no arrastra otros; el índice coincide con el directorio y todos los ejemplos corren con un solo comando.

**Salida medible.** Bundle inicial dentro de `B-WASM-PLAYGROUND` (≤ 1500 KiB brotli); first interactive < 2 s en el hardware de referencia; `examples/run.sh --all --headless` verde con el tiempo total registrado en `bench/`.

**Depende de.** M13, M14, M20, M7.

**Riesgos.** Tamaño del bundle; determinismo del navegador; mantenimiento de ejemplos.

---

### M24 · Documentación, DX y artefactos de IA

**Objetivo.** Que la API sea descubrible, los errores accionables, las docs no mientan y los artefactos de IA quepan en un contexto.

**Entregables.**
- Docs de API generadas desde el código (`blood map --sig` y `blood show --docs`) con ejemplos ejecutables; guías (getting started, migrar desde three.js, formatos, animación, controles, rendimiento, wasm); referencia por paquete; cookbook, FAQ y tutoriales; búsqueda; docs versionadas por tag.
- `docs/llms.txt`, `docs/llms-full.txt` y markdown por paquete generados de los doc comments con `tools/gen-docs.sh`; CI regenera y falla si hay diff. Los doc comments son la única fuente.
- `AGENTS.md` por paquete (≤ 200 líneas) completos y `skills/cherry3d/SKILL.md` completa.
- `docs/ai-recipes.md`: recetas para añadir una feature, un loader, un test, un presupuesto y arreglar un golden; cada una con checklist, ejemplo canónico y validación.
- API fluida (builders, `with_*`, defaults seguros); errores tipados con contexto (`B3D-XXXX`, JSON Pointer, offset binario, sugerencia); una página de doc y un test por código de error; `dbg` de escena; contadores de recursos; trazas opt-in; mensajes de validación glTF que citan la spec; guía de estilo de API.
- Guía de migración desde three.js con ≥ 30 conceptos, incluida la receta de eventos (D-03) y de uniforms (D-04).
- **Presupuestos de contexto** verificados en CI: raíz `AGENTS.md` ≤ 300 líneas; paquete ≤ 200; `docs/llms.txt` ≤ 32 KiB; `llms-full` por paquete ≤ 64 KiB por fichero con índice ≤ 32 KiB.
- Primer ensayo en seco de la evaluación de IA con la rúbrica ya publicada.

**Salida funcional.** 100 % de símbolos `pub` documentados (lint de docs); 0 snippets rotos (se compilan y ejecutan en CI); link checker sin enlaces rotos; cada error de los corpus inválidos incluye ruta, causa y sugerencia; 100 % de los símbolos públicos se resuelven con `blood map --sig`/`blood show --docs`; `llms.txt` regenerado sin diff; cada código `B3D` con doc y test; 0 globales mutables; una receta de `ai-recipes.md` se sigue en CI; la API pública pasa `blood guide naming`; 0 `dbg` en librerías publicadas; los presupuestos de contexto están verdes.

**Salida medible.** Tiempo de compilación de un ejemplo mínimo ≤ 10 s (provisional, calibrado y registrado); 0 warnings de docs; regeneración de docs reproducible (`git diff --exit-code`); resultado del ensayo de evaluación registrado (no bloquea aún).

**Depende de.** M23.

**Riesgos.** Drift de docs (snippets como tests); toolchain de generación; sobre-diseño de API en pre-alpha; que `llms-full` crezca sin límite.

---

### M25 · Infraestructura de verificación (consolidación)

**Objetivo.** Consolidar la pirámide de tests y convertir la calidad en una puerta automática completa. Cada hito ya trae sus tests; este hito añade lo transversal: fuzz largo, mutation, model-based de cierre y cobertura.

**Entregables.**
- Unit tests con `blood test`; golden images en dos niveles (CPU nativo hash y GPU perceptual enmascarada).
- Property tests con shrinking (`pkg/verify`) para math, geometría, curvas, BVH e interpolación de animación; model-based del grafo de escena, del ciclo de vida de `AssetStore`, del mixer y de la destrucción de joints de una skin durante una animación.
- Fuzz estructurado de loaders con corpus y `blood test --fuzz`, con los oráculos de M21 (sin trap, error tipado con ruta/offset válidos, límites de recursos, round-trip); mutation testing sobre parsers con **score ≥ 80 %** y 0 supervivientes en la validación de accessors.
- Invariantes verificadas: grafo sin ciclos, parent/child coherente, matrices finitas, recursos contados y handles sin duplicados.
- Harness de conformance consolidado con glTF Sample Assets y corpus Khronos; cobertura ≥ 85 % en parsers y ≥ 95 % en math.
- `tools/ai-gates.sh --no-gpu` completo: goldens software a PNG, property tests con shrinking y model checking, ejecutable en una máquina sin GPU.

**Salida funcional.** 0 traps en 24 h de fuzz por formato; cada bug corregido añade test de regresión; 0 tests flaky en 100 ejecuciones con seeds distintas; en una máquina sin GPU el gate `--no-gpu` es verde y un fallo sembrado produce un contraejemplo minimizado.

**Salida medible.** `B-TEST-TIME`: suite nativa < 10 min y wasm < 15 min; `--no-gpu` ≤ 5 min en la máquina de referencia.

**Depende de.** M0–M24 (se construye incrementalmente; el arnés base existe desde M0/M3).

**Riesgos.** Goldens frágiles; tiempo de CI; fuzzing en wasm.

---

### M26 · Rendimiento y presupuestos (calibración final)

**Objetivo.** Medir todo, comparar contra baseline, bloquear regresiones y engorde, y congelar los presupuestos con acta.

**Entregables.**
- Suite reproducible con `blood bench` y corpus de escenas (triángulo, 10k nodos, 1M tris, skinned, glTF pesado, KTX2 4K, animación); métricas de tiempo, allocs, bytes, copias, pico de heap y tamaño de binario.
- `--save`/`--compare` con umbrales y bandas de ruido por métrica; dashboard JSON versionado; guía de perfilado (`blood profile --alloc --heap-live --static`).
- `size-budget.json` por paquete y por bundle (hello, core, glTF, glTF+ext, P1, playground) con WGSL y glue JS incluidos; medición en CI del wasm release (brotli) y del binario nativo (`size` y secciones).
- Política de dependencias (core: `std` + `math`; datos: `image`/`color`/`zip`/`xml`/`json`; host: `ui.web`/`ui`/`std.sys`), test de import mínimo, flags `--lto`/strip documentadas y revisión de cada dependencia nueva con su coste medido.
- `tools/ai-gates.sh` completo: `check`, `lint`, `test`, `goldens`, `size`, `bench`, `docs` y `no-gpu`; el mismo script que la CI, con salida JSON y exit code distinto de 0 al fallar, documentado en `AGENTS.md`.
- Acta de calibración final: número anterior, número nuevo y justificación por cada `B-*`; trinquete aplicado.

**Salida funcional.** La CI falla con regresión > 5 % en tiempo o > 10 % en memoria en la máquina de referencia; resultados estables (cada métrica dentro de su banda); cada PR publica la tabla comparativa; el import mínimo no arrastra loaders ni `render.cpu`; cada gate corre solo y en conjunto, inyectar un fallo en cada uno lo hace fallar, y la CI llama al mismo script (sin divergencia local/CI); `size` lee `size-budget.json` y `bench` compara contra baseline; los 42 `B-*` están `congelados` con techo y trinquete.

**Salida medible.** Todos los `B-*` verdes y congelados; cualquier subida > 5 % requiere aprobación explícita; el binario del core no contiene símbolos de loaders; la salida JSON de gates se valida por esquema y `size`/`bench` reproducen el veredicto de CI en 3 de 3 ejecuciones.

**Depende de.** M25.

**Riesgos.** Ruido de máquina; benchmarks poco representativos; coste de CI; presión para meter features en el core; calibrar con una medición mala (mitigación: acta y trinquete).

---

### M27 · Conformidad y paridad con three.js

**Objetivo.** Demostrar, fila a fila, que la cobertura es real, que las diferencias son intencionales y que una IA puede verificar el proyecto.

**Entregables.**
- Matriz de paridad con las 318 filas (estado, test, ejemplo, dueño) generada desde el manifiesto; harness de comparación lado a lado (mismas escenas, cámara y luces exportadas a glTF y renderizadas por ambos); dashboard de paridad y lista de diferencias intencionales con `D-xx`.
- Tres escenas showcase (una por backend) y un informe final de memoria.
- Sección de **portabilidad de ejemplos**: N ejemplos oficiales de three.js portados a la 1.0, con la lista de lo que no se puede portar y por qué.
- `bench/ai_readiness.md`: evaluación final con las 6 tareas de §5.7 (T1–T6), rúbrica, transcripts y diffs archivados, métricas de tokens, tiempo y comandos fallidos.

**Salida funcional.** Las 318 filas tienen estado; P0 al 100 % `covered` con test y ejemplo (nunca "fuera de alcance"); P1 cubiertas ≥ 60 (el plan entrega 67), cada una con test y ejemplo, y el resto `post-1.0` con sección C1, dueño y criterio; P2/P3 cada una en uno de los tres estados con `D-xx`; 50 escenas de comparación dentro de tolerancia; las 3 showcase < 16,7 ms/frame a su resolución objetivo (referencia); informe con RSS pico, memoria GPU, tamaño wasm y pipelines en frío y en caliente; **evaluación de IA ≥ 5/6 con todas las puertas verdes, T5 resuelta correctamente y el delta del control T6 registrado**.

**Salida medible.** Todos los presupuestos verdes y estables en 3 ejecuciones consecutivas; la matriz se actualiza en cada release y se enlaza desde la documentación; el diff de estados contra la release anterior no empeora ninguna fila.

**Depende de.** M26.

**Riesgos.** three.js cambia; comparar manzanas con naranjas por tonemapping distinto (se exporta la misma escena y se documenta); que la evaluación de IA se elija después de ver el estado (mitigación: rúbrica y tareas fijadas en M0).

---

### M28 · Release engineering y declaración 1.0

**Objetivo.** Publicar una 1.0 honesta, reproducible e instalable.

**Entregables.**
- Semver 0.x honesto mientras Blood sea pre-alpha (los minor pueden romper, documentado), CHANGELOG generado, tags `v0.x.y`, release de wasm y nativo, docs versionadas.
- MIT + `NOTICE` de dependencias y corpus, `SECURITY.md` con política para loaders de datos no confiables y límites de recursos, `CONTRIBUTING` y gobernanza, plantillas de issue/PR y política de deprecación (una minor de aviso).
- Artefactos AI-ready versionados con la release: `AGENTS.md` raíz y por paquete, `skills/cherry3d/SKILL.md`, `docs/llms.txt`, `docs/llms-full.txt`, `docs/ai-recipes.md` y `tools/ai-gates.sh`, con hash en el manifiesto de release.

**Salida funcional.** Checklist 1.0 **enumerada** y cada punto enlazado a un gate ejecutable (no "checklist completo" a ojo); `blood pkg add github:…@v0.x.y` funciona en un proyecto limpio en nativo y wasm; cada release pasa la suite completa y los presupuestos; auditoría de dependencias y licencias sin problemas; 0 warnings de `blood check` y `lint`; un checkout limpio de la release pasa `./tools/ai-gates.sh` en nativo y wasm.

**Salida medible.** Todos los `B-*` congelados y verdes; informe de release con los números finales (wasm, nativo, RSS, GPU, draw calls, pipelines); artefactos AI-ready presentes y con hash en el manifiesto de release.

**Depende de.** M27.

**Riesgos.** Prometer estabilidad antes de tiempo; romper consumidores sin aviso; que la 1.0 se declare con presupuestos no medidos.

---

## 7. Decisiones técnicas

**Cerradas en v2.** Ya no se reabren sin un PR que actualice este documento y su test.

| ID | Decisión | Resolución | Resuelve |
|---|---|---|---|
| Q1 | Backend GPU de referencia | WebGPU es la referencia; WebGL2 es P0 con presupuestos propios y smoke en M7 | P20, R18 |
| Q2 | Orden IBL/PMREM | M8 = render targets y post; M9 = PBR, IBL y color | R2 |
| Q3 | Unidades de presupuesto | Brotli/bytes para wasm; MiB para binarios y memoria; ms para tiempo; cuentas para draws/allocs | P22, E14 |
| Q4 | Política de goldens | Matriz única de §5.2 | E8 |
| Q5 | Eventos | Mensajes `Msg` tipados (D-03) | P3 |
| Q6 | Uniforms | Descriptores de datos + `FrameRing` (D-04) | P3 |
| Q7 | `render.cpu` | Paquete opcional, fuera del bundle mínimo | P13 |
| Q8 | Multi-escena | `SceneId` en `RenderList`/`GpuResources` + invariante testeada | O10 |
| Q9 | Layouts | Dueño por tipo, "≤" hasta que el tipo cierra | O6, R14 |
| Q10 | Índices CPU/GPU | `u32` canónico en CPU; `u16` en GPU si el máximo vértice < 65536 | v1 |
| Q11 | BVH | M6, lazy, con fallback lineal para mallas pequeñas | P23 |
| Q12 | `L-10`/VSM | VSM es P2 en la partición (C1-06); P0 son Basic/PCF/PCFSoft | P2 |
| Q13 | Dependencias de hitos | M12→M6; M14→M10/M12/M13; M19→M16/M17/M18; gate paralelo en M22 | O3, O4, P17 |
| Q14 | MSAA/SSAA | Gate base con `samples = 1`; MSAA 4× con presupuestos y goldens separados | R12 |

**Abiertas.** Cada una tiene dueño y hito de decisión; ninguna bloquea a otra sin dueño.

| ID | Pregunta | Dueño | Se decide |
|---|---|---|---|
| Q-01 | Presentación en `pkg/ui`: surface/GPU texture para 3D o framebuffer `ui.Image`/`v.tris` | `host.ui` | M13, con la medición de presentación |
| Q-02 | Backend GPU nativo: wgpu-native a través de `pkg/ui` o Metal/Vulkan propio | `host.native` | M13 |
| Q-03 | Extensiones de `pkg/gpu`: upstream o wrapper local | `render.gpu` | Al empezar M7 (regla fijada en M0) |
| Q-04 | ¿El intérprete de `pkg/shader` ejecuta un fragment completo con texturas y `discard`? | `shader` | Spike en M0; test canónico en M9 |
| Q-05 | Reverse-Z como optimización medida | `render` | M10 |
| Q-06 | `@derive(std.SoA)` en `Node` | `scene` | M10 con `B-FRAME-CPU` |
| Q-07 | Arena con `swap_remove` + índices lógicos o slots estables | `core` | M10 con `B-FRAME-CPU` |
| Q-08 | Hilos wasm y `SharedArrayBuffer` | `host.web`/`core` | Spike M0; final en M22 |
| Q-09 | Alcance de extensiones glTF y ubicación de los bindings | `loaders.gltf` | M17/M19 |
| Q-10 | Texto 3D: atlas SDF propio o fuentes de `ui` | `geometry` | C1-07 |
| Q-11 | Patrón de muestras de MSAA 4× de referencia | `render` | M8/M11 |
| Q-12 | Ejecución de tests en `wasm32` (sin runtime wasm en M0; el carril wasm es compilación + size gate) | `core`/`host.web` | M7 |

---

## 8. Riesgos transversales

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Compilador 0.0.x sin compatibilidad | Retrabajo constante | Pin 0.0.19, `package.lock`, capa de compatibilidad fina, CI contra la última en nightly, spikes en M0 |
| Un spike de M0 rojo | Cambio de API en M1–M28 | Fallback documentado y adoptado antes de M1; ningún hito depende de un spike rojo |
| `pkg/gpu` incompleto | Bloquea el backend GPU | Contrato en M0, `Gpu.Compat`, `Gpu.Sim`, software como referencia |
| Divergencia software/GPU | Falsa confianza | Matriz enmascarada, `mathdet`, goldens por target si hace falta |
| Handles GPU lineales | Fugas, OOM o crash | Arenas, `defer`/`errdefer`, `LeaseTracker`, auditoría de fences fuera de orden y de todas las arenas |
| ABI wasm/JS: vistas invalidadas por `memory.grow`, `u64` como BigInt | Bugs difíciles | Reconstruir vistas tras crecer, ids de frame `u32`, capa JS pequeña, chequeo de deriva |
| Borrow checker y aliasing | Código incómodo o bloqueado | Ids a locales, visitors que solo exponen el nodo, dos fases, stress test en M1, funciones libres como fallback |
| Reubicación de `Vec` | Vistas invalidadas | Nunca mantener una vista a través de `insert`/`push`; capacidad reservada; tests |
| Ciclos de ownership | Fugas | Ids en la arena; `Shared<T>` solo en la frontera de hilos; validación de ancestro; validación generacional de joints |
| Ruido en benchmarks | Decisiones erróneas | Hardware documentado, protocolo único, p50/p95/p99, bandas por métrica |
| Alcance enorme | Nunca "terminado" | Manifiesto de paridad como contrato, P0 primero, presupuestos por hito |
| Determinismo f32 CPU/GPU | Goldens que divergen | `mathdet`, tablas ULP, hash entero, goldens por target |
| Dependencia de DOM/video en texturas | No portable | `TextureSource` decidido en M0 |
| `ui` cambia | Host frágil | Aislar en `host.ui`, goldens y fallback documentado |
| Licencias de codecs y corpus | Legal | `NOTICE`, `bindings/*` separados, manifiesto de licencias desde M15, auditoría en M28 |
| Presupuestos irreales al principio | Frustración o bypass | Estados `provisional`/`calibrado`/`congelado`, acta y trinquete |
| Gate de paridad trivial | Falsa cobertura | Partición exacta, estados semánticos, P0 con test y ejemplo |
| Layout prematuro | Tests que mienten | Dueño de layout por tipo, "≤" hasta el cierre, versión explícita |
| Puertas de IA imposibles de cumplir | Se ignoran | Subórdenes desde M0, `--no-gpu` desde M3, `AGENTS.md` por paquete desde que existe |
| Aliasing multi-escena | Se dibuja el recurso de otra escena | `SceneId` + test negativo de dos escenas |
| Hilos wasm sin decidir | Presupuestos "verdes" solo en nativo | Variante escalar obligatoria, spike en M0, decisión final en M22 |
| Calibración sin registro | Números mágicos | Acta en `bench/calibration.md` con número anterior, nuevo y motivo |

---

## 9. Apéndice: trazabilidad de las críticas

Cada objeción de las cuatro críticas, con su id original (`P` = crítica de paridad, `O` = arquitectura, `R` = render, `E` = ecosistema), estado y hito afectado. Los ids de objeción no llevan guion (`P1`); las familias de three.js sí (`P-01`). **Resumen: 80 aceptadas, 9 parciales, 0 rechazadas.** No se descartó ninguna objeción; las parciales son las que se adoptan en el fondo pero no en la forma o el remedio propuesto, y cada una explica qué se adoptó en su lugar.

### 9.1 Crítica de paridad (P1–P25)

| ID | Estado | Justificación | Hito(s) |
|---|---|---|---|
| P1 | Aceptada | §3.1 declara el contrato exacto (100 % P0 + 67/87 P1) y cada P1 restante tiene C1 con dueño y salida; la cabecera no promete un superconjunto. | M0/M27 |
| P2 | Aceptada | L-10 se parte por overlay (D-09): PCF/PCFSoft P0 con golden en M10, VSM P2 en C1-06, y lint contra lenguaje condicional en P0. | M10/M27 |
| P3 | Parcial | Se adoptan `render_order`, `look_at`, `attach`, `user_data` y el rediseño de clave; los eventos se declaran `eq-diff` (D-03) con receta porque Blood no guarda closures en campos. | M1/M4/M24 |
| P4 | Aceptada | `override_material` en M4, `background` color/textura/cube/equirect en M8 y `environment` en M9, con golden y fila de matriz. | M4/M8/M9 |
| P5 | Aceptada | Manifiesto pinneado en M0, partición exacta y M27 exige P0 al 100 % cubierto, nunca "fuera de alcance". | M0/M27 |
| P6 | Parcial | Se regenera la tabla desde el manifiesto y G-10/G-11 se entregan explícitamente en M2; el recuento real es 67+20=87 (el 88 de la crítica cuenta 7 en la fila de M12, que tiene 6), así que se acepta el mapeo nominal, no el descuadre. | M2/M9/M16 |
| P7 | Aceptada | Las 318 filas tienen estado, dueño y enlace en `parity-status.json`; "diferencia intencional" exige `D-xx` y motivo. | M0/M27 |
| P8 | Aceptada | No se crea un hito nuevo: la cola C1-12..C1-15 cubre XR, audio, DOM y física con dueño y salida; workers ya tienen M22. | M22, C1 |
| P9 | Aceptada | Manifiestos filtrados y versionados por hito; M17 exige el 100 % de `core-only` y M19 hereda el completo. | M17/M18/M19 |
| P10 | Parcial | §3.1 se acota a funciones puras; el fragment canónico se añade solo si el spike de M0 confirma que el intérprete ejecuta WGSL completo; si no, se retira la fila "más". | M0/M9 |
| P11 | Aceptada | WebGL2 recibe `B-FRAME-GPU-WEBGL2`, `B-DRAW-WEBGL2` y `B-GPU-MEM-WEBGL2`, y un smoke en M7 para que R-02 no espere a M11. | M7/M11 |
| P12 | Parcial | El alcance de la 1.0 es un contrato declarado y no se amplía; M27 añade el informe de portabilidad de ejemplos como diagnóstico. | M27 |
| P13 | Aceptada | `render.cpu` es paquete opcional, excluido del ejemplo GPU mínimo por símbolos y tamaño; los goldens software se construyen en binarios de test. | M0/M3 |
| P14 | Aceptada | `ai-gates.sh` con todas las subórdenes desde M0, `--no-gpu` desde M3, `AGENTS.md` por paquete desde que existe y evaluación única con tareas fijadas en M0. | M0/M3/M24/M27 |
| P15 | Aceptada | M4 pasa a 0 allocs por draw tras warmup y `B-ALLOC-HOT` cubre `draw`. | M4 |
| P16 | Aceptada | Estados `provisional`/`calibrado`/`congelado`; la CI solo bloquea los dos últimos; acta de calibración. | M0/M10/M17/M26 |
| P17 | Aceptada | El gate de 8 cargas paralelas se mueve a M22; M15 se queda con single-thread, cancelación y pico de heap. | M15/M22 |
| P18 | Aceptada | M12 depende de M6; M14 de M10/M12/M13; helpers puros con las líneas en M4 y dibujo de gizmos en `debug`. | M4/M12/M14 |
| P19 | Aceptada | Los adaptadores FFI viven en `bindings/` fuera de `pkg/cherry3d`; solo hosts y apps los enlazan; test por símbolos. | M16/M19 |
| P20 | Parcial | Se acepta decidirlo en M0; no se invierte M10/M11: WebGPU es la referencia y WebGL2 es P0 con smoke temprano y presupuestos propios. | M0/M7/M11 |
| P21 | Aceptada | Un solo protocolo (§5.4): 60 de warmup, 300 frames, 3 runs, p50/p95/p99; CV < 3 % solo en benchmarks de decisión con 6 runs. | M0/M26 |
| P22 | Aceptada | Brotli como única compresión wasm; bytes/MiB/ms/cuentas por familia; artefacto exacto definido. | §4 |
| P23 | Aceptada | Se añade `B-BVH-MEM` ≤ 1,5× geometría, la escena de RSS se define en `HARDWARE.md` y el criterio de culling pasa a M10. | M6/M10 |
| P24 | Aceptada | `B-PIPELINES` se mide en M10 con escena de estrés y fórmula; `B-VARIANTS` distingue vivas y posibles; `B-SHADER` se define en bytes post-preproceso. | M9/M10 |
| P25 | Aceptada | LOD con golden y test de cobertura, M17 cita la matriz, M2 usa contador de reallocs y M28 enumera el checklist con gates. | M2/M10/M17/M28 |

### 9.2 Crítica de arquitectura (O1–O20, O16b)

| ID | Estado | Justificación | Hito(s) |
|---|---|---|---|
| O1 | Aceptada | `spikes` en M0 con 12 features y fallback documentado; `deps-check` confirma cada `pkg/*`; ningún hito depende de un spike rojo. | M0 |
| O2 | Aceptada | Tabla canónica generada desde `package.blood` y verificada por diff; `assets` solo interfaz, proveedores en `loaders.io`/`host.web`; `bindings/` fuera; `Gpu.Gl` en `host.web.gl`; `headless` como app. | M0/M7/M11/M15/M16 |
| O3 | Aceptada | M12→M6, M14→M10/M12/M13, M19→M16/M17/M18; dependencias directas declaradas. | M12/M14/M19 |
| O4 | Aceptada | Duplicada de P17: mismo arreglo (gate a M22, M15 single-thread). | M15/M22 |
| O5 | Aceptada | Un solo `MaterialKind` y `ShadingModel` con mapeo 1:1 testeado; `ShadeId` eliminado. | M2/M4/M9 |
| O6 | Aceptada | Inventario de campos y stores laterales en M2; dueño de layout por tipo; "≤" hasta el hito que cierra; `DrawItem` en M4, `Material` en M9, `Mesh`/`Light` en M10. | M1/M2/M4/M9/M10/M18 |
| O7 | Aceptada | `Renderer` como valor, `Frame` lineal, `begin_pass`, `read_pixels(dst, rect, format)` y `FrameStats` completo; firma final en M8 con test de compatibilidad. | M3/M7/M8 |
| O8 | Aceptada | `FramePipeline.step` único dueño del orden; `Mixer`/`Scene` como fases; hash del orden. | M1/M10/M13/M18 |
| O9 | Aceptada | `SkinStore`/`MorphStore`/`InstanceStore` en `scene` con dueño, validación generacional de joints, regla de destrucción y test model-based. | M2/M10/M18/M25 |
| O10 | Aceptada | Se adopta la opción barata: `SceneId` en `RenderList` y `GpuResources`, test negativo de dos escenas y `Names` por escena. | M1/M4/M7 |
| O11 | Aceptada | Doc de cadena de vida, `Scene.close()` único, `destroy` privado, `add_mesh` valida o hace rollback, auditoría de todas las arenas, `gc` tras `LeaseTracker` y fences. | M0/M1/M2/M7/M8/M15/M22 |
| O12 | Aceptada | `PickIndex` explícito; revisiones `structural`/`transform`/`deform` separadas con regla testeada; picking deformado aproximado documentado. | M1/M6/M18 |
| O13 | Aceptada | Desempate determinista por `(NodeId, instance_start, index_start)` tras el radix estable; test de permutaciones de arena. | M4 |
| O14 | Aceptada | Registro `LoaderKind` cerrado + `match` (o fn pointers si el spike lo confirma); `TextureSource` decidido por spike en M0. | M0/M15/M16 |
| O15 | Aceptada | Variante escalar obligatoria y golden desde ella; paralelo detrás de flag; speedup solo nativo hasta M22; spike `std.tasks` wasm en M0. | M5/M10/M22 |
| O16 | Aceptada | Semántica de `generations` por slot lógico especificada; property test de handle viejo tras cualquier secuencia + caso dirigido de swap. | M0 |
| O16b | Aceptada | Stress test en M1 de recorrido + mutación de store lateral; si el destructuring no compila, funciones libres con stores como parámetros desde el principio. | M1/M10 |
| O17 | Aceptada | Estado semántico por familia contra `threejs-compat` y P0 con test/ejemplo enlazado, no solo el ID (se resuelve con P5/E23). | M0/M24 |
| O18 | Aceptada | Composición de bundles monótona, `@budget` solo en wrappers privados, regla SIMD (golden escalar; SIMD bit-exacto o tolerancia documentada) y `B-TEST-TIME` antes de M26. | M0/M5/M9 |
| O19 | Aceptada | Duplicada de P14/E19: mismo arreglo (subórdenes desde M0, `--no-gpu` desde M3, `AGENTS.md` por paquete, evaluación fijada en M0). | M0/M24 |
| O20 | Aceptada | Fuzz y mutation por hito de parser; M25 queda como consolidación transversal. | M17/M19/M21/M25 |

### 9.3 Crítica de render (R1–R20)

| ID | Estado | Justificación | Hito(s) |
|---|---|---|---|
| R1 | Aceptada | Contrato GPU completo en M0, `Gpu.Compat` y `Sim` extendidos, smoke en Sim; negociación upstream abierta desde M0 con regla de decisión. | M0/M7 |
| R2 | Aceptada | M8/M9 intercambian contenido: targets y post antes de PBR/IBL/PMREM. | M8/M9 |
| R3 | Aceptada | Bit-exacto solo software↔software; GPU con la matriz de §5.2 y metadatos de captura. | M13/M20 |
| R4 | Aceptada | SSIM/FLIP primarias, PSNR secundaria, máscara de 2 px, umbrales calibrados; lavapipe advisory; tabla de qué gate corre dónde. | M7–M11 |
| R5 | Aceptada | `docs/gpu-sim.md` con comandos, ciclo de vida, uso/barriers, límites y errores; test diferencial de traza normalizada. | M0/M7 |
| R6 | Aceptada | Ledger con caps por subsistema y reserva ≥ 20 %; `B-FRAME-CPU` definido por subsistemas y desglosado en JSON. | M10 |
| R7 | Aceptada | Tabla de estados, escena de estrés, campos de `CacheKey` con test de colisiones y `B-SHADER` como bytes post-preproceso. | M9/M10 |
| R8 | Aceptada | Orden en dos niveles (pass `u8`, `render_order` `i16`, clave 64 de material/geometry/depth); profundidad solo en la clave; test radix vs referencia estable. | M4/M10 |
| R9 | Aceptada | `Frame` lineal consumido por `finish`/`abort`, estado envenenado, `submit`/`present` separados, `read_pixels` sobre frame terminado y test de uso tras `finish`. | M3/M8 |
| R10 | Aceptada | `mathdet` con ULP, flags pinneados en CI, golden BRDF en ULP y goldens por target si no hay bit-exactitud cross-arch. | M3 |
| R11 | Aceptada | Camino único RGBA16F lineal → readback → tonemap+sRGB compartido → diff; tests de doble codificación; formato de swapchain declarado. | M8/M9 |
| R12 | Parcial | Se aceptan gate base `samples = 1` y presupuestos separados; se rechaza que el software emule el patrón de MSAA (el SSAA es la referencia determinista) y la comparación usa máscara de bordes. | M5/M8 |
| R13 | Aceptada | `FrameStats` añade `pipeline_switches`, `bind_group_binds`, `passes`, `encoders`, `bytes_uploaded` y `command_buffer_bytes`; `B-PASSES` ≤ 4. | M7/M8/M10 |
| R14 | Aceptada | Tablas campo a campo y "≤" hasta validar; si no cabe, decisión escrita (empaquetar ids, store lateral), no recorte de features. | M2/M4/M9/M10 |
| R15 | Aceptada | `size-budget` por paquete con WGSL y JS incluidos; `B-JS-GLUE` ≤ 20 KiB; decisión de almacenamiento del WGSL; el import mínimo cuenta shaders. | M7/M26 |
| R16 | Aceptada | Fallback de medición GPU con N frames entre fences, reloj monotónico y sin present; hardware nombrado en `HARDWARE.md` antes de congelar. | M0/M7 |
| R17 | Aceptada | `B-PIPELINE-COLD` ≤ 50 ms separado de `B-START`, contador de creación y caché persistida donde el host lo permita. | M8 |
| R18 | Parcial | Se decide en M0 y se acepta el diagnóstico; no se invierte M10/M11: WebGPU es referencia y WebGL2 es P0 con smoke en M7 y presupuestos en M11. | M0/M7/M11 |
| R19 | Aceptada | M4 exige ambos números (1 y 4 hilos); M5 mide el speedup como experimento separado de tiles/SIMD/early-Z. | M4/M5 |
| R20 | Aceptada | Coste de SSAA modelado por partes; resolve determinista O(píxeles) y sin allocs por frame. | M5 |

### 9.4 Crítica de ecosistema (E1–E23)

| ID | Estado | Justificación | Hito(s) |
|---|---|---|---|
| E1 | Aceptada | Spike de rebanada glTF end-to-end en M10; `B-WASM-GLTF` se recalibra en M18/M19; subconjunto de corpus declarado. | M10/M17/M18/M19 |
| E2 | Aceptada | Harness mínimo en M17 reutilizado por M19/M21; corpus semilla y manifiesto de licencias en M15; M25 consolida. | M15/M17/M25 |
| E3 | Aceptada | M12 depende de M6; estado de gizmo en `controls` y dibujo en `debug`/M14. | M12/M14 |
| E4 | Parcial | Se adoptan dos puertas (M18a/M18b) y la re-medición de `B-SIMD`; se rechaza partir el hito en dos milestones para no inflar el plan. | M10/M18 |
| E5 | Aceptada | `B-BVH-MEM` con cifra; criterio de culling a M10; M6 solo mantiene la invalidación por revisión estructural. | M6/M10 |
| E6 | Parcial | Se adelanta el playground mínimo a M14 y `AGENTS.md` por paquete; M25 es incremental desde M0; el playground completo sigue en M23 porque necesita export, CLI y host. | M14/M23 |
| E7 | Aceptada | Arnés compartido en M0/M3, fuzz y mutation por hito de parser, M25 como consolidación. | M0/M3/M25 |
| E8 | Aceptada | Matriz única por comparador (hash nativo, 1 LSB wasm, perceptual GPU con números); los hitos la citan. | M0/M3/M4/M17/M20 |
| E9 | Aceptada | SSIM/FLIP con umbral numérico como puerta primaria; PSNR secundaria; el resto diagnóstico. | M7/M8/M9 |
| E10 | Aceptada | Dos clases de puerta: duras en CI normal y de referencia en runner GPU; bandas de ruido por métrica. | M0/M26 |
| E11 | Aceptada | Entorno wasm declarado (navegador, versión, SIMD, hilos, hardware) y guardado en cada baseline. | M0/M10/M26 |
| E12 | Aceptada | Oráculos de fuzz (sin trap, error tipado con ruta/offset válidos, límites, round-trip) y mutation ≥ 80 % con 0 supervivientes en accessors. | M21/M25 |
| E13 | Aceptada | Wrapper que llama al mismo símbolo público con los mismos tipos, test de que no hay variante de test y doc junto al símbolo. | M3/M5 |
| E14 | Aceptada | Unidades canónicas y una tabla con ámbito; jerarquía subconjunto ≤ superconjunto verificada (hello < core). | §4 |
| E15 | Aceptada | Gate desde M0 (`B-WASM-BASE`) y M7/M10; techo absoluto + trinquete; doble condición techo y ratchet. | §4 |
| E16 | Aceptada | BVH, tiempo de compilación (≤ 10 s), mutation (≥ 80 %) y fuzz con oráculos numéricos. | M2/M6/M24/M25 |
| E17 | Aceptada | Matriz de defines y escena de estrés; `B-VARIANTS` distingue vivas/posibles; `B-PIPELINES` con fórmula. | M9/M10 |
| E18 | Aceptada | Acta de calibración en M0 (provisional), M10/M17 (primera medición) y M26 (congelado), con número anterior, nuevo y motivo. | §4 |
| E19 | Aceptada | Duplicada de P14/O19: mismo arreglo. | M0/M24/M26 |
| E20 | Aceptada | Rúbrica y tareas fijadas en M0; 6 tareas con difícil, trampa y control; métricas de tokens/tiempo/comandos; ensayos en M24/M26 y final en M27. | M24/M27 |
| E21 | Aceptada | Presupuestos de contexto por artefacto verificados en CI. | M24 |
| E22 | Aceptada | P0 con test y ejemplo, P1 mínimo numérico y evaluación de IA numérica; tabla de balance en §5.7. | M27/§5.7 |
| E23 | Aceptada | Cadena ID → test → ejemplo verificada en CI (se resuelve con P5/O17). | M0/M24/M27 |

---

*Fin del roadmap v2.*

