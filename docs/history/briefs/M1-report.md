# M1 · Informe de implementación

Modo hito: implementación completa de M1 (grafo de escena y modelo de objetos)
en la rama `m1-scene-graph`, con TDD por unidad y todas las puertas en verde el
2026-12-23 en `linux-x64` con Blood 0.0.19.

## Entregado por bloque del brief

### E-1 · `cherry3d.core`

- `Arena.with_mut(mut a, h, f) -> Option<U>` en `pkg/cherry3d/core/arena.blood`:
  presta mutablemente el valor vivo detrás de `h` y devuelve el resultado de
  `f`; `.None` (y `f` no corre) si el handle es viejo, está fuera de rango o el
  slot está libre.
- Test `arena: with_mut edits a live value and never runs for a stale handle`.
- Bullet de API en `pkg/cherry3d/core/AGENTS.md`.

### E-2 · `pkg/cherry3d/scene` (paquete nuevo)

- `package.blood`: `cherry3d.scene`, dep `.Path ../core`, `math` (`.Blood`) y
  `test_deps` `verify`; `package.lock` regenerado con `math` y `verify`
  (`test_only`).
- `ids.blood`: `NodeId`, `MeshId`, `CameraId`, `LightId` (8 B, generacionales),
  `*_NONE`, `is_none`, `index`, `generation` y conversión privada con `Handle`.
- `node.blood`: `Trs` (40 B, `@repr(C)`), `TRS_IDENTITY`, `NodeDesc`,
  `Payload` (5 variantes finales), `NodeFlags`, `Layers`, `STR_NONE`, `Node`
  (`@repr(C)`, 180 B) con getters y la superficie `set_*`.
- `transform.blood`: `Trs.to_mat4` (`T*R*S`), `Trs.from_mat4` (decompose +
  setFromRotationMatrix de three.js, `.None` en columna cero o no finito),
  `rotation_only` y matriz → quaternion.
- `graph.blood`: `SceneGraph` con arena generacional, listas intrusivas,
  profundidad cacheada, `add/detach/reparent/attach/is_ancestor`,
  `set_local/look_at/set_visible/set_render_order/set_layers`,
  `mark_dirty/mark_deform_dirty`, `update_world` con pila retenida,
  `collect_subtree/for_each/for_each_mut`, las tres revisiones y las privadas
  `set_name/set_payload/destroy/clear/update_subtree` (+ `collect_all` para el
  cierre).
- `stores.blood`: `Store<T>` sobre `Arena<T>`, records `Mesh`, `Camera`,
  `Light`, `Skin`, `Morph`, `Instance`, `UserData`, `StoreAudit` y
  `CloseReport`.
- `scene.blood`: `Scene` con `Names`, stores laterales, user data por
  `NodeId`, altas con rollback, cierre en orden grafo → payloads → stores y
  auditoría.
- `error.blood`: `SceneError` con `c3d_id` (`C3D-0005`..`0009`) y `describe`.
- `wasm_probe.blood`: `cherry3d.scene.wasm_probe.main() -> u8`.

### E-3 · Tests

`node_tests.blood` (5), `graph_tests.blood` (16), `transform_tests.blood`
(11), `stores_tests.blood` (3), `scene_tests.blood` (15), `borrow_tests.blood`
(3), `error_tests.blood` (2) y `arena_tests.blood` de core (+1). Los 55 tests de
`scene` cubren §6.1–§6.7 del brief, con properties de semilla fija `20261223` y
el test de modelo (`verify.spec(...).explore(...).conform(...)`).

### E-4 · Bench

- `bench/package.blood` con dep `.Path` a `cherry3d.scene`.
- `bench_update_world` en `bench/benchmarks.blood`: grafo de 10 000 nodos, warmup,
  1 000 hojas marcadas por step y suma de los nodos recalculados.
- `bench/AGENTS.md`: deps y descripción de `benchmarks.blood`.
- No se tocó `bench/calibration.md` ni `bench/budgets.blood`.

### E-5 · CI wasm

`tools/ci.sh wasm` compila además `cherry3d.scene.wasm_probe.main` a
`dist/wasm-scene-probe.wasm`; `wasm-smoke` y su size gate no cambian.

### E-6 · Documentación

`docs/layouts.md` (`Node` 180 B ≤ 192 y `Trs` 40 B congelados, tabla de 13
campos con offsets), `docs/errors.md` (C3D-0005..0009), `docs/package-meta.tsv`
y `docs/packages.md` regenerado, `docs/history/m1-closure.md`, `docs/parity-status.json`
(`test_id` en M-17, O-01, O-02, O-03, O-13 y O-15; estado `pending` y
`example_id` vacío) con el inventario regenerado, `pkg/cherry3d/scene/AGENTS.md`
(129 líneas) y el `AGENTS.md` raíz actualizado con el paquete.

## Evidencia TDD (RED → GREEN)

Cada corte es un commit; los comandos se corrieron desde la raíz con
`export PATH="$HOME/.blood/bin:$PATH"`.

1. **core with_mut** (`d5ffbf9`)
   - RED: `blood test pkg/cherry3d/core -k with_mut` →
     `refused ... [check] rejected dot_call: with_mut`.
   - GREEN: `ok listed=0 picked=1 executed=1 passed=1 failed=0`.
2. **ids + Node + flags + layers + desc** (`ab36c8d`)
   - RED: `blood test pkg/cherry3d/scene -k node` →
     `[load] rejected unbound_name: Trs` (y `Node`, `Layers`,
     `NODE_FLAGS_NONE`, `NodeDesc`).
   - GREEN: `ok ... picked=5 executed=5 passed=5 failed=0`.
3. **Store y records** (`ae658b5`)
   - RED: `blood test pkg/cherry3d/scene -k stores` →
     `[load] rejected unbound_name: Store`.
   - GREEN: `ok ... picked=3 executed=3 passed=3 failed=0`.
4. **Trs → Mat4 / from_mat4** (dentro de `1dc3164`)
   - RED: `blood test pkg/cherry3d/scene -k "trs to mat4"` →
     `[check] rejected trait_impl: no trait impl providing to_mat4 for cherry3d.scene.Trs`.
   - GREEN: `ok ... picked=1 executed=1 passed=1 failed=0`.
5. **SceneGraph** (`1dc3164`)
   - RED: `blood test pkg/cherry3d/scene -k graph` →
     `[load] rejected unbound_name: SceneError`.
   - Primera implementación: 7 fallos de 12 (`assert Node.parent(an) == r`
     porque `add` no fijaba `parent`; `reparent into a descendant` colgaba por
     el ciclo que eso permitía). Corregido `add` → `ok ... picked=12 passed=12`.
   - Properties (`reparent never creates a cycle`, `stale ids never resolve`,
     `destroy frees exactly the collected subtree`): `ok ... picked=3 passed=3`.
   - Test de modelo: primero `bounded at 5000 states`, después `bounded at 313
     states, depth 12` y después `drift` en `reparent(1, 0)`. La depuración del
     modelo encontró tres bugs del propio modelo de referencia: `detach`
     dejaba el bloque huérfano dentro del árbol (partía el pre-orden), los
     rangos de raíz se duplicaban al reasignar, y `reparent` al mismo padre debía
     ser no-op como el SUT. Final: `ok ... picked=1 passed=1`.
6. **Scene completa** (`49b639f`)
   - RED: `blood test pkg/cherry3d/scene -k scene` →
     `[load] rejected unbound_name: Scene`.
   - Dos fallos iniciales de test, no de código: la expectativa de
     `transform_revision` en `look_at` no contaba el update previo (el brief lo
     dice: «+1 más el update previo») y el caso de ciclo usaba la raíz (que
     devuelve `RootImmutable`, no `WouldCycle`). Corregidos los tests →
     `ok ... picked=44 passed=44` en ese momento.
   - Property `destroy_node leaves no payload behind`: `ok ... passed=1`.
7. **Borrow stress** (`49b639f`)
   - Los tres tests compilaron y pasaron a la primera con el diseño de
     funciones libres: `ok ... picked=3 passed=3`.
8. **Errores** (`1dc3164`/`74a646b`)
   - `ok ... picked=2 passed=2`.

## Salidas funcionales y medibles

### Funcional (roadmap §6 M1)

- `reparent` a un descendiente (o a sí mismo) se rechaza con `WouldCycle` sin
  mutar; property de 300 trials de reparents aleatorios sin ciclos.
- Un `NodeId` viejo devuelve `Option.None` tras reutilizar el slot; property de
  400 trials con modelo de vivos.
- `destroy` de un subárbol devuelve cuántos nodos liberó; property de 200
  trials que coincide con el snapshot de `collect_subtree`.
- Los cambios estructurales durante un recorrido van en dos fases
  (`collect_subtree` + destrucción inversa, ids únicos).
- `update_world` recalcula solo lo sucio (10 000 → 1 000 → 0), fuerza
  descendientes si un padre cambió (3 nodos para a, b, c), es idempotente y no
  asigna tras warmup.
- `look_at` coincide con la convención de objeto (+Z) y cámara/luz (−Z) de
  three.js, incluido bajo un padre rotado, y es finito en casos degenerados
  (target == posición, up paralelo, up cero); target no finito devuelve `false`
  sin tocar el `Trs`.
- `attach` preserva la matriz de mundo (tolerancia 1e-4) y rechaza una escala 0
  con `DegenerateTransform` sin mutar.
- `render_order` sobrevive al reparent y por defecto es 0.
- El test de modelo conforma con `Proof.Proved` (985 estados, 18 053 aristas,
  profundidad 13) dentro de `max_states: 5000` / `max_depth: 20`.

### Medible

| Métrica | Valor | Unidad |
|---|---:|---|
| `std.mem.size_of<Node>()` | 180 | B (techo 192) |
| `std.mem.size_of<Trs>()` | 40 | B |
| `std.mem.size_of<Payload>()` | 12 | B |
| Ids (`NodeId`/`MeshId`/`CameraId`/`LightId`) | 8 | B |
| `update_world`, 10k nodos / 1k sucios | 91 434 (p50 de 3: 97 619 / 87 274 / 91 434) | ns ≈ 0,091 ms (< 0,5 ms) |
| Allocs de `update_world` tras warmup | 0 | heap allocs (`@budget`) |
| Suite completa | 105 tests en 2,6 | s nativo |
| `dist/wasm-scene-probe.wasm` | 13 330 | B |
| `pkg/cherry3d/scene/AGENTS.md` | 129 | líneas (≤ 200) |

## Ficheros cambiados

- `pkg/cherry3d/core/`: `arena.blood`, `arena_tests.blood`, `AGENTS.md`.
- `pkg/cherry3d/scene/` (nuevo): `package.blood`, `ids.blood`, `node.blood`,
  `transform.blood`, `graph.blood`, `stores.blood`, `scene.blood`,
  `error.blood`, `wasm_probe.blood`, `AGENTS.md` y los siete `*_tests.blood`.
- `bench/`: `package.blood`, `benchmarks.blood`, `AGENTS.md`.
- `tools/ci.sh`.
- `docs/`: `layouts.md`, `errors.md`, `package-meta.tsv`, `packages.md`,
  `parity-status.json`, `parity-inventory.md`, `m1-closure.md`.
- Raíz: `AGENTS.md`, `package.lock`.

## Desviaciones del brief (con motivo)

1. **`Trs` no deriva `Show`**: `math.Vec3`/`math.Quat` no implementan `Show`
   en 0.0.19; se implementa `std.Show` a mano. `NodeDesc` sigue derivando
   `Show`.
2. **`CloseReport` no deriva `Copy`**: 128 B supera el límite de 64 B del lint
   `large_copy_struct`; se consume una vez.
3. **Orden de raíces del test de modelo**: el modelo canónico no puede
   reconstruir `NodeId.index()` (la free list de la arena depende de la
   historia). Se codifica el orden como `parent = -1 - rank` en `SceneShape`
   (cuatro campos exactos) y el `Sut` mantiene la misma regla append-on-detach.
4. **Espacio de acciones del modelo acotado, y ensanchado en reparent.** Con
   el espacio literal el walk llega a 5000 estados y `explore` (fail-by-default)
   rechaza `Bounded`. El espacio es add bajo **cualquier** nodo mientras el
   grafo tenga < 4 nodos, y las seis acciones sobre cada nodo, con `Reparent`
   hacia **cualquier** padre canónico. Así el walk explora el orden de
   hermanos al reparentar sobre un padre no vacío (`Add` y `Reparent` dejan de
   apuntar siempre al índice 0). Espacio final: `Proved` con 985 estados,
   18 053 aristas y profundidad 13 dentro de `max_states: 5000` /
   `max_depth: 20`; con `max_depth: 12` el mismo espacio queda `Bounded` a
   profundidad 12, por eso ambos parámetros suben juntos. Mutante de
   comprobación: insertar al principio en la rama `last.is_none() == false` de
   `link_tail` produce `conform.drift ... reparent(1, 2)`; el código real
   restaurado vuelve a `Proved`.
5. **`rotation_only` es función libre**: 0.0.19 rechaza un método de extensión
   sobre `math.Mat4` de otro paquete.
6. **`SceneGraph.collect_all` privado**: `Scene.close` debe liberar también los
   payloads de huérfanos y la arena no expone un iterador público de todos los
   nodos.
7. **Test exacto de `Node`**: además de `≤ 192` se afirma `== 180` para que un
   cambio de padding obligue a reabrir el layout.

## Riesgos y deuda

- Solo quedan dos `advice` de lint (`lex_stutter_type`) en `SceneGraph` y
  `SceneShape`: son los nombres que fija el brief.
- El test de modelo usa ≤ 4 nodos (985 estados, profundidad 13): cubre las seis
  acciones con sus parámetros vivos —incluido el reparent sobre un padre no
  vacío, que es donde vive el orden de hermanos— pero no árboles profundos ni
  gráficos con más hermanos que 3 (eso lo cubren las properties y el test de
  conformancia de árbol). Es la cota que impone `max_states: 5000`; ampliarla
  exige medir el coste del walk antes de subir el techo.
- La medición de `update_world` (0,091 ms p50) es provisional: `B-FRAME-CPU`
  no tiene gate hasta M10 y la máquina puede estar en `powersave`.
- `MaterialStore`/`GeometryStore` quedan documentados pero sin tipo, como pide
  I-2; M2 los instancia con sus paquetes dueños.
