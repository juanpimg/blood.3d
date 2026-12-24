# Huecos de paridad con three.js

> **Nota histórica (M0):** este documento refleja la partición inicial de 313
> filas. La partición vigente en Release 1.0 es **318/318 familias cubiertas**
> (`docs/parity-status.json`, verificada por `tools/parity/check.sh`); los cinco
> «huecos del manifiesto» listados abajo ya están `covered` en P1. Las secciones
> de conteo se conservan como acta histórica, no como estado actual.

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
filas de `docs/parity-status.json`.

Resultado del cruce:

| Clase | Ficheros | Qué significa |
|---|---:|---|
| Citados por alguna familia | 711 | tienen fila en el inventario |
| Tripas de una familia | 466 | sin fila propia, pero la familia existe y los cubre |
| **Huecos reales** | **75** | feature de three.js sin familia y sin entrada de cola |
| Barriles y re-exports | 10 | `src/Three*.js`, `Addons.js`, `Geometries.js`… sin feature propia |

Los 466 «tripas» no son un hueco: son la implementación de algo que sí está
particionado. Por ejemplo `src/renderers/common/` (68 de 72 ficheros) es el
interior de `R-01`, `R-09` y `R-14`; `src/nodes/` (219 de 226) es el grafo de
nodos que `S-05` declara diferencia intencional; `src/renderers/webgl-fallback/`
(11 de 12) es el backend de `R-02`. La familia existe; lo que no existe es una
fila por fichero, y no la habrá: la partición es por familia, no por fichero.

Los 75 huecos se reparten así:

| Grupo | Ficheros | Tier / familia | Motivo |
|---|---:|---|---|
| MaterialX (`MaterialXLoader` + `loaders/materialx/`) | 13 | ninguna | intérprete de grafos en runtime; choca con D-05 y `B-WASM-P1` lo excluye |
| Utilidades de `examples/jsm/utils/` | 10 | ninguna | helpers de app, no contrato de biblioteca |
| Utilidades de `examples/jsm/math/` | 9 | ninguna | conveniencia (`Capsule`, `OBB`, `Halton`, ruido, `Lut`) |
| Escena JSON de three.js (`ObjectLoader`, `MaterialLoader`…) | 6 | ninguna | serialización con `is*` y herencia; viola D-01 |
| Loaders de nicho (VRML, JXL, KMZ, LDraw, TTF, TGA) | 6 | LD-16 (P1, un solo slot) | C1-09 admite **un** formato extra; el que se elija desplaza al resto |
| Nubes de puntos y volúmenes científicos (PCD, PDB, XYZ, VTK, NRRD) | 5 | ninguna | formatos de dominio, fuera del corpus del plan |
| Materiales fuera de la partición (MeshNormal, MeshMatcap, Shadow, MeshDistance) | 4 | **ninguna** | hueco del manifiesto: existen en r188 y no están en ningún tier |
| LightWave LWO | 4 | ninguna | formato nicho, parser IFF propio |
| Collada | 3 | ninguna | el roadmap M21 lo llama «opcional» |
| Geometrías de examples (BoxLine, Loft, Teapot) | 3 | ninguna | conveniencia; las primitivas del core están en G-02..G-17 |
| Materiales de examples (LDraw, WoodNodeMaterial) | 3 | ninguna | acoplados a LDraw o al sistema de nodos |
| Captura BVH y MDD | 2 | ninguna | MOCAP y vertex cache pregrabados |
| Sondas de capacidad (`capabilities/WebGL`, `WebGPU`) | 2 | ninguna | el host consulta capacidades y las pasa como dato (R-04) |
| `CatmullRomCurve3` | 1 | **ninguna** | hueco del manifiesto: M-23 cubre `Curve`/`CurvePath`, P2 cubre Bézier/arco/línea/spline, Catmull-Rom no está |
| `ProjectorLight` | 1 | ninguna | light con proyector, solo WebGPU; el equivalente es P2-light-ies |
| `FlakesTexture` | 1 | ninguna | generador de textura de demo |
| `src/utils.js` | 1 | ninguna | helpers privados (heaps, typed arrays) |
| `FrustumArray` | 1 | P2-camera-array | interno de `ArrayCamera` |

## Los cinco huecos del manifiesto

No todos los huecos son una decisión. Estos cinco son **errores de cobertura**
de la partición actual, no diferencias intencionales, y se arreglan en un PR
que toque el manifiesto (los conteos 71/87/97/58 están pinneados):

1. **`MeshNormalMaterial`, `MeshMatcapMaterial`, `ShadowMaterial`,
   `MeshDistanceMaterial`** existen en `src/materials/` y no aparecen en
   ninguna fila. `Mat-08` cubre `MeshDepthMaterial`, que es el mismo rol con
   otro buffer de salida, pero no son el mismo material.
2. **`CatmullRomCurve3`** no está en ninguna fila, aunque es la curva que más
   usa three.js en ejemplos de cámara y tubos.
3. **`TGALoader`** queda fuera mientras M16 llama «opcionales» a DDS/TGA:
   `DDSLoader` sí tiene fila (P2-loader-dds), TGA no. O se añade o se corrige
   la prosa de M16.
4. **`ColladaLoader`** aparece como «opcional» en M21 sin fila que lo recoja.
5. **Los cuatro loaders de nicho y MaterialX** compiten por un único slot
   LD-16/C1-09, así que la mayoría se queda fuera por construcción. Eso es una
   decisión; lo que no está escrito es *cuál* formato gana.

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
  `test_id` y `example_id`, que en M0 están vacíos a propósito.
- No afirma que la partición sea completa: los cinco huecos del manifiesto
  están listados precisamente porque no lo es.
- No hay todavía verificación automática de este documento. El cruce
  fichero↔familia se hizo una sola vez sobre el árbol de referencia; la
  partición en `main` es autosuficiente y no descarga nada en CI.
