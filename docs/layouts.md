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
| `Camera` | `scene` | v1 | `projection: Projection` (28 B), `view: Mat4`, `proj: Mat4`, `view_proj: Mat4`, `revision: u32`, `flags: u32` | 228 B medidos (techo 256 B) | **congelado (M2, v1)** |
| `PickHit` | `scene` | v1 | por definir | por definir | open (cierra en M6) |
| `DrawItem` | `render` | v1 | por definir (versión v1 del layout en M4) | ≤ 56 B | open (cierra en M10) |
| `Material` | `material` | v1 | enum + 3 enums de 1 B, 2 `Color` (12 B), 5 `f32`, `Maps` (48 B), `flags: u32` | 100 B medidos (techo 112 B) | open (cierra en M9) |
| `MaterialExt` | `material` | v1 | 7 `f32` + `Color` (12 B) | 40 B medidos | open (cierra en M9) |
| `Maps` | `material` | v1 | `[TextureId; 6]` (6 × 8 B) | 48 B | **congelado (M2)** |
| `Mesh` | `scene` | v1 | por definir | ≤ 64 B | open (cierra en M10) |
| `Light` | `scene` | v1 | `kind: LightKind` (1 B), `color: Color` (12 B), 4 `f32`, `flags: u16` + padding | 36 B medidos (techo 36 B) | open (cierra en M10) |
| `LightShadow` | `scene` | v1 | `atlas_page: u16`, `flags: u16`, `bias: f32`, `normal_bias: f32`, `radius: f32`, `map_size: u32` | 20 B | open (M5/M10) |
| `Perspective` | `scene` | v1 | 4 `f32` | 16 B | **congelado (M2)** |
| `Orthographic` | `scene` | v1 | 6 `f32` | 24 B | **congelado (M2)** |
| Vértice típico | `geometry` | v1 | `position f32x3 @0`, `normal f32x3 @12`, `uv0 f32x2 @24` | 32 B | **congelado (M2)** |
| `VertexAttribute` | `geometry` | v1 | `semantic`, `format`, `offset: u32`, `shader_location: u32` | 12 B medidos | **congelado (M2)** |
| `Color` | `material` | v1 | `r: f32`, `g: f32`, `b: f32` | 12 B | **congelado (M2)** |
| `ResourceAudit` | `resource` | v1 | 4 `u64` | 32 B | **congelado (M2)** |
| `MemoryBudget` | `resource` | v1 | `limit`, `used`, `peak` | 24 B | **congelado (M2)** |
| `GeometryId` / `MaterialId` / `BufferId` / `TextureId` / `CameraId` / `LightId` | sus paquetes | v1 | `h: Handle` | 8 B | **congelado (M2)** |
| `Clock` | `core` | v1 | `start_ns`, `last_ns`, `elapsed_ns`, `running`, `auto_start` | 32 B | **congelado (M2)** |
| `Timer` | `core` | v1 | `elapsed_ns`, `duration_ns`, `running` | 24 B | **congelado (M2)** |

Si el layout final no cabe en el techo, se decide por escrito (empaquetar ids,
mover un campo a un store lateral) y no se recorta una feature en silencio. El
dueño del layout y el modelo de owners/cierre están en
[`docs/architecture.md`](architecture.md).
