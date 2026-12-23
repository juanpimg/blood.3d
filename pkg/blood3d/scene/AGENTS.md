# AGENTS · blood3d.scene

Grafo de escena y modelo de objetos de blood.3d (M1). Paquete de núcleo puro:
solo nombra `std`, `math` y `blood3d.core` (sin FFI, `std.sys` ni `ui`).
`spikes` y `testing` son test-only; este paquete sí entra en un bundle.

## Ficheros

- `ids.blood` — `NodeId`, `MeshId`, `CameraId`, `LightId` (newtypes de 8 B con
  `index`/`generation`), sus `*_NONE`, `is_none`, `index` y `generation`.
- `node.blood` — `Node`, `Trs`, `Payload`, `NodeFlags`, `NodeDesc`, `Layers`,
  `STR_NONE` y los getters/setters de `Node`.
- `transform.blood` — `Trs.to_mat4`, `Trs.from_mat4` (descomposición three.js),
  `rotation_only` y la conversión matriz → quaternion.
- `graph.blood` — `SceneGraph`: arena de nodos, listas intrusivas, profundidad
  cacheada, matrices de mundo, pila retenida y las tres revisiones.
- `stores.blood` — `Store<T>`, los records de payload (`Mesh`, `Camera`,
  `Light`, `Skin`, `Morph`, `Instance`, `UserData`), `StoreAudit` y
  `CloseReport`.
- `scene.blood` — `Scene`, dueña pública: grafo, interner `Names`, stores,
  user data y cierre.
- `error.blood` — `SceneError`, `b3d_id` y `describe`.
- `wasm_probe.blood` — `blood3d.scene.wasm_probe.main`, carril wasm de
  compilación (Q-12).
- `*_tests.blood` — node, graph, transform, stores, scene, borrow y error.

## API pública

- Ids: `NodeId`/`MeshId`/`CameraId`/`LightId` con `.index()`, `.generation()`,
  `.is_none()` y `NODE_NONE`/`MESH_NONE`/`CAMERA_NONE`/`LIGHT_NONE`.
- Nodo: `Node` (`@repr(C)`, 180 B), `Trs` (40 B), `Payload` (`None`, `Group`,
  `Mesh`, `Camera`, `Light`), `NodeFlags` (`NODE_VISIBLE`,
  `NODE_DIRTY_LOCAL`, `NODE_DIRTY_WORLD`), `Layers` (canal 0 por defecto),
  `NodeDesc` y `STR_NONE`.
- Edición de nodo: `Node.set_local/set_visible/set_render_order/set_layers`
  (devuelven si cambió). Solo se obtiene un `mut Node` dentro de
  `for_each_mut`.
- Grafo: `SceneGraph.new/root/len/contains/get`, `add`, `detach`, `reparent`,
  `attach`, `is_ancestor`, `set_local`, `look_at`, `set_visible`,
  `set_render_order`, `set_layers`, `mark_dirty`, `mark_deform_dirty`,
  `update_world`, `collect_subtree`, `for_each`, `for_each_mut` y las tres
  revisiones.
- Escena: `Scene.new/owner/root/len/node`, `add_group/add_mesh/add_camera/
  add_light`, `mesh/camera/light`, `destroy_node`, `detach`, `reparent`,
  `attach`, los setters, `update_world`, `collect_subtree`, `for_each`,
  `for_each_mut`, `intern_name`, `resolve_name`, `name`, `set_name`,
  `set_user_data`, `user_data`, `remove_user_data`, las revisiones, `audit` y
  `close`.
- Stores: `Store<T>.new/insert/remove/get/contains/len/clear`, records,
  `StoreAudit.total/is_empty` y `CloseReport`.

Todo item `pub` lleva doc comment `///`.

## Invariantes

- **Un dueño, muchas vistas.** La arena de nodos es la única dueña de `Node`;
  los ids son generacionales y un id muerto nunca resuelve (`Option.None`).
- **Listas intrusivas.** `first_child`/`last_child`/`next_sibling`/
  `prev_sibling` se actualizan por slot lógico, nunca denso: `swap_remove` de
  la arena mueve el valor pero conserva su id y sus enlaces.
- **Sin ciclos.** `reparent`/`attach` rechazan `parent` dentro del subárbol del
  nodo, incluido `parent == id`, sin mutar. La raíz es inmutable:
  `detach`/`reparent`/`attach`/`destroy` no la tocan.
- **Profundidad cacheada.** Raíz 0; `add` usa `parent.depth + 1`; `detach`
  recalcula el subárbol desde 0; `reparent`/`attach` recalculan todo el
  subárbol movido.
- **Suciedad.** `DIRTY_LOCAL` marca TRS sin aplicar; `DIRTY_WORLD` marca un
  descendiente forzado. `update_world` recorre desde la raíz con la pila
  retenida del grafo, recalcula solo lo sucio, fuerza los hijos de lo
  recalculado, limpia banderas y es idempotente. Los huérfanos no se recorren:
  se actualizan al reattach (I-6).
- **Tres revisiones monótonas.** `structural`, `transform` y `deform` empiezan
  en 0 y solo crecen con la tabla del brief de M1; las no-op y las fallidas no
  las suben. `for_each_mut` agrega: como mucho +1 por contador y llamada.
- **Cierre único.** `Scene.destroy_node` (subárbol) y `Scene.close` (todo) son
  los únicos cierres públicos; el orden interno es grafo → payloads → stores.
  `close` es idempotente y no resetea el interner de nombres.
- **Nombres por dueño.** `StrId.owner` ata un nombre a su escena: un id de una
  escena no resuelve en otra.
- **Dos fases.** Los cambios estructurales durante un recorrido se hacen con
  `collect_subtree` (fase 1) y luego mutando (fase 2).

## Decisiones

- **D-01.** Composición, no herencia: `Node` combina `NodeId` y `Payload`; los
  datos de dominio viven en stores laterales.
- **D-02.** Sin setters mágicos: la edición es la superficie `Node.set_*`
  dentro de `for_each_mut`, y el grafo agrega las revisiones.
- **D-03.** Sin callbacks en el grafo: los eventos son `Msg` tipados de la capa
  de app; `Node` no guarda closures.
- **I-1.** `MeshStore`/`CameraStore`/`LightStore` se realizan como
  `Store<Mesh|Camera|Light>`; `type X = Store<Y>` no compila en 0.0.19.
- **I-2.** `MaterialStore`/`GeometryStore` llegan con `blood3d.material` y
  `blood3d.geometry` en M2; aquí solo se documenta su dueño y su cierre.
- **I-3.** `UserDataStore` es `Map<NodeId, UserData>`, no una arena.
- **I-4.** `SceneGraph.destroy`/`clear` son privados: el cierre público es de
  `Scene`.
- **I-5.** `Trs` usa `math.Vec3`/`math.Quat` directamente; los adaptadores de
  M2 no cambian su layout v1.
- **I-6.** `update_world` recorre desde la raíz; un subárbol detached conserva
  su último mundo y se actualiza al reattachearse (semántica de `three`).

## Layouts

`Node` = 180 B (techo 192) y `Trs` = 40 B, congelados en M1; tabla campo a
campo en `docs/layouts.md`. Los tests de `std.mem.size_of` son la puerta.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood test pkg/blood3d/scene            # suite del paquete
blood test pkg/blood3d/scene -k graph   # un filtro
blood test pkg/blood3d/core -k arena    # with_mut
blood check && blood test && blood lint
tools/ai-gates.sh no-gpu
tools/check-context.sh                 # este fichero ≤ 200 líneas

# probe wasm (solo compilación, Q-12)
blood build blood3d.scene.wasm_probe.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-scene-probe.wasm

# bench de update_world (10 000 nodos, 1 000 sucios)
blood bench -k update_world
```

Las properties usan `verify.property`/`verify.spec` de `pkg/verify`
(`test_deps`, semilla fija 20261223).

# AGENTS · blood3d.scene (alcance M2)

Cámara, frustum, luces y sus stores. **Este paquete es, de momento, el alcance de
M2**: contiene solo los tipos de datos que M2 cierra y no el grafo de escena
(`NodeId`, `Node`, `Trs`, `SceneGraph`, `Scene`), que son de M1 y viven en sus
propios ficheros. Cuando M1 llegue al merge, este paquete se queda con sus
ficheros y M1 añade los suyos; nada de aquí depende del grafo.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `camera.blood` | `Projection`, `DepthRange`, `Perspective`, `Orthographic`, `CameraError`, `Camera` (228 B, congelada) |
| `frustum.blood` | `FrustumPlane`, `Frustum`, `FRUSTUM_PLANE_COUNT`, la extracción de planos |
| `light.blood` | `LightKind`, `LightError`, `Light` (36 B) |
| `light_shadow.blood` | `LightShadow` y `LightShadowStore` (sidecar por `LightId`) |
| `store.blood` | `CameraId`, `CameraStore`, `LightId`, `LightStore` |
| `test_support.blood` | helpers privados de los tests (`near_mat4`, …) |

## Invariantes

- **Convención RH, Y-up, column-major, radianes.** Delante de la cámara es `-Z`.
- **`view = inverse(world)`.** `Camera.set_world(world)` recibe la matriz
  **cámara-a-mundo**, no la vista; un `world` singular devuelve `false` y no muta
  la cámara (test: `camera: a singular world is refused…`).
- **`DepthRange` en `flags`.** Bit 0 = `NegativeOneToOne` (0 = `ZeroToOne`, D-07).
  `ZeroToOne` usa `perspective_rh_zo`/`orthographic_rh_zo`; `NegativeOneToOne`
  usa las variantes `_no`. Cambiar de rango reconstruye la matriz de proyección.
- **`Camera` cierra layout en M2.** 228 B medidos, techo 256 B,
  `LAYOUT_VERSION = 1`, `Projection` es cerrado. Añadir una proyección es
  `LAYOUT_VERSION + 1`, no un campo opcional.
- **El frustum necesita la convención de profundidad.** La matriz no la lleva
  escrita de forma recuperable, así que `Frustum.from_view_projection(vp)` asume
  `ZeroToOne` (el valor por defecto) y `from_view_projection_range(vp, range)` es
  la forma explícita; `Camera.frustum()` pasa la del propio camera. Los planos se
  normalizan y se orientan hacia dentro; una matriz degenerada produce el plano
  "todo dentro" en vez de rechazar geometría en silencio.
- **`Light` no cierra en M2.** 36 B medidos y el techo es 36 B; M10 lo cierra o
  mueve `range`/conos a `LightShadowStore`. El color es lineal, `intensity >= 0`,
  `range >= 0` (0 = infinito) y `0 <= inner_cone <= outer_cone <= PI/2` para spot.
  `Ambient`/`Directional` ignoran `range` y conos: se documenta, no se valida en
  contra.
- **La sombra nunca vive en `Light`.** Viaja en `LightShadowStore`, indexada por
  `LightId` y validada por generación, y no filtra valores entre generaciones.
- **Cámara y luz tienen un solo dueño.** No son `Copy`: el store las recibe por
  `move`, así que un valor de 228 B no se duplica por accidente.

## Layouts

| Tipo | Tamaño | Estado |
|---|---|---|
| `Camera` | 228 B medidos (techo 256 B) | **congelado (M2, v1)** |
| `Perspective` | 16 B | congelado |
| `Orthographic` | 24 B | congelado |
| `Light` | 36 B medidos (techo 36 B) | open (cierra en M10) |
| `LightShadow` | 20 B medidos | open (M5/M10) |
| `CameraId` / `LightId` | 8 B | congelado |

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/scene
blood test pkg/blood3d/scene -k camera
blood test pkg/blood3d/scene -k frustum
blood check ; blood lint pkg
```

Los tests duros son `camera: projection matches math and round-trips` (proyección
idéntica a `math`, inversa de `view_projection` ≈ identidad, frustum que contiene
el origen y rechaza lo que está detrás), `camera: invalid projections fail with a
B3D code`, `light: fits the ceiling and validates cones` y el techo
`size_of<Camera>() == 228`.
