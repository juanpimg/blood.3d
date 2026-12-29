# AGENTS · render.pt.gpu

GPU path tracer (WebGPU compute) para cherry.3d. Prototipo mínimo.

## Archivos

- `pt_gpu.blood`: `PtGpuParams` + defaults.
- `bench/browser/pt-gpu.wgsl`: compute shader WebGPU.
- `bench/browser/pt-gpu.html`: página de prueba.

## Verificación

Verificado en Chrome 159 (WebGPU disponible): `bench/browser/pt-gpu.html` carga,
ejecuta el compute shader y reporta `GPU PT done, SPP=4` sin errores de consola.
Shader WGSL compila y produce output. Evidencia: screenshot guardado por la
sesión.
