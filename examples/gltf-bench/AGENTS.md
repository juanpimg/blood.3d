# AGENTS · examples/gltf-bench

Benchmark nativo que mide el decode de `grid.glb` (300 mallas, PNG embebido) y
publica el layout/número de nodos del BVH de la fixture CPU de 1 000 triángulos.
Sus cifras alimentan `B-ASSET-GLTF` y `B-BVH-MEM` (`bench/calibration.md`).

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood run gltf_bench.main
```
