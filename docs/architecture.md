# Arquitectura

Resumen de la arquitectura de cherry3d a partir de §2 del roadmap
([`docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md`](superpowers/plans/2026-12-23-cherry3d-roadmap.md)).
El roadmap es la especificación: si algo diverge, manda el roadmap.

## Estado vigente (v0.1.0, Blood 0.0.30)

El árbol de módulos y los contratos de las secciones siguientes describen el
núcleo en Blood y el plano M0–M28. Sobre ese núcleo, el runtime web
`examples/web-runtime` ejecuta **toda la lógica de escena en Blood** y expone
cuatro slices en memoria lineal (`sf`/`si`/`ev`/`out`) al puente mínimo
`js/web/index.js` (5110 B brotli, 1 llamada JS→wasm por frame, 0 wasm→JS):

- `js/web/api.js` + `api.d.ts` (8390 B brotli): API tipada opcional que solo
  escribe palabras en la memoria compartida.
- `js/web/load.js`, `workers.js`, `effects.js`: carga GLB/IBR y códecs Draco /
  KTX2 bajo demanda con pool compartido de hasta 8 workers, y carga diferida
  de efectos.
- `pkg/cherry3d/host.web.gl/{post,particles,ssr,probe_gi,lights}.blood` y
  `examples/web-runtime/{lod,particles,ssr,gi,dynres,wgpu_gpu_draw,wgpu_lights}.blood`:
  LOD, partículas GPU, SSR, sondas GI SH9, GTAO/TAA y resolución dinámica,
  todos desactivados por defecto (flags a 0 → imagen bit a bit idéntica).
- `pkg/cherry3d/host.web.wgpu` + `js/web/webgpu.js` + `js/web/wgsl/*.wgsl`:
  WebGPU real desde wasm con luces/atlas de sombras y draw dirigido (compute
  culling, `drawIndexedIndirect`, Hi-Z); LOD, partículas por compute, SSR y sondas GI son nativas; ningún
  efecto declina con `WG_NO_EFFECTS`.
- `docs/gpu-contract.md` y `docs/gpu-sim.md` documentan el contrato **histórico
  de M0 sobre `pkg/gpu` 0.0.19**; el backend real actual es
  `host.web.gl` / `host.web.wgpu` sobre Blood 0.0.30.

## 1. Árbol de módulos

```text
pkg/cherry3d/
├── animation/             cherry3d.animation     clips, tracks tipados, mixer, acciones
├── assets/                cherry3d.assets        ByteSource, AssetStore, caché LRU
├── controls/              cherry3d.controls      orbit/map/fly/transform como estado puro
├── core/                  cherry3d.core          ids, Handle, Arena<T>, Names, errores POD, mathdet
├── debug/                 cherry3d.debug         helpers, stats, inspector, overlays
├── geometry/              cherry3d.geometry      layouts, Geometry, MeshData, primitivas, bounds, BVH
├── host.native/           cherry3d.host.native   backend nativo headless
├── host.web/              cherry3d.host.web      puente ui.web/canvas (wasm32)
├── host.web.audio/        cherry3d.host.web.audio
├── host.web.dom/          cherry3d.host.web.dom
├── host.web.gl/           cherry3d.host.web.gl   backend WebGL2 (solo existe en el navegador)
├── host.web.wgpu/         cherry3d.host.web.wgpu servicio WebGPU real ejecutable desde wasm
├── host.web.xr/           cherry3d.host.web.xr
├── loaders/               cherry3d.loaders       tipos comunes, registro cerrado por MIME/extensión
│   ├── formats/           cherry3d.loaders.formats   OBJ, PLY, STL, 3MF, FBX, USD…
│   ├── gltf/              cherry3d.loaders.gltf      glTF 2.0/GLB
│   ├── io/                cherry3d.loaders.io        HOST: Fs, MmapSource
│   └── textures/          cherry3d.loaders.textures  KTX2, EXR, HDR, DDS…
├── material/              cherry3d.material      Material, MaterialKind, MaterialExtV2, mapas
├── pick/                  cherry3d.pick          picking con BVH SAH
├── physics/               cherry3d.physics       física
├── render/                cherry3d.render        RenderList, culling, claves, contratos v2
│   ├── cpu/               cherry3d.render.cpu    rasterizador software determinista
│   ├── gpu/               cherry3d.render.gpu    grabación sobre gpu.Gpu, arenas, pipelines
│   ├── post/              cherry3d.render.post   post-proceso
│   └── pt/                cherry3d.render.pt     path tracer determinista
├── resource/              cherry3d.resource      buffers/texturas CPU, MemoryBudget, revisiones
├── scene/                 cherry3d.scene         Node/Scene, stores, cámara, luz, Skin/Morph/Instance
├── shader/                cherry3d.shader        WGSL como dato, variantes compile-time
├── spikes/                cherry3d.spikes        TEST-ONLY: features del compilador 0.0.23
├── testing/               cherry3d.testing       TEST-ONLY: goldens, escenas, arnés de bench
└── video/                 cherry3d.video         arnés determinista de vídeo (std.sys acotado)

pkg/bindings.basisu, pkg/bindings.draco          FFI fuera del núcleo: basisu, draco
examples/, films/, bench/, tools/mcp/            apps y herramientas
```

El namespace coincide con el nombre del paquete y cada paquete vive en
`pkg/cherry3d/<nombre>/`. La tabla generada de paquetes estará en
[`docs/packages.md`](packages.md), generada desde los `package.blood` con check
de diff en CI.

## 2. Frontera núcleo / hosts / bindings

**Reglas duras.**

- Las dependencias van en un solo sentido. `scene` no depende de `render`;
  `render` no depende de `render.gpu`; ningún paquete del núcleo depende de un
  host, de `bindings/*` ni de las apps.
- Solo `host/*`, `bindings/*`, `loaders.io`, `cherry3d.video` (excepción acotada:
  E/S de assets declarados, PNG/raw/stats del proyecto; sin reloj real, red ni
  entorno de negocio) y las apps pueden nombrar FFI, `std.sys` o `ui`.
  `cherry3d.core` solo nombra `std`. Un grep en CI lo verifica.
- Las dependencias test-only (`verify`, `image` cuando solo se usa para
  goldens) no entran en un bundle de producción.
- `cherry3d.assets` declara solo la interfaz `ByteSource` y `SliceSource`. Los
  proveedores viven fuera: `MmapSource` en `loaders.io` y `FetchSource` en
  `host.web`.
- La tabla de paquetes se genera desde los ficheros `package.blood` en
  `docs/packages.md` y la CI falla si hay diff: el árbol y la tabla no pueden
  separarse de la realidad del código.

La tabla completa de capa, runtime, target y test/build por paquete está en
§2.2 del roadmap.

## 3. Modelo de objetos, dueños y cierre

`Object3D` no es una clase: la identidad es un `NodeId` de 8 bytes, el estado
vive en `Node` y la especialización en un `Payload` (`None`, `Group`,
`Mesh(MeshId)`, `Camera(CameraId)`, `Light(LightId)`). Los datos de malla,
cámara, luz, material, skin, morph e instancia viven en stores laterales
indexados por id. La arena es el único dueño de los nodos; los ids no poseen
nada.

**Dos dueños distintos por recurso.** El paquete de dominio es dueño del
**tipo y el layout** (`Material` en `cherry3d.material`, `Geometry` en
`cherry3d.geometry`); la `Scene` es dueña de la **vida** a través de sus stores.
Un tipo no se libera nunca por su cuenta: `Scene.close()` es el único cierre
público.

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
| `MaterialExtV2` | `material` | `Scene` / `ImportedScene.pbr_ext_v2` | única representación de parámetros PBR extendidos (IOR, coat, transmisión…) |
| `LightShadowStore` | `scene` | `Scene` | atlas, bias, radio y normal bias por luz |
| `UserDataStore` | `scene` | `Scene` | datos tipados por nodo (`userData` equivalente) |

**Regla de vida y destroy.**

- Un id guarda índice y generación. Toda referencia entre stores es un id +
  generación, nunca un puntero. Un id muerto no resuelve: los accesos devuelven
  `Option.None`.
- `SkinStore` valida la lista de joints en cada `update_world`. Si un joint
  murió, la skin se marca inválida, se registra un error tipado y la malla cae a
  bind pose documentada. Un `SkeletonId` no puede sobrevivir con joints
  generacionalmente viejos.
- `Scene.close()` sigue un único orden: grafo → payloads → stores de
  material/geometría → skin/morph/instance → `ResourceStore.release` y `gc` solo
  de lo que el `LeaseTracker` confirme fuera de vuelo → espera de fences →
  auditoría de contadores por store (debe dar 0). El cierre de la app añade
  `AssetStore.close()` después de las escenas, con la misma auditoría.
- `SceneGraph.destroy` es privado o se documenta explícitamente que no libera
  payloads; el camino público es `Scene.destroy_node`. `Scene.add_mesh` valida
  el padre antes de insertar o hace rollback con `errdefer`.
- La auditoría de handles vivos al cerrar es una salida de M8, M15 y M22, y
  cubre **todas** las arenas, no solo los assets.

**Multi-escena.** `RenderList` y `GpuResources` llevan un `SceneId` y rechazan
ids de otra escena con un error tipado; `Names`/`StrId` son por escena y no
comparables entre escenas. Hay un test negativo con dos escenas y dos devices.

**Layouts.** Un layout se congela solo cuando tiene sus campos finales, y lo
congela su dueño con un test de `std.mem.size_of` en el hito que lo cierra.
Cada tipo tiene un `LayoutVersion` y una tabla campo a campo en
[`docs/layouts.md`](layouts.md). Si el layout final no cabe en el techo, se
decide por escrito (empaquetar ids, mover un campo a un store lateral) y no se
recorta una feature en silencio.

## 4. Decisiones abiertas y desviaciones

El registro canónico de preguntas abiertas es §7 del roadmap (`Q-01`–`Q-12`).
Las desviaciones de un hito se registran en su documento de cierre
(`docs/history/m0-closure.md` para M0). La primera desviación conocida de M0: la
ejecución de tests en `wasm32` queda pendiente de soporte del compilador o de un
runtime (decisión abierta **Q-12**), así que el carril wasm de M0 es de
compilación (`blood check`, `blood build --target wasm32-unknown-unknown` y
size gate), no de ejecución.

## 5. Render v2 (contratos L0 y líneas L1–L13 integradas)

El plan
[`2026-12-25-realistic-render-engine-plan.md`](history/superpowers/plans/2026-12-25-realistic-render-engine-plan.md)
define el motor realista «x100» como líneas paralelas contra los contratos de
L0. Esta sección fija la ubicación y propiedad de los contratos ya mergeados;
**los bodies de renderizado real están integrados en L1–L13**, no en L0.

```text
Datos de escena (Scene, MaterialExtV2, LightingV2, Camera, Animation)
        │
        ▼
L0 · Contratos (C1–C8, stubs compilables)
  render/frame_target.blood   C1  FrameTarget, TargetFormat, ColorPipeline
  material/ext_v2.blood       C2  MaterialExtV2 (sidecar; Material v1 intacto)
  render/lighting.blood       C3  LightV2, LightingV2, ShadowSettingsV2
  render/options.blood        C4  QualityPreset, PostSettings, RenderOptionsV2
  render/passes.blood         C4  PassDescV2, PassGraphV2 (sin ejecución)
  video/contracts.blood       C5/C7  VideoSettingsV2, FrameCtxV2, PostPreset
  render/backend.blood        C6  BackendId, BackendCaps, FrameStatsV2
  docs/determinism.md         C8  niveles de determinismo y política de hash
        │
        ├─► L1 HDR/color/post ─► L2 PBR ─► L6 raster CPU / L7 path tracer
        ├─► L3 luces/IBL ─► L4 sombras ─► L5 glTF ─► L9 animación
        ├─► L8 WebGL2/WebGPU ─► L10 texturas ─► L11 composición/audio
        └─► L12 MCP/video v2 + QA + showcase ◄─ L13 plataforma/perf
```

**Propiedad y frontera.** Los contratos viven en los namespaces de sus paquetes
(`cherry3d.render`, `cherry3d.material`, `cherry3d.video`) sin cambiar la frontera
núcleo/hosts: `render` y `material` siguen nombrando solo `std`, y `video`
conserva su excepción acotada de E/S sin tocar `FrameCtx` ni `run` v1.
`MaterialExtV2` es un sidecar versionado (`MATERIAL_V2_VERSION = 2`) que no
modifica el layout congelado de `Material` (100 B medidos). `PassGraphV2` y `BackendCaps` son declaraciones conservadoras: L1, L6, L7 y L8
sustituyeron los stubs por ejecución y capacidades medidas, respectivamente, sin
cambiar los tipos publicados aquí.

