# AGENTS · cherry3d.render

Contrato de render **backend-agnóstico** de `cherry.3d`: el servicio `Renderer`,
los tokens lineales del frame, los descriptores de target y pass, las
estadísticas, los errores tipados, el `RenderList`/`DrawItem` y el frustum de
culling. No conoce ningún backend: no nombra `render.cpu`, `gpu`, `std.sys` ni
`ui`. Runtime externo: `std` y `math` (el frustum extrae planos de un `Mat4`).

## Ficheros

- `target.blood` — `PixelFormat`, `DepthFormat`, `RenderTarget`, `Viewport`,
  `ReadRect`, `LoadOp`, `StoreOp`, `ClearValue` y las constantes fijas.
- `frame.blood` — `Frame`, `EncodedFrame`, `Submitted` (lineales),
  `FrameDesc`, `PassDesc` y el `service Renderer`.
- `stats.blood` — `PassStats`, `FrameStats` y su `reset`.
- `error.blood` — `RenderError`, `b3d_id` y `describe`.
- `list.blood` — `DrawItem` (56 B), sus claves, el `RenderList` y el radix sort.
- `frustum.blood` — `Plane`, `Frustum`, `test_aabb`/`test_sphere` y `CullStats`.

## API pública

- Constantes: `SUBPIXEL_BITS = 8`, `SUBPIXEL_UNITS = 256`,
  `MAX_SUBPIXEL_COORD = 2^26`, `MAX_TARGET_DIM = 16_384`, `DEFAULT_TARGET = 0`,
  `RGBA8_BYTES = 4`.
- `PixelFormat.Rgba8Srgb` y `DepthFormat.Depth32Float` (los únicos de M3).
- `RenderTarget { id, width, height, color, depth, samples }` con
  `RenderTarget.default(w, h)`, `is_valid(t)` y `pixel_bytes(t)` (solo color).
- `Viewport { x, y, width, height }` con `Viewport.full(target)` y
  `Viewport.fits(v, target)`.
- `ReadRect { x, y, width, height }` con `ReadRect.new(x, y, w, h) -> Option`,
  `ReadRect.full(target)`, `pixel_count(r)` y `byte_count(r)`.
- `LoadOp.Load|Clear`, `StoreOp.Store|Discard`, `ClearValue { color, depth }` con
  `ClearValue.default()` (negro opaco, depth 1).
- `PassDesc { target, viewport, load, store, clear }` con
  `PassDesc.default(target)` (clear del target entero, viewport completo).
- `FrameDesc { target }` con `FrameDesc.new(target)` y `FrameDesc.default(w, h)`.
- Tokens lineales `Frame`, `EncodedFrame`, `Submitted` con `id()`, `from_id(id)`
  y `take(move token) -> u64`.
- `service Renderer`: `begin_frame`, `begin_pass`, `end_pass`, `finish`,
  `abort`, `stats`, `submit`, `discard`, `wait`, `read_pixels`, `present`.
- `PassStats { index, cpu_ns, draws, triangles }` y
  `FrameStats { cpu_ns, gpu_ns, per_pass, draws, triangles, passes,
  pipeline_switches, bind_group_binds, encoders, bytes_uploaded,
  command_buffer_bytes, readbacks }`, con `FrameStats.new(capacity)` y
  `FrameStats.reset(s)`.
- `RenderError` (14 variantes, `B3D-0010`..`B3D-0023`), `b3d_id` y `describe`.
- `DrawItem` (56 B) con `node`, `geometry`, `material` (handles opacos),
  `index_start`/`index_count`, `instance_start`/`instance_count`, `key` y
  `flags`; `DrawItem.pass|render_order|item_flags|has_flag|with_*`,
  `DRAW_ITEM_NONE`, `DRAW_FLAGS_DEFAULT`, los `DRAW_*`, `DRAW_CULL_*` y
  `PASS_OPAQUE|PASS_TRANSPARENT`; `DrawItem.blend_mode|cull_mode|with_cull_mode`.
- Claves: `key_pack|material|geometry|depth`, `KEY_*_MASK`, `DEPTH_QUANT_MAX`,
  `depth_quantize`, `depth_complement`.
- `RenderList.new(scene)`, `scene`, `set_scene`, `len`, `is_empty`, `items`,
  `get`, `reserve`, `clear`, `push`, `sort`, `hash`.
- `Frustum.infinite|from_view_proj|test_sphere|test_aabb`, `Plane.distance`,
  `sphere_hits_aabb`, `CullStats.new`.

Todo item `pub` lleva doc comment `///`.

## Invariantes

- **Tokens lineales, operaciones en el servicio.** `Frame`/`EncodedFrame`/
  `Submitted` son `linear struct`: usarlos tras consumirlos es un error de
  compilación. Las operaciones no son métodos del token (`begin_pass`,
  `finish`, `abort`, `submit`, `present` viven en `Renderer`) para que cada
  backend las implemente; `id`/`from_id`/`take` existen para el backend.
- **Estado lineal:**
  `Encoding --begin_pass--> InPass --end_pass--> Encoding`,
  `Encoding --finish--> Finished`, `Encoding --abort--> Dead`,
  `InPass --error--> Poisoned`, `Poisoned --finish--> FramePoisoned`,
  `Poisoned --abort--> Dead`, `Finished --submit--> Submitted`,
  `Finished --discard--> Dead`, `Submitted --wait--> Submitted(waited)`,
  `Submitted --present--> Dead`. No hay transición hacia atrás.
- **Un error del backend deja el frame envenenado** y solo `abort` lo cierra;
  `finish` consume el token incluso cuando falla, así que el camino de
  recuperación es `abort`.
- **Ids locales al scope.** Un token no cruza `provide` scopes (la misma regla
  que los handles de `Gpu`): un id de otro scope falla con `UnknownFrame`.
- **`read_pixels` solo tras `wait`**, nunca en el bucle de frame (`B-READBACK` =
  0 en régimen estable); solo capturas y tests.
- **`LoadOp.Clear` limpia el target entero**, no solo el viewport (como WebGPU).
  El primer pass de un frame debe ser `Clear`; `Load` sin contenido previo es
  `NothingToLoad`. `StoreOp.Discard` invalida el contenido: un `read_pixels`
  posterior es `TargetDiscarded`.
- **Sin MSAA:** `samples == 1` es parte de `RenderTarget.is_valid`. MSAA 4x
  tendrá presupuestos y goldens propios (Q-11).
- **Validar antes de multiplicar:** `is_valid` mira dimensiones y muestras, y
  `pixel_bytes` devuelve 0 para un target inválido, así que un `width` absurdo
  nunca desborda una cuenta de bytes.
- **`FrameStats` no inventa cifras:** un contador que el backend no tiene queda a
  0. `FrameStats.new(capacity)` reserva `per_pass` una vez y `reset` conserva
  la capacidad, de modo que un frame en régimen estable no asigna.

## Orden de `RenderList` (§2.4)

- **Dos niveles más la clave.** `pass` (u8, bits 0..8 de `flags`) agrupa primero;
  `render_order` (i16 sesgado por `RENDER_ORDER_BIAS`, bits 8..24) agrupa
  después; dentro del grupo manda la clave de 64 bits
  `[material:20][geometry:20][depth:24]`.
- **Radix sort estable de 4 pasadas de 16 bits** sobre la clave, con scratch
  retenido en el propio `RenderList` (`items` y `scratch` alternan, de modo que
  ordenar en régimen estable no asigna) más una pasada de 16 bits sobre
  `render_order` y una de 8 sobre `pass`.
- **Desempate determinista** por `(NodeId, instance_start, index_start)`
  ascendente, aplicado *antes* del radix: reciclar la arena no cambia el orden.
- **Opacos** en `PASS_OPAQUE` con la profundidad cuantizada ascendente (early-Z);
  **transparentes** en `PASS_TRANSPARENT` con `depth_complement`, que hace que la
  misma clave ascendente los ordene de lejos a cerca.
- **`key` es el único sitio donde vive la profundidad**: no se duplica en un
  campo, así que no puede desincronizarse.

## Lint

`blood-lint.json` de la raíz permite `lex_stutter_type` porque el contrato fija
el nombre `RenderTarget` (y su gemelo `render.cpu.Framebuffer`); 0.0.19 solo lee
el config de la raíz, así que el waiver es de todo el workspace y se comparte
con M2. Renombrarlos a `Target`/`Buffer` sería un cambio de contrato que exige
PR.

## Frontera

`render` es núcleo: solo `std`. El backend software vive en
`cherry3d.render.cpu` (paquete **opcional**, fuera del bundle wasm mínimo) y la
GPU llegará en M7 con su propia capa y `needs { gpu.Gpu }`. Este paquete no
nombra ni el uno ni el otro.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/cherry3d/render          # tipos, layouts y códigos B3D
"$BLOOD" check                            # typecheck del workspace
"$BLOOD" lint                             # 0 findings en código propio
tools/check-docs.sh                       # doc comments y registro B3D
```

La semántica del ciclo (poison, readback, 0 allocs) se prueba en
`pkg/cherry3d/render/cpu/frame_tests.blood`, con el backend real.
