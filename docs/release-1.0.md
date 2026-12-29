# Checklist de Release 1.0 · cherry.3d (M28)

Cada punto de esta checklist enlaza con una puerta ejecutable del repositorio (`tools/ai-gates.sh`, `tools/parity/check.sh`, `tools/check-docs.sh`).

| # | Requisito | Puerta / Evidencia | Estado actual |
|---|---|---|---|
| 1 | Typecheck y ownership en todo el workspace | `tools/ai-gates.sh check` (`blood check`) | Verde |
| 2 | Cero globales mutables en el núcleo | `tools/no-mutable-globals.sh` | Verde |
| 3 | Cero hallazgos de lint en paquetes propios | `blood lint pkg/cherry3d/*` | Verde |
| 4 | Goldens bit-exactos en `--dev`, `--release`, `--guard` | `tools/ai-gates.sh goldens` (18/18) | Verde |
| 5 | Documentación `///` al 100 % y presupuestos de contexto | `tools/check-docs.sh` (48 paquetes, 75 B3D) | Verde |
| 6 | Partición de paridad sin duplicados ni filas perdidas | `tools/parity/check.sh` (318 familias) | Verde |
| 7 | Presupuestos de tamaño wasm (`B-WASM-*`) | `tools/size-check.sh dist/wasm-smoke.wasm` | Verde (`clang-19` / CI) |
| 8 | Catálogo de ejemplos ejecutable | `examples/run.sh --all-native` | Verde |
| 9 | Backend WebGPU real + matriz multi-navegador | `bench/browser/webgpu-replay.html` + `tools/measure-gpu-budgets.sh` | Verde en NVIDIA RTX 4060 / Iris Xe; matriz multi-navegador queda como ampliación |
| 10 | Codecs C++ externos (`bindings.draco`, `basisu`) | Aislados en FFI opcional (`B3D-0063`) | Guardado tipado en M19 |
