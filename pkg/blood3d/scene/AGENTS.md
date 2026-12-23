# AGENTS · blood3d.scene (alcance M2)

Cámara, frustum, luces y sus stores. **Este paquete es, de momento, el alcance de
M2**: contiene solo los tipos de datos que M2 cierra y no el grafo de escena
(`NodeId`, `Node`, `Trs`, `SceneGraph`, `Scene`), que son de M1 y viven en sus
propios ficheros. Cuando M1 llegue al merge, este paquete se queda con sus
ficheros y M1 añade los suyos; nada de aquí depende del grafo.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `camera.blood` | `Projection`, `DepthRange`, `Perspective`, `Orthographic`, `CameraError`, `Camera` (228 B, congelada) |
| `frustum.blood` | `FrustumPlane`, `Frustum`, `FRUSTUM_PLANE_COUNT`, la extracción de planos |
| `light.blood` | `LightKind`, `LightError`, `Light` (36 B) |
| `light_shadow.blood` | `LightShadow` y `LightShadowStore` (sidecar por `LightId`) |
| `store.blood` | `CameraId`, `CameraStore`, `LightId`, `LightStore` |
| `test_support.blood` | helpers privados de los tests (`near_mat4`, …) |

## Invariantes

- **Convención RH, Y-up, column-major, radianes.** Delante de la cámara es `-Z`.
- **`view = inverse(world)`.** `Camera.set_world(world)` recibe la matriz
  **cámara-a-mundo**, no la vista; un `world` singular devuelve `false` y no muta
  la cámara (test: `camera: a singular world is refused…`).
- **`DepthRange` en `flags`.** Bit 0 = `NegativeOneToOne` (0 = `ZeroToOne`, D-07).
  `ZeroToOne` usa `perspective_rh_zo`/`orthographic_rh_zo`; `NegativeOneToOne`
  usa las variantes `_no`. Cambiar de rango reconstruye la matriz de proyección.
- **`Camera` cierra layout en M2.** 228 B medidos, techo 256 B,
  `LAYOUT_VERSION = 1`, `Projection` es cerrado. Añadir una proyección es
  `LAYOUT_VERSION + 1`, no un campo opcional.
- **El frustum necesita la convención de profundidad.** La matriz no la lleva
  escrita de forma recuperable, así que `Frustum.from_view_projection(vp)` asume
  `ZeroToOne` (el valor por defecto) y `from_view_projection_range(vp, range)` es
  la forma explícita; `Camera.frustum()` pasa la del propio camera. Los planos se
  normalizan y se orientan hacia dentro; una matriz degenerada produce el plano
  "todo dentro" en vez de rechazar geometría en silencio.
- **`Light` no cierra en M2.** 36 B medidos y el techo es 36 B; M10 lo cierra o
  mueve `range`/conos a `LightShadowStore`. El color es lineal, `intensity >= 0`,
  `range >= 0` (0 = infinito) y `0 <= inner_cone <= outer_cone <= PI/2` para spot.
  `Ambient`/`Directional` ignoran `range` y conos: se documenta, no se valida en
  contra.
- **La sombra nunca vive en `Light`.** Viaja en `LightShadowStore`, indexada por
  `LightId` y validada por generación, y no filtra valores entre generaciones.
- **Cámara y luz tienen un solo dueño.** No son `Copy`: el store las recibe por
  `move`, así que un valor de 228 B no se duplica por accidente.

## Layouts

| Tipo | Tamaño | Estado |
|---|---|---|
| `Camera` | 228 B medidos (techo 256 B) | **congelado (M2, v1)** |
| `Perspective` | 16 B | congelado |
| `Orthographic` | 24 B | congelado |
| `Light` | 36 B medidos (techo 36 B) | open (cierra en M10) |
| `LightShadow` | 20 B medidos | open (M5/M10) |
| `CameraId` / `LightId` | 8 B | congelado |

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/scene
blood test pkg/blood3d/scene -k camera
blood test pkg/blood3d/scene -k frustum
blood check ; blood lint pkg
```

Los tests duros son `camera: projection matches math and round-trips` (proyección
idéntica a `math`, inversa de `view_projection` ≈ identidad, frustum que contiene
el origen y rechaza lo que está detrás), `camera: invalid projections fail with a
B3D code`, `light: fits the ceiling and validates cones` y el techo
`size_of<Camera>() == 228`.
