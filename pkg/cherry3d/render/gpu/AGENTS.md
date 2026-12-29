# AGENTS · cherry3d.render.gpu

Backend GPU de cherry.3d: el espejo de una escena en el dispositivo y el plan de
comandos de un frame.

## Por qué está partido así

`FrameRecording` es un **plan**, no una llamada al driver. Se construye desde
una `RenderList` sin tocar un device, así que un test verifica la secuencia de
draws, los switches de pipeline y los bytes subidos **en una máquina sin GPU**.
El host (WebGPU, nativo) replaya ese plan.

Esa separación es lo que permite que el mismo camino de código se verifique en
CI y que la comparación con three.js se pueda hacer en hardware modesto.

## Piezas

- `Limits`: techos del dispositivo (256 MiB por buffer, 8192 texels, 4096 draws).
- `GpuResources`: buffers, texturas y pipelines con su revisión. Nada de caché
  escondida: se pasa `mut` explícitamente.
- `PipelineKey`: **clave por valor** (`shader`, `layout`, `blend`, `cull`) en
  lugar del mapa de strings de programas de three.js. La misma clave devuelve
  el mismo handle; `GpuResources` mantiene un índice lateral O(1) que conserva
  exactamente el orden de creación y los ids 0-based.
- `record(...)`: traduce la lista ordenada a draws, cuenta switches y solo
  sube geometría cuando cambia `structural_revision`. `bytes_uploaded` cuenta
  cada `geometry.index` **una sola vez por revisión** (con el `index_count * 4`
  del primer draw de esa geometría), no una vez por draw; la subida de vértices
  la contabiliza el espejo de geometría.
- `FrameRecording.emit_commands(...)`: emite el stream `GpuCommand`
  (`BindPipeline`, `BindGeometry`, `DrawIndexed`) deduplicando estado
  redundante para WebGL2/WebGPU con IDs de Blood.
- `pass_graph.blood`: `PassGraph` declarativo con orden topológico determinista
  (validando auto-bucles y conflictos WAW; `PassGraphError.Cycle` =
  `B3D-0051`), `RenderTargetDesc`, `TonemapKind`
  (`Linear`, `Reinhard`, `Aces`, `Neutral`, `Agx`), `bloom_extract`, sRGB y BRDF
  PBR Cook-Torrance (`ndf_ggx`, `geom_smith`, `fresnel_schlick`,
  `pbr_direct_radiance`).
- `GpuRenderError`: códigos `B3D-0033..0036`.

## Invariantes

1. Un recurso que supera `Limits` se **rechaza** (`Option.None`), nunca se
   recorta en silencio.
2. `record` **no** reordena: hereda el orden determinista de `RenderList`.
3. Geometría: una subida por `structural_revision` y por `geometry.index`;
   mover un nodo o compartir geometría entre draws no sube nada extra.
4. `close()` libera todo y devuelve los bytes liberados.
5. Las pruebas de `Gpu.Sim` dejan **0 handles vivos** incluso con fallo inyectado.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/render/gpu
```

## Deuda conocida

- El replay real a WebGPU (`ui.web` + `js/webgpu.js`) y el host nativo llegan
  con M13; hoy el plan se verifica contra `Gpu.Sim`.
- Sin depth-only pass ni MRT: `pkg/gpu` 0.0.19 no los expone (ver
  `docs/gpu-contract.md`).

- `webgpu.blood`: `WebGpuAdapter`, `WebGpuPassDesc` y `WebGpuBackend.encode`
  producen una cinta de comandos validada contra límites del adaptador (R-03):
  los datos de índices e instancias (`WEBGPU_INSTANCE_STRIDE_BYTES`) se
  acotan por `maxBufferSize`, no por `maxStorageBuffersPerShaderStage`.
  La ejecución en GPU real requiere hardware; el planner se verifica sin él.
