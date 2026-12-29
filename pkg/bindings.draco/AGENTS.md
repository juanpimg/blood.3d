# AGENTS · bindings.draco

Integración real con el decodificador oficial de Google Draco (`draco_decoder`
1.5.9). El binario vive fuera del workspace y del bundle wasm: el núcleo
`cherry3d.loaders.gltf` sigue sin nombrar `std.sys`, y este paquete declara
`needs { std.sys.Env, std.sys.Fs, std.sys.Process }`.

## Habilitar el códec

```sh
tools/fetch-codecs.sh                 # descarga y compila en CHERRY3D_CODEC_DIR
export CHERRY3D_CODEC_DIR=/tmp/opencode/codecs
export CHERRY3D_DRACO_CODEC="$CHERRY3D_CODEC_DIR/draco_decoder"   # opcional
```

`tools/fetch-codecs.sh` fija el tarball `google/draco` 1.5.9
(`sha256 5b84e0e212ccc7b03ace681760a65a66fe2481a5f54df65154cfc8f0cbb87148`)
y compila `draco_decoder` / `draco_encoder` con cmake. Sin el binario,
`codec_path()` devuelve `.None` y los tests emiten `SKIP bindings.draco: ...`
con `C3D-0063` en el importador; nunca fingen decodificación.

## Flujo desde el host

1. `bindings.draco::decode_glb(bytes)` (con `provide { std.sys.Host }`) extrae
   los bitstreams de `KHR_draco_mesh_compression` y los decodifica a
   `cherry3d.loaders.gltf.DracoDecoded` (vértices, normales, UV e índices).
2. `cherry3d.loaders.gltf.import_gltf_with_draco` / `import_gltf_with_codecs`
   reescribe el GLB a atributos sin comprimir y construye `ImportedScene`.

Los ficheros temporales se nombran con BLAKE3 del bitstream y
`std.sys.Fs.temp_seed` (sin reloj ni RNG en la lógica; nombre exclusivo para
ejecución concurrente).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/bindings.draco
```
