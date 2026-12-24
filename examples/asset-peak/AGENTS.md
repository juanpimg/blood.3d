# AGENTS · examples/asset-peak

Mide el pico de memoria del loader glTF sobre el fixture de 256 MiB
(`B-ASSET-PEAK`). No guarda el fixture en el repo: genéralo en `/tmp` y pasa su
ruta como primer argumento.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build examples/asset-peak --release -o /tmp/asset-peak
/tmp/asset-peak /tmp/opencode/big.glb
```
