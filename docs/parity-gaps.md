# Huecos de paridad con three.js

> **Estado v0.1.0 (rama `feat/gaps`):** 330/330 familias cubiertas
> (`docs/parity-status.json`) y **43 huecos del acta**, de los que **16 están
> cerrados con test** (14 nuevos + 2 históricos cuya fila se eliminó sin
> descontar el titular) y **27 quedan como exclusión por diseño**. El registro
> fichero a fichero con estado, test y alcance real está en
> `docs/parity-gaps.json`, verificado por `tools/parity/gaps-check.sh`.
> Los huecos de esta lista son de API y utilidades frente a three.js r188; no
> describen los efectos en vivo del runtime web, que se detallan en
> `docs/state.md` y `js/web/README.md`.
>
> **Nota histórica (M0):** este documento refleja la partición inicial de 313
> filas. La partición vigente tras el cierre de 17 huecos añadidos como familias
> P2 es **330/330 familias cubiertas** (`docs/parity-status.json`, verificada por
> `tools/parity/check.sh`) y **43 huecos reales** (antes 69). Los seis «huecos del
> manifiesto» que se listaban abajo ya están cerrados: cinco añadieron fila propia
> en `358bd69` (`Mat-18`..`Mat-21`, `M-29`) y `TGALoader` se asignó a `LD-02` con
> decodificación real y tests. Las secciones de conteo se conservan como acta
> histórica y se reconcilian con el estado vigente en el apartado «Cierre de 17
> huecos de `examples/jsm` y `ProjectorLight`».

Lista honesta de lo que three.js **0.188.0** (tag `r188`, commit
`ef8cc6431ec0caea30aa9326dcf5d55d83f77391`) tiene y cherry3d **no va a tener en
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

Resultado del cruce en M0 y reconciliación con las 330 filas vigentes:

| Clase | M0 (313 filas) | Release 1.0 (318 filas) | Vigente (330 filas) | Qué significa |
|---|---:|---:|---:|---|
| Citados por alguna familia | 711 | 717 | 734 | tienen fila en el inventario (+6 en Release 1.0, +17 en el cierre P2) |
| Tripas de una familia | 466 | 466 | 466 | sin fila propia, pero la familia existe y los cubre |
| **Huecos reales** | **75** | **69** | **43** | acta histórica: 16 cerrados con test, 27 exclusiones por diseño |
| Barriles y re-exports | 10 | 10 | 10 | `src/Three*.js`, `Addons.js`, `Geometries.js`… sin feature propia |

**Corrección del cómputo:** la tabla de la edición anterior sumaba 41 filas
mientras el titular decía 43. Los dos ficheros desaparecidos de la tabla
(`FrustumArray` y `TeapotGeometry`) ya estaban cerrados con test antes de
reducir el titular a 43. `docs/parity-gaps.json` los contabiliza como
`closed` para que el total de 43 cuadre sin inflar los huecos abiertos.

Los 466 «tripas» no son un hueco: son la implementación de algo que sí está
particionado. Por ejemplo `src/renderers/common/` (68 de 72 ficheros) es el
interior de `R-01`, `R-09` y `R-14`; `src/nodes/` (219 de 226) es el grafo de
nodos que `S-05` declara diferencia intencional; `src/renderers/webgl-fallback/`
(11 de 12) es el backend de `R-02`. La familia existe; lo que no existe es una
fila por fichero, y no la habrá: la partición es por familia, no por fichero.

Los 27 huecos que quedan abiertos (y los 16 ya cerrados) se reparten así
(entre paréntesis, los que había antes del cierre de 17 ficheros):

| Grupo | Abiertos (cerrados) | Tier / familia | Motivo o cobertura |
|---|---:|---|---|
| MaterialX (`MaterialXLoader` + `loaders/materialx/`) | 13 | ninguna | intérprete de grafos en runtime; choca con D-05 y `B-WASM-P1` lo excluye |
| Utilidades de `examples/jsm/utils/` | 4 (6) | 6 familias P2 cerradas | `ImpostorAtlas`, `LDrawUtils`, `WebGLTextureUtils`, `WebGPUTextureUtils`: helpers de app o DOM/GPU |
| Utilidades de `examples/jsm/math/` | 0 (9) | 4 familias P2 cerradas | `OBB`/`Capsule`, ruido y `Halton`, `Lut`/`ColorConverter`/`ColorSpaces`, `MeshSurfaceSampler` |
| Escena JSON de three.js (`ObjectLoader`…) | 3 (3) | ninguna | `parse_scene_json` convierte object/material/geometry; `AnimationLoader`, `AudioLoader` y `LoaderUtils` siguen fuera (D-01, sin audio) |
| Loaders de nicho (VRML, JXL, KMZ, LDraw, TTF) | 1 (4) | LD-16 (P1) | JXL requiere códec externo fuera de `B-WASM-P1`; VRML/KMZ/LDraw/TTF cerrados |
| Nubes de puntos y volúmenes científicos (PCD, PDB, XYZ, VTK, NRRD) | 0 (5) | — | los 5 cerrados en `cherry3d.loaders.extra` |
| LightWave LWO | 0 (4) | — | cubierto por `parse_lwo` (LWO2) en `cherry3d.loaders.formats` |
| Collada | 0 (3) | — | cubierto por `parse_collada` en `cherry3d.loaders.formats` |
| Geometrías de examples (BoxLine, Loft, Teapot) | 0 (3) | 1 familia P2 cerrada | `BoxLineGeometry`/`LoftGeometry`/`TeapotGeometry` cubiertos |
| Materiales de examples (LDraw, WoodNodeMaterial) | 3 | ninguna | acoplados a LDraw o al sistema de nodos (D-05) |
| Captura BVH y MDD | 0 (2) | — | cerrados en `cherry3d.loaders.extra`, convertibles a `cherry3d.animation.Clip` |
| Sondas de capacidad (`capabilities/WebGL`, `WebGPU`) | 2 | ninguna | el host consulta capacidades y las pasa como dato (R-04) |
| `ProjectorLight` | 0 (1) | `P2-light-projector` | descriptor de proyector y matriz/UV en `cherry3d.scene` |
| `FlakesTexture` | 0 (1) | `P2-texture-flakes` | generador determinista sembrado en `cherry3d.loaders.textures` |
| `src/utils.js` | 1 | ninguna | helpers privados (heaps, typed arrays) |
| `FrustumArray` | 0 (1) | P2-camera-array | cerrado con test; no se descontó del titular 43 |

## Cierre de 14 huecos de carga, captura y escena JSON (paquete `cherry3d.loaders.extra`)

Código puro y determinista en Blood, sin `std.sys`, DOM ni FFI; errores
malformados con `FormatError` (`C3D-0056..0059`) sin traps. Comparación con la
salida de r188 sobre los ficheros pequeños de
`pkg/cherry3d/loaders/formats/extra/fixtures/` mediante
`node tools/parity/threejs-extra-ref.mjs` (salida registrada en
`tools/parity/extra-ref.json`); para TTF, donde `TTFLoader` importa
`opentype.js` desde CDN, la referencia se calculó con `fontTools` sobre el
mismo `.ttf`. El parseo binario de VTK y el `hex` de NRRD se contrastan con los
bytes generados por `tools/parity/gen-extra-fixtures.py`: los parsers binarios
de r188 en esos dos formatos no leen correctamente nuestra cabecera mínima.

| Huecos cerrados | API pública | Alcance real y test |
|---|---|---|
| PCD, PDB, XYZ (3) | `parse_pcd`, `parse_pdb`, `parse_xyz` | `PointCloud`: ascii/binario/binario_comprimido LZF, CPK completo, `CONECT`, colores lineales sRGB. `pkg/cherry3d/loaders/formats/extra/point_clouds_tests.blood` |
| VTK, NRRD (2) | `parse_vtk`, `parse_nrrd` | `POLYDATA` legacy ASCII/binario y volúmenes `raw`/`ascii`/`hex`/`gzip`; sin VTK XML ni NRRD `bz2`. `pkg/cherry3d/loaders/formats/extra/volumes_tests.blood` |
| BVH, MDD (2) | `parse_bvh`, `parse_mdd`, `bvh_to_clip`, `mdd_to_clip` | jerarquía/canales/quaterniones y morph targets big-endian → `cherry3d.animation.Clip`. `pkg/cherry3d/loaders/formats/extra/mocap_tests.blood` |
| LDraw, VRML, KMZ, TTF (4) | `parse_ldraw`, `parse_vrml`, `parse_kmz`, `parse_ttf` | subficheros en memoria y transformación 4×4; subconjunto VRML 2.0; ZIP stored/deflate → `parse_collada`; sfnt/cmap 4 y 12/glyf simple. Sin `LDConfig.ldr`, `ROUTE`/eventos VRML ni CFF. `pkg/cherry3d/loaders/formats/extra/cad_formats_tests.blood`, `ttf_tests.blood` |
| Escena JSON de three.js (3 de 6) | `parse_scene_json` | conversor de `ObjectLoader`/`MaterialLoader`/`BufferGeometryLoader` a `JsonScene`; sin `is*`/herencia (D-01), texturas externas, audio ni clips de `AnimationLoader`. `pkg/cherry3d/loaders/formats/extra/scene_json_tests.blood` |

## Los seis huecos del manifiesto: estado y alcance real

Estos seis no eran decisiones de diseño sino errores de cobertura del acta de
M0: features presentes en r188 y ya implementadas en cherry3d sin fila que las
reclamara. Estado vigente, con el alcance escrito sin exagerar:

| Feature de r188 | Fila | Test que la acredita | Alcance real en 1.0 |
|---|---|---|---|
| `MeshNormalMaterial` | `Mat-18` (P1) | `pkg/cherry3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-18 v2: MaterialKind.Normal encodes camera-space normal and ignores lights` | **Integrado en v2**: `MaterialKind.Normal` → `shade_pixel_v2` (normal de vista `n*0.5+0.5`, sin luces) y `FLAG_FLAT_SHADING` en `v2_shade_piece` |
| `MeshMatcapMaterial` | `Mat-19` (P1) | `pkg/cherry3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-19 v2: MeshMatcapMaterial samples the matcap texture by view normal` | **Integrado en v2**: `MaterialKind.Matcap` → `shade_pixel_v2`, textura en `MapSlot.BaseColor` por `matcap_uv(n_view)`; sin textura, fallback `shade_matcap` |
| `ShadowMaterial` | `Mat-20` (P1) | `pkg/cherry3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-20 v2: ShadowMaterial draws only the shadowed area with its opacity` | **Integrado en v2**: `MaterialKind.Shadow` → `shade_pixel_v2`, visibilidad real de `ShadowMap`/CSM (suelo 0) con `shade_shadow_material` |
| `MeshDistanceMaterial` | `Mat-21` (P1) | `pkg/cherry3d/render/cpu/debug_materials_v2_tests.blood` · `Mat-21 v2: MeshDistanceMaterial encodes radial distance from the light` | **Integrado en v2**: `MaterialKind.Distance` → `shade_pixel_v2` con `cherry3d.scene.DistanceMaterial.encode_depth`; ref/near/far en campos existentes de `Material` |
| `CatmullRomCurve3` | `M-29` (P1) | `pkg/cherry3d/geometry/curves_tests.blood` · `M-29: CatmullRomCurve3 passes through every control point and honours closed/tension` | **Integrado**: `Curve.catmull_rom` (abierta/cerrada, `tension`) en `cherry3d.geometry` |
| `TGALoader` | `LD-02` (P0) | `pkg/cherry3d/loaders/textures/load_tests.blood` · `TGALoader: detect_format and load_image decode uncompressed true-color TGA` | **Integrado en la fachada**: `detect_format` → `load_image` → `decode_tga` (24/32-bit sin comprimir, top/bottom); PNG/JPEG/EXR/KTX2/DDS siguen pasando al host |

Las cinco primeras se añadieron como filas en `358bd69` (318 familias:
71/92/97/58); `TGALoader` se cubre dentro de `LD-02` (la familia de loaders de
imagen, dueño `cherry3d.loaders.textures`) sin duplicar familia ni cambiar los
conteos pinneados. `M-29` conserva `owner: cherry3d.core` de la semilla P1 aunque
la implementación vive en `cherry3d.geometry`, igual que `M-23`/`M-24`
(`docs/parity-decisions.md`).

Dos puntos del acta de M0 siguen abiertos como decisiones, no como huecos de
implementación:

4. **`ColladaLoader`** aparece como «opcional» en M21 sin fila que lo recoja:
   sigue fuera del corpus de 1.0.
5. **Los loaders de nicho y MaterialX** compiten por el único slot
   `LD-16`/`C1-09`. El slot lo ocupa `3MFLoader` (`cherry3d.loaders.formats`),
   `TGALoader` se resuelve por `LD-02`, y el resto queda fuera por construcción.

## Cierre de 17 huecos de `examples/jsm` y `ProjectorLight` (P2)

Diez familias P2 nuevas (`docs/parity-status.json`, `tools/parity/p23.tsv`) se
implementan como código puro, determinista y **opt-in**, sin tocar el camino de
render ni los layouts congelados. Ninguna usa DOM, `Math.random`, reloj real ni
FFI; el generador de azar lo aporta el llamador o una semilla explícita.

| Familia | Ficheros cubiertos | API pública y alcance real |
|---|---|---|
| `P2-math-obb-capsule` | `OBB`, `Capsule` | `Obb` (`from_aabb`, `clamp_point`, `contains_point`, `intersects_sphere`, `intersects_obb` SAT 15 ejes, `intersects_plane`, `intersect_ray`) y `Capsule3` (`center`, `closest_point_to_point`, `intersects_sphere`, `intersects_aabb`). Supone rotación ortonormal. |
| `P2-math-noise-halton` | `ImprovedNoise`, `SimplexNoise`, `Halton` | `ImprovedNoise.new/noise` con la tabla de permutación de r188, `simplex_noise2`/`simplex_noise3` (sin 4D), `halton`/`halton_sequence` en `f64`. |
| `P2-math-color-lut` | `Lut`, `ColorConverter`, `ColorSpaces` | `ColorMapKind`, `lut_build`, `lut_sample`, `color_set_hsv`/`color_get_hsv`, matrices Display-P3/Rec.2020↔XYZ y transferencia sRGB. No incluye `createCanvas`/`updateCanvas` (DOM). |
| `P2-math-surface-sampler` | `MeshSurfaceSampler` | `SurfaceSampler.build` (CDF de área ponderada), `SurfaceSampler.sample` con uniforms externos y normal geométrica de cara; no interpola normales/color/UV por vértice. |
| `P2-utils-spacefilling` | `GeometryUtils` | `hilbert2d`, `hilbert3d`, `gosper` (L-system de 4 pasos) en `Vec` puros. |
| `P2-utils-geom-compression` | `GeometryCompressionUtils` | `oct_encode_normal`/`oct_decode_normal` (1–2 bytes), `quantize_f32`/`dequantize_u32` (1–3 bytes). No muta `Geometry` ni empaqueta atributos en el store. |
| `P2-utils-camera-sort` | `CameraUtils`, `SortUtils` | `frame_corners` (matriz off-axis, convención Z `[-1,1]` de r188; convertir a D-07 si se usa en el renderer) y `radix_sort_u32` (LSD estable, ascendente o descendente). |
| `P2-geom-boxline-loft` | `BoxLineGeometry`, `LoftGeometry` | `box_line_vertices` y `loft_geometry` (UVs por longitud de arco, costura duplicada, tapas con Newell + `triangulate`); no promedia normales de costura ni expone `Geometry` directamente. |
| `P2-texture-flakes` | `FlakesTexture` | `generate_flakes_rgba8` con SplitMix64 sembrado: mismo base `rgb(127,127,255)` y discos de normales que r188, pero **no** bit-exacto con `Math.random()` ni usa canvas. |
| `P2-light-projector` | `ProjectorLight` | `ProjectorLight` (`Light.Spot` + `aspect: Option<f32>`), `projection_matrix` (Z `[0,1]`, D-07) y `project_uv`; no integra la textura de proyección en el rasterizador. |

Estas diez familias elevan el inventario de 318 a 328 y reducen los huecos
reales de 69 a 52. Lo no implementado de cada módulo (DOM, canvas, `Math.random`,
interpolación de atributos por vértice, integración en el pipeline) **no** se
marca como cubierto.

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
  manifiesto y 17 huecos adicionales están cerrados, más 14 huecos de
  `docs/parity-gaps.json` (y 2 históricos no descontados del titular); las 27
  entradas restantes son decisiones o exclusiones documentadas arriba y en
  `docs/parity-gaps.json`.
- No hay verificación automática del cruce fichero↔familia con el árbol de
  r188. El cruce se hizo una sola vez sobre el árbol de referencia; la
  partición en `main` es autosuficiente y no descarga nada en CI.
