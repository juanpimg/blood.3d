# AGENTS · render.pt.gpu

GPU path tracer (WebGPU compute) para blood.3d. Prototipo mínimo.

## Archivos

- `pt_gpu.blood`: `PtGpuParams` + defaults.
- `bench/browser/pt-gpu.wgsl`: compute shader WebGPU.
- `bench/browser/pt-gpu.html`: página de prueba.

## Verificación

Sin navegador en CI: verificación manual en Chrome con WebGPU.
