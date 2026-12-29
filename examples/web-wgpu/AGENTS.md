# AGENTS · web-wgpu

Prueba wasm32 del servicio `cherry3d.host.web.wgpu.Wgpu` en adaptador WebGPU real.

## Flujo

1. `bench/browser/webgpu-wasm.html` crea el host con
   `await createWgpuHost(canvas)` (`bench/browser/wgpu-host.js`) e instancia
   `dist/web-wgpu.wasm` con `{ env: host }`.
2. Blood llama a `cherry3d_wgpu_init` → `Wgpu.create_session`, `device_info`,
   `create_shader`, `create_pipeline`, `create_buffer`, `bind_uniform`, y
   devuelve los handles 1-based en un array `u32` junto con el registro de
   información del adaptador.
3. `cherry3d_wgpu_frame` replaya una cinta de un draw sobre un quad iluminado
   (color claro sobre fondo oscuro) mediante `cherry3d.host.web.wgpu.replay`.
4. La página cede al event loop (`await host.wgpu_sync(session)`) y solicita
   `begin_readback` → frame → `wgpu_readback_ready` → `cherry3d_wgpu_read_pixels`
   para contar los píxeles iluminados desde la memoria de wasm.

## Medición

`bench/browser/webgpu-wasm.html` publica `adapter`, `lit_pixels`, `gpu_error`,
`frames`, `p50_ms`, `p95_ms`, `gpu_p50_ms`/`gpu_p95_ms` (timestamp-query si el
adaptador lo ofrece) y `draw_calls`. Sin adaptador publica `adapter: null` y el
motivo, sin inventar cifras.

## Cómo compilar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build examples/web-wgpu --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-wgpu.wasm
```
