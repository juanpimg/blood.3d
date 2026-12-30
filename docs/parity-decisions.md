# Decisiones de paridad

> **Estado v0.1.0 (30 dic 2026):** la partición vigente es **330/330 familias
> cubiertas** (P0 71 · P1 92 · P2 109 · P3 58) con **43 huecos documentados**
> en `docs/parity-gaps.md`, verificada por `tools/parity/check.sh`. Estas
> decisiones cubren la paridad **funcional de API/utilidades frente a three.js
> r188**; los efectos en vivo del runtime web (LOD, partículas, SSR, sondas GI,
> GTAO/TAA, luces y draw dirigido por GPU en WebGPU) se documentan en
> `docs/state.md`, `js/web/README.md` y `bench/comparison-threejs.md`, donde
> también se publican las derrotas medidas frente a r188.

Las diferencias intencionales con three.js y las decisiones de tier que las
acompañan. Cada `D-xx` de esta tabla está referenciada desde
`docs/parity-status.json` (`decision_id`) cuando una familia la necesita, y
desde `docs/parity-inventory.md` en la columna `Decisión`.

La referencia de paridad es three.js **0.188.0** (tag `r188`), pinneada en
`docs/parity-manifest.json`.

## Diferencias intencionales (`D-01`..`D-09`)

| ID | three.js | cherry3d | Motivo | Receta de migración | Familias afectadas |
|---|---|---|---|---|---|
| D-01 | `Object3D` con herencia y banderas `is*` (`isMesh`, `isLight`…) | `NodeId` + `Node` + `Payload` + stores tipados | Blood no tiene herencia; la composición es nativa | Sustituir `new Mesh(geometry, material)` y los `if (obj.isMesh)` por un alta de nodo con su `kind`/`Payload` en la escena, y discriminar por el payload o el `kind`, nunca por bandera `is*` | M-17, O-01 |
| D-02 | Mutación in-place (`mesh.position.x = …`, `obj.rotation.y = …`) | `graph.set_local(id, Trs…)` a través del dueño | Préstamos sin setters mágicos: el dueño de la escena controla cuándo cambia el grafo | Leer con `local(id)` solo durante la operación; escribir con `set_local`/`set_trs`; no guardar la referencia al `Trs` entre llamadas ni mutarla después | O-01 |
| D-03 | `EventDispatcher` por objeto con closures en campos | Mensajes `Msg` tipados en la capa de app | Blood no guarda closures en campos; el despacho es explícito y testeable | Registrar handlers en un dispatcher de app por tipo de `Msg`; el objeto emite un `Msg` con su `NodeId`, no un callback; migrar `addEventListener`/`dispatchEvent` a ese registro | M-17 |
| D-04 | Objetos `Uniform` mutables compartidos | Descriptores de datos + `FrameRing` | Uniforms por frecuencia, sin estado global mutable ni carreras entre frames | Declarar el layout del uniform como dato, escribir por frame en el `FrameRing` y enlazar por descriptor; eliminar el objeto uniform mutable compartido | M-20 |
| D-05 | Grafo de nodos en runtime + TSL | Variantes tipadas en compile-time y WGSL como dato | Ligereza: cero objetos `Node` por frame y cero evaluación dinámica del grafo | Identificar las features del grafo, declararlas como variantes compile-time que generan WGSL; el TSL que no tenga variante equivalente se traduce a WGSL como escape o se descarta | S-01, S-02, S-03 |
| D-06 | `WebGLRenderer` como objeto global con estado implícito | `service Renderer` con `Renderer.Cpu` / `Renderer.Gpu` | Backend inyectable y testable: software determinista y GPU real comparten contrato | Inyectar el servicio `Renderer` (instancia explícita o `needs`) en vez de instanciar un renderer global; el host crea contexto y surface, el servicio solo graba comandos | R-01 |
| D-07 | Profundidad OpenGL `[-1, 1]` | `[0, 1]` (ZO) por defecto; variantes `*_rh_no` para OpenGL | WebGPU, Metal y Vulkan usan `[0, 1]`; solo el backend WebGL2/OpenGL necesita `[-1, 1]` | Convertir matrices de proyección y clear de profundidad al rango ZO; usar las variantes `_rh_no` únicamente en el backend WebGL2 (R-02) | C-01, C-02, C-03 |
| D-08 | JS + DOM (`document`, `fetch`, `File`, workers) | Núcleo puro + hosts con traits | Portabilidad nativa y wasm: el núcleo no nombra FFI, `std.sys` ni `ui` | Mover toda dependencia de DOM, red o FS detrás de interfaces de host (`Fs`, `Http`, `Canvas`, colas de mensajes) implementadas por `host.web`/`host.native`; el núcleo recibe bytes y mensajes | LD-01 |
| D-09 | `L-10` con `Basic`, `PCF`, `PCFSoft` y `VSM` en la misma familia P0 | `L-10` P0 = `Basic`/`PCF`/`PCFSoft`; `VSM` es un overlay aparte, P2 en la partición de M0 (C1-06) | El VSM no cabe en el camino P0 sin lenguaje condicional ("si el presupuesto lo permite"); moverlo a P1 rompería los conteos pinneados del manifiesto (71/87/97/58) | Tratar `VSM` como pase propio sobre `R-12` en C1-06; el camino P0 nunca lo menciona | L-10 |

## Notas

- **Conteos vigentes:** los conteos `71/87/97/58` citados en `D-09` y abajo
  pertenecen a la partición M0. En Release 1.0 el manifiesto tiene 318 filas
  (`71/92/97/58`), todos cubiertos; `D-09` mantiene vigente el alcance de VSM.

- **Commit y tag.** `three_commit` es el commit al que apunta el tag anotado
  `r188` (`ef8cc643…`); el SHA del objeto tag (`8fdbde6a…`) se conserva en
  `three_tag_object` porque no es un commit y nunca debe usarse como pin de
  checkout (`git rev-parse HEAD` de un checkout de `r188` devuelve el commit).
  Los conteos quedan registrados en `docs/parity-manifest.json`.
- **Tiers.** `P0`/`P1` son las semillas fijadas por el plan y viven en
  `tools/parity/gen.sh`; `P2`/`P3` se triagean en `tools/parity/p23.tsv`
  (97/58) y se revisan en el PR. Una familia no cambia de tier sin actualizar
  el manifiesto y este documento.
- **Estados iniciales.** Todas las filas empiezan `pending`: P0/P1 con su
  `milestone` del roadmap (o `C1-xx` si están en la cola 1.x) y P2/P3 con
  `owner: unassigned`. `pending` no es estado final para P2/P3
  (`check.sh --phase release` lo rechaza).
- **VSM y `D-09`.** `L-10` se parte por overlay: P0 son `Basic`/`PCF`/`PCFSoft`
  y `VSM` se entrega en C1-06. La partición de M0 mantiene `P2-shadow-vsm`
  como P2: re-tirarlo a P1 exigiría tocar la semilla P1 de `tools/parity/gen.sh`
  y los conteos pinneados del manifiesto (71/87/97/58), que `tools/parity/check.sh`
  verifica. `D-09` fija el alcance (VSM nunca es P0) y el roadmap §3.3 lo
  registra como P2.

## Correcciones de dueño en M2

La regla dura "`cherry3d.core` solo nombra `std`" (AGENTS.md raíz, §2.2) obliga a
corregir el dueño de las familias que necesitan `math` o `color`. **No se duplica
ningún tipo y no se cambia el tier**: solo cambia la columna `owner` del
manifiesto para que apunte al paquete que de verdad implementa el adaptador.

| Familia | Dueño en la semilla | Dueño real en M2 | Dónde vive |
|---|---|---|---|
| M-01 `Vector2/3/4` | `cherry3d.core` | `cherry3d.geometry` | reexportado tal cual desde `pkg/math`; `core` no puede nombrarlo |
| M-02 `Matrix2/3/4` | `cherry3d.core` | `cherry3d.geometry` | `Mat2` es nuevo (`geometry.Mat2`), `Mat3/4` son de `math` |
| M-03 `Quaternion` | `cherry3d.core` | `cherry3d.geometry` | `math.Quat` + `math.EulerRot`, sin envolver |
| M-04 `Euler` | `cherry3d.core` | `cherry3d.geometry` | `geometry.Euler` (math solo trae `EulerRot`) |
| M-05 `Color`, `ColorManagement` | `cherry3d.core` | `cherry3d.material` | `material.Color` sobre `color.Rgb`/`ColorSpace` |
| M-06 `Box3, Sphere, Plane, Ray, Frustum` | `cherry3d.core` | `cherry3d.geometry` | `math.Aabb`/`math.Ray` reales; `Sphere`/`Plane` en `geometry`; `Frustum` en `scene` |

Además:

- **M-10 `MathUtils`** se queda en `cherry3d.core`: son funciones escalares sobre
  `std.f32`, sin `math`.
- **M-20 `Uniform`, `UniformsGroup`** figuraba con dueño `cherry3d.render`, pero
  §6 de M2 lo entrega en `cherry3d.shader`. El tipo vive ahí; `cherry3d.render` lo
  usará (y podrá reexportarlo) en M3/M4. La fila pasa a `covered` con dueño
  `cherry3d.shader` y nota, no se duplica el tipo.
- **M-21 `Clock` y M-22 `Timer`** se entregan en `cherry3d.core` porque son
  relojes virtuales sobre `u64`, sin `math`. La fila de §6 de M2 los citaba como
  extensiones de `scene`: la reconciliación está en `pkg/cherry3d/core/AGENTS.md`
  y `pkg/cherry3d/scene/AGENTS.md`.
- **M-23 `Curve, CurvePath` y M-24 `Shape, ShapePath, Path`** se entregan en
  `cherry3d.geometry` (no en `core`): usan `math.Vec2/3`.
- **M-11 `Interpolant`** no está en esta lista: sigue siendo de M18 y la fila
  sigue `pending`. M2 entrega el tipo puro `geometry.Interpolant` como
  preparación, no como paridad cerrada.

## Cierre de los seis huecos del manifiesto (Release 1.0)

El cruce de `docs/parity-gaps.md` contra r188 dejó seis features implementadas
sin fila. `358bd69` añadió cinco filas (`Mat-18`..`Mat-21`, `M-29`), con lo que
el manifiesto pasó de 313 a 318; la sexta, `TGALoader`, se resuelve sin crear
una familia duplicada ni cambiar los conteos:

- **`TGALoader` → `LD-02` (P0).** `LD-02` es la familia de loaders de imagen y
  textura, con dueño `cherry3d.loaders.textures` y test
  `load_tests.blood`. `detect_format` reconoce TGA 24/32-bit sin comprimir
  (tipo 2, sin mapa de color, descriptor válido, payload completo) y
  `load_image` delega en `decode_tga`. TGA no ocupa el slot único
  `LD-16`/`C1-09`, que sigue asignado a `3MFLoader` en
  `cherry3d.loaders.formats`.
- **Granularidad de las filas `Mat-18`..`Mat-21`.** Las cuatro están integradas
  en `render_scene_v2`: `Mat-18` usa `MaterialKind.Normal` (ya existente) con
  `FLAG_FLAT_SHADING`; `Mat-19`/`Mat-20`/`Mat-21` añaden variantes
  compile-time al enum cerrado (`Matcap`, `Shadow`, `Distance`, índices 8..10,
  `all_count() == 11`) sin crecer la tabla congelada de despacho de 8 entradas
  (`MATERIAL_KINDS`/`SHADING_MODELS`, `count() == 8`) ni los layouts congelados
  (`Material` 100 B, `MaterialExtV2` 84 B, `DrawItem` 56 B). `shade_pixel_v2`
  despacha por `MaterialKind` antes de la rama PBR; `Matcap` usa `matcap_uv` y
  `shade_matcap`, `Shadow` usa `shade_shadow_material` con el `ShadowMap`/CSM
  real, y `Distance` delega en `cherry3d.scene.DistanceMaterial.encode_depth`
  reutilizando `emissive`, `roughness` y `metalness` de `Material` como
  referencia/near/far (sin nuevos campos). D-05 se conserva: variantes
  compile-time con `match` exhaustivo, sin despacho dinámico. Límites y tests
  en `docs/parity-gaps.md` y `debug_materials_v2_tests.blood`.
- **`M-29` (`CatmullRomCurve3`).** Conserva `owner: cherry3d.core` de la semilla
  P1 (el canonical del inventario pina `owner`), igual que `M-23`/`M-24`,
  aunque la implementación y sus tests viven en `cherry3d.geometry`.

## Cierre de 17 huecos P2 (318 → 328 familias, acta histórica)

Se añaden diez familias P2 (`tools/parity/p23.tsv`, `docs/parity-status.json`)
para utilidades puras de `examples/jsm/{math,utils,geometries,textures}` y
`ProjectorLight`. Todas son **opt-in** y no tocan el camino de render ni los
layouts congelados; respetan D-01 (sin `is*` ni herencia), D-05 (sin grafo de
nodos ni TSL) y D-08 (sin DOM ni red). Dos diferencias explícitas frente a r188:
`FrameCorners` usa la convención Z `[-1, 1]` del módulo original (el consumo en
el renderer debe convertir a D-07 `[0, 1]`, como hace `ProjectorLight`), y
`generate_flakes_rgba8` sustituye `Math.random()` por SplitMix64 sembrado para
preservar el determinismo bit-exacto. El alcance exacto y los subconjuntos no
implementados están en `docs/parity-gaps.md`.
