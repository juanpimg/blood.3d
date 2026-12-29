# Modelo de `Gpu.Sim` y `CompatRecorder`

Este documento fija qué garantiza el simulador de GPU en tests y qué modela el
stub de compatibilidad. Nada de esto es un backend de producción: `Gpu.Sim` es
in-memory y `CompatRecorder` es metadatos puros.

## `Gpu.Sim` (`pkg/gpu` 0.0.19)

`layer Gpu.Sim(): Gpu, SimGpuTape` provee dos servicios a la vez:

- `Gpu`: la superficie de grabación y envío (buffers, texturas, shaders,
  pipelines, bind groups, encoder, passes de compute/render, `submit`,
  `poll_fence`, `wait_fence`).
- `SimGpuTape`: control e inspección solo para tests.

### Estado aislado por scope

Cada `provide { gpu.Gpu.Sim }` construye estado nuevo envuelto en un mutex, con
un `issuer_id` monotónico. El bit 63 (`SIM_ISSUER_TAG`) distingue issuers del
Sim de futuros backends nativos, y los handles llevan `SIM_HANDLE_TAG` en su
parte `raw`. Pasar un handle lineal a otro scope se detecta por ownership y
devuelve `.InvalidHandle` o trap según la operación; nunca se filtra en
silencio.

### Determinismo

- Sin reloj real, sin aleatoriedad y sin hilos del sistema en la lógica: el
  estado vive bajo un mutex y las operaciones son síncronas.
- Las fences se completan solas por defecto (`auto_complete = true`); los tests
  pueden apagarlo con `set_auto_complete(false)` y completar a mano
  (`complete_fence`).
- `submit` es atómico: si la validación falla, no aplica ninguno de los comandos
  grabados y el encoder se libera.
- `set_max_alloc_bytes` (64 MiB por defecto) hace determinista el camino de
  `OutOfMemory`.

### Inyección de fallos

`SimGpuTape.inject_fault(kind, skip, count)` encola un fallo:

- `skip` llamadas de ese `kind` pasan primero, y las `count` siguientes fallan
  con el error que la operación mapea (`.InvalidShader`, `.EncoderFailed`,
  `.SubmitFailed`, …).
- Es one-shot: cada llamada decrementa `skip` o `remaining`; `count == 0` no
  encola nada.
- Los `SimFaultKind` disponibles son `CreateBuffer`, `CreateTexture`,
  `CompileShader`, `CreatePipeline`, `BeginEncoder`, `BeginCompute`,
  `BeginRender`, `FinishEncoder` y `Submit`.

### Device loss y recuperación

`trigger_device_loss()` marca el device perdido, pasa las fences pendientes a
`Lost` y emite `.DeviceLost` en la traza. Las operaciones posteriores fallan con
`.DeviceLost` o `.InvalidHandle` (handles obsoletos). `recover_device()`
incrementa `device_gen` y devuelve `false` si el device no está perdido; los
handles de la generación anterior dejan de valer.

### Traza (`SimOp`) y contadores

`ops()` devuelve la traza de operaciones canónicas (`CreateBuffer`,
`DestroyBuffer`, `WriteBuffer`, `CreateTexture`, `CopyBuffer`, `Dispatch`,
`Draw`, `Submit`, `CompleteFence`, `DeviceLost`, …), con `op_count()` y
`clear_ops()`. Los contadores de recursos vivos son `live_buffers`,
`live_textures`, `live_shaders`, `live_pipelines`, `live_bind_builders`,
`live_bind_groups`, `live_encoders` e `in_flight_fences`. Un test de ciclo de
vida termina afirmando que todos vuelven a 0.

### Regla para tests con handles lineales

Un `?` intermedio que falla no debe filtrar un handle. Los tests de este repo
mueven la secuencia fallible a una función privada que declara
`needs { gpu.Gpu } fails { gpu.Error }` y libera con `defer` (o acumula handles
en un `Vec` y los drena al final). El test público solo llama al helper y
afirma los contadores.

## `CompatRecorder` (`cherry3d.testing.gpu_compat`)

Modelo de los metadatos que `pkg/gpu` 0.0.19 no tiene. **Nunca posee recursos
de GPU**: no crea buffers, texturas ni fences, así que no necesita un provider
en tests.

- `ops: Vec<CompatOp>` es la traza: `BeginRender { pass, colors, depth, load,
  store }`, `Sampler { desc }`, `IndirectDraw { draw }`, `Timestamp { query }`,
  `ResourceUse { pass, resource, write }` y `Barrier { pass, resource }`.
- `begin_render` asigna ids de pass monotónicos desde 0 y devuelve el id.
- `timestamp` devuelve el `TimestampQuery` que registra.
- `last_write` guarda el último pass que escribió cada recurso.
- `barriers` guarda pares `(pass, resource)` codificados como
  `(pass << 32) | resource`.
- `use_resource(pass, resource, write)`: una lectura en otro pass distinto del
  que escribió falla con `MissingBarrier { resource, written_in, read_in }`
  salvo que exista barrera para `(pass, resource)`; una escritura actualiza
  `last_write`. La operación fallida no se registra.
- `barrier(pass, resource)` inserta la barrera, limpia la escritura pendiente y
  registra `Barrier`.
- `len()` y `op(i)` son la vista de la traza (`op` es `.None` fuera de rango).

Los tipos `CompareOp`, `LoadKind`, `StoreKind`, `FilterKind`, `AddressMode`,
`SamplerDesc`, `IndirectDraw` y `TimestampQuery` son deliberadamente locales:
no redefinen `gpu.CompareOp`/`gpu.LoadOp`/`gpu.StoreOp` (ya existen), modelan lo
que falta (samplers, draws indirectos y queries).
