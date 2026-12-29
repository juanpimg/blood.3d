# AGENTS · cherry3d.loaders.io

Decoder GLB **streaming desde disco** en Blood puro: `std.sys.Fs` / `std.os.Fd`,
sin FFI nativa ni `ui`. Único paquete bajo `loaders/*` autorizado a nombrar
`std.sys` en código de producción (frontera de `AGENTS.md` raíz).

## Frontera y dependencias

- Depende de `cherry3d.loaders.gltf` (tipos `Gltf`, `GltfError`, `Raw*`,
  `Range`, `GlbChunks`, `Primitive`, `SkinData`, `AnimClipData`, ... y helpers
  `pub` de validación de accessors/decode compartidos). **Nunca al revés**:
  `cherry3d.loaders.gltf` no depende de este paquete ni en `test_deps`.
- Toda llamada a símbolos de glTF se califica con `cherry3d.loaders.gltf.*`.
- `Math` (`math.Mat4`) y `std` según la API de 0.0.19.

## Invariantes

1. `decode_file(path) -> Gltf needs { std.sys.Fs } fails { GltfError }` abre el
   fichero y cierra el descriptor tanto en éxito como en fallo
   (`std.sys.Fs.close_quiet`).
2. Solo se materializan el chunk JSON (≤ `STREAM_MAX_JSON` = 16 MiB) y una
   ventana deslizante de `STREAM_WINDOW` = 1 MiB sobre el chunk BIN (`Win`);
   nunca se carga el BIN completo en memoria.
3. La validación y los códigos `B3D-*` son idénticos a los de
   `cherry3d.loaders.gltf.decode`: se reutilizan `span_of_len`, `check_stride`,
   `check_span_fit`, `sparse_block_len`, `sparse_index_check` y
   `check_prim_structure`, con los mismos errores `GltfError`.
4. Sin globales mutables, sin cachés ocultas y sin reloj ni aleatoriedad:
   determinismo bit-exacto frente al decoder en memoria.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test pkg/cherry3d/loaders/io pkg/cherry3d/loaders/gltf examples/asset-peak
blood run asset_peak.main -- pkg/cherry3d/loaders/gltf/corpus/grid.glb
```

`stream_tests.blood` cubre `grid.glb` y `skinned.glb` frente a `decode`,
accesores que cruzan ventanas de 1 MiB, `byteStride`, sparse overrides,
cabeceras malformadas, ficheros truncados y los hallazgos `audit-2/3/5`.
