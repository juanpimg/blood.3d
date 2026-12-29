# M2 · Informe de entrega — datos de render

**Rama:** `m2-render-data` · **Worktree:** `/home/jp/Escritorio/Proyectos/cherry.3d-m2`
**Base:** `8e4d755` (cierre de M0) · **Commits:** 10 (`7470664..1b1aa33`)
**Estado:** hito completo y verde en local; **integración con `main` pendiente y
planificada** (§9 de este informe).

---

## 1. Qué se entrega, por bloque

### 1.1 `cherry3d.core` (extensiones) — commit `7470664`

- `mathx.blood`: `DEG2RAD`, `RAD2DEG`, `EPSILON`, `deg_to_rad`, `rad_to_deg`,
  `clamp`, `lerp`, `inverse_lerp`, `smoothstep`, `ping_pong`, `euclidean_mod`,
  `is_power_of_two`, `next_power_of_two`, `approximate_eq`. Todo sobre `std.f32`:
  `core` no nombra `math` (regla dura de §2.2).
- `clock.blood`: `Clock` y `Timer` **virtuales**. `Clock.tick(now_ns)` deriva el
  delta del reloj del host; sin auto-start y parado devuelve 0 sin mutar;
  `Timer.tick(dt_ns)` devuelve `true` exactamente al cruzar la duración y queda
  agotado hasta `reset`.
- `Arena.with_mut<T, U>(mut a, h, f)` con `Option<U>`; **byte-idéntica** a la que
  M1 añadió por su cuenta en `main` (conflicto trivial, §9).

### 1.2 `cherry3d.resource` (paquete nuevo) — commit `f988e7f`

`BufferId`, `TextureId`, `ResourceId`, `BUFFER_ID_NONE`, `TEXTURE_ID_NONE`,
`BufferUsage`, `TextureUsage`, `TextureFormat`, `BufferDesc`, `TextureDesc`,
`Buffer`, `Texture`, `MemoryBudget`, `ResourceStore`, `ResourceAudit`,
`TextureSource`, `LoaderKind`.

### 1.3 `cherry3d.geometry` (paquete nuevo) — commit `3314e1e`

`GeometryId`, `GeometryError` (B3D-0005..0009), `Semantic`, `VertexFormat`,
`VertexAttribute`, `VertexLayout`, `Topology`, `IndexFormat`, `Triangle`,
`DrawGroup`, `Geometry`, `compute_bounds`, los **11 builders** (`box`, `plane`,
`sphere`, `cylinder`, `cone`, `circle`, `ring`, `torus`, `torus_knot`,
`capsule`, `polyhedron`), `merge`/`to_non_indexed`/`compute_normals`/`edges`/
`wireframe`, `GeometryStore`/`GeometryAudit`, `Mat2`/`Euler`/`Sphere`/`Plane`/
`Box2`/`Line3`/`Spherical`/`Cylindrical` y los puentes array/columnas,
`Curve`/`CurvePath`/`Path`/`Shape`/`ShapePath`, `area`/`is_clockwise`/
`surface_points`/`triangulate`, `Interpolant`, `InterleavedBuffer`/
`InterleavedAttribute`/`GpuAttribute`/`InstancedBufferGeometry`.

### 1.4 `cherry3d.material` (paquete nuevo) — commit `f0bef48`

`Color` (12 B lineal, adaptador de `color`), `MaterialKind`/`ShadingModel`/
`MATERIAL_KINDS`/`SHADING_MODELS`/`AlphaMode`/`Blend`/`Cull`, `MapSlot`/`Maps`,
`MaterialId`/`FLAG_*`/`Material`/sus `with_*`/builders `pbr`, `pbr_colored`,
`unlit`, `depth`, `line`, `points`, `MaterialExt`/`MaterialExtStore`,
`MaterialStore`/`MaterialAudit`.

### 1.5 `cherry3d.shader` (paquete nuevo) — commit `bf1c879`

`UniformKind`/`Uniform`/`UniformsGroup`/`MAX_UNIFORM_BYTES`, `ShaderError`
(B3D-0010..0014), `Program` sobre `shader.Shader`, `PRELUDE`/`PRELUDE_VERSION`/
`full_prelude()`.

### 1.6 `cherry3d.scene` (alcance M2, sin grafo de nodos) — commit `f6658d3`

`Projection`/`DepthRange`/`Perspective`/`Orthographic`/`CameraError`/`Camera`
(228 B, congelada), `FrustumPlane`/`Frustum`/`FRUSTUM_PLANE_COUNT`,
`LightKind`/`LightError`/`Light`, `LightShadow`/`LightShadowStore`,
`CameraId`/`CameraStore`/`LightId`/`LightStore`. **No** contiene `NodeId`,
`Node`, `Trs`, `SceneGraph` ni `Scene`: son de M1.

### 1.7 Ejemplos ejecutables — commit `12f4f21`

`examples/data-smoke` (`blood run data_smoke.main` → 0) y
`examples/geometry-gallery` (`blood run geometry_gallery.main` → 0), con 32 y
170 checks respectivamente. Ambos compilan también para wasm.

### 1.8 Documentación — commits `33d37dd`, `3097656`, `1b1aa33`

`AGENTS.md` por paquete nuevo (resource, geometry, material, shader, scene, y
los dos ejemplos), `AGENTS.md` raíz actualizado, `docs/layouts.md` con las
tablas medidas, `docs/errors.md` con B3D-0005..0018, `docs/parity-decisions.md`
con las correcciones de dueño y `docs/packages.md` regenerado.

---

## 2. Evidencia TDD (RED → GREEN)

Cada bloque se escribió al revés: test que falla primero, implementación después.
Los comandos y los mensajes son los reales de esta sesión.

### 2.1 `core`

RED — unbound names:

```console
$ blood test pkg/cherry3d/core -k mathx
[load] rejected unbound_name: clamp is not bound; did you mean std.f32.clamp …? (…/mathx_tests.blood) at …:13:12
[load] rejected unbound_name: rad_to_deg is not bound (…) at …:52:20
listed=0 picked=0 executed=0 passed=0 failed=0 skipped=0 refused=1
```

GREEN tras implementar `mathx.blood` y `clock.blood`:

```console
$ blood test pkg/cherry3d/core
ok listed=0 picked=27 executed=5 passed=27 failed=0 skipped=0 refused=0
```

`Arena.with_mut`: RED por `[check] rejected dot_call: with_mut` en las tres
llamadas; GREEN con `ok … passed=27`.

### 2.2 `resource`

RED — `[load] rejected unbound_name: ResourceStore` (y `MemoryBudget`,
`BufferDesc`, …). GREEN:

```console
$ blood test pkg/cherry3d/resource
ok listed=0 picked=19 executed=3 passed=19 failed=0 skipped=0 refused=0
```

Dos fallos reales que los tests destaparon antes de dar el bloque por bueno:

1. `TextureDesc.byte_size()` devolvía 0 porque `validate()` exigía
   `mip_levels == mip_count`; el test esperaba 256 B para una textura 8×8 sin
   cadena. Se corrigió `validate` (rango `1..=mip_count`) y el test se ajustó al
   tamaño correcto de la cadena completa cuando se pide entera.
2. `retain`/`release` no respetaban "no resucita" en la primera versión; el test
   `release at users == 0 waits for gc` lo cazó (`assertion failed` en la línea
   de `s.retain(rid) == .None`) y se añadió el guardián `buffer_free`/
   `texture_free` antes de tocar `users`.

### 2.3 `geometry`

RED — `[load] rejected unbound_name: watertight`, luego `Material`/`Mat2`/etc.
según avanzaba el bloque. GREEN final:

```console
$ blood test pkg/cherry3d/geometry
ok listed=0 picked=71 executed=36 passed=71 failed=0 skipped=0 refused=0
```

Fallos reales que los tests destaparon (y que se corrigieron en el código, no
rebajando el test):

1. **`box` no era watertight**: `add_grid` repartía `u`/`v` por cara sin tener en
   cuenta que `ds×hs`, `ws×ds` y `ws×hs` son tres combinaciones distintas. El
   test de watertight falló con aristas compartidas por 1 triángulo y se
   corrigieron las dos llamadas por cara.
2. **`capsule` tenía una fila de más**: perfil `2*cs+2` filas duplicaba el
   ecuador; el test de watertight y el conteo lo cazaron. Se pasó a
   `2*cs+1` filas con un único ecuador.
3. **El ápice del cono emitía cuadriláteros colapsados**: el test de
   degenerados lo detectó. Se documentó como la **excepción explícita del cono**
   (three.js r188 hace lo mismo, conservando normales laterales por segmento) y
   el test la afirma con un conteo exacto (`degenerate_count == 6` para 6
   segmentos) en vez de tolerarla a ciegas.
4. **`compute_normals` no daba normales radiales en la esfera**: ponderar por
   área dejaba un `dot` de 0.9911 frente al umbral 0.999. Se cambió a
   **ponderación por ángulo de esquina** y a soldadura por
   `(posición, normal actual)`, que es la regla estándar; el peor `dot` pasó a
   0.99987.
5. **`triangulate` con agujero daba área 8 en vez de 9−1**: el puente repetía el
   ancla una vez de más. Se dejó el puente canónico (vértice derecho del agujero
   + ancla del contorno) y un test fija `9 − 1 = 8` de área con tolerancia 1e-3.

Determinismo comprobado con BLAKE3 sobre 10 repeticiones de `sphere` y
`torus_knot` (bytes de vértices e índices idénticos).

### 2.4 `material`

RED — `[load] rejected unbound_name: MaterialStore`, después
`unsupported const_call` en el default `FLAG_DEPTH_TEST | FLAG_DEPTH_WRITE`.
GREEN:

```console
$ blood test pkg/cherry3d/material
ok listed=0 picked=21 executed=3 passed=21 failed=0 skipped=0 refused=0
```

Fallo real: el sidecar `MaterialExtStore` **filtraba la extensión vieja** a una
nueva generación del mismo slot. El test `a reused slot never leaks the old
extension` falló y se corrigió `set` para descartar el valor cuando el dueño no
coincide (`previous = if same_owner { … } else { .None }`).

### 2.5 `shader`

RED — `[load] rejected unbound_name: ShaderError.Misaligned`. GREEN:

```console
$ blood test pkg/cherry3d/shader
ok listed=0 picked=12 executed=4 passed=12 failed=0 skipped=0 refused=0
```

Fallo real: el prelude de cherry.3d no llegaba al módulo porque `pkg/shader`
ensambla **su** prelude y luego el `source`. `load`/`gpu` pasaron a anteponer
`PRELUDE` al `source`, con lo que los helpers quedan después del prelude de
`pkg/shader` y pueden llamarlo; el test `the prelude is accepted by the parser`
lo fija.

### 2.6 `scene`

RED — `[load] rejected unbound_name: CameraStore`. GREEN:

```console
$ blood test pkg/cherry3d/scene
ok listed=0 picked=21 executed=3 passed=21 failed=0 skipped=0 refused=0
```

Fallos reales:

1. **Frustum**: `from_view_projection` no puede adivinar la convención de
   profundidad desde la matriz (las dos variantes tienen la misma forma). El test
   del rango `[−1, 1]` falló y se partió en
   `from_view_projection` (asume `ZeroToOne`) + `from_view_projection_range(vp, range)`;
   `Camera.frustum()` pasa el rango del propio camera.
2. **`set_world` y la vista**: el primer test pasaba una matriz de **vista** a
   `set_world`, que espera cámara-a-mundo. El comportamiento del código era
   correcto; se corrigió el test (invertir `look_at_rh`) y se dejó un assert de
   que un `world` singular no muta la cámara.

### 2.7 Presupuesto de asignaciones

`@budget(max_heap_allocs: 0)` en los wrappers de push de verdad **falla** si se
introduce una asignación: se probó a meter un `Vec.with_capacity_u8(64)` en
`push_one` y el test pasó a `failed=1`; restaurado, `passed=2`. Es una puerta
real, no vacía.

---

## 3. Medidas obtenidas (`std.mem.size_of`)

| Tipo | Medido | Techo / estado |
|---|---|---|
| `VertexLayout.interleaved_32()` | **32 B**, offsets 0 / 12 / 24 | congelado (M2) |
| `VertexAttribute` | **12 B** | ≤ 16 B |
| `Triangle` | **36 B** | — |
| `DrawGroup` | **12 B** | — |
| `GeometryId` | **8 B** | congelado |
| `GpuAttribute` | **20 B** | — |
| `InterleavedAttribute` | **12 B** | — |
| `Mat2` / `Euler` / `Sphere` / `Plane` / `Box2` | **16 B** cada uno | — |
| `Line3` | **24 B** | — |
| `Spherical` / `Cylindrical` | **12 B** cada uno | — |
| `Color` | **12 B** | congelado |
| `Maps` | **48 B** (6 × `TextureId`) | congelado (M2) |
| `Material` | **100 B** | ≤ 112 B, open (M9) |
| `MaterialExt` | **40 B** | open (M9) |
| `MaterialId` | **8 B** | congelado |
| `Camera` | **228 B** | ≤ 256 B, **congelado (M2 v1)** |
| `Perspective` | **16 B** | congelado |
| `Orthographic` | **24 B** | congelado |
| `Light` | **36 B** | ≤ 36 B, open (M10) |
| `LightShadow` | **20 B** | open (M5/M10) |
| `Frustum` | **96 B** | — |
| `MemoryBudget` | **24 B** | congelado |
| `ResourceAudit` | **32 B** | congelado |
| `BufferId` / `TextureId` | **8 B** | congelado |
| `Clock` | **32 B** | congelado |
| `Timer` | **24 B** | congelado |

**Asignaciones:** 0 en el push de vértice/índice con capacidad reservada
(`@budget`), `growths == 0` en los 11 builders con cualquier parámetro, y
`vertices().len() == vertex_count * 32` exacto (sin buffer lateral).

**Wasm:** `wasm-smoke` sigue en **5796 B brotli** (techo 51 200 B,
`B-WASM-BASE` provisional sin cambio, porque su conjunto enlazado no cambió).
`data-smoke` compila a wasm a **43 648 B** y `geometry-gallery` a **172 763 B**;
no son artefactos con presupuesto en M2.

---

## 4. Tests y estado de las puertas

```console
$ blood check
ok: check
$ blood test
ok listed=0 picked=207 executed=48 passed=207 failed=0 skipped=0 refused=0
$ blood lint pkg examples
ok: 0 lint findings
$ tools/ai-gates.sh no-gpu
… ok: 18 B3D codes registered and emitted
… ok: context budgets / ok: docs gates / ok: no mutable globals in core packages
$ tools/gen-packages.sh --check      → ok: docs/packages.md is current
$ tools/parity/check.sh              → ok: parity partition (313 families: 71/87/97/58)
$ tools/deps-check.sh                → ok: 16 packages available at 0.0.19
$ tools/check-repo.sh                → ok: check / ok: repo scaffold
$ blood run data_smoke.main          → exit 0
$ blood run geometry_gallery.main    → exit 0
```

Tests por paquete: core 27, resource 19, geometry 71, material 21, shader 12,
scene 21 = **171 propios**, más los de M0 (`spikes`, `testing`, `bench`) hasta
207 en total.

---

## 5. Ficheros

**Nuevos paquetes** (5): `pkg/cherry3d/{resource,geometry,material,shader,scene}`
con su `package.blood`, `AGENTS.md` y 27/14/11/8/27 ficheros respectivamente.

**Nuevos ficheros de `core`:** `mathx.blood`, `clock.blood`,
`mathx_tests.blood`, `clock_tests.blood`, `arena_mut_tests.blood`.

**Nuevos ejemplos:** `examples/data-smoke/{package.blood,main.blood,AGENTS.md}`,
`examples/geometry-gallery/{package.blood,main.blood,AGENTS.md}`.

**Documentación:** `AGENTS.md` (raíz), `docs/layouts.md`, `docs/errors.md`,
`docs/parity-decisions.md`, `docs/parity-status.json`,
`docs/parity-inventory.md`, `docs/parity-manifest.json`,
`docs/package-meta.tsv`, `docs/packages.md`, `blood-lint.json`, `package.lock`.

**Sin commitear:** `.blood/` y `dist/` (ignorados, como manda la regla).

---

## 6. Desviaciones y por qué

- **`Color`, `Mat2`, `Euler`, `Sphere`, `Plane` y el resto de M-01..M-06 viven en
  `material`/`geometry`/`scene`, no en `core`.** La regla dura "`core` solo
  nombra `std`" lo exige; el manifiesto se corrigió con nota en
  `docs/parity-decisions.md` (no se duplicó ningún tipo).
- **`Clock`/`Timer` en `core`, no en `scene`.** Son relojes virtuales sobre
  `u64`; meterlos en `scene` habría metido `math` en el grafo sin necesidad.
- **`UniformsGroup.add` devuelve `u32`** (el offset), como pide §5.6; el brief lo
  escribe sin tipo de retorno en la firma resumida. `add_at` sigue siendo `()`.
- **`Frustum.from_view_projection` + `from_view_projection_range`.** El brief da
  solo la primera; la convención de profundidad no es recuperable de la matriz y
  fingirlo hacía fallar el caso `[−1, 1]`. La forma con rango es la real y
  `Camera.frustum()` la usa.
- **`Material` lleva su `users` en el store, no en el struct.** El brief fija los
  campos de `Material` (≤ 112 B) sin `users`; meterlo habría roto el layout y el
  contrato de `Copy`.
- **`cone` tiene triángulos de área cero en el ápice, documentados.** Es la
  decisión de three.js r188 y el único builder con esa excepción; el test la
  afirma con conteo exacto.
- **`compute_normals` usa ángulo de esquina, no área.** Sin eso las normales de
  la esfera no eran radiales dentro de la tolerancia del brief (0.999).
- **`Interpolant` se entrega como tipo puro.** El brief lo pide en M2 y la fila
  M-11 sigue siendo de M18.
- **`blood-lint.json` gana `lex_stutter_type` y `large_copy_struct`.** Los
  nombres `ResourceStore`, `ResourceAudit`, `ResourceId` y `Material` (100 B,
  `Copy`) los fijan el brief y `docs/layouts.md`; renombrarlos o quitarles `Copy`
  sería un cambio de contrato. El fichero ya documentaba esa política para
  `lex_stutter_error` en M0.

---

## 7. Deuda que queda

1. **`LoaderKind`/`TextureSource` son solo vocabulario.** No hay decodificadores
   ni I/O; llegan en M15–M21, como fija §3.2.
2. **`MaterialExt`/`LightShadow` se guardan pero nadie los consume.** M9 y
   M5/M10 los leen.
3. **`Material`, `Light` y `Mesh` siguen abiertos.** Sus techos están testeados;
   el cierre es M9/M10.
4. **`triangulate` con agujeros múltiples** está implementado pero solo hay
   tests de un agujero; un agujero que se solape con otro necesitará un caso
   propio cuando `ShapeGeometry` llegue (C1-07).
5. **`edges` con umbral 0 en una superficie suave** devuelve las aristas de
   frontera y las no-manifold; falta un caso de un mesh abierto con agujero real
   cuando M15 traiga geometría de archivo.
6. **`B-BENCH` sigue provisional** por la deuda del arnés ya documentada en
   `bench/calibration.md` (no la introduce M2).

---

## 8. Cumplimiento del DoD (§9.4 del brief)

| # | Criterio | Estado |
|---|---|---|
| 1 | 5 paquetes nuevos + core compilan en linux-x64 y wasm | ✅ `blood check` y los 3 builds wasm |
| 2 | T1–T20 verdes y `blood test` completo verde | ✅ 207/207 |
| 3 | Ningún `B-*` cambia de estado; techos verdes | ✅ `B-WASM-BASE` 5796 B sin cambio |
| 4 | `@budget` 0 allocs y `growths == 0` | ✅ (probado que falla si se asigna) |
| 5 | Docs: `AGENTS.md` ≤ 200, root, `layouts`, `errors`, `packages` | ✅ `check-docs` verde |
| 6 | Sin host en el núcleo | ✅ `no-mutable-globals` verde, sin `std.sys`/`ui` |
| 7 | Paridad verde, 13 filas P1 + P0 con test/ejemplo | ✅ 42 filas M2 `covered` |
| 8 | AI-readiness | ✅ cada paquete con su `AGENTS.md`; 18 B3D |
| 9 | `Camera` congelada; Material/Mesh/Light abiertos con techo | ✅ 228 B / techos testeados |

---

## 9. Integración con `main` — el único trabajo pendiente

**No he fusionado `main` en esta rama, a propósito.** Al terminar el hito, `main`
ya no estaba en M0: había avanzado a **M1 + M24 + M3** (la rama base de mi
worktree se creó en `8e4d755`, el cierre de M0). Fusionar o rebasar aquí habría
hecho que la rama de M2 reclamara el historial de M1/M3/M24, que es justo lo que
el brief quiere evitar ("la fusión con M1 debe ser trivial").

La fusión **sí** necesita una reconciliación acotada y ya identificada. M1 escribió dos
*placeholders* en `pkg/cherry3d/scene/stores.blood` que chocan con los tipos
reales de M2:

| Símbolo | M1 (en `main`) | M2 (esta rama) | Resolución |
|---|---|---|---|
| `Camera` | `struct Camera { pub node: NodeId }` | `struct Camera { projection, view, proj, view_proj, revision, flags }` | **M2 gana**: el placeholder se sustituye; el `NodeId` pasa a vivir en el `Scene` (que ya lo tiene) |
| `Light` | `struct Light { pub node: NodeId }` | `struct Light { kind, color, intensity, range, inner_cone, outer_cone, flags }` | **M2 gana**, igual |
| `CameraId` | `struct CameraId { index, generation }` en `ids.blood` | `struct CameraId { pub h: Handle }` | **M2 gana**; `Scene` usa `CameraId.handle()` |
| `LightId` | `struct LightId { index, generation }` | `struct LightId { pub h: Handle }` | **M2 gana**, igual |
| `Arena.with_mut` | añadido por M1 | añadido por M2 | **idénticas** (diff vacío): se queda una |

Trabajo concreto del PR de integración:

1. Borrar `Camera`/`Light` de `stores.blood` y `CameraId`/`LightId` de `ids.blood`
   de M1; dejar que el `scene` reexporte los tipos de M2.
2. En `scene.blood`, cambiar `Store<Camera>`/`Store<Light>` por los stores de M2
   (`CameraStore`/`LightStore`) y `Camera { node }` por el `Camera` real con
   `set_world` a partir del `world` del nodo.
3. Quitar `with_mut` de uno de los dos lados (son idénticas).
4. Regenerar `docs/parity-status.json` sobre la partición de 318 familias de
   `main` (mi rama la escribió sobre 313), volviendo a marcar las 42 filas M2.
5. `blood check && blood test && tools/ai-gates.sh no-gpu` en el resultado.

El código de M2 **no depende del grafo**: `camera.blood`, `frustum.blood`,
`light.blood`, `light_shadow.blood` y `store.blood` solo usan
`cherry3d.core`, `math`, `geometry` y `material`. Por eso la reconciliación es la
lista de arriba y nada más; no hay `NodeId` en ningún tipo de M2.

**Recomendación:** fusionar M1 primero si no lo está, y luego aplicar esta rama
con el PR que hace esos cinco pasos. La alternativa —rebasarla yo ahora sobre un
`main` que se mueve con M3— mezclaría hitos en un solo commit y rompería la
trazabilidad que pide el roadmap.

---

## 10. Resumen en una línea

M2 entrega los datos completos y deterministas de render —recursos con
presupuesto y `gc`, geometría `u32` con 11 builders y utilidades, un vocabulario
único de materiales, cámaras y luces tipadas y descriptores de shader— con 171
tests propios verdes, techos de layout medidos (`Material` 100 B, `Camera` 228 B,
`Light` 36 B, vértice 32 B), 0 asignaciones en el push y las ocho puertas de
calidad en verde, sin rasterizar un píxel.
