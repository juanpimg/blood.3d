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
| `Node` | `scene` | v1 | por definir | ≤ 192 B | open (cierra en M1) |
| `Trs` | `scene` | v1 | por definir | 40 B | open (cierra en M1) |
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
