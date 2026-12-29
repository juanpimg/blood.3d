# Informe · enriquecimiento de la paridad con three.js r188

Rama `parity-subjects`, worktree `/home/jp/Escritorio/Proyectos/cherry.3d-parity`,
partiendo de `main` en `8e4d755`.

Objetivo: que la puerta de paridad diga algo. Antes pasaba con sujetos
inventados y `owner: unassigned` en 155 filas. Ahora cada fila cita módulos
reales de three.js r188 y un dueño concreto.

## 1. Cómo se obtuvo la verdad de referencia

No se clonó el repositorio. Se pidió el árbol completo del commit pinneado:

```sh
curl -sS -H 'Accept: application/vnd.github+json' \
  'https://api.github.com/repos/mrdoob/three.js/git/trees/ef8cc6431ec0caea30aa9326dcf5d55d83f77391?recursive=1'
```

- 6 440 entradas, `truncated: false` (respuesta completa, sin paginar).
- Filtrado a blobs: **767** ficheros en `src/` y **495** en `examples/jsm/`.
  Coinciden exactamente con los conteos pinneados en
  `docs/parity-manifest.json`, así que el commit es el correcto y el manifiesto
  no está desfasado.
- Se indexó por nombre base (`Mesh` → `src/objects/Mesh.js`) para resolver los
  520 tokens de sujeto de las 313 filas.
- Para los pocos casos donde el nombre del plan no existía o era ambiguo se
  leyó el fichero real con `raw.githubusercontent.com` al mismo commit
  (`constants.js`, `three.js` exports, `Objects/Reflector.js`, etc.).

Verificaciones puntuales que cambiaron el resultado:

| Comprobación | Hallazgo |
|---|---|
| `Refractor` | **no existe** en r188; solo `Reflector` |
| `CopyPass` | **no existe**; es `ShaderPass` + `CopyShader` |
| `SSAOPass` | **no existe**; SSAO es un nodo TSL (`examples/jsm/tsl/display/SSAONode.js`) |
| `VSMShadowMap` | existe como constante en `src/constants.js` + `ShaderLib/vsm.glsl.js`, no como clase |
| `PCFSoftShadowMap` | existe pero **deprecado desde r186** en favor de `PCFShadowMap` |
| `PMREMGenerator`, `Uniform`, `UniformsGroup`, `Timer`, `Fog`, `Line2`… | dos rutas homónimas (WebGL vs WebGPU/nodes); se eligió la de `src/` no-nodes y se ignoró la variante de nodos |

## 2. Cuántas filas se enriquecieron

**313 de 313** cambiaron de sujeto. **155** cambiaron además de dueño (todas
las P2/P3, de `unassigned` a un paquete concreto). Cero filas quedan sin dueño.

- P0: 71 filas, sujeto con rutas reales.
- P1: 87 filas, sujeto con rutas reales.
- P2: 97 filas, sujeto + dueño.
- P3: 58 filas, sujeto + dueño.

Conteos intactos: 71/87/97/58 = 313. Ids intactos. Tiers intactos. Estados
intactos (`pending` en todas, como en M0).

Dueños resultantes en P2/P3, por paquete:

| Dueño | P2 | P3 |
|---|---:|---:|
| `cherry3d.scene` | 20 | 1 |
| `cherry3d.geometry` | 15 | 4 |
| `cherry3d.debug` | 11 | 7 |
| `cherry3d.core` | 9 | 0 |
| `cherry3d.render.post` | 8 | 9 |
| `cherry3d.render.gpu` | 3 | 8 |
| `cherry3d.loaders.formats` | 7 | 4 |
| `cherry3d.loaders.textures` | 3 | 6 |
| `cherry3d.host.web.dom` | 4 | 2 |
| `cherry3d.resource` | 4 | 1 |
| `cherry3d.shader` | 3 | 2 |
| `cherry3d.host.web.xr` | 3 | 3 |
| `cherry3d.controls` | 2 | 0 |
| `cherry3d.host.web.audio` | 2 | 0 |
| `cherry3d.animation` | 1 | 2 |
| `cherry3d.render` | 1 | 1 |
| `cherry3d.host` | 1 | 0 |
| `cherry3d.host.web` | 0 | 2 |
| `cherry3d.physics` | 0 | 3 |
| `bindings.draco` / `bindings.basisu` | 0 | 1 / 1 |
| `cherry3d.loaders.gltf` | 0 | 1 |

## 3. Antes / después (muestra)

Los sujetos ahora son verificables: cada ruta citada existe en el árbol de
r188. La herramienta de enriquecimiento (`/tmp/opencode/paritywork/enrich.py`)
falla si una ruta citada no existe, de modo que el dato no puede volver a
inventarse sin que salte.

```text
O-03   antes: Mesh
       ahora: Mesh (src/objects/Mesh.js)

M-01   antes: Vector2/3/4
       ahora: Vector2 (src/math/Vector2.js), Vector3 (src/math/Vector3.js),
              Vector4 (src/math/Vector4.js)

R-02   antes: WebGL2 backend
       ahora: WebGLRenderer (src/renderers/WebGLRenderer.js),
              WebGLUtils (src/renderers/webgl/WebGLUtils.js)

R-14   antes: Render targets: 2D, MSAA, mips, cube, array, 3D
       ahora: WebGLRenderTarget (…/WebGLRenderTarget.js),
              WebGLCubeRenderTarget (…), WebGL3DRenderTarget (…),
              WebGLArrayRenderTarget (…)

O-15   antes: Matrices, frustum culling, render order
       ahora: projectObject (src/renderers/WebGLRenderer.js),
              WebGLRenderLists painterSortStable/reversePainterSortStable
              (src/renderers/webgl/WebGLRenderLists.js)

P-04   antes: CopyPass
       ahora: ShaderPass (examples/jsm/postprocessing/ShaderPass.js),
              CopyShader (examples/jsm/shaders/CopyShader.js)

P-09   antes: SSAOPass
       ahora: SSAONode (examples/jsm/tsl/display/SSAONode.js)

LD-16  antes: Additional loader format
       ahora: open C1-09 slot, candidates: 3MFLoader (…), AMFLoader (…),
              TDSLoader (…), 3DMLoader (…)

P2-libs-draco  antes: draco | unassigned
               ahora: draco_decoder (examples/jsm/libs/draco/draco_decoder.js),
                      draco_wasm_wrapper (…), gltf decoder (…)
                      | bindings.draco
```

## 4. Artefactos tocados

| Fichero | Cambio |
|---|---|
| `docs/parity-status.json` | 313 sujetos + 155 dueños |
| `tools/parity/p23.tsv` | 155 filas de triage con sujeto y dueño reales |
| `docs/parity-inventory.md` | regenerado (`gen.sh --write`) |
| `docs/parity-manifest.json` | `inventory_sha256` → `2b496dad…` |
| `docs/parity-gaps.md` | **nuevo**: la lista honesta de huecos |
| `AGENTS.md` | una fila en «Dónde leer» apuntando a `parity-gaps.md` |

No se tocó ni una línea de `.blood`. No se tocaron tiers, ids, estados,
hitos, `test_id`, `example_id` ni `decision_id`.

## 5. La lista de huecos, en resumen

`docs/parity-gaps.md` cruza los 1 262 ficheros de r188 con el `three_subject`
de las 313 filas:

- 711 citados por alguna familia,
- 466 «tripas» de una familia que sí existe (no son hueco),
- 10 barriles / re-exports,
- **75 huecos reales**.

Los 75, por tamaño: MaterialX 13, utilidades de `examples/jsm/utils` 10, math
de examples 9, escena JSON de three.js 6, loaders de nicho 6, nubes de puntos y
volúmenes científicos 5, materiales fuera de la partición 4, LWO 4, Collada 3,
geometrías de examples 3, materiales de examples 3, BVH/MDD 2, sondas de
capacidad 2, y una serie de sueltos (`CatmullRomCurve3`, `ProjectorLight`,
`FlakesTexture`, `src/utils.js`, `FrustumArray`).

El hallazgo incómodo está en la sección «Los cinco huecos del manifiesto»: no
todos los huecos son decisiones. `MeshNormalMaterial`, `MeshMatcapMaterial`,
`ShadowMaterial`, `MeshDistanceMaterial` y `CatmullRomCurve3` existen en r188 y
**no están en ninguna fila de ningún tier**. Arreglarlo exige un PR que cambie
los conteos pinneados, así que este trabajo (que tenía prohibido tocar tiers e
ids) los deja documentados en vez de escondidos.

Además, el documento registra los nombres del plan que no existen en r188
(`CopyPass`, `SSAOPass`, `Refractor`) y una incoherencia menor: M16 llama
«opcional» a TGA, pero `TGALoader` no tiene fila mientras `DDSLoader` sí.

## 6. Qué queda incierto

1. **La cobertura de los 466 «internos» es nominal, no funcional.** Que
   `src/renderers/common/` esté cubierto por `R-01` significa que la familia
   existe, no que cada fichero se vaya a implementar. Eso se mide con
   `test_id`/`example_id`, vacíos en M0 a propósito. `docs/parity-gaps.md` lo
   dice explícitamente para no vender humo.
2. **La clasificación de huecos es criterio, no cómputo.** El cruce
   fichero↔familia es mecánico, pero decidir si `examples/jsm/math/OBB.js` es
   «hueco» o «utilidad de app» es juicio humano. Las reglas están escritas en
   el script, así que son revisables, pero no hay gate que las valide.
3. **`three_subject` no tiene gate de existencia.** `gen.sh` verifica conteos,
   tiers, ids, estados, hash e inventario, pero no que una ruta citada exista
   en three.js. Ese chequeo vivía en mi script de enriquecimiento
   (`/tmp/opencode/paritywork/enrich.py`), que **no se commitea** porque
   descargar el árbol en CI es justo lo que `gen.sh` evita. Un PR futuro
   debería decidir si se acepta esa dependencia de red o se pinea un índice de
   rutas de r188 en el repo.
4. **Duplicados WebGL/nodes.** Para nombres homónimos (`PMREMGenerator`,
   `Uniform`, `Fog`, `Line2`…) elegí la variante de `src/` no-nodes porque la
   de nodos cae bajo D-05. Es defendible, pero es una elección, no un hecho.
5. **Los sujetos multiclase son listas, no APIs.** `M-01` lista tres ficheros
   porque la familia agrupa `Vector2/3/4`; el gate no comprueba que la lista
   sea exhaustiva respecto a la familia.

## 7. Gates ejecutados

```sh
tools/parity/check.sh                       # ok: 313 familias (71/87/97/58)
tools/parity/check.sh --status tools/parity/fixtures/duplicate.json
                                            # exit 1, "duplicate id: M-01" (esperado)
blood check                                 # ok
blood test                                  # 49/49 passed
tools/ai-gates.sh no-gpu                    # verde
tools/check-docs.sh                         # ok (doc comments, B3D, contexto, comandos)
```

Los cuatro fixtures negativos (`duplicate`, `missing`, `p0-difference`,
`bad-tier-count`) siguen fallando con su mensaje exacto, que es lo que exige
`tools/ci.sh`.
