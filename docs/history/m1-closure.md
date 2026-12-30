# Cierre de M1 · Grafo de escena y modelo de objetos

Criterios de cierre de M1 (roadmap §6, brief de M1 §9), con el comando que los
demuestra, lo esperado y lo medido el 2026-12-23 en `linux-x64` con Blood
0.0.19 (hardware de `bench/HARDWARE.md`). `Status` es `pass` o `deviation`; una
desviación lleva `Note` no vacía.

| Criterion | Command | Expected | Status | Note |
|---|---|---|---|---|
| check | `blood check` | verde en el workspace | pass | |
| tests | `blood test` | verde (105 tests) | pass | 105 tests, 2,6 s |
| scene-tests | `blood test pkg/cherry3d/scene` | §6 de 0.1 a 6.8 verde | pass | 55 tests entre node, graph, transform, stores, scene, borrow y error |
| core-arena | `blood test pkg/cherry3d/core -k arena` | `with_mut` verde | pass | |
| bench-tests | `blood test bench` | tabla de presupuestos sin cambios | pass | |
| lint | `blood lint pkg examples` | 0 findings en código propio | pass | solo `advice` de stutter en `SceneGraph`/`SceneShape` (nombres fijados por el brief) |
| no-gpu | `tools/ai-gates.sh no-gpu` | verde | pass | goldens, docs, suite y no-mutable-globals |
| gates | `tools/ai-gates.sh check`, `lint`, `test`, `docs` | una suborden por invocación, verde | pass | |
| context | `tools/check-context.sh` | `scene/AGENTS.md` ≤ 200 | pass | 129 líneas |
| c3d | `tools/check-c3d.sh` | C3D-0005..0009 registrados y testeados | pass | 9 códigos |
| packages | `tools/gen-packages.sh --check` | sin diff | pass | fila `cherry3d.scene` en `package-meta.tsv` |
| parity | `tools/parity/check.sh` | partición exacta, filas `pending` | pass | `test_id` en M-17, O-01, O-02, O-03, O-13, O-15; `example_id` vacío |
| wasm | `tools/ci.sh wasm` | incluye `dist/wasm-scene-probe.wasm` | pass | 13 330 B |
| layouts | `docs/layouts.md` | `Node` 180 B ≤ 192 y `Trs` 40 B congelados | pass | tabla campo a campo |
| errors | `docs/errors.md` | los cinco códigos nuevos | pass | |
| update-world | `blood bench -k update_world` | p50 < 0,5 ms | pass | p50 de 3 ejecuciones: 0,091 ms |
| allocs | `transform: update_world performs zero heap allocations after warmup` | `@budget(max_heap_allocs: 0)` | pass | |
| no-m2 | grep de `Projection`, `Perspective`, `Orthographic`, `Frustum`, `Material`, `Geometry`, `RenderList`, `PickIndex`, `Mixer`, `std.sys`, `ui` en `pkg/cherry3d/scene` | sin resultados (salvo nombres documentados de stores de M2 en comentarios) | pass | los nombres de `Material`/`Geometry` solo aparecen en docs/comentarios de I-2 |

## Mediciones

| Métrica | Valor | Unidad | Clase |
|---|---:|---|---|
| `Node` | 180 | B (techo 192) | dura (layout) |
| `Trs` | 40 | B | dura (layout) |
| `Payload` | 12 | B | presupuesto de `Node`, no congelado |
| `update_world`, 10k nodos / 1k sucios | 91,434 | ns (p50 de 3: 87,274 / 91,434 / 97,619) | provisional, `B-FRAME-CPU` |
| Allocs tras warmup de `update_world` | 0 | heap allocs | dura (`B-ALLOC-HOT`, gate desde M3/M4) |
| Suite completa | 2,6 | s nativo | `B-TEST-TIME` provisional (< 10 min) |
| `dist/wasm-scene-probe.wasm` | 13 330 | B | compilación wasm |
| `pkg/cherry3d/scene/AGENTS.md` | 129 | líneas | dura (contexto) |

No se recalibra ningún `B-*` en M1: `B-FRAME-CPU` sigue `provisional` hasta
M10, `B-ALLOC-HOT` es evidencia temprana y `B-TEST-TIME` sigue `provisional`.

## Interpretaciones (I-1..I-6)

- **I-1.** `MeshStore`, `CameraStore` y `LightStore` se realizan como
  `Scene.meshes/cameras/lights: Store<Mesh|Camera|Light>`. Los nombres del
  roadmap son nombres de store documentados, no tipos nominales: `type X =
  Store<Y>` está rechazado por 0.0.19 (`unsupported_type: needs a rule after
  where`).
- **I-2.** `MaterialStore`/`GeometryStore` llegan con sus paquetes dueños
  (`cherry3d.material`, `cherry3d.geometry`) en M2. M1 registra su dueño y su
  regla de cierre en documentación y no los finge con tipos locales.
- **I-3.** `UserDataStore` es `Scene.user_data: Map<NodeId, UserData>`: O(1)
  por identidad y `Node` no paga un handle más.
- **I-4.** `SceneGraph.destroy` y `SceneGraph.clear` son privados; el único
  cierre público es `Scene.destroy_node` / `Scene.close`.
- **I-5.** `Trs` usa `math.Vec3`/`math.Quat` directamente; los adaptadores
  `cherry3d.math` de M2 no cambian su layout v1.
- **I-6.** `update_world` recorre desde la raíz; un subárbol detached conserva
  su último mundo y se actualiza al reattachearse (semántica de `three`).

## Desviaciones del brief

1. **`Trs` no deriva `Show`.** `math.Vec3`/`math.Quat` no tienen `Show` en
   0.0.19 (`derive_attr: ... has no Show impl`), así que `Trs` implementa
   `std.Show` a mano formateando sus componentes. `NodeDesc` sigue derivando
   `Show` porque `Trs` ya lo cumple. El layout no cambia.
2. **`CloseReport` no deriva `Copy`.** Mide 128 B (dos `StoreAudit` de 64 B) y
   el lint `large_copy_struct` limita `Copy` a 64 B; se consume una vez.
3. **Orden de raíces en el test de modelo.** El brief pide ordenar raíces por
   `NodeId.index()` ascendente. Un modelo canónico no puede reconstruir los
   slots de la arena (la free list es dependiente de la historia), así que el
   orden de raíces se codifica en el propio `SceneShape.parent`: `-1 - rank`,
   con rank 0 para la raíz original y las huérfanas apéndices en orden de
   detach. `SceneShape` conserva exactamente los cuatro campos del brief, y el
   `Sut` mantiene la misma regla (append al detach, remove al reparent) para que
   modelo y `observe` normalicen idéntico.
4. **Espacio de acciones del modelo reducido, y reparent ensanchado.**
   `Spec.explore` es fail-by-default y rechaza un walk `Bounded`; con el espacio
   de acciones literal (add bajo cualquier nodo, seis acciones por nodo) el walk
   llega a 5000 estados. Se acota a: add bajo cualquier nodo mientras el grafo
   tenga < 4 nodos, y las seis acciones sobre cada nodo vivo, con `Reparent`
   hacia cualquier padre canónico. Así el walk explora el orden de hermanos al
   reparentar sobre un padre no vacío (no todas las acciones van al índice 0).
   Espacio final: `Proved` con 985 estados, 18 053 aristas y profundidad 13
   dentro de `max_states: 5000` / `max_depth: 20`; con `max_depth: 12` el mismo
   espacio es `Bounded`, de modo que ambos parámetros deben subir juntos. Un
   mutante que inserta al principio en la rama `last.is_none() == false` de
   `link_tail` rompe el test con `conform.drift ... reparent(1, 2)`, lo que
   demuestra que el ensanche cubre el orden de reparentado.
5. **`rotation_only` es función libre, no método de `math.Mat4`.** 0.0.19
   rechaza métodos de extensión sobre tipos de otro paquete
   (`no trait impl providing ... for math.Mat4`).
6. **`SceneGraph.collect_all` privado.** `Scene.close` necesita recorrer
   también los huérfanos para liberar sus payloads; se añade un helper privado
   que itera la arena. No es API pública.
7. **Test exacto de `Node`.** Además de la puerta `≤ 192`, el test afirma
   `== 180` para que cualquier cambio de padding obligue a reabrir el layout.

## Deuda y riesgos

- `SceneGraph`/`SceneShape` producen `advice lint[lex_stutter_type]`: son los
  nombres que fija el brief; renombrarlos exige PR de contrato.
- El test de modelo usa un grafo de ≤ 4 nodos (985 estados, profundidad 13);
  cubre las seis acciones con parámetros vivos —incluido el reparent sobre un
  padre no vacío, donde se juega el orden de hermanos— pero no árboles
  profundos ni más de 3 hermanos (las properties y la conformancia de árbol
  cubren el resto). Ampliarlo choca con el techo `max_states: 5000`.
- `update_world` mide 0,091 ms p50 con 10k nodos y 1k sucios en esta máquina;
  el número es provisional hasta que `B-FRAME-CPU` tenga gate en M10.
