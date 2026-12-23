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
| `Camera` | `scene` | v1 | por definir | ≤ 256 B | open (cierra en M2) |
| `PickHit` | `scene` | v1 | por definir | por definir | open (cierra en M6) |
| `DrawItem` | `render` | v1 | por definir (versión v1 del layout en M4) | ≤ 56 B | open (cierra en M10) |
| `Material` | `material` | v1 | por definir | ≤ 112 B | open (cierra en M9) |
| `Mesh` | `scene` | v1 | por definir | ≤ 64 B | open (cierra en M10) |
| `Light` | `scene` | v1 | por definir (la sombra vive en `LightShadowStore`) | ≤ 36 B | open (cierra en M10) |
| Vértice típico | `geometry` | v1 | por definir (interleaved) | 32 B | open (cierra en M2) |
| `Frame` | `render` | v1 | `id: u64` (token lineal) | 8 B | congelado (M3) |
| `EncodedFrame` | `render` | v1 | `id: u64` (token lineal) | 8 B | congelado (M3) |
| `Submitted` | `render` | v1 | `id: u64` (token lineal) | 8 B | congelado (M3) |
| `RenderTarget` | `render` | v1 | `id: u32`, `width: u32`, `height: u32`, `color: PixelFormat`, `depth: DepthFormat`, `samples: u32` | 20 B (≤ 32) | open (cierra en M8) |
| `Viewport` | `render` | v1 | `x: u32`, `y: u32`, `width: u32`, `height: u32` | 16 B | congelado (M3) |
| `ReadRect` | `render` | v1 | `x: u32`, `y: u32`, `width: u32`, `height: u32` | 16 B | congelado (M3) |
| `ClearValue` | `render` | v1 | `color: [f32; 4]`, `depth: f32` | 20 B | congelado (M3) |
| `PassDesc` | `render` | v1 | `target: RenderTarget`, `viewport: Viewport`, `load: LoadOp`, `store: StoreOp`, `clear: ClearValue` | 60 B (≤ 64) | open (cierra en M8) |
| `Vertex` | `render.cpu` | v1 | `position: [f32; 3]`, `color: [f32; 4]` | 28 B (≤ 32) | open (cierra en M4) |
| `Fragment` | `render.cpu` | v1 | `x: u32`, `y: u32`, `depth: f32`, `color: [f32; 4]` | 28 B (≤ 32) | open (cierra en M4) |
| `Framebuffer` | `render.cpu` | v1 | `color: ColorBuffer`, `depth: DepthBuffer` | overhead constante 64 B | congelado (M3) |

Si el layout final no cabe en el techo, se decide por escrito (empaquetar ids,
mover un campo a un store lateral) y no se recorta una feature en silencio. El
dueño del layout y el modelo de owners/cierre están en
[`docs/architecture.md`](architecture.md).

## Node v1 (congelado en M1)

`blood3d.scene.Node`, `@repr(C)`, medido con Blood 0.0.19 en `linux-x64`:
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
