# AGENTS · examples/data-smoke

App de workspace que verifica los **datos** de M2 sin GPU ni ventana.
`package.blood` declara `entry: "data_smoke.main"` y depende por ruta de
`cherry3d.core`, `cherry3d.geometry`, `cherry3d.material`, `cherry3d.resource`,
`cherry3d.scene` y `math`. No tiene `needs` de host.

## Qué comprueba

`data_smoke.main() -> u8` devuelve `0` cuando todo se cumple, o el número del
primer check que falla:

| Check | Qué fija |
|---|---|
| 1–8 | `box` y `sphere` con conteos exactos, `growths == 0` y bounds `[-0.5, 0.5]` |
| 9–12 | los 8 `MaterialKind`, su `ShadingModel` y `Material.validate` |
| 13–17 | cámara perspectiva, proyección `ZeroToOne`, frustum que contiene delante y rechaza detrás |
| 18–20 | luz direccional válida y un cono inválido rechazado |
| 21–23 | `ResourceStore` rechaza lo que no cabe y audita su presupuesto |
| 24–27 | `GeometryStore` cierra con `live == 0` y `users == 0` |
| 28–32 | `Clock`/`Timer` virtuales, deterministas |

## Comandos

```sh
export PATH="$HOME/.blood/bin:$PATH"

# desde la raíz del workspace
blood run data_smoke.main
echo $?      # 0 cuando todo pasa

blood check
```

Es el `example_id` de las filas P1 del hito (M-07, M-13, M-22) mientras no exista
el runner de M14.
