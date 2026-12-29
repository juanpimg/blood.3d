# AGENTS · examples/geometry-gallery

App de workspace que recorre **todos** los builders de `cherry3d.geometry` sin
renderizar. `package.blood` declara `entry: "geometry_gallery.main"` y depende por
ruta de `cherry3d.core`, `cherry3d.geometry` y `math`.

## Qué comprueba

`geometry_gallery.main() -> u8` devuelve `0` cuando todo se cumple, o el número
del primer check que falla:

| Check | Qué fija |
|---|---|
| por builder | `growths == 0`, índices en rango, `vertices == count * 32`, un `DrawGroup` que cubre todo el buffer, bounds finitos y no vacíos, normales unitarias, UVs finitas |
| 160 | determinismo: `sphere(1, 16, 12)` dos veces da los mismos bytes (BLAKE3) |
| 161–163 | `merge` conserva triángulos; `wireframe` es `Lines` con 36 índices en un cubo |
| 164–167 | `Curve`/`get_points`/`area`/`triangulate` |
| 168–169 | decisión de ancho de índice: esfera de 66 049 vértices → `U32`, cubo → `U16` |

Cubre los 11 builders del hito: `box`, `plane`, `sphere`, `cylinder`, `cone`,
`circle`, `ring`, `torus`, `torus_knot`, `capsule` y un `box` subdividido.

## Comandos

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood run geometry_gallery.main
echo $?      # 0 cuando todo pasa

blood check
```

Es el `example_id` de las filas P1 del hito G-06..G-11, U-03, U-14, M-23 y M-24
mientras no exista el runner de M14.
