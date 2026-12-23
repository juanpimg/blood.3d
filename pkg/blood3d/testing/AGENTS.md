# AGENTS · blood3d.testing

Arnés **test-only** de `blood.3d`: compatibilidad GPU modelada como metadatos y
smoke tests sobre `Gpu.Sim`. No entra en un bundle de producción, no nombra FFI
ni `ui`, y no tiene código de producción propio salvo el modelo de
`gpu_compat.blood`.

## Ficheros

- `gpu_compat.blood` — `CompatRecorder` y los tipos de metadatos GPU que
  `pkg/gpu` 0.0.19 no modela (samplers, indirect draws, timestamps,
  attachments, uso/barriers).
- `gpu_compat_tests.blood` — tests del recorder (MRT/depth-only, sampler
  compare, indirect draw, timestamp, `MissingBarrier`).
- `gpu_sim_tests.blood` — ciclo de vida real sobre `gpu.Gpu.Sim` y fallo
  inyectado determinista.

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

## Frontera

Este paquete puede depender de `gpu`, `image` y `verify` porque es test-only.
Una app o bundle de producción no lo incluye. `std.sys` solo se permitiría en
`*_tests.blood` si un fixture lo necesitara (R-A); hoy no se usa.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"

"$BLOOD" test pkg/blood3d/testing     # tests del paquete
"$BLOOD" check                        # typecheck del workspace
"$BLOOD" lint                         # 0 findings en código propio
tools/gen-packages.sh --check         # tabla de paquetes al día
```

Documentación del modelo en `docs/gpu-sim.md` y del contrato en
`docs/gpu-contract.md`.
