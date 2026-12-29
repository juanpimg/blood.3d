# AGENTS · cherry3d.material

El vocabulario único de materiales: un enum cerrado de `MaterialKind`, sus modos
de alfa/blend/cull, el `Color` lineal y los stores con ciclo de vida. Núcleo
puro: nombra `std`, `color`, `cherry3d.core` y `cherry3d.resource`.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `color.blood` | `Color` (12 B, lineal, sin alfa) y el adaptador sobre `color.Rgb`/`ColorSpace` |
| `kind.blood` | `MaterialKind`, `ShadingModel`, `MATERIAL_KINDS`/`SHADING_MODELS` (tabla canónica de 8) + 3 variantes de depuración, `AlphaMode`, `Blend`, `Cull` |
| `maps.blood` | `MapSlot`, `MAP_SLOT_COUNT`, `Maps` (48 B) |
| `material.blood` | `MaterialId`, `FLAG_*`, `Material` (100 B), sus `with_*` y los builders |
| `ext_v2.blood` | `MaterialExtV2` (84 B), contrato C2: única representación de extensiones PBR |
| `physical.blood` | `PhysicalParams`, `validate_pbr_pair`, `clamp_pbr_ext` y helpers físicos |
| `store.blood` | `MaterialStore`, `MaterialAudit` y el ciclo de vida |

## Invariantes

- **`Color` es lineal, sin alfa.** sRGB solo existe en la frontera: `srgb_u8` al
  entrar y `to_srgb_u8` al salir. `from_rgba_u32`/`to_rgba_u32` empaquetan
  `0xRRGGBBAA` sRGB delegando en `color` (f64 por dentro, un solo redondeo).
- **`MaterialKind` es cerrado y `ShadingModel` es 1:1 con él.** No existe
  `ShadeId`, no hay closures en datos: el rasterizador despacha con un `match`
  exhaustivo y `to_index`/`from_index` existen solo para su tabla. Añadir una
  variante rompe el `match` hasta actualizar la tabla, que es justo lo que el
  test exige. Los 8 canónicos (`MATERIAL_KINDS`/`SHADING_MODELS`, `count() == 8`)
  conservan la tabla congelada; `Matcap`, `Shadow` y `Distance` (índices 8..10,
  `all_count() == 11`) son variantes compile-time para `render.cpu` v2 (Mat-19..21).
- **`Material` es `Copy` y no lleva `users`.** La vida la lleva el store en una
  tabla lateral indexada por el slot del id y validada por generación. Copiar o
  leer un material nunca bloquea una escritura.
- **`validate` es la única puerta de coherencia:** rangos numéricos en `[0,1]`
  con comparación invertida (rechaza NaN e Inf), `point_size > 0` finito para
  `Points`, color y `emissive` finitos, y el modo de alfa debe concordar con el
  blend (solo `AlphaMode.Blend` puede mezclar).
- **`MaterialStore.gc` recorta `users`:** los slots muertos al final de la tabla
  lateral se truncan tras liberar, así que no crece hasta el máximo slot usado.
- **`MaterialExtV2` es la única representación de parámetros PBR extendidos.**
  `Material` (100 B) conserva su layout congelado v1; los factores de
  `KHR_materials_*` y `KHR_texture_transform` viven solo en `MaterialExtV2`,
  transferidos en orden de material desde `loaders.gltf.ImportedScene.pbr_ext_v2`.
  `clamp_pbr_ext` acota los factores a los rangos de `MaterialExtV2.validate`.
- **Semántica única del emisivo:** `KHR_materials_emissive_strength` se hornea
  una sola vez en `Material.emissive` al importar y `MaterialExtV2.emissive_strength`
  queda en `1.0`; los renderizadores C2 multiplican `Material.emissive` por ese
  factor, así que no hay doble escalado y v1/C2 coinciden.
- **Los builders fijan lo que el roadmap pide:** `pbr`, `pbr_colored`, `unlit`,
  `depth` (con `FLAG_DEPTH_WRITE` apagado), `line`, `points`, más los de
  depuración/paridad: `normal`, `matcap`, `shadow_material` (`Blend.Normal`,
  `Cull.None`, sin `FLAG_DEPTH_WRITE`) y `distance`. Este último reutiliza campos
  sin crecer el layout: `emissive` = posición de referencia, `roughness` = near,
  `metalness` = far (en metros, `far > near`; `validate` exime el rango `[0,1]`
  solo para `Distance`), `MapSlot.Alpha` + `Mask` = alpha test.

## Layouts

| Tipo | Tamaño | Estado |
|---|---|---|
| `Color` | 12 B | congelado |
| `Maps` | 48 B (6 × 8) | congelado en M2 |
| `Material` | 100 B medidos (techo 112 B) | **open**, cierra en M9 |
| `MaterialExtV2` | 84 B medidos | contrato C2, única representación PBR |
| `MaterialId` | 8 B | congelado |

El test de techo (`material_tests.blood` · `material: size ceilings`) usa
`std.mem.size_of`; el número exacto es documentación en `docs/layouts.md`.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/material
blood test pkg/cherry3d/material -k "every MaterialKind"
blood check ; blood lint pkg
```

Los tests duros son: cada `MaterialKind` tiene exactamente un `ShadingModel`
(bitmap sin huecos ni repetidos), el ida/vuelta sRGB para los 256 bytes, el
ida/vuelta de espacio de color con `1e-5` de tolerancia, y el techo de
`size_of<Material>() <= 112`.
