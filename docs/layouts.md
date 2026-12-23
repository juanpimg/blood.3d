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

Si el layout final no cabe en el techo, se decide por escrito (empaquetar ids,
mover un campo a un store lateral) y no se recorta una feature en silencio. El
dueño del layout y el modelo de owners/cierre están en
[`docs/architecture.md`](architecture.md).
