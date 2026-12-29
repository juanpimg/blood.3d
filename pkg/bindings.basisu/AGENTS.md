# AGENTS · bindings.basisu

Integración real con Khronos KTX-Software 4.4.2 (`ktx`), que incluye el
transcodificador Basis Universal (ETC1S/BasisLZ y UASTC) y Zstd. El binario
vive fuera del workspace y del bundle wasm: `cherry3d.loaders.textures` y
`cherry3d.loaders.gltf` siguen sin nombrar `std.sys`; este paquete declara
`needs { std.sys.Env, std.sys.Fs, std.sys.Process }`.

## Habilitar el códec

```sh
tools/fetch-codecs.sh                 # extrae ktx/toktx en CHERRY3D_CODEC_DIR
export CHERRY3D_CODEC_DIR=/tmp/opencode/codecs
export CHERRY3D_BASISU_CODEC="$CHERRY3D_CODEC_DIR/ktx"   # opcional
```

`tools/fetch-codecs.sh` fija `KTX-Software-4.4.2-Linux-x86_64.tar.bz2`
(`sha256 a8781bad05f9624edbf910b7f258cd0a4ba7d3e63b49ecc0a0ab440bf6a0a245`).
Sin el binario, `codec_path()` devuelve `.None` y los tests emiten
`SKIP bindings.basisu: ...`; `load_image` conserva el payload `Compressed`.

## Flujo desde el host

1. `bindings.basisu::transcode_ktx2(bytes)` (con `provide { std.sys.Host }`)
   llama a `ktx extract --raw --transcode rgba8 --stdout` y devuelve
   `cherry3d.loaders.textures.TranscodedKtx2.Rgba8`, o `Rgba16F` para KTX2
   `VK_FORMAT_R16G16B16A16_SFLOAT` sin supercomprimir.
2. `load_transcoded_ktx2` valida el tamaño contra la cabecera KTX2.
3. `cherry3d.loaders.gltf.import_gltf_with_codecs` escribe los píxeles reales
   en `ResourceStore` y conserva los bytes codificados en `ImportedScene.images[]`.

Los ficheros temporales se nombran con BLAKE3 del KTX2 y
`std.sys.Fs.temp_seed` (sin reloj ni RNG en la lógica; nombre exclusivo para
ejecución concurrente).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/bindings.basisu
```
