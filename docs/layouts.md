# Layouts

Contrato de tamaños y layouts por tipo. Un layout se congela solo cuando tiene
sus campos finales, y lo congela su dueño con un test de `std.mem.size_of` en
el hito que lo cierra.

- `LayoutVersion` sube cuando cambian los campos de un tipo ya publicado.
- `Status` es `congelado` (con el hito), `open` (aún no cierra) o el hito de
  cierre.

| Type | Owner | LayoutVersion | Fields | Size | Status |
|---|---|---|---|---|---|
| `Handle` | `core` | v1 | `index: u32`, `generation: u32` | 8 B | congelado (M0) |
| `StrId` | `core` | v1 | `index: u32`, `owner: u32` | 8 B | congelado (M0) |
| `CoreError` | `core` | v1 | enum: `InvalidHandle { index: u32, generation: u32 }`, `NameNotFound { index: u32, owner: u32 }`, `CapacityExceeded { requested: u64 }`, `OutOfMemory { requested: u64 }` | ≤ 24 B | congelado (M0) |
| `Node` | `scene` | v1 | 13 campos (tabla en «Node v1») | 180 B (techo ≤ 192 B) | congelado (M1) |
| `Trs` | `scene` | v1 | `translation: Vec3`, `rotation: Quat`, `scale: Vec3` | 40 B | congelado (M1) |
| `Camera` | `scene` | v1 | `projection: Projection`, `view: Mat4`, `proj: Mat4`, `view_proj: Mat4`, `revision: u32`, `flags: u32` | 228 B medidos | **congelado (M2, v1)** |
| `PickHit` | `scene` | v1 | por definir | por definir | open (cierra en M6) |
| `DrawItem` | `render` | v1 | `node: Handle` (8), `geometry: Handle` (8), `material: Handle` (8), 4 `u32` (16), `key: u64` (8), `flags: u32` (4) + 4 de padding | 56 B medidos | **congelado (M4)** |
| `Material` | `material` | v1 | enum + 3 enums de 1 B, 2 `Color` (12 B), 5 `f32`, `Maps` (48 B), `flags: u32` | 100 B medidos (techo 112 B) | open (cierra en M9) |
| `Maps` | `material` | v1 | `[TextureId; 6]` (6 × 8 B) | 48 B | **congelado (M2)** |
| `Mesh` | `scene` | v1 | por definir | ≤ 64 B | open (cierra en M10) |
| `Light` | `scene` | v1 | `kind: LightKind` (1 B), `color: Color` (12 B), 4 `f32`, `flags: u16` + padding | 36 B medidos (techo 36 B) | open (cierra en M10) |
| Vértice típico | `geometry` | v1 | `position f32x3 @0`, `normal f32x3 @12`, `uv0 f32x2 @24` | 32 B | **congelado (M2)** |
| `VertexAttribute` | `geometry` | v1 | `semantic`, `format`, `offset: u32`, `shader_location: u32` | 12 B medidos | **congelado (M2)** |
| `Color` | `material` | v1 | `r: f32`, `g: f32`, `b: f32` | 12 B | **congelado (M2)** |
| `ResourceAudit` | `resource` | v1 | 4 `u64` | 32 B | **congelado (M2)** |
| `MemoryBudget` | `resource` | v1 | `limit`, `used`, `peak` | 24 B | **congelado (M2)** |
| `GeometryId` / `MaterialId` / `BufferId` / `TextureId` / `CameraId` / `LightId` | sus paquetes | v1 | `h: Handle` | 8 B | **congelado (M2)** |
| `Clock` | `core` | v1 | `start_ns`, `last_ns`, `elapsed_ns`, `running`, `auto_start` | 32 B | **congelado (M2)** |
| `Timer` | `core` | v1 | `elapsed_ns`, `duration_ns`, `running` | 24 B | **congelado (M2)** |
| `Frame` | `render` | v1 | `id: u64` (token lineal) | 8 B | congelado (M3) |
| `EncodedFrame` | `render` | v1 | `id: u64` (token lineal) | 8 B | congelado (M3) |
| `Submitted` | `render` | v1 | `id: u64` (token lineal) | 8 B | congelado (M3) |
| `RenderTarget` | `render` | v1 | `id: u32`, `width: u32`, `height: u32`, `color: PixelFormat`, `depth: DepthFormat`, `samples: u32` | ≤ 32 B | open (cierra en M8) |
| `Viewport` | `render` | v1 | `x: u32`, `y: u32`, `width: u32`, `height: u32` | 16 B | congelado (M3) |
| `ReadRect` | `render` | v1 | `x: u32`, `y: u32`, `width: u32`, `height: u32` | 16 B | congelado (M3) |
| `ClearValue` | `render` | v1 | `color: [f32; 4]`, `depth: f32` | 20 B | congelado (M3) |
| `PassDesc` | `render` | v1 | `target: RenderTarget`, `viewport: Viewport`, `load: LoadOp`, `store: StoreOp`, `clear: ClearValue` | ≤ 64 B | open (cierra en M8) |
| `Vertex` | `render.cpu` | v1 | `position: [f32; 3]`, `color: [f32; 4]` | 28 B medidos (techo ≤ 32 B) | **congelado (M4)** |
| `Fragment` | `render.cpu` | v1 | `x: u32`, `y: u32`, `depth: f32`, `color: [f32; 4]` | 28 B medidos (techo ≤ 32 B) | **congelado (M4)** |
| `Framebuffer` | `render.cpu` | v1 | `color: ColorBuffer`, `depth: DepthBuffer` | overhead constante 64 B medidos | congelado (M3) |

| `ClipVertex` | `render.cpu` | v1 | 4 `f64` (32), `color: [f32; 3]` (12), `uv: [f32; 2]` (8), `normal: [f32; 3]` (12), `tangent: [f32; 3]` (12), `mask: u32` (4) | 80 B medidos | **congelado (M4)** |
| `ClipPolygon` | `render.cpu` | v1 | `v: [ClipVertex; 9]`, `len: u8` | 728 B medidos (techo ≤ 728 B) | **congelado (M4)** |
| `ShaderVertex` | `render.cpu` | v1 | `position: [f32; 3]` (12), `normal: [f32; 3]` (12), `attrs: [[f32; 4]; 4]` (64), `mask: u32` (4) | 92 B medidos | open (cierra en M9) |
| `DrawState` | `render.cpu` | v1 | viewport (16), winding (1), cull (1), 2 `bool`, alpha/blend (2), `ShadeMaterial` (48), `Lighting` (32), `BaseColorMap` (24), `row_origin: u32` | ≤ 160 B medidos | open (cierra en M9) |
| `DrawStats` | `render.cpu` | v1 | 7 `u64` | 56 B medidos | **congelado (M4)** |
| `SamplerState` | `render.cpu` | v2 | `wrap_u`, `wrap_v`, `mag_filter`, `min_filter` (1 B cada uno), `mip_filter: bool`, `lod: f32`, `max_aniso: u32` (Ola 3) | 16 B medidos | **congelado (M4) + extensión v2 (Ola 3)** |
| `SceneStats` | `render.cpu` | v1 | 8 `u64` | 64 B medidos | **congelado (M4)** |
| `Plane` | `render` | v1 | `n: [f32; 3]`, `d: f32` | 16 B medidos | **congelado (M4)** |
| `Frustum` | `render` | v1 | `planes: [Plane; 6]` | 96 B medidos | **congelado (M4)** |
| `CullStats` | `render` | v1 | 5 `u64` | 40 B medidos | **congelado (M4)** |
| `RenderList` | `render` | v1 | `scene: u64`, `items: Vec<DrawItem>`, scratch retenido | ≤ 128 B medidos | open (cierra en M10) |
| `MaterialExtV2` | `material` | v2 | 17 campos: 13 `f32` (incl. `attenuation_color: [f32; 3]`, `uv_offset: [f32; 2]`, `uv_scale: [f32; 2]`) + `uv_set: u32` (`@repr(C)`) | 84 B medidos | **contrato abierto (no congelado)**; sustituye a `MaterialExt` v1 (40 B) en Ola 4 |
| `FrameTarget` | `render` | v2 | `width: u32`, `height: u32`, `format: TargetFormat`, `depth`, `velocity`, `object_id` | 12 B medidos | **contrato abierto (no congelado)** |
| `LightingV2` | `render` | v2 | `lights: Vec<LightV2>`, `ambient: [f32; 3]`, `sh: [f32; 27]`, `env: u32` | 152 B medidos | **contrato abierto (no congelado)** |

Los tamaños de los tres contratos v2 anteriores se miden con
`std.mem.size_of` en `pkg/cherry3d/material/ext_v2_tests.blood` y
`pkg/cherry3d/render/contracts_tests.blood`; **no están congelados** y pueden
cambiar en L1–L13 con acta y actualización de estas filas. Otros contratos L0
medidos en los mismos tests: `ColorPipeline` 20 B, `LightV2` 60 B,
`ShadowSettingsV2` 32 B, `RenderOptionsV2` 64 B, `PostSettings` 24 B,
`PassDescV2` 16 B, `BackendCaps` 12 B, `FrameStatsV2` 32 B,
`VideoSettingsV2` 16 B y `FrameCtxV2` 48 B.

Si el layout final no cabe en el techo, se decide por escrito (empaquetar ids,
mover un campo a un store lateral) y no se recorta una feature en silencio. El
dueño del layout y el modelo de owners/cierre están en
[`docs/architecture.md`](architecture.md).

## Node v1 (congelado en M1)

`cherry3d.scene.Node`, `@repr(C)`, medido con Blood 0.0.19 en `linux-x64` y
confirmado bajo la toolchain pinneada 0.0.26:
`std.mem.size_of<Node>() == 180` (techo contractual ≤ 192). El orden de campos
es parte del layout: primero los de 8 B, luego 4 y 2.

| # | Campo (privado) | Tipo | Bytes | Offset | Contrato |
|---|---|---:|---:|---:|---|
| 1 | `parent` | `NodeId` | 8 | 0 | `NODE_NONE` en raíz |
| 2 | `first_child` | `NodeId` | 8 | 8 | cabeza de hijos |
| 3 | `last_child` | `NodeId` | 8 | 16 | cola de hijos (append O(1)) |
| 4 | `next_sibling` | `NodeId` | 8 | 24 | siguiente hermano |
| 5 | `prev_sibling` | `NodeId` | 8 | 32 | hermano anterior |
| 6 | `name` | `StrId` | 8 | 40 | `STR_NONE` o nombre internado |
| 7 | `payload` | `Payload` | 12 | 48 | 5 variantes finales |
| 8 | `local` | `Trs` | 40 | 60 | TRS local |
| 9 | `world` | `math.Mat4` | 64 | 100 | matriz de mundo column-major |
| 10 | `layers` | `Layers` | 4 | 164 | máscara de canales |
| 11 | `flags` | `NodeFlags` | 4 | 168 | visibilidad y suciedad |
| 12 | `depth` | `u32` | 4 | 172 | profundidad cacheada (raíz 0) |
| 13 | `render_order` | `i16` | 2 | 176 | default 0, admite negativos |
|   | padding de cola | | 2 | 178 | relleno de `@repr(C)` |
|   | **Total** | | **180** | | **≤ 192 (techo)** |

Con `@repr(C)` y alineación 4, los offsets quedan determinados por el orden y
los tamaños de cada campo; el test `node: node layout v1 fits the 192 byte
ceiling` fija el tamaño total y los tamaños de los tipos de campo (`NodeId`,
`MeshId`, `CameraId`, `LightId` = 8 B). Cambiar un campo u orden exige subir
`LayoutVersion` y un PR con la decisión escrita.

`Trs` es `@repr(C)` con `math.Vec3` (12) + `math.Quat` (16) + `math.Vec3`
(12) = 40 B sin padding, y `math.Vec3`/`math.Quat` son `@repr(C)` de 12/16 B.
