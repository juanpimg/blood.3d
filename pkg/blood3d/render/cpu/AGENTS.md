# AGENTS · blood3d.render.cpu

Rasterizador CPU de **referencia** de `blood.3d` y capa
`blood3d.render.Renderer.Cpu`. Es un paquete **opcional**: no entra en el bundle
wasm mínimo y ningún paquete de producción depende de él. Solo `std` y
`blood3d.core` como runtimes externos, y `blood3d.render` como dependencia
interna.

## Ficheros

- `framebuffer.blood` — `ColorBuffer` (RGBA8 sRGB), `DepthBuffer` (f32 ZO) y
  `Framebuffer` con `new`/`from_target`/`clear`/`read_pixels`.
- `color.blood` — la función única de sRGB: `srgb_encode`, `srgb_decode`,
  `srgb_encode_u8`, `linear_u8` y `encode_rgba8`.
- `raster.blood` — `Vertex`, `ScreenVertex`, `RasterState`, `RasterStats`,
  `shade_vertex`, `raster_triangle` y los helpers privados de snapping, edge
  functions y fill rule.
- `shade.blood` — `Fragment` y `shade_fragment` (trivial en M3).
- `renderer.blood` — `CpuState`, las transiciones del frame, el servicio
  `CpuTape` y la capa `blood3d.render.Renderer.Cpu`.
- Tests: `framebuffer_tests.blood`, `color_tests.blood`, `raster_tests.blood`,
  `raster_property_tests.blood` (10 000 triángulos), `frame_tests.blood`
  (ciclo, poison, readback, 0 allocs).

## API pública

- `ColorBuffer.new(w, h)`, `.width()`, `.height()`, `.bytes()`, `.pixels()`,
  `.clear(mut c, rgba)`.
- `DepthBuffer.new(w, h)`, `.width()`, `.height()`, `.bytes()`, `.values()`,
  `.clear(mut d, value)` (`value` en `[0, 1]`).
- `Framebuffer.new(w, h)`, `.from_target(t)`, `.width()`, `.height()`,
  `.pixel_bytes()`, `.overhead_bytes()`, `.pixels()`, `.depth_values()`,
  `.clear(mut f, rgba, depth)`, `.read_pixels(f, rect, mut dst)`.
- `srgb_encode(x)`, `srgb_decode(x)`, `srgb_encode_u8(x)`, `linear_u8(x)`,
  `encode_rgba8(rgba)`.
- `Vertex { position: [f32; 3], color: [f32; 4] }`,
  `ScreenVertex { x, y, z: f64, color }`,
  `Fragment { x, y: u32, depth: f32, color: [f32; 4] }`,
  `RasterState { viewport, depth_test, depth_write }`,
  `RasterStats { covered, shaded, depth_rejected, clamped }`.
- `RasterState.new(viewport)`, `shade_vertex(v, viewport)`,
  `shade_fragment(f)`, `raster_triangle(mut fb, state, v0, v1, v2)`.
- `service CpuTape` (`live_frames`, `pooled_targets`, `pixel_bytes`,
  `last_stats`) y `layer blood3d.render.Renderer.Cpu`.
- `bench_raster_640x360_10k(b)` en `raster_bench_tests.blood`.

Todo item `pub` lleva doc comment `///`.

## Invariantes

- **El rasterizador es total.** No falla: valida, clampa y cuenta. Un vértice con
  `x`/`y` no finito rechaza el triángulo entero (`covered = 0`, `clamped = true`);
  un `z` no finito se rechaza por píxel. Los errores tipados viven en el
  contrato (`RenderError`), no aquí.
- **Snapping:** subpíxel de 8 bits, redondeo **half away from zero** y clamp al
  guard band `±2^26`. Nunca se trunca hacia cero y nunca se convierte a `i64`
  antes del clamp.
- **Fill rule top-left:** `is_top_left(dx, dy) = dy < 0 || (dy == 0 && dx > 0)`;
  un píxel se incluye con `e > 0 || (e == 0 && is_top_left)`. Ancla: el cuadrado
  4×4 partido por la diagonal da 10 + 6 = 16 píxeles, sin solape.
- **Edge functions en i64 exacto** sobre subpíxeles, con el guard band que
  mantiene `|edge| ≤ 2^55`; el recorrido del bbox avanza `dy * 256` por píxel.
  Nada se acumula en f32/f64.
- **Doble cara:** un área firmada negativa intercambia `v1` y `v2` con sus
  atributos; área 0 no cubre nada.
- **Profundidad ZO `[0, 1]` con `LessEqual`**: `z == stored` pasa y escribe; el
  clear es 1.0; `depth_test == false` implica ni test ni escritura. Sin
  reverse-Z (Q-05).
- **Interpolación afín** en f64 con el orden
  `((l0*a0) + (l1*a1)) + (l2*a2)` y atajo exacto cuando los tres atributos son
  iguales (profundidad y color plano no dependen del redondeo). Sin corrección
  de perspectiva hasta M4.
- **`ColorBuffer` guarda RGBA8 ya codificado en sRGB y alfa lineal.**
  `encode_rgba8` es la única puerta; 0.5 lineal es 188, no 128. La misma función
  la reutilizan M8/M9 con el target lineal RGBA16F.
- **`Framebuffer` ocupa `w*h*4 + w*h*4` bytes más un overhead constante de 64 B**
  (`std.mem.size_of<Framebuffer>()`), medido en `docs/layouts.md`.
- **El estado vive en el `provide` scope de la capa** (`Shared<Mutex<CpuState>>`),
  nunca en un global. Dos scopes no comparten ids y ambos empiezan en 1.
- **Cero allocs y cero copies en régimen estable:** un framebuffer y una lista de
  passes se reciclan; `FrameStats` del llamador conserva su capacidad. Lo afirma
  `frame: 100 steady-state frames allocate nothing and reuse one target`, y el
  wrapper `@budget(max_heap_allocs: 0, max_buffer_copies: 0)` de
  `raster_no_alloc` mide `B-ALLOC-HOT` sobre `raster_triangle`.
- **El readback copia byte a byte dentro del mutex.** Pasar `mut dst` a
  `Framebuffer.read_pixels` desde dentro de `with_mutex` lo rechaza el techo de
  escape de callbacks (`block_expand`); devolver un buffer propio asignaría en
  cada llamada. El test `frame: read_pixels agrees byte for byte with the
  framebuffer copy` fija que las dos rutas coinciden.
- **`finish`, `submit` y los destructores liberan el frame aunque fallen**, porque
  el token ya se consumió. `abort` es idempotente ante ids desconocidos.
- **Sin MSAA:** `samples == 1`. SSAA y tiles son M5; el clipping homogéneo y la
  perspectiva son M4.

## Frontera

`render.cpu` puede depender de `render` y `core`. No nombra `std.sys`, `ui`, FFI
ni `gpu`. `std.sys` solo aparece en los tests que lo necesitan, nunca en la capa
que se mide.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/blood3d/render/cpu                    # todo el paquete
"$BLOOD" test pkg/blood3d/render/cpu -k raster           # rasterizador
"$BLOOD" test pkg/blood3d/render/cpu -k watertight       # propiedad 10k
"$BLOOD" test pkg/blood3d/render/cpu -k frame            # ciclo de frame
"$BLOOD" bench -k raster                                 # B-SW-640 provisional
"$BLOOD" check && "$BLOOD" lint                          # workspace
```

El bench `bench_raster_640x360_10k` vive en `raster_bench_tests.blood`; se mide
con el protocolo de `docs/performance.md` (60 warmup, 300 muestras, 3
ejecuciones) y se publica en `bench/calibration.md`.
