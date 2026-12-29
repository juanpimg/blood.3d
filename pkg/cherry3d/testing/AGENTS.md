# AGENTS · cherry3d.testing

Arnés **test-only** de `cherry.3d`: compatibilidad GPU modelada como metadatos y
smoke tests sobre `Gpu.Sim`. No entra en un bundle de producción, no nombra FFI
ni `ui`, y no tiene código de producción propio salvo el modelo de
`gpu_compat.blood`, la descripción de escena de `scene.blood`, el arnés de
goldens de `golden.blood` y el arnés de bench de `bench.blood`.

## Ficheros

- `gpu_compat.blood` — `CompatRecorder` y los tipos de metadatos GPU que
  `pkg/gpu` 0.0.19 no modela (samplers, indirect draws, timestamps,
  attachments, uso/barriers).
- `gpu_compat_tests.blood` — tests del recorder (MRT/depth-only, sampler
  compare, indirect draw, timestamp, `MissingBarrier`).
- `gpu_sim_tests.blood` — ciclo de vida real sobre `gpu.Gpu.Sim` y fallo
  inyectado determinista.
- `scene.blood` — descripción de escena (`SceneDesc` con cámara, luces y
  mallas), `SceneError`, y las operaciones `decode`, `validate`, `encode` y
  `hash`.
- `scene_tests.blood` — carga de la escena canónica, round trip con hash
  estable y rechazo de escenas semánticamente rotas.
- `golden.blood` — arnés de goldens PNG: `Golden` (RGBA8), `GoldenDiff` y el
  comparador de 1 LSB con regla de píxeles afectados exacta en enteros.
- `golden_tests.blood` — round trip PNG exacto, tolerancia de 1 LSB, regla del
  0,1 % y error tipado de tamaño.
- `frame_golden.blood` — fixtures de frame (`FrameFixture`), `build_fixture`,
  `draw_triangle`, `draw_cube`, `hash_framebuffer`, `Golden.from_framebuffer`,
  `dump_framebuffer`, `load_golden` y los hashes congelados `M3_*_HASH`.
- `frame_golden_tests.blood` — fixtures, 100 ejecuciones por fixture, PNG exacto
  y comparador de 1 LSB.
- `goldens/m3_triangle.png` y `goldens/m3_cube.png` — goldens RGBA8 de 64×64.
- `bench.blood` — arnés de bench: `BenchOptions`, `BenchEntry`, `Baseline`,
  `CompareLimits`, `Regression`, `percentile`, `measure` y el comparador de
  baselines con umbrales en per-mille.
- `bench_tests.blood` — percentiles nearest-rank, umbrales exactos de tiempo y
  memoria, banda de ruido, métrica ausente/hardware distinto y overhead del
  arnés.
- `scenes/canonical.json` — escena canónica de fixtures: una cámara
  perspectiva, una luz direccional y un cubo.

## API pública

- `CompareOp`, `LoadKind`, `StoreKind`, `FilterKind`, `AddressMode`.
- `SamplerDesc { compare, address, filter }`,
  `IndirectDraw { vertices, instances, first_vertex, first_instance }`,
  `TimestampQuery { pass, begin_ns, end_ns }`.
- `CompatOp` (`BeginRender`, `Sampler`, `IndirectDraw`, `Timestamp`,
  `ResourceUse`, `Barrier`) y `CompatError.MissingBarrier`.
- `CompatRecorder` con `new()`, `begin_render(...) -> u32`, `sampler(...)`,
  `draw_indirect(...)`, `timestamp(...) -> TimestampQuery`,
  `use_resource(...) fails { CompatError }`, `barrier(...)`, `len()` y `op(i)`.
- `CameraDesc`, `LightDesc`, `MeshDesc` y `SceneDesc`, todos con
  `@derive(std.Json)`.
- `SceneError` (`EmptyName`, `UnsupportedVersion`, `UnknownCamera`,
  `UnknownLight`, `UnknownPrimitive`, `NoLights`, `NoMeshes`,
  `NonUnitRotation`, `NonPositiveFov`, `NearFarInvalid`).
- `SceneDesc.decode(text) fails { std.json.Bad, SceneError }`,
  `SceneDesc.validate(s) fails { SceneError }`, `SceneDesc.encode(s) -> str`
  y `SceneDesc.hash(s) -> [u8; 32]` (BLAKE3 del JSON codificado).
- `Golden { w, h, pixels }`, `GoldenDiff { max_delta, affected, total }` y
  `GoldenError` (`Empty`, `SizeMismatch`, `PixelCountMismatch`).
- `FrameFixture` (`Triangle`, `Cube`), `FRAME_GOLDEN_W/H`, `M3_TRIANGLE_PNG`,
  `M3_CUBE_PNG`, `M3_TRIANGLE_HASH`, `M3_CUBE_HASH`, `FRAME_GOLDEN_BYTES`.
- `build_fixture(which)`, `draw_triangle(mut fb, state)`, `draw_cube(mut fb, state)`,
  `cube_vertex(i)`, `hash_bytes(bytes)`,
  `hash_framebuffer(f) -> [u8; 32]`,
  `Golden.from_framebuffer(f) fails { GoldenError }`,
  `dump_framebuffer(f, path)`, `load_golden(path, caps)`.
- `Golden.new(w, h, pixels) fails { GoldenError }`,
  `Golden.from_png(bytes, caps) fails { image.Error, GoldenError }`,
  `Golden.to_png(g) fails { image.Error }`,
  `Golden.diff(expected, actual) fails { GoldenError }` y
  `GoldenDiff.within(d, max_lsb, max_affected_per_mille) -> bool`.
- `BenchOptions`, `BenchEntry`, `Baseline` y `CompareLimits`, con sus defaults
  de protocolo; `Regression` (`Time`, `Memory`, `Noisy`, `MissingMetric`,
  `Hardware`).
- `percentile(sorted_ns, q) -> u64`, `measure(name, options, wasm_bytes, f) ->
  BenchEntry`, `BenchEntry.spread_permille(e) -> u64` y
  `Baseline.compare(base, cand, limits) -> Vec<Regression>`.

Todo item `pub` lleva doc comment `///`.

## Invariantes

- **El recorder nunca posee recursos GPU.** Es un modelo de metadatos: no crea
  ni destruye buffers, texturas o fences; por eso sus tests no necesitan
  `provide`.
- **Pass ids monotónicos desde 0**, asignados por `begin_render`.
- **Un recurso escrito en un pass no se lee en otro sin barrera.** `barrier`
  limpia la escritura pendiente; la clave de barrera es
  `(pass << 32) | resource`.
- **La traza es inmutable una vez registrada**: `op(i)` clona la operación y
  devuelve `.None` fuera de rango.
- **Nada de handles lineales filtrados en tests de `Gpu.Sim`.** La secuencia
  fallible vive en un helper privado con `defer gpu.Gpu.destroy_*`; el test
  afirma después que `live_buffers`, `live_textures` e `in_flight_fences` son 0.
- **La escena canónica es la identidad de los fixtures.** `SceneDesc.hash` es
  BLAKE3 del JSON codificado, así que un round trip `decode → encode → decode`
  debe conservar el hash; cualquier cambio en `scenes/canonical.json` cambia
  la identidad de todos los goldens que la usen.
- **Vectores como `Vec<f64>`, longitudes validadas.** Blood 0.0.19 no tiene
  `std.Json` para arrays de tamaño fijo: los campos `[f64; 3]` / `[f64; 4]`
  del plan son `Vec<f64>` y `validate` exige 3 componentes (4 en rotación) y
  norma 1 en rotaciones con tolerancia `1e-6`. Un vector mal formado se
  reporta con el error de su dueño (`UnknownCamera`, `UnknownLight` o
  `UnknownPrimitive`), porque `SceneError` no tiene una variante de longitud.
- **Todo golden es RGBA8, decodifique lo que decodifique.** `Golden.from_png`
  no mira `Header.channels`: `image.decode_into` siempre escribe RGBA8 (un PNG
  opaco lleva 3 canales en el header pero 4 bytes por píxel), así que solo se
  valida `w*h*4` bytes; por eso `GoldenError` no tiene variante "not RGBA".
  `Golden.to_png` puede emitir RGB si todo alfa es 255; el round trip usa alfa
  variado para ejercitar el camino RGBA.
- **El comparador mide píxeles, no bytes.** `affected` cuenta píxeles con algún
  canal distinto y `max_delta` es el máximo delta por canal; `within` usa
  `affected * 1000 <= total * max_affected_per_mille`, exacto en enteros
  (`1` = 0,1 %).

## Goldens de frame (M3)

- **Dos fixtures, 64×64, todo fijado.** Triángulo con coordenadas NDC
  fraccionarias y tres colores distintos; cubo indexado de 8 vértices y 36
  índices con depth test y colores derivados de la posición. Sin cámara, sin
  reloj y sin aleatoriedad: el hash solo depende del rasterizador y del encode
  sRGB.
- **El hash es BLAKE3 del plano de color**, no del depth. `hash_framebuffer`
  hashea exactamente `Framebuffer.pixels()`.
- **Los hashes están congelados** en `M3_TRIANGLE_HASH`/`M3_CUBE_HASH` tras
  revisar el PNG. Un cambio en el rasterizador, en `srgb_encode` o en `mathdet`
  los cambia y exige revisar el PNG y actualizar ambos en el mismo PR.
- **El PNG versionado es byte a byte el que emite `Golden.to_png`**: el test
  re-codifica el golden decodificado y compara los bytes con el fichero.
- **100 ejecuciones por fixture** dan el mismo hash, y el golden es idéntico en
  `--dev`, `--release` y `--release --guard`.
- **Comparador de 1 LSB:** +1 LSB en ≤ 0,1 % de los píxeles acepta, +2 LSB en un
  píxel rechaza, +1 LSB en > 0,1 % rechaza. Es la misma matriz que usará el carril
  wasm cuando exista ejecución wasm (Q-12); los píxeles wasm reales quedan
  pendientes.

## Frontera

Este paquete puede depender de `gpu`, `image`, `cherry3d.render.cpu` y `verify`
porque es test-only. `frame_golden.blood` **consume** el símbolo público de
`render.cpu` y compara píxeles: no duplica el rasterizador.
Una app o bundle de producción no lo incluye. `std.sys` solo se usa en
`scene_tests.blood` (`provide { std.sys.Host }` para leer
`scenes/canonical.json`), como permite R-A; `scene.blood` no nombra `std.sys`.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/cherry3d/testing     # tests del paquete
"$BLOOD" test pkg/cherry3d/testing -k scene   # solo la escena canónica
"$BLOOD" test pkg/cherry3d/testing -k golden  # solo los goldens PNG
"$BLOOD" test pkg/cherry3d/testing -k bench   # solo el arnés de bench
"$BLOOD" check                        # typecheck del workspace
"$BLOOD" lint                         # 0 findings en código propio
tools/gen-packages.sh --check         # tabla de paquetes al día
```

Documentación del modelo en `docs/gpu-sim.md` y del contrato en
`docs/gpu-contract.md`.
