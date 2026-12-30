# AGENTS · cherry3d.host.web.wgpu

Servicio WebGPU ejecutable desde wasm32 contra un adaptador real.

## Piezas

- `Wgpu` (`extern service`, 18 imports `wgpu_*`): una función por necesidad del
  replay, implementada en `bench/browser/wgpu-host.js` con la API real de
  WebGPU. Handles `u32` 1-based (0 = fallo); slices `(ptr, len)` en elementos;
  `frame_time_ns` devuelve `u64` (`BigInt` en JS).
- `tape.blood`: constantes de uso de buffers, shaders WGSL (`WGSL_LIT`,
  `WGSL_LIT_INSTANCED`, `WGSL_SOLID`), `WgpuDeviceInfo` y `parse_device_info`,
  `WgpuFrame`/`WgpuBindings`/`count_tape` y `replay` sobre `GpuCommand`.
- `pbr.blood`: layout `WgpuPbrLayout`, empaquetado UBO y validación de
  bindings; `pbr_wgsl.blood`: literales WGSL de producción (`WGSL_PBR_VS`,
  `WGSL_PBR_FS`, `WGSL_SHADOW_VS`, `WGSL_POST_VS` y posteriores). Ambos
  comparten namespace; las constantes WGSL son la única fuente de
  `bench/browser/shaders.js` (regenerar con
  `python3 tools/mcp/cherry3d_mcp.py --emit-shaders`).
- `wgpu_tests.blood`: coherencia ABI ↔ JS, invariantes estáticos del host y
  helpers puros, sin navegador ni GPU.

## ABI

| Import Blood | API WebGPU / semántica |
|---|---|
| `create_session(w,h) -> u32` | `requestAdapter`, `requestDevice`, canvas + targets offscreen |
| `destroy_session(s)` | destruye texturas, buffers y cachés |
| `device_info(out) -> u32` | cabecera LE de 24 B + `vendor`, `architecture`, `description` |
| `create_shader(s,id,wgsl) -> u32` | `createShaderModule`, caché por id + contenido |
| `create_pipeline(s,id,shader,stride,inst) -> u32` | `createRenderPipeline`, layouts de 12/24/32 B + slot 1 de 64 B |
| `create_buffer(s,id,usage,data) -> u32` | `createBuffer` + `queue.writeBuffer`; bits 1/2/4/8 |
| `write_buffer(s,buf,off,data) -> u32` | `queue.writeBuffer` in-place |
| `bind_uniform(s,pipe,buf) -> u32` | `createBindGroup` para `@group(0) @binding(0)` |
| `begin_frame(s,r,g,b,a) -> u32` | `pushErrorScope('validation')` + `beginRenderPass` (clear) |
| `bind(s,pipe,vb,ib,inst,bg)` | estado del pass (sin llamadas GPU) |
| `draw(s,count,start,instances)` | `setPipeline`/`setBindGroup`/`setVertexBuffer`/`drawIndexed` |
| `end_frame(s) -> u32` | `end`, `copyTextureToBuffer` si hay readback, `submit` |
| `begin_readback(s) -> u32` | marca el siguiente frame para `copyTextureToBuffer` |
| `read_pixels(s,out) -> u32` | copia el buffer mapeado a memoria wasm y `unmap` |
| `frame_time_ns(s) -> u64` | `timestamp-query` si existe, si no reloj CPU |
| `timer_source(s) -> u32` | `0` = ninguna, `1` = timestamp-query, `2` = CPU |
| `last_error(out) -> u32` | último error de validación/host como UTF-8 |
| `draw_calls(s) -> u32` | draws del último frame |

## Sincronía

WebGPU es asíncrono donde WebGL2 es síncrono: wasm codifica y envía en las
llamadas `begin_frame`/`bind`/`draw`/`end_frame`; la página cede al event loop y
llama a `await host.wgpu_sync(session)` (`onSubmittedWorkDone`, `popErrorScope`,
resolución de timestamps) y `await host.wgpu_readback_ready(session)` antes de
`wgpu_read_pixels`. Sin adaptador, todos los imports devuelven 0 y
`host.error` explica el motivo; nunca se inventan tiempos ni píxeles.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check pkg/cherry3d/host.web.wgpu examples/web-wgpu
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/cherry3d/host.web.wgpu
blood build examples/web-wgpu --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-wgpu.wasm
```

La medición en adaptador real vive en `bench/browser/webgpu-wasm.html`. El
runtime web completo (`js/web/webgpu.js`, `js/web/wgsl/*.wgsl`,
`examples/web-runtime/wgpu*.blood`) añade luces puntuales/focales/cascadas con
atlas de sombras (`wgpu_lights.blood`), draw dirigido por GPU con compute
culling, `drawIndexedIndirect` y Hi-Z temporal (`wgpu_gpu_draw.blood`) y la
cadena completa de post-proceso (`post.wgsl`). En 50 000 objetos (RTX 4060) el
camino GPU-driven da conjunto visible idéntico pero tarda **4,2 ms frente a
1,1 ms** de three.js r188 WebGPURenderer (~3,8× más lento; camino CPU 3,8 ms).

## Modelo físico y deuda de paridad

`WGSL_PBR_FS` usa Smith GGX correlacionada, Fresnel con `f90`, compensación
multiscatter, clearcoat/sheen/transmission/ior/anisotropy e IBL difuso
SH9 + mip coseno prefiltrado. Los parámetros de capas físicas viajan en canales
libres de los UBO congelados (`frame.params.zw`, `env.params.w`,
`frame.camera.w`, `env.ambient.a`) empaquetados por `pack_physical_params`;
los tripletes a cero significan dieléctrico neutro (`ior = 1.5`, sin capas),
por lo que no cambia la ABI ni los tamaños de uniform. `WGSL_TONEMAP_FS` y el
`TM` inline de `wgpu-host.js` replican el AgX de `render/post/tonemap.blood`.
El espejo inline de `wgpu-pbr.html` se mantiene byte a byte con `WGSL_PBR_FS`.

Deuda restante: la transmisión WGSL muestrea el cubemap IBL refractado en vez
de un buffer de escena (no hay binding de transmisión en el layout congelado),
y `pack_physical_params` cuantiza cada factor a 7 bits.
