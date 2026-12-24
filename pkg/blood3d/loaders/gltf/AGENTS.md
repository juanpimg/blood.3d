# AGENTS · blood3d.loaders.gltf

Cargador glTF 2.0 (GLB) en Blood puro, sin FFI.

## Qué soporta

- Contenedor **GLB**: magia, versión, chunks JSON y BIN.
- Accessors: `POSITION`, `NORMAL`, `TEXCOORD_0` (float32), índices `u16`/`u32`,
  con `byteOffset` y `byteStride` (datos interleaved).
- Materiales: `baseColorFactor`, `metallicFactor`, `roughnessFactor` y
  `KHR_materials_unlit`.
- Luces: `KHR_lights_punctual` (`directional`, `point`, `spot`).
- Nodos: `translation`, `rotation`, `scale`, aplanados a matrices de mundo.

Salida: `Gltf { primitives, materials, lights, draws, light_dir }` con los
vértices ya interleaved a ocho `f32` (posición, normal, UV), que es el layout
que consume el camino GPU.

## Reglas

1. Un fichero que no encaja se **rechaza** con `GltfError` y su código `B3D`;
   nunca se produce una malla silenciosamente incorrecta.
2. Los rangos se validan contra el BIN (`AccessorOutOfRange`), así un GLB
   truncado no lee memoria fuera del chunk.
3. El chunk JSON se recorta de su padding (espacios o NULs) antes del decode
   estricto de RFC 8259.

## Corpus

`corpus/grid.glb` lo genera `tools/gen-glb.py` (300 cubos en rejilla, 14,5 KB).
Es reproducible sin red y se versiona. Regenerar:

```sh
python3 tools/gen-glb.py pkg/blood3d/loaders/gltf/corpus/grid.glb 300 20
```

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/loaders/gltf
```

## Deuda conocida

- **Solo la primera primitiva** de cada malla (el corpus tiene una; un asset
  real tendrá varias).
- **Sin jerarquía**: `node_world` usa el TRS local. Componer padres es el
  siguiente paso.
- **Sin texturas**: no se leen `images`, `textures` ni `samplers`; falta el
  decode de PNG (`pkg/image`) y todavía no hay UVs con sampler en el camino GPU.
- **Sin sparse accessors** ni `KHR_draco`/`meshopt`.
