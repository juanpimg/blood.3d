# Huecos de paridad con three.js

> **Nota histórica (M0):** este documento refleja la partición inicial de 313
> filas. La partición vigente en Release 1.0 es **318/318 familias cubiertas**
> (`docs/parity-status.json`, verificada por `tools/parity/check.sh`). Los seis
> «huecos del manifiesto» que se listaban abajo ya están cerrados: cinco añadieron
> fila propia en `358bd69` (`Mat-18`..`Mat-21`, `M-29`) y `TGALoader` se asignó a
> `LD-02` con decodificación real y tests. Las secciones de conteo se conservan
> como acta histórica y se reconcilian con el estado vigente.

Lista honesta de lo que three.js **0.188.0** (tag `r188`, commit
`ef8cc6431ec0caea30aa9326dcf5d55d83f77391`) tiene y blood.3d **no va a tener en
la 1.0**. Cada entrada dice el motivo, qué tier la cubre (si alguno) y qué
decisión la ampara. Lo que sí entra en 1.0 está en `docs/parity-inventory.md`.

Este documento no es una excusa: es la contrapartida de
`docs/parity-inventory.md`. Allí se enumera lo que se cubre; aquí, lo que se
deja fuera y por qué.

## Cómo se midió

El universo son los 1 262 ficheros de three.js r188: 767 en `src/` y 495 en
`examples/jsm/` (los mismos conteos que registra `docs/parity-manifest.json`). Se listó el árbol completo con la
API de GitHub (`/repos/mrdoob/three.js/git/trees/<commit>?recursive=1`, 6 440
entradas, sin truncar) y se cruzó cada ruta con el `three_subject` de las 313
filas de `docs/parity-status.json` del acta de M0.

Resultado del cruce en M0 y reconciliación con las 318 filas vigentes:

| Clase | M0 (313 filas) | Vigente (318 filas) | Qué significa |
|---|---:|---:|---|
| Citados por alguna familia | 711 | 717 | tienen fila en el inventario (+6: 4 materiales, `CatmullRomCurve3`, `TGALoader`) |
| Tripas de una familia | 466 | 466 | sin fila propia, pero la familia existe y los cubre |
| **Huecos reales** | **75** | **69** | feature de three.js sin familia y sin entrada de cola |
| Barriles y re-exports | 10 | 10 | `src/Three*.js`, `Addons.js`, `Geometries.js`… sin feature propia |

Los 466 «tripas» no son un hueco: son la implementación de algo que sí está
particionado. Por ejemplo `src/renderers/common/` (68 de 72 ficheros) es el
interior de `R-01`, `R-09` y `R-14`; `src/nodes/` (219 de 226) es el grafo de
nodos que `S-05` declara diferencia intencional; `src/renderers/webgl-fallback/`
(11 de 12) es el backend de `R-02`. La familia existe; lo que no existe es una
fila por fichero, y no la habrá: la partición es por familia, no por fichero.

Los 69 huecos vigentes se reparten así:

| Grupo | Ficheros | Tier / familia | Motivo |
|---|---:|---|---|
| MaterialX (`MaterialXLoader` + `loaders/materialx/`) | 13 | ninguna | intérprete de grafos en runtime; choca con D-05 y `B-WASM-P1` lo excluye |
| Utilidades de `examples/jsm/utils/` | 10 | ninguna | helpers de app, no contrato de biblioteca |
| Utilidades de `examples/jsm/math/` | 9 | ninguna | conveniencia (`Capsule`, `OBB`, `Halton`, ruido, `Lut`) |
| Escena JSON de three.js (`ObjectLoader`, `MaterialLoader`…) | 6 | ninguna | serialización con `is*` y herencia; viola D-01 |
| Loaders de nicho (VRML, JXL, KMZ, LDraw, TTF) | 5 | LD-16 (P1, un solo slot) | C1-09 admite **un** formato extra; el que se elija desplaza al resto |
| Nubes de puntos y volúmenes científicos (PCD, PDB, XYZ, VTK, NRRD) | 5 | ninguna | formatos de dominio, fuera del corpus del plan |
| LightWave LWO | 4 | ninguna | formato nicho, parser IFF propio |
| Collada | 3 | ninguna | el roadmap M21 lo llama «opcional» sin fila que lo recoge |
| Geometrías de examples (BoxLine, Loft, Teapot) | 3 | ninguna | conveniencia; las primitivas del core están en G-02..G-17 |
| Materiales de examples (LDraw, WoodNodeMaterial) | 3 | ninguna | acoplados a LDraw o al sistema de nodos |
| Captura BVH y MDD | 2 | ninguna | MOCAP y vertex cache pregrabados |
| Sondas de capacidad (`capabilities/WebGL`, `WebGPU`) | 2 | ninguna | el host consulta capacidades y las pasa como dato (R-04) |
| `ProjectorLight` | 1 | ninguna | light con proyector, solo WebGPU; el equivalente es P2-light-ies |
| `FlakesTexture` | 1 | ninguna | generador de textura de demo |
| `src/utils.js` | 1 | ninguna | helpers privados (heaps, typed arrays) |
| `FrustumArray` | 1 | P2-camera-array | interno de `ArrayCamera` |

## Los seis huecos del manifiesto: estado y alcance real

Estos seis no eran decisiones de diseño sino errores de cobertura del acta de
M0: features presentes en r188 y ya implementadas en blood.3d sin fila que las
reclamara. Estado vigente, con el alcance escrito sin exagerar:

| Feature de r188 | Fila | Test que la acredita | Alcance real en 1.0 |
|---|---|---|---|
| `MeshNormalMaterial` | `Mat-18` (P1) | `pkg/blood3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-18 v2: MaterialKind.Normal encodes camera-space normal and ignores lights` | **Integrado en v2**: `MaterialKind.Normal` → `shade_pixel_v2` (normal de vista `n*0.5+0.5`, sin luces) y `FLAG_FLAT_SHADING` en `v2_shade_piece` |
| `MeshMatcapMaterial` | `Mat-19` (P1) | `pkg/blood3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-19 v2: MeshMatcapMaterial samples the matcap texture by view normal` | **Integrado en v2**: `MaterialKind.Matcap` → `shade_pixel_v2`, textura en `MapSlot.BaseColor` por `matcap_uv(n_view)`; sin textura, fallback `shade_matcap` |
| `ShadowMaterial` | `Mat-20` (P1) | `pkg/blood3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-20 v2: ShadowMaterial draws only the shadowed area with its opacity` | **Integrado en v2**: `MaterialKind.Shadow` → `shade_pixel_v2`, visibilidad real de `ShadowMap`/CSM (suelo 0) con `shade_shadow_material` |
| `MeshDistanceMaterial` | `Mat-21` (P1) | `pkg/blood3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-21 v2: MeshDistanceMaterial encodes radial distance from the light` | **Integrado en v2**: `MaterialKind.Distance` → `shade_pixel_v2` con `blood3d.scene.DistanceMaterial.encode_depth`; ref/near/far en campos existentes de `Material` |
| `CatmullRomCurve3` | `M-29` (P1) | `pkg/blood3d/geometry/curves_tests.blood` · `M-29: CatmullRomCurve3 passes through every control point and honours closed/tension` | **Integrado**: `Curve.catmull_rom` (abierta/cerrada, `tension`) en `blood3d.geometry` |
| `TGALoader` | `LD-02` (P0) | `pkg/blood3d/loaders/textures/load_tests.blood` · `TGALoader: detect_format and load_image decode uncompressed true-color TGA` | **Integrado en la fachada**: `detect_format` → `load_image` → `decode_tga` (24/32-bit sin comprimir, top/bottom); PNG/JPEG/EXR/KTX2/DDS siguen pasando al host |

Las cinco primeras se añadieron como filas en `358bd69` (318 familias:
71/92/97/58); `TGALoader` se cubre dentro de `LD-02` (la familia de loaders de
imagen, dueño `blood3d.loaders.textures`) sin duplicar familia ni cambiar los
conteos pinneados. `M-29` conserva `owner: blood3d.core` de la semilla P1 aunque
la implementación vive en `blood3d.geometry`, igual que `M-23`/`M-24`
(`docs/parity-decisions.md`).

Dos puntos del acta de M0 siguen abiertos como decisiones, no como huecos de
implementación:

4. **`ColladaLoader`** aparece como «opcional» en M21 sin fila que lo recoja:
   sigue fuera del corpus de 1.0.
5. **Los loaders de nicho y MaterialX** compiten por el único slot
   `LD-16`/`C1-09`. El slot lo ocupa `3MFLoader` (`blood3d.loaders.formats`),
   `TGALoader` se resuelve por `LD-02`, y el resto queda fuera por construcción.

## Diferencias intencionales que no son huecos

Estas no son carencias: son sustituciones deliberadas, registradas como `D-xx`
en `docs/parity-decisions.md`.

- **D-01 / D-02 / D-03.** No hay herencia, ni setters mágicos, ni
  `EventDispatcher` con closures en campos. Todo `ObjectLoader`/`is*` cae por
  diseño; se sustituye por `NodeId`/`Payload`/`Msg`.
- **D-05.** El grafo de nodos y TSL en runtime no existe. `src/nodes/` (226
  ficheros, 219 sin fila propia) y `src/materials/nodes/` (20 de 20) quedan
  cubiertos por `S-05` como diferencia intencional: variantes compile-time y
  WGSL como dato. Los 44 ficheros de `examples/jsm/tsl/` sin fila caen por lo
  mismo, salvo los que sí tienen entrada P2 (`P2-tsl-display`, `-lighting`,
  `-utils`).
- **D-06.** No hay `WebGLRenderer` global con estado implícito: el servicio
  `Renderer` se inyecta.
- **D-07.** Profundidad en `[0, 1]`, no en `[-1, 1]`.
- **D-08.** El núcleo no toca DOM ni red. Todo loader de navegador
  (`ImageLoader`, `FileLoader`, `ImageBitmapLoader`) vive detrás de un host.
- **D-09.** `VSM` no entra en el camino P0; es `P2-shadow-vsm`.

## Nombres del plan que no existen en r188

Verificado contra el árbol real. No se corrigieron los ids (la partición está
pinneada), pero el sujeto ya apunta al módulo real y conviene saberlo:

| Fila | Nombre en el plan | Qué hay realmente en r188 |
|---|---|---|
| `P-04` | `CopyPass` | no existe: `ShaderPass` + `CopyShader` |
| `P-09` | `SSAOPass` | no existe: SSAO va como nodo TSL (`SSAONode`) |
| `P2-object-reflector` | `Refractor` | no existe: solo `Reflector` (y `ReflectorNode`) |
| `P2-shadow-vsm` | `VSMShadowMap` | existe como constante + `ShaderLib/vsm.glsl.js`, no como clase |
| `O-15` | «Matrices, frustum culling, render order» | no es un fichero: `projectObject` en `WebGLRenderer` y `painterSortStable` en `WebGLRenderLists` |

## Lo que queda fuera por presupuesto, no por imposibilidad

- **`B-WASM-P1` ≤ 1200 KiB** excluye explícitamente USD, MaterialX, física y
  XR del bundle P1. Por eso `P2-loader-usd`, `P3-physics-*` y
  `P3-inspector-*` existen como familias y no como código de 1.0.
- **Un solo slot de loader extra (LD-16)** convierte los loaders de
  `examples/jsm/loaders/` en una elección excluyente: de sus 53 entradas de
  primer nivel, 16 no tienen fila.

## Lo que este documento no afirma

- No afirma que los 466 ficheros «internos» estén cubiertos *funcionalmente*:
  dice que su familia existe y tiene fila. La cobertura real se mide con
  `test_id`, que hoy apunta a tests concretos por familia.
- No afirma que todas las filas `covered` estén integradas en el pipeline de
  render completo. Sí lo están `Mat-18`..`Mat-21` en el rasterizador v2
  (`render_scene_v2`), con estos límites explícitos frente a r188: el G-buffer
  v2 tiene una sola capa, así que `ShadowMaterial` escribe RGBA con alfa de
  oclusión pero no compone múltiples capas transparentes sobre una escena;
  `Matcap` usa `matcap_uv` (escala `0.49`, sin corrección de `viewDir` ni mapas
  de normal/alfa); y `Distance` escribe profundidad normalizada en gris lineal
  `[0,1]`, no el empaquetado RGBA de `packDepthToRGBA` para point lights.
- No afirma que la partición del acta de M0 fuera completa: los seis huecos del
  manifiesto están cerrados y las 69 entradas restantes son decisiones o
  exclusiones documentadas arriba.
- No hay verificación automática del cruce fichero↔familia con el árbol de
  r188. El cruce se hizo una sola vez sobre el árbol de referencia; la
  partición en `main` es autosuficiente y no descarga nada en CI.
