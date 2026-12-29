# AGENTS · cherry3d.geometry

Geometría indexada en CPU: vértices interleaved, índices canónicos `u32`,
builders deterministas, utilidades, curvas y el vocabulario de instancing. Núcleo
puro: nombra `std`, `math`, `cherry3d.core` y `cherry3d.resource`.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `ids.blood` | `GeometryId`, `GEOMETRY_ID_NONE` |

| `error.blood` | `GeometryError` (C3D-0024..0028) |
| `layout.blood` | `Semantic`, `VertexFormat`, `VertexAttribute`, `VertexLayout` |
| `geometry.blood` | `Topology`, `IndexFormat`, `Triangle`, `DrawGroup`, `Geometry`, `compute_bounds` |
| `builders.blood` | `box`, `plane`, `sphere`, `cylinder`, `cone`, `circle`, `ring`, `torus`, `torus_knot`, `capsule`, `polyhedron` |
| `teapot.blood` | `teapot` (Utah teapot, 32 Bezier patches) |
| `utils.blood` | `merge`, `to_non_indexed`, `compute_normals`, `edges`, `wireframe` |
| `store.blood` | `GeometryStore`, `GeometryAudit` |
| `mathx.blood` | `Mat2`, `Euler`, `Sphere`, `Plane`, `Box2`, `Line3`, `Spherical`, `Cylindrical` y los puentes array/columnas |
| `curves.blood` | `Curve`, `CurvePath`, `Path`, `Shape`, `ShapePath` |
| `shape_utils.blood` | `area`, `is_clockwise`, `surface_points`, `triangulate` |
| `interpolant.blood` | `Interpolant`, `InterpolantKind` |
| `instanced.blood` | `InterleavedBuffer`, `InterleavedAttribute`, `GpuAttribute`, `InstancedBufferGeometry` |
| `test_support.blood` | helpers privados de los tests (`near_vec2`, `same_point`, …) |

## Invariantes

- **Vértice canónico de 32 B.** `VertexLayout.interleaved_32()` es
  `position f32x3 @0` + `normal f32x3 @12` + `uv0 f32x2 @24`. Todo builder lo usa.
- **Índices `u32` en CPU, siempre.** `index_format()` solo *informa* de a qué
  ancho se puede estrechar en la subida: `U16` si `max_index < 65536`.
- **`push_index(i)` exige `i < vertex_count`.** Un índice fuera de rango es
  `GeometryError.InvalidIndex`, nunca un trap.
- **Los builders reservan exacto.** `growths() == 0` para cualquier parámetro; el
  `reserve` explícito no cuenta como crecimiento.
- **Determinismo.** Mismos parámetros → mismos bytes (test con BLAKE3). Nada de
  `Map` para producir datos; los `Map` solo resuelven índices en un `Vec` en
  orden de aparición.
- **Winding CCW hacia fuera.** `put_triangle` orienta cada triángulo contra la
  dirección exterior de la superficie, así que ningún builder depende de que su
  tabla de índices esté escrita en el orden correcto.
- **Cerrado vs abierto se declara y se testea.** `box`, `sphere`, `cylinder`,
  `cone`, `torus`, `torus_knot`, `capsule` y `polyhedron` son watertight (cada
  arista compartida exactamente por dos triángulos); `plane`, `circle`, `ring` y
  `open_ended` son abiertos por diseño.
  **Excepción documentada:** el ápice del cono repite un vértice por segmento
  (como three.js) para conservar normales laterales propias; esos cuadriláteros
  colapsan a un triángulo de área cero por segmento, y el test lo afirma
  explícitamente.
- **Seams duplicados.** La esfera duplica `u == 0` y `u == 1` para que ninguna UV
  interpole de vuelta por la costura.
- **`compute_normals` suelda por `(posición, normal actual)`.** Una costura suave
  se suelda y una arista dura se mantiene; usa ponderación por ángulo de esquina
  para que una esfera lat-long quede radial.
- **Nada de copias intermedias.** `push_vertex`/`push_index` escriben directo en
  los `Vec` finales; no hay buffer lateral ni buffer temporal.
- **Layouts no canónicos.** `to_non_indexed` hereda el `VertexLayout` de
  entrada (`g.layout().to_owned()`), así que conserva stride y atributos de
  geometrías de 24 B u otros anchos.
- **Extrusión y claves numéricas.** `extrude_geometry` invierte el recorrido del
  contorno cuando `polygon_signed_area(points) < 0` (CW) para que paredes y
  tapas concuerden en normal y winding. `compute_normals`, `edges` y `wireframe`
  usan claves POD `WeldKey`/`EdgeKey` (`@derive(Copy, Eq, Hash)` sobre 6 `i64`
  cuantizados) en vez de `Bytes`/`str` por vértice o arista: 0 asignaciones en
  las claves. `quantize` vive en `utils.blood` y lo comparten los tests.
- **Lectura de esquinas en builders.** `builder_position`, `quad_corners` y
  `put_triangle_at`/`put_quad_at` leen cada posición una vez por quad desde el
  stream canónico de 32 B, sin re-barrer el layout; el output es bit-exacto.

## Layouts

| Tipo | Tamaño | Test |
|---|---|---|
| Vértice típico (`interleaved_32`) | 32 B, offsets 0/12/24 | `layout_tests.blood` |
| `VertexAttribute` | ≤ 16 B | `layout_tests.blood` |
| `Triangle` | 36 B | `builders_tests.blood` |
| `DrawGroup` | 12 B | `geometry_tests.blood` |
| `GeometryId` | 8 B | `store_tests.blood` |
| `GpuAttribute` | 20 B | `instanced_tests.blood` |

`Geometry` no tiene techo en M2: es un valor con `Vec`s y lo cierra `DrawItem`
en M10.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/geometry              # todo el paquete
blood test pkg/cherry3d/geometry -k builders  # solo los builders
blood test pkg/cherry3d/geometry -k mathx     # adaptadores de math
blood check ; blood lint pkg
```

Los tests de `builders_tests.blood` son la puerta dura: conteos exactos por
builder, índices en rango, `growths == 0`, normales unitarias, UVs finitas,
watertight donde toca y determinismo byte a byte con BLAKE3.

- `p2_more.blood`: convex hull 2D, decal, parametric grid, texto, line2,
  modifiers (bend, simplify) y UV (10 familias P2).
- `p2_bounds.blood`, `p2_noise_color.blood`, `p2_utils_extras.blood`,
  `p2_geoms_extras.blood`: extensiones P2 opt-in (`OBB`/`Capsule3`, ruido y
  Halton, LUT/HSV/espacios de color, `SurfaceSampler`, Hilbert/Gosper, compresión
  octaédrica, `frame_corners`, `radix_sort_u32`, `box_line_vertices`,
  `loft_geometry`); tests en `p2_extras_tests.blood`. Ninguno altera los builders
  ni el camino de render por defecto.
