# AGENTS · blood3d.debug

<<<<<<< HEAD
Helpers de depuración como **datos**, no como objetos de escena.

## Qué es

Funciones que escriben segmentos de línea en un `Vec<Segment>` que el llamador
posee: `axes`, `grid`, `box_edges`, `arrow`. Ninguna toca el renderer ni el
grafo, así que un test las verifica sin GPU.

## Invariantes

1. Nunca asignan en el camino caliente: el `Vec` se reserva fuera y las
   funciones solo hacen `push` (`@budget` en `helpers_hot_path`).
2. Clampean entradas absurdas en vez de explotar (grid a 1024 divisiones).
3. Devuelven el número de segmentos escritos, no un `bool`.
4. Sin estado global: el color y el tamaño se pasan siempre.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/debug
```

## Deuda conocida

- Faltan los helpers de cámara/luces/skleton, el overlay `Stats`, el
  inspector y los gizmos (resto de M14).
||||||| merged common ancestors
=======
Helpers de depuración de `blood.3d` como **datos puros**: geometría de líneas con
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
- **Sin sorpresas en los bordes.** `divisions == 0`, una `size` no positiva, una
  longitud no finita o una extensión negativa devuelven una geometría **vacía**,
  nunca líneas invertidas ni un `trap`.
- **Sin crecimiento.** El builder reserva los vértices y los índices exactos, así
  que `Geometry.growths()` es 0 en toda geometría de helper.
- **La rejilla es exacta.** Las líneas del medio (las que pasan por el origen)
  usan `colors.axis`; el resto, `colors.line`. El `y` es el del plano.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"
"$BLOOD" test pkg/blood3d/debug
```

## Frontera

Núcleo opcional: depende de `core`, `geometry`, `material` y `math`. No nombra
`render`, `render.cpu`, `gpu`, `ui` ni FFI.
>>>>>>> m4-cpu-pipeline
