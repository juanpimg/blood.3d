# AGENTS · blood3d.loaders.gltf

Cargador glTF 2.0 (GLB) en Blood puro, sin FFI ni `std.sys` en código de
producción: solo procesa bytes ya en memoria (`decode`). El streaming desde
fichero (`decode_file`, ventana deslizante de 1 MiB) vive en
`blood3d.loaders.io`, que depende de este paquete y reutiliza sus helpers
`pub` de validación de accessors; **esta dirección es la única permitida**,
sin dependencia de vuelta (ni en `test_deps`).

## Qué soporta

- Contenedor **GLB**: magia, versión, chunks JSON y BIN.
- Accessors: `POSITION`, `NORMAL`, `TEXCOORD_0` (float32), índices `u16`/`u32`,
  con `byteOffset` y `byteStride` (datos interleaved).
- Materiales: `baseColorFactor`, `metallicFactor`, `roughnessFactor` y
  `KHR_materials_unlit`.
- Luces: `KHR_lights_punctual` (`directional`, `point`, `spot`).
- Nodos: `translation`, `rotation`, `scale`, jerarquía compuesta a matrices de mundo.
- Texturas embebidas: entregadas como `ImageBytes` (bytes PNG/JPEG sin decodificar
  para que el navegador use `createImageBitmap`, manteniendo el wasm en ~72 KB brotli).
- Skins (`joints`, `inverseBindMatrices`, `JOINTS_0`, `WEIGHTS_0`), morph targets
  (`targets` + `mesh_weights`) y animaciones (`STEP`, `LINEAR`, `CUBICSPLINE`,
  incluyendo `weights`).

Salida: `Gltf { primitives, materials, lights, draws, light_dir, images, skins,
animations, mesh_weights }` con validación estricta de rangos en accessors.

## Reglas

1. Un fichero que no encaja se **rechaza** con `GltfError` y su código `B3D`;
   nunca se produce una malla silenciosamente incorrecta.
2. Los rangos se validan contra el BIN (`AccessorOutOfRange`), tanto a nivel de
   `bufferView` como por elemento (`count`/`stride`/`width`).
3. El chunk JSON se recorta de su padding (espacios o NULs) antes del decode
   estricto de RFC 8259.

## Corpus

`corpus/grid.glb` lo genera `tools/gen-glb.py` (300 cubos en rejilla, 14,5 KB).
`corpus/skinned.glb` lo genera `tools/gen-skinned-glb.py` (2 huesos, morph target y clip).
Ambos son reproducibles sin red y se versionan. Regenerar:

```sh
python3 tools/gen-glb.py pkg/blood3d/loaders/gltf/corpus/grid.glb 300 20
python3 tools/gen-skinned-glb.py pkg/blood3d/loaders/gltf/corpus/skinned.glb
```

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/loaders/gltf
blood test pkg/blood3d/loaders/io
```

## Deuda conocida

- **Solo la primera primitiva** de cada malla.
- **Sin `KHR_texture_transform` / `KHR_materials_emissive_strength`** todavía.
- Sparse accessors validados en todos los tipos de componente; `KHR_draco` requiere `bindings.draco`, `meshopt` se decodifica en el núcleo.

- `draco.blood`: `parse_draco_header`, `decode_draco_header` y `DracoBinding`;
  el códec C++ queda fuera del wasm (`B3D-0063`, LD-04).
