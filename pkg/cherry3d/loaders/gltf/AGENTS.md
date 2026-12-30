# AGENTS · cherry3d.loaders.gltf

Cargador glTF 2.0 (GLB) en Blood puro, sin FFI ni `std.sys` en código de
producción: solo procesa bytes ya en memoria (`decode`). El streaming desde
fichero (`decode_file`, ventana deslizante de 1 MiB) vive en
`cherry3d.loaders.io`, que depende de este paquete y reutiliza sus helpers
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
  con formato sRGB/lineal según el slot. `KHR_texture_basisu` se resuelve en
  `resolve_tex_ref` como fuente preferente de la textura; `import_gltf_with_codecs`
  acepta píxeles KTX2 transcodeados por el host; si la imagen no se decodifica
  se mantiene el fallback codificado y se emite un diagnóstico (`C3D-0065`).
- **Draco**: `DracoDecoded` incluye `joints`/`weights` opcionales y
  `decode_with_draco(bytes, decoded)` construye primitivas ya decodificadas por
  el host (misma API de `expand_draco_glb` para el flujo offline).

Salida: `Gltf` y `ImportedScene` (escena, geometrías, materiales, `pbr_ext_v2`,
texturas, `primitives`, `nodes`, `skeletons`, `skin_ids`, `clips`, `cameras`,
`lights`, `morph_targets`, `diagnostics`, `content_hash`).

## Mapa del importador de escena

El importador se reparte en cuatro ficheros del mismo namespace
(`cherry3d.loaders.gltf`), preservando la API pública y el orden de operaciones:

| Fichero | Contenido |
|---|---|
| `scene_import.blood` | tipos de resultado (`ImportOptions`, `ImportedScene`, `ImportedNode`, `ImportedPrimitive`, `ImportedSkeleton`, `ImportedCamera`, `ImportedLight`, `ImportedTexture`), `content_hash_of`, entradas `import_gltf*` y orquestación (`import_gltf_inner`, `report_extensions`), además de `clamp01`/`finite_or`. |
| `scene_import_materials.blood` | dimensiones y decodificación de imágenes, `texture_for`, `import_textures`, `map_of` e `import_materials`. |
| `scene_import_geometry.blood` | `import_layout`, `write_u16_le`, `derive_normals`, `draco_flags` e `import_geometries`. |
| `scene_import_hierarchy.blood` | `camera_params`, `light_params`, `node_order`, `node_trs`, `scene_light_of`, `import_hierarchy` e `ImportedScene.primitive_node`. |

Los helpers `fn` son privados al paquete y se comparten entre ficheros hermanos
sin re-exportaciones; cada fichero de producción permanece por debajo de 600 LOC.

## Extensiones de material aplicadas

El decode y el parseo JSON se reparten en pares del mismo namespace
(`cherry3d.loaders.gltf`), sin cambiar la API ni el orden de operaciones:
`decode.blood` (entradas, materiales, luces, nodos) + `decode_readers.blood`
(lectura de skins, animaciones, validación de accessors, imágenes y URI), y
`raw_json.blood` (helpers de campo) + `raw_json_doc.blood` (lectores de doc y
`j_decode_raw_doc`). Los helpers `fn` privados se comparten entre ficheros
hermanos sin re-exportaciones.

Decodificadas en `decode.blood` y transferidas en `import_materials` a la
**única representación PBR** `cherry3d.material.MaterialExtV2` (17 campos,
`ImportedScene.pbr_ext_v2` en orden de material), acotada con `clamp_pbr_ext`:

| Extensión | Destino |
|---|---|
| `KHR_materials_unlit` | `Material.kind = Unlit` |
| `KHR_materials_emissive_strength` | `Material.emissive` escalado una vez; `MaterialExtV2.emissive_strength = 1.0` |
| `KHR_materials_clearcoat` | `MaterialExtV2.clearcoat`, `clearcoat_roughness` |
| `KHR_materials_sheen` | `MaterialExtV2.sheen`, `sheen_roughness` |
| `KHR_materials_transmission` | `MaterialExtV2.transmission` |
| `KHR_materials_ior` | `MaterialExtV2.ior` |
| `KHR_materials_anisotropy` | `MaterialExtV2.anisotropy`, `anisotropy_rotation` |
| `KHR_materials_volume` | `MaterialExtV2.attenuation_color`, `attenuation_distance` |
| `KHR_materials_alpha`, `KHR_texture_transform` | `MapSlot.Alpha`, `MaterialExtV2.uv_offset/uv_scale/uv_rotation/uv_set` (baseColor) |

`normalTexture.scale` y `occlusionTexture.strength` alimentan
`MaterialExtV2.normal_scale` y `occlusion_strength`. Sin extensiones,
`pbr_ext_v2` queda en `MaterialExtV2.default()` (DamagedHelmet y Fox).
`iridescence` y `specular_factor` permanecen en el IR `Gltf.Material` (paridad
de decodificación) pero no tienen campo en el contrato C2.

## Reglas

1. Un fichero que no encaja se **rechaza** con `GltfError` y su código `C3D`;
   nunca se produce una malla silenciosamente incorrecta.
2. Los rangos se validan contra el BIN (`AccessorOutOfRange`), tanto a nivel de
   `bufferView` como por elemento (`count`/`stride`/`width`).
3. El orden de instanciación es determinista: orden de recorrido padre-primero
   de `node_order`, y primitivas en orden creciente de `mesh.primitives`.
4. **Bobinado:** el importador conserva los índices en orden glTF 2.0 (cara
   frontal CCW en mundo Y-up diestro, `cross(p1-p0, p2-p0)` hacia el exterior);
   `derive_normals` y `compute_tangents` se calculan sobre ese mismo orden para
   que las normales derivadas apunten hacia fuera. La inversión de signo al
   proyectar a ventana Y-abajo la resuelve `render.cpu` con `Winding.Cw` en
   `render_scene_v2`, no el importador.

## Corpus

`corpus/grid.glb` lo genera `tools/gen-glb.py` (300 cubos en rejilla, 14,5 KB).
`corpus/skinned.glb` lo genera `tools/gen-skinned-glb.py` (2 huesos, morph y
clip). `corpus/multi_primitives.glb` y `corpus/multi_skinned.glb` los genera
`corpus/gen_multi_prim.py` (2 primitivas con materiales rojo/azul y TRS;
2 primitivas skinadas con morph y clip). Todos son reproducibles sin red y se
versionan. Regenerar:

```sh
python3 tools/gen-glb.py pkg/cherry3d/loaders/gltf/corpus/grid.glb 300 20
python3 tools/gen-skinned-glb.py pkg/cherry3d/loaders/gltf/corpus/skinned.glb
python3 pkg/cherry3d/loaders/gltf/corpus/gen_multi_prim.py
```

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/loaders/gltf
blood test pkg/cherry3d/loaders/io
```

## Deuda conocida

- **Canales `weights` en multi-primitiva:** apuntan al nodo glTF (grupo); el
  runtime de animación debe propagar los pesos muestreados a los hijos con
  morph targets. Los canales TRS de joints y nodos no se ven afectados.
- `KHR_texture_transform` solo alimenta `MaterialExtV2` desde `baseColorTexture`
  (`uv_transforms[0]`); los transform de los otros cinco slots se decodifican
  en `Gltf.Material.uv_transforms[6]` pero no tienen campo propio en V2.
- `sheen_color`, `iridescence` y `specular_factor` viven solo en el IR
  `Gltf.Material`; las texturas de las extensiones PBR (`clearcoatTexture`,
  `sheenColorTexture`, `transmissionTexture`, `anisotropyTexture`,
  `specularTexture`, `thicknessTexture`, `iridescenceTexture`) no se enlazan
  a `MapSlot`.
- `KHR_draco` requiere el códec externo (nativo `bindings.draco` o sidecar
  wasm del SDK web), `EXT_meshopt_compression` requiere códec externo y KTX2
  exige píxeles transcodeados por el host (`C3D-0063/64`; en web los códigos
  de datos corruptos son `C3D-0081/82`). `KHR_materials_variants` y
  `EXT_mesh_gpu_instancing` tienen helpers de decodificación, pero aún no se
  integran en `ImportedScene`.
- `draco.blood`: `parse_draco_header`, `decode_draco_header` y `DracoBinding`;
  el códec C++ queda fuera del wasm (`C3D-0063`, LD-04).
