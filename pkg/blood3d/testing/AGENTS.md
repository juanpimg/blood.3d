# AGENTS · blood3d.testing

Arnés **test-only** de `blood.3d`: compatibilidad GPU modelada como metadatos y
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

## Frontera

Este paquete puede depender de `gpu`, `image` y `verify` porque es test-only.
Una app o bundle de producción no lo incluye. `std.sys` solo se usa en
`scene_tests.blood` (`provide { std.sys.Host }` para leer
`scenes/canonical.json`), como permite R-A; `scene.blood` no nombra `std.sys`.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/blood3d/testing     # tests del paquete
"$BLOOD" test pkg/blood3d/testing -k scene   # solo la escena canónica
"$BLOOD" test pkg/blood3d/testing -k golden  # solo los goldens PNG
"$BLOOD" test pkg/blood3d/testing -k bench   # solo el arnés de bench
"$BLOOD" check                        # typecheck del workspace
"$BLOOD" lint                         # 0 findings en código propio
tools/gen-packages.sh --check         # tabla de paquetes al día
```

Documentación del modelo en `docs/gpu-sim.md` y del contrato en
`docs/gpu-contract.md`.
