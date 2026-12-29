# AGENTS · cherry3d.debug


Helpers de depuración de `cherry.3d` como **datos puros**: geometría de líneas con
posición y color, lista para dibujar con cualquier backend. El paquete no toca
un renderer, no lee el reloj y no tiene estado: todo es una función de sus
argumentos.

## Ficheros

- `helpers.blood` — `LineGeometry`, `LINE_STRIDE`, `line_layout`, `line_vertex`,
  `LineBuilder`, `GridColors`, `grid`, `axes`, `box_edges`, `arrow`.
- `helpers_tests.blood` — layout, builder, grid, ejes, caja y flecha.

## API pública

- `LineGeometry { geometry }` y `LINE_STRIDE = 28` (posición `f32x3` + color
  `f32x4`).
- `line_layout() fails { GeometryError }` — el layout declarativo de una línea
  de depuración, `Position` a 0 y `Color` a 12.
- `line_vertex(p, c) -> [u8; 28]` — los 28 bytes de un vértice.
- `LineBuilder` con `new()`, `line(a, b, color)`, `segments()`,
  `vertex_count()` y `build() fails { GeometryError }` (topología `Lines`,
  índices `u16` cuando caben).
- `GridColors { line, axis }` con el gris de rejilla y el de los ejes.
- `grid(size, divisions, y, colors) fails { GeometryError }` — rejilla XZ
  centrada en el origen.
- `axes(length) fails { GeometryError }` — +X rojo, +Y verde, +Z azul.
- `box_edges(half_extents, color) fails { GeometryError }` — las 12 aristas.
- `arrow(from, direction, color) fails { GeometryError }` — eje más dos barbas.

## Invariantes

- **Datos, no dibujo.** Un helper devuelve `Geometry`; qué material, qué cámara y
  qué pase lo dibuja es decisión del llamador.
- **Sin sorpresas en los bordes.** `divisions == 0`, una `size` no positiva o no
  finita, un `y`/`radius` no finito, una longitud no finita o una extensión
  negativa devuelven una geometría **vacía**, nunca vértices NaN, líneas
  invertidas ni un `trap`. `InspectorSnapshot.from_parents` devuelve un
  snapshot vacío si `parents` contiene un ciclo y reutiliza el buffer de
  hijos entre nodos.
- **Sin crecimiento.** El builder reserva los vértices y los índices exactos, así
  que `Geometry.growths()` es 0 en toda geometría de helper.
- **La rejilla es exacta.** Las líneas del medio (las que pasan por el origen)
  usan `colors.axis`; el resto, `colors.line`. El `y` es el del plano.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"
"$BLOOD" test pkg/cherry3d/debug
```

## Frontera

Núcleo opcional: depende de `core`, `geometry`, `material` y `math`. No nombra
`render`, `render.cpu`, `gpu`, `ui` ni FFI.
