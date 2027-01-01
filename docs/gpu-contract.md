# Contrato GPU

> **Nota de vigencia (v0.1.0, Blood 0.0.28):** el cuerpo de este documento es el
> **acta del contrato M0** contra `pkg/gpu` 0.0.19 y se conserva sin reescribir
> como referencia histórica. Hoy los backends reales están en
> `pkg/cherry3d/host.web.gl` (WebGL2) y `pkg/cherry3d/host.web.wgpu` (WebGPU
> desde wasm), con `js/web/webgpu.js` y `js/web/wgsl/*.wgsl`: incluyen PBR/IBL,
> post-proceso completo, primitivas instanciadas, materiales `KHR_materials_*`,
> luces puntuales/focales/direccionales con cascadas y atlas de sombras, y draw
> dirigido por GPU (compute culling + `drawIndexedIndirect` + Hi-Z). Ya **no** es
> cierto que WebGPU carezca de luces o post-proceso; LOD, partículas por compute y SSR son nativas; las
> sondas GI declinan en WebGPU (`WG_NO_EFFECTS`) y vuelven a WebGL2. Estado y
> deudas vigentes en [`state.md`](state.md).

Qué necesita `cherry3d` de la capa GPU, qué ofrece hoy `pkg/gpu` 0.0.19 y qué
hacemos en M0 con cada hueco. La fuente de verdad del "hoy" es el código del
paquete pinneado (`gpu 0.1.0`, tag `v0.0.19`, commit `2d107f137191`), leído con
`blood map --sig pkg/gpu` y contrastado compilando en un paquete de sondeo.

Regla de decisión para M7: cada hueco termina **o** aceptado upstream **o**
cubierto por un wrapper local testeado (`Gpu.Compat`). Nada entra en render sin
una de las dos.

## Firmas de `pkg/gpu` 0.0.19 que `cherry3d` usa ya

Estas son las firmas reales, copiadas de `pkg/gpu/service.blood`,
`pkg/gpu/handles.blood` y `pkg/gpu/layout.blood`. El smoke de M0
(`pkg/cherry3d/testing/gpu_sim_tests.blood`) usa el ciclo de vida; el contrato
fija también las que M1+ consumirá.

```blood
pub service Gpu {
    fn device_gen() -> u64
    fn create_buffer(desc: BufferDesc) -> Buffer fails { Error }
    fn destroy_buffer(move b: Buffer)
    fn write_buffer(mut b: Buffer, offset: u64, bytes: [u8]) fails { Error }
    fn read_buffer(b: Buffer, offset: u64, mut dst: [u8]) -> u64 fails { Error }
    fn create_texture(desc: TextureDesc) -> Texture fails { Error }
    fn destroy_texture(move t: Texture)
    fn begin_encoder() -> Encoder fails { Error }
    fn copy_buffer(mut e: Encoder, src: Buffer, src_off: u64, dst: Buffer, dst_off: u64, len: u64) fails { Error }
    fn copy_buf_to_tex(mut e: Encoder, src: Buffer, src_off: u64, layout: RowLayout, dst: Texture) fails { Error }
    fn copy_tex_to_buf(mut e: Encoder, src: Texture, dst: Buffer, dst_off: u64, layout: RowLayout) fails { Error }
    fn finish(move e: Encoder) -> CommandBuffer fails { Error }
    fn begin_render(move e: Encoder, target: Texture, load: LoadOp, store: StoreOp, clear: ClearColor) -> RenderPass fails { Error }
    fn end_render(move p: RenderPass) -> Encoder fails { Error }
    fn begin_compute(move e: Encoder) -> ComputePass fails { Error }
    fn dispatch(mut p: ComputePass, x: u32, y: u32, z: u32) fails { Error }
    fn end_compute(move p: ComputePass) -> Encoder fails { Error }
    fn submit(move cmd: CommandBuffer) -> Fence fails { Error }
    fn poll_fence(fence: Fence) -> bool
    fn wait_fence(fence: Fence) fails { Error }
}

pub struct BufferDesc { pub size: u64, pub usage: BufferUsage, pub memory: MemoryHint = .DevicePrivate }
pub struct TextureDesc {
    pub width: u32, pub height: u32, pub format: TextureFormat, pub usage: TextureUsage,
    pub memory: MemoryHint = .DevicePrivate, pub mip_levels: u32 = 1u32, pub samples: u32 = 1u32,
}
pub struct RowLayout { /* width, height, bytes_per_pixel, row_align */ }
pub struct ClearColor { pub r: f32 = 0.0f32, pub g: f32 = 0.0f32, pub b: f32 = 0.0f32, pub a: f32 = 1.0f32 }
pub enum LoadOp { Load, Clear }
pub enum StoreOp { Store, Discard }
pub enum CompareOp { Never, Less, Equal, LessEqual, Greater, NotEqual, GreaterEqual, Always }
```

`RowLayout.new(width, height, bytes_per_pixel, row_align) -> Option<RowLayout>` y
`RowLayout.total_bytes(l) -> u64` son el camino para `copy_buf_to_tex` /
`copy_tex_to_buf`: el padding de fila se declara, no se adivina.

## Los 16 puntos del contrato

Estado de `pkg/gpu` 0.0.19: **sí**, **parcial** o **no**. "Firma propuesta" es
lo que pediríamos upstream; `Gpu.Compat` solo modela lo que se puede modelar sin
poseer recursos.

| Necesidad | Firma propuesta | pkg/gpu 0.0.19 | Decisión M0 |
|---|---|---|---|
| Pass depth-only | `fn begin_render(move e: Encoder, attachments: RenderAttachments, load: LoadOp, store: StoreOp, clear: ClearColor) -> RenderPass fails { Error }` con `struct RenderAttachments { pub colors: [Texture], pub depth: Option<Texture> }` | **parcial**: `begin_render` recibe un único `target: Texture`; el Sim rechaza targets de profundidad | stub en `Gpu.Compat` (`BeginRender { colors: 0, depth: true }`) + upstream ask |
| Vista del aspecto de profundidad | `fn create_texture_view(t: Texture, desc: TextureViewDesc) -> TextureView fails { Error }` con `TextureViewDesc { aspect: TextureAspect, dimension: ViewDimension, base_mip: u32, mip_count: u32, base_array: u32, array_count: u32 }`, `TextureAspect { All, DepthOnly, StencilOnly }` | **no**: no hay vistas ni `TextureView` | upstream ask; documentado aquí |
| Sampler de comparación | `fn create_sampler(desc: SamplerDesc) -> Sampler fails { Error }` y `fn destroy_sampler(move s: Sampler)`, con `SamplerDesc { compare: Option<CompareOp>, address: AddressMode, filter: FilterKind }` | **no**: no existe tipo sampler; `CompareOp` sí existe en `handles.blood` | stub en `Gpu.Compat` (`SamplerDesc` + `Sampler` op) + upstream ask |
| MRT | el `RenderAttachments { colors: [Texture], .. }` de la primera fila | **parcial**: un solo target por pass | stub en `Gpu.Compat` (`colors: u8`) + upstream ask |
| Resolve de MSAA | `fn resolve_msaa(mut e: Encoder, src: Texture, dst: Texture) fails { Error }` | **parcial**: `TextureDesc.samples` (1 o 4) se valida, pero no hay resolve | upstream ask; documentado aquí |
| Vistas cube/array/3D | `create_texture_view` con `ViewDimension { D1, D2, D2Array, Cube, CubeArray, D3 }` y `TextureDesc { depth_or_layers: u32 = 1u32, dimension: TextureDimension = .D2 }` | **no**: `TextureDesc` es 2D sin capas ni dimensión | upstream ask; documentado aquí |
| `copy_tex_to_tex` | `fn copy_tex_to_tex(mut e: Encoder, src: Texture, src_origin: Origin3d, dst: Texture, dst_origin: Origin3d, extent: Extent3d) fails { Error }` | **no**: solo buffer↔textura | upstream ask; documentado aquí |
| `copy_buf_to_tex` | `fn copy_buf_to_tex(mut e: Encoder, src: Buffer, src_off: u64, layout: RowLayout, dst: Texture) fails { Error }` | **sí** | usarlo tal cual; el padding se modela con `RowLayout` |
| `write_texture` con padding de fila | `fn write_texture(mut e: Encoder, dst: Texture, origin: Origin3d, layout: RowLayout, data: [u8]) fails { Error }` | **parcial**: no hay `write_texture`; `copy_buf_to_tex` + `RowLayout` cubre el caso vía staging buffer | upstream ask; entretanto staging + `copy_buf_to_tex` |
| Load/store ops | `begin_render(.., load: LoadOp, store: StoreOp, ..)` | **sí** en la firma; el Sim valida `load`/clear pero **ignora** `store` | usarlo; documentar que el Sim no distingue `Store` de `Discard` |
| Layout de pipeline explícito | `fn create_bind_group_layout(entries: [BindGroupLayoutEntry]) -> BindGroupLayout fails { Error }`, `fn create_render_pipeline(shader, vs, fs, desc: RenderPipelineDesc) -> Pipeline fails { Error }` con `desc.layout: PipelineLayout` | **parcial**: pipelines y bind groups existen, pero el layout es implícito por binding; no hay layouts explícitos ni push constants | upstream ask; documentado aquí |
| Compute pass + storage buffers | `fn begin_compute(move e: Encoder) -> ComputePass fails { Error }`, `fn set_compute_bind_group(mut p: ComputePass, index: u32, group: BindGroup) fails { Error }`, `fn dispatch(mut p: ComputePass, x: u32, y: u32, z: u32) fails { Error }`, `BUF_STORAGE` | **sí** | usarlo tal cual |
| Timestamps dentro del pass | `fn write_timestamp(mut p: RenderPass, query: u32)` + `fn create_query_set(desc: QuerySetDesc) -> QuerySet fails { Error }` + `fn resolve_query_set(mut e: Encoder, set: QuerySet, mut out: Buffer) fails { Error }` | **no**: no hay queries ni timestamps | stub en `Gpu.Compat` (`TimestampQuery`) + upstream ask |
| Depth bias | `RenderPipelineDesc { depth_bias: i32 = 0i32, depth_bias_slope: f32 = 0.0f32, depth_bias_clamp: f32 = 0.0f32 }` | **no**: `RenderPipelineDesc` no tiene bias | upstream ask; documentado aquí |
| Tabla de límites/capabilities | `fn limits() -> GpuLimits` y `fn features() -> GpuFeatures`, con `GpuLimits { max_texture_2d: u32, max_bind_groups: u32, max_storage_buffer_binding: u64, .. }` | **no**: no hay tipo de límites ni capabilities | upstream ask; documentado aquí |
| Device lost | `fn device_gen() -> u64`, `fn poll_fence(fence) -> bool`, `fn wait_fence(fence) fails { Error }` con `.DeviceLost`, y en el Sim `trigger_device_loss()` / `recover_device()` | **sí** en `Gpu.Sim` (generación de device, fences `Lost`, error `DeviceLost`); backends nativos pendientes | usarlo; el host decide la recuperación |

## `Gpu.Compat` (stub local)

`pkg/gpu` no tiene `Gpu.Compat` (verificado con `grep -rn Compat pkg/gpu`: sin
resultados). El stub vive en `cherry3d.testing.gpu_compat` como modelo de
metadatos, nunca como dueño de recursos:

- `CompatOp` registra `BeginRender` (attachments), `Sampler`, `IndirectDraw`,
  `Timestamp`, `ResourceUse` y `Barrier`.
- `CompatRecorder` lleva `ops: Vec<CompatOp>`, `last_write: Map<u64, u32>`
  (recurso → pass que lo escribió), `barriers: Set<u64>` (clave
  `(pass << 32) | resource`) y un contador de passes.
- `use_resource` falla con `MissingBarrier { resource, written_in, read_in }` si
  se lee en otro pass sin barrera; `barrier` limpia la escritura pendiente.

Detalle del modelo en `docs/gpu-sim.md`.

## Qué significa "cerrado"

1. Un punto está cerrado si `pkg/gpu` lo ofrece con la firma acordada **o** si
   `Gpu.Compat` lo modela y un test lo fija.
2. Un punto cerrado por stub se revisa en M7: si upstream lo acepta, el stub se
   borra; si no, el wrapper local pasa a producción con su test.
3. Ningún punto se cierra "porque el software renderer no lo necesita": el
   software es la referencia, no la excusa.
