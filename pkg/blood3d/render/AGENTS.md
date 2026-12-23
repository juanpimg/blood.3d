# AGENTS · blood3d.render

Contrato de render **backend-agnóstico** de `blood.3d`: el servicio `Renderer`,
los tokens lineales del frame, los descriptores de target y pass, las
estadísticas y los errores tipados. No conoce ningún backend: no nombra
`render.cpu`, `gpu`, `std.sys` ni `ui`. Solo `std` como runtime externo.

## Ficheros

- `target.blood` — `PixelFormat`, `DepthFormat`, `RenderTarget`, `Viewport`,
  `ReadRect`, `LoadOp`, `StoreOp`, `ClearValue` y las constantes fijas.
- `frame.blood` — `Frame`, `EncodedFrame`, `Submitted` (lineales),
  `FrameDesc`, `PassDesc` y el `service Renderer`.
- `stats.blood` — `PassStats`, `FrameStats` y su `reset`.
- `error.blood` — `RenderError`, `b3d_id` y `describe`.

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

## Lint

`blood-lint.json` de la raíz permite `lex_stutter_type` porque el contrato fija
el nombre `RenderTarget` (y su gemelo `render.cpu.Framebuffer`); 0.0.19 solo lee
el config de la raíz, así que el waiver es de todo el workspace y se comparte
con M2. Renombrarlos a `Target`/`Buffer` sería un cambio de contrato que exige
PR.

## Frontera

`render` es núcleo: solo `std`. El backend software vive en
`blood3d.render.cpu` (paquete **opcional**, fuera del bundle wasm mínimo) y la
GPU llegará en M7 con su propia capa y `needs { gpu.Gpu }`. Este paquete no
nombra ni el uno ni el otro.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/blood3d/render          # tipos, layouts y códigos B3D
"$BLOOD" check                            # typecheck del workspace
"$BLOOD" lint                             # 0 findings en código propio
tools/check-docs.sh                       # doc comments y registro B3D
```

La semántica del ciclo (poison, readback, 0 allocs) se prueba en
`pkg/blood3d/render/cpu/frame_tests.blood`, con el backend real.
