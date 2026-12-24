# AGENTS · blood3d.material

El vocabulario único de materiales: un enum cerrado de `MaterialKind`, sus modos
de alfa/blend/cull, el `Color` lineal y los stores con ciclo de vida. Núcleo
puro: nombra `std`, `color`, `blood3d.core` y `blood3d.resource`.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `color.blood` | `Color` (12 B, lineal, sin alfa) y el adaptador sobre `color.Rgb`/`ColorSpace` |
| `kind.blood` | `MaterialKind`, `ShadingModel`, `MATERIAL_KINDS`, `SHADING_MODELS`, `AlphaMode`, `Blend`, `Cull` |
| `maps.blood` | `MapSlot`, `MAP_SLOT_COUNT`, `Maps` (48 B) |
| `material.blood` | `MaterialId`, `FLAG_*`, `Material` (≤ 112 B), sus `with_*` y los builders |
| `ext.blood` | `MaterialExt` y `MaterialExtStore` (sidecar por `MaterialId`) |
| `store.blood` | `MaterialStore`, `MaterialAudit` y el ciclo de vida |

## Invariantes

- **`Color` es lineal, sin alfa.** sRGB solo existe en la frontera: `srgb_u8` al
  entrar y `to_srgb_u8` al salir. `from_rgba_u32`/`to_rgba_u32` empaquetan
  `0xRRGGBBAA` sRGB delegando en `color` (f64 por dentro, un solo redondeo).
- **`MaterialKind` es cerrado y `ShadingModel` es 1:1 con él.** No existe
  `ShadeId`, no hay closures en datos: el rasterizador despacha con un `match`
  exhaustivo y `to_index`/`from_index` existen solo para su tabla. Añadir una
  variante rompe el `match` hasta actualizar la tabla, que es justo lo que el
  test exige.
- **`Material` es `Copy` y no lleva `users`.** La vida la lleva el store en una
  tabla lateral indexada por el slot del id y validada por generación. Copiar o
  leer un material nunca bloquea una escritura.
- **`validate` es la única puerta de coherencia:** rangos numéricos en `[0,1]`
  con comparación invertida (rechaza NaN e Inf), `point_size > 0` finito para
  `Points`, color y `emissive` finitos, y el modo de alfa debe concordar con el
  blend (solo `AlphaMode.Blend` puede mezclar).
- **`MaterialStore.gc` recorta `users`:** los slots muertos al final de la tabla
  lateral se truncan tras liberar, así que no crece hasta el máximo slot usado.
- **`MaterialExtStore` no filtra generaciones.** Si el arena reutiliza un slot
  con otra generación, `get` devuelve `.None` y el primer `set` de la nueva
  generación descarta el valor viejo en vez de devolverlo.
- **Los builders fijan lo que el roadmap pide:** `pbr`, `pbr_colored`, `unlit`,
  `depth` (con `FLAG_DEPTH_WRITE` apagado), `line` y `points`.

## Layouts

| Tipo | Tamaño | Estado |
|---|---|---|
| `Color` | 12 B | congelado |
| `Maps` | 48 B (6 × 8) | congelado en M2 |
| `Material` | 100 B medidos (techo 112 B) | **open**, cierra en M9 |
| `MaterialExt` | 56 B medidos | open, cierra en M9 |
| `MaterialId` | 8 B | congelado |

El test de techo (`material_tests.blood` · `material: size ceilings`) usa
`std.mem.size_of`; el número exacto es documentación en `docs/layouts.md`.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/material
blood test pkg/blood3d/material -k "every MaterialKind"
blood check ; blood lint pkg
```

Los tests duros son: cada `MaterialKind` tiene exactamente un `ShadingModel`
(bitmap sin huecos ni repetidos), el ida/vuelta sRGB para los 256 bytes, el
ida/vuelta de espacio de color con `1e-5` de tolerancia, y el techo de
`size_of<Material>() <= 112`.
