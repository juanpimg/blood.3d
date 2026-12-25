# AGENTS · blood3d.loaders.gltf

Cargador glTF 2.0 (GLB) en Blood puro, sin FFI ni `std.sys` en código de
producción: solo procesa bytes ya en memoria (`decode`). El streaming desde
fichero (`decode_file`, ventana deslizante de 1 MiB) vive en
`blood3d.loaders.io`, que depende de este paquete y reutiliza sus helpers
`pub` de validación de accessors; **esta dirección es la única permitida**,
sin dependencia de vuelta (ni en `test_deps`).

## Qué soporta

- Contenedor **GLB**: magia, versión, chunks JSON y BIN; padding del JSON
  recortado antes del decode estricto RFC 8259.
- Accessors: `POSITION`, `NORMAL`, `TANGENT`, `TEXCOORD_0/1`, `COLOR_0`,
  `JOINTS_0`, `WEIGHTS_0`, índices `u16`/`u32`, morph targets, `byteOffset`,
  `byteStride`, sparse y cuantización; validación estricta de rangos.
- **Mallas multi-primitiva**: `decode_primitives` e `import_geometries` recorren
  todas las primitivas de todas las mallas (en `Gltf.primitives` /
  `ImportedScene.primitives`), y `decode_nodes` genera un `NodeDraw` por
  primitiva. En `import_hierarchy`:
  - **1 primitiva**: el nodo glTF conserva la geometría/material directamente
    (salida idéntica a la de siempre: DamagedHelmet, Fox, corpus y goldens).
  - **>1 primitiva**: el nodo glTF se convierte en grupo con su TRS (y cámara o
    luz si las lleva), y cada primitiva se instancia como un hijo de malla con
    TRS identidad, su geometría y su material, en orden de primitiva glTF.
    `ImportedNode.primitive_count` expone el número de primitivas y
    `ImportedScene.primitive_node(out, ni, k)` resuelve el `NodeId` de la
    primitiva `k`.
  - `out.nodes` sigue indexado por índice de nodo glTF, así que los `joints`
    del skin y los `target_node` de los canales de animación apuntan al mismo
    nodo `Scene`. Los pesos de morph se registran en cada hijo con
    `morph_targets > 0` (en mallas de una primitiva se mantienen en el nodo).
- Materiales PBR: los seis `MapSlot`, `baseColorFactor`, `metallicFactor`,
  `roughnessFactor`, `emissiveFactor`, `alphaMode`/`alphaCutoff`, `doubleSided`,
  `normalTexture.scale`, `occlusionTexture.strength` y extensiones (abajo).
- Luces: `KHR_lights_punctual` (`directional`, `point`, `spot`); cámaras:
  `KHR_camera_perspective`.
- Nodos: `translation`, `rotation`, `scale`, jerarquía compuesta a matrices
  de mundo; skins (`joints`, `inverseBindMatrices`, `JOINTS_0`, `WEIGHTS_0`),
  morph targets y animaciones (`STEP`, `LINEAR`, `CUBICSPLINE`, `weights`).
- **Imágenes**: `Gltf.images` / `ImportedScene.images` conservan los bytes
  codificados; `import_gltf` decodifica PNG/JPEG a RGBA8 con
  `image.decode_into` (`decode_rgba8_image`) y los escribe en `ResourceStore`
  con formato sRGB/lineal según el slot. `import_gltf_with_codecs` acepta
  píxeles KTX2 transcodeados por el host; si la imagen no se decodifica se
  mantiene el fallback codificado y se emite un diagnóstico (`B3D-0065`).

Salida: `Gltf` y `ImportedScene` (escena, geometrías, materiales,
`material_ext`, `pbr_ext`, `pbr_ext_v2`, texturas, `primitives`, `nodes`,
`skeletons`, `skin_ids`, `clips`, `cameras`, `lights`, `morph_targets`,
`diagnostics`, `content_hash`).

## Extensiones de material aplicadas

Decodificadas en `decode.blood` y transferidas en `import_materials`:

| Extensión | Destino |
|---|---|
| `KHR_materials_unlit` | `Material.kind = Unlit` |
| `KHR_materials_emissive_strength` | `Material.emissive` escalado; `pbr_ext`, `pbr_ext_v2` |
| `KHR_materials_clearcoat` | `MaterialExt`, `pbr_ext`, `pbr_ext_v2` |
| `KHR_materials_sheen` | `pbr_ext` (incl. `sheen_color`), `pbr_ext_v2` |
| `KHR_materials_transmission` | `MaterialExt`, `pbr_ext`, `pbr_ext_v2` |
| `KHR_materials_ior` | `MaterialExt`, `pbr_ext`, `pbr_ext_v2` |
| `KHR_materials_anisotropy` | `pbr_ext`, `pbr_ext_v2` |
| `KHR_materials_volume` | `MaterialExt`, `pbr_ext`, `pbr_ext_v2` |
| `KHR_materials_iridescence` | `MaterialExt`, `pbr_ext` |
| `KHR_materials_specular` | `pbr_ext` |
| `KHR_materials_alpha`, `KHR_texture_transform` | `MapSlot.Alpha`, `pbr_ext`, `pbr_ext_v2` |

Los factores se acotan a los rangos de `MaterialExtV2.validate` mediante
`pbr_ext_from_gltf`, `pbr_ext_with_layers` y `clamp_pbr_ext`. Sin extensiones,
`pbr_ext_v2` queda en `MaterialExtV2.default()` (DamagedHelmet y Fox).

## Reglas

1. Un fichero que no encaja se **rechaza** con `GltfError` y su código `B3D`;
   nunca se produce una malla silenciosamente incorrecta.
2. Los rangos se validan contra el BIN (`AccessorOutOfRange`), tanto a nivel de
   `bufferView` como por elemento (`count`/`stride`/`width`).
3. El orden de instanciación es determinista: orden de recorrido padre-primero
   de `node_order`, y primitivas en orden creciente de `mesh.primitives`.

## Corpus

`corpus/grid.glb` lo genera `tools/gen-glb.py` (300 cubos en rejilla, 14,5 KB).
`corpus/skinned.glb` lo genera `tools/gen-skinned-glb.py` (2 huesos, morph y
clip). `corpus/multi_primitives.glb` y `corpus/multi_skinned.glb` los genera
`corpus/gen_multi_prim.py` (2 primitivas con materiales rojo/azul y TRS;
2 primitivas skinadas con morph y clip). Todos son reproducibles sin red y se
versionan. Regenerar:

```sh
python3 tools/gen-glb.py pkg/blood3d/loaders/gltf/corpus/grid.glb 300 20
python3 tools/gen-skinned-glb.py pkg/blood3d/loaders/gltf/corpus/skinned.glb
python3 pkg/blood3d/loaders/gltf/corpus/gen_multi_prim.py
```

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/loaders/gltf
blood test pkg/blood3d/loaders/io
```

## Deuda conocida

- **Canales `weights` en multi-primitiva:** apuntan al nodo glTF (grupo); el
  runtime de animación debe propagar los pesos muestreados a los hijos con
  morph targets. Los canales TRS de joints y nodos no se ven afectados.
- `emissive_strength` ya está horneado en `Material.emissive` (v1) y además
  consta como factor en `pbr_ext`/`pbr_ext_v2`; un consumidor C2 que multiplique
  `mat.emissive * ext.emissive_strength` debe evitar el doble escalado.
- `KHR_texture_transform` solo alimenta `pbr_ext_v2` desde `baseColorTexture`
  (`uv_transforms[0]`); los transform de los otros cinco slots se decodifican
  en `Material.uv_transforms[6]` pero no tienen campo propio en `MaterialExtV2`.
- `sheen_color`, `iridescence` y `specular_factor` viven en `pbr_ext` (no hay
  campos en `MaterialExtV2`); las texturas de las extensiones PBR
  (`clearcoatTexture`, `sheenColorTexture`, `transmissionTexture`,
  `anisotropyTexture`, `specularTexture`, `thicknessTexture`,
  `iridescenceTexture`) no se enlazan a `MapSlot`.
- `KHR_draco` requiere `bindings.draco`, `EXT_meshopt_compression` requiere
  códec externo y KTX2 exige píxeles transcodeados por el host (`B3D-0063/64`).
  `KHR_materials_variants` y `EXT_mesh_gpu_instancing` tienen helpers de
  decodificación, pero aún no se integran en `ImportedScene`.
- `draco.blood`: `parse_draco_header`, `decode_draco_header` y `DracoBinding`;
  el códec C++ queda fuera del wasm (`B3D-0063`, LD-04).
