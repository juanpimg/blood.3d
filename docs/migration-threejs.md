# Guía de migración desde three.js

Esta guía mapea los conceptos más habituales de **three.js** a sus equivalentes en **cherry3d** (Blood 0.0.30, v0.1.0 pre-release). Está pensada tanto para humanos como para sesiones de IA que portan escenas, utilidades o flujos de render.

> **Principio general:** cherry3d sustituye referencias mutables con GC por **handles generacionales** de 8 B (`Handle`, `NodeId`, `AssetId`, …), ownership explícito con `close()` y servicios explícitos sin globales mutables ni singletons ocultos.

## 0. Inicio rápido en la web (`@cherry3d/web/api`)

El paquete `js/web` (`@cherry3d/web`, `private: true`) incluye un puente mínimo
(`index.js`, 5110 B brotli de un techo de 5120) y una capa opcional y tipada
(`api.js` + `api.d.ts`, 7560 B brotli) que **solo escribe palabras en la memoria
compartida del wasm**: la escena, la animación, el culling, el picking, las
sombras y el postproceso siguen en Blood (`examples/web-runtime/*.blood`) y el
bucle mantiene **1 llamada JS→wasm por frame, 0 wasm→JS**. El `.wasm`, los
códecs bajo demanda, `load.js`, `workers.js` y los cuatro `wgsl/*.wgsl` se
resuelven por URL relativa al propio módulo: sin rutas absolutas, sin copiar
assets y sin configurar Vite ni un servidor especial.

Instalación desde el tarball generado con `npm pack` en `js/web`:

```sh
npm install ./cherry3d-web-0.1.0.tgz
```

### Sin bundler (`<script type="module">`)

```html
<canvas id="c" style="width:100vw;height:100vh;display:block"></canvas>
<script type="module">
import { createScene } from '@cherry3d/web/api';
const app = await createScene(document.getElementById('c'));
const cube = app.mesh({ size: [1.2, 1.2, 1.2], color: [0.9, 0.38, 0.12, 1], position: [0, 0.6, 0] });
app.camera.set({ position: [0, 1.6, 3.6], target: [0, 0.5, 0] });
app.animate = t => { cube.rotation = [0, t, 0]; };
</script>
```

`api-cube.html` (y los otros cinco ejemplos de `js/web/examples/`) ejecutan
exactamente este patrón con `../api.js` para funcionar también dentro del repo;
al copiarlos a un proyecto con el paquete instalado se cambia esa línea por
`@cherry3d/web/api`. En Vite basta el mismo `import` en `src/main.js`: `vite dev`
y `vite build` + `vite preview` emiten el `.wasm` y los WGSL como assets sin
ninguna opción en `vite.config`.

### three.js → cherry3d (web)

Cada fila usa código ejecutado por los ejemplos y las pruebas de navegador
(`sh js/web/test/api-npm-check.sh` instala el tarball en dos proyectos vacíos y
comprueba píxeles en Chrome headless):

| three.js | cherry3d (`@cherry3d/web/api`) | Ejemplo verificado |
|---|---|---|
| `new THREE.Scene()` + `new THREE.WebGLRenderer({canvas})` | `const app = await createScene(canvas)` | `api-cube.html` |
| `new THREE.Mesh(new THREE.BoxGeometry(1.2,1.2,1.2), new THREE.MeshStandardMaterial({color:0xe66120}))` | `app.mesh({ size:[1.2,1.2,1.2], color:[0.9,0.38,0.12,1] })` | `api-cube.html` |
| `new THREE.SphereGeometry(0.7,16,12)` / `PlaneGeometry(8,8)` | `app.mesh({ sphere:[0.7,16,12] })` / `app.mesh({ geometry:{ plane:[8,8] } })` | `api-picking.html`, `api-lights.html` |
| `camera.position.set(0,1.6,3.6); camera.lookAt(0,0.5,0)` | `app.camera.set({ position:[0,1.6,3.6], target:[0,0.5,0] })` (órbita con ratón incluida) | `api-cube.html` |
| `new THREE.GLTFLoader().load(url)` + `mixer.clipAction(...).play()` | `await createScene(canvas, { gltf: url })`; `app.clip = 0` | `api-gltf.html` (`assets/animated-cube.glb`) |
| `AmbientLight` + `DirectionalLight` + `castShadow` / `CSM` | `light: { ambient:[...], direction:[...], cascades:2 }` + `app.pointLight({ spot:true, shadow:true })` | `api-lights.html` |
| `new THREE.InstancedMesh(geo, mat, 2000)` + `setMatrixAt` | `app.instances({ geometry, count:2000 })` + `setMatrix(i, m16)` / `setColor(i, color)` (`MeshStore` de Blood; opción `{ instances:true }` en `createScene`) | `api-browser-test.mjs` |
| Escena de estrés de miles de cajas/esferas | `app.crowd(n, flags)` (rejilla fija; `n` cambia sin duplicar recursos y `0` la vacía) | `api-crowd.html` |
| `EffectComposer` + `UnrealBloomPass` + `ShaderPass(FXAAShader)` + `ACESFilmicToneMapping` | `post: { hdr:true, bloom:true, fxaa:true, tonemap:'aces', exposure:1.2 }` | `api-post.html` |
| `render()` en `requestAnimationFrame` | `app.animate = t => { cube.rotation = [0,t,0]; }` (1 llamada wasm/frame) | `api-cube.html` |
| `Raycaster` + `pointerdown` | `onPick: id => { ... }` (`null` si clic al fondo) | `api-picking.html` |
| `renderer.setSize(w,h)` | `app.resize(w,h)` (o CSS del canvas; `devicePixelRatio` automático) | `api-browser-test.mjs` |
| `renderer.dispose()` | `app.dispose()` | `api-browser-test.mjs` |

Límites de la capa fina: 128 mallas individuales en el estado clásico, 32
geometrías y hasta 4096 materiales (los 32 primeros inline y el resto en una
tabla extendida); `mesh({size})` comparte geometrías, `dispose()` libera el
hueco y la geometría/material cuando nadie los usa, y un handle viejo ya no
afecta a la malla que reutiliza su hueco. Para miles de objetos usar
`app.instances({geometry,count})` (equivalente a `InstancedMesh`, hasta
1 048 576 instancias, opción `{ instances:true }` en `createScene`) o la escena
de estrés `app.crowd()` (hasta 65536). Sombras: 2 cascadas, 4 focos y 1 luz
puntual con hueco en el atlas (1 foco conserva 512×512; 2-4 se reparten en
256×256; C3D-0085 si se supera el límite; nunca se pisan en silencio) y hasta 256 luces puntuales. `pointLight.direction` es la dirección
en la que brilla el foco (por defecto `[0,-1,0]`, como `SpotLight`); **cambio
incompatible** frente a la API inicial, que guardaba la dirección objetivo→luz:
si pasabas `direction` explícita, niega el vector para conservar la misma
imagen (el ejemplo `api-lights.html:15`, sin `direction`, ahora apunta hacia
abajo e ilumina el cubo y el suelo en vez de hacia arriba). `app.instances()`
tiene `dispose()`; `app.geometry()`/`app.material()` explícitos quedan fijados
hasta `disposeGeometry(id)`/`disposeMaterial(id)` (error claro si están en uso),
mientras que los creados implícitamente por `mesh()`/`instances()` se liberan
solos al borrar su última referencia; las geometrías custom tienen tramos
propios con reutilización y error al agotar el espacio compartido.
`createScene(canvas)` carga la variante `core`: `pointLight`, `post`, `crowd`,
`instances`, `onPick` y `light({cascades})` lanzan un error que indica la opción
(`{ pointLight:true }`, `{ post:true }`, `{ crowd:true }`, `{ instances:true }`,
`{ light:true }`, `{ onPick:true }`) en vez de ignorarse. Colores: los arrays
`[r,g,b(,a)]` son lineales; los números `0xff8800` y cadenas `'#ff8800'` son
sRGB y se convierten a lineal (igual que `Color.setHex` de three.js). `position`,
`rotation` y `scale` aceptan `position.x = ...` y `position[1] = ...`; `matrix`
es legible y escribible (16 columnas). `camera.fov` está en radianes `(0, π)` y
rechaza grados/NaN con un mensaje claro; `resize` exige dimensiones finitas
positivas; `clip` valida el índice contra `clipCount`; geometría custom valida
índices, finitud y topes (1365 vértices / 6144 índices). Los GLB con Draco o KTX2
cargan los sidecars `.wasm` hermanos solo si el modelo los necesita. Para
acceder al estado crudo sin cambiar de API: `app.sf()`, `app.si()`, `app.df()` y
`app.bridge` (documentados en `js/web/index.d.ts` y `js/web/api.d.ts`).

En v0.1.0 el runtime añade, dirigidos por flags en memoria wasm y desactivados
por defecto: LOD automático, partículas GPU (transform feedback, hasta 1 M),
SSR jerárquico, GI por sondas SH9, GTAO y TAA, luces puntuales/focales/cascadas
con atlas de sombras y resolución dinámica. WebGPU dibuja luces, sombras (también
las creadas desde la API, con paridad de píxeles frente a WebGL2), post-proceso y
draw dirigido por GPU, LOD, partículas por compute, SSR y sondas GI de forma nativa; con 50 000 objetos el camino GPU-driven es ~3,8× más lento que
`three.js` r188 WebGPURenderer en RTX 4060 (`bench/comparison-threejs.md`).

La sección siguiente describe la API **nativa de Blood** (handles y servicios
explícitos); para aplicación web usa la capa `@cherry3d/web/api` de arriba.

## 1. Tabla de equivalencias (35+ conceptos)

| # | three.js | cherry3d | Paquete / Notas |
|---|---|---|---|
| 1 | `Object3D` | `Node` + `NodeId` | `cherry3d.scene`: grafo plano por generaciones (`SceneGraph`). |
| 2 | `Group` | `Scene.add_group` | `cherry3d.scene`: payload `Payload.Group`. |
| 3 | `Scene` | `Scene` | `cherry3d.scene`: dueño único de grafo, nombres, stores y `close()`. |
| 4 | `Mesh` | `Scene.add_mesh` + `Geometry` + `Material` | Datos separados: nodo en `scene`, buffers en `geometry`/`resource`, material en `material`. |
| 5 | `InstancedMesh` | `Instance` / `Scene.add_instance` | `cherry3d.scene` + `cherry3d.geometry` (`instancing`). |
| 6 | `SkinnedMesh` / `Skeleton` | `Skin` / `Scene.add_skin` / `update_skins` | `cherry3d.scene`: valida joints generacionalmente (`C3D-0050` si muere un joint). |
| 7 | `LOD` | `LodGroup` | `cherry3d.scene`: selección discreta y dithering Bayer 4×4 determinista. |
| 8 | `Sprite` / `SpriteMaterial` | `Sprite` / `SpriteDesc` | `cherry3d.scene`: datos de billboard sin estado GPU. |
| 9 | `Points` / partículas | `ParticleSystem` | `cherry3d.scene`: simulación CPU de capacidad fija (0 allocs por `step`). |
| 10 | `Fog` / `FogExp2` | `Fog` / `FogKind` | `cherry3d.scene`: factor lineal o exponencial cuadrático determinista. |
| 11 | `BufferGeometry` | `Geometry` + `VertexLayout` | `cherry3d.geometry`: layout explícito interleaved, índices validados. |
| 12 | `BoxGeometry`, `SphereGeometry`, … | 11 builders (`box`, `sphere`, `plane`, `cylinder`, `cone`, `torus`, …) | `cherry3d.geometry`: construcción determinista sin renderizador. |
| 13 | `BufferAttribute` | `VertexAttribute` + `ResourceStore` | `cherry3d.geometry` / `cherry3d.resource`: memoria con `MemoryBudget`. |
| 14 | `PerspectiveCamera` / `OrthographicCamera` | `Camera` | `cherry3d.scene`: proyección, vista, frustum y planos explícitos. |
| 15 | `DirectionalLight` / `PointLight` / `SpotLight` / `AmbientLight` | `Light` + `DirLight` / `Lighting` | `cherry3d.scene` + `cherry3d.render.cpu`. |
| 16 | `HemisphereLight` | `hemisphere_light` | `cherry3d.render.cpu`: interpolación cielo/suelo en `ibl.blood`. |
| 17 | `LightShadow` / `PCFShadowMap` / `PCFSoftShadowMap` | `ShadowMap` + `ShadowMode` | `cherry3d.render.cpu`: depth-only CPU con `Basic`, `Pcf3x3` y `PcfSoft5x5`. |
| 18 | `Color` (sRGB/linear) | `Color` (siempre lineal) | `cherry3d.material` + `linear_to_srgb`/`srgb_to_linear` en `cherry3d.render.gpu`. |
| 19 | `MeshBasicMaterial` / `MeshLambertMaterial` / `MeshPhongMaterial` / `MeshStandardMaterial` | `Material` + `ShadingModel` | `cherry3d.material` (`Unlit`, `Lambert`, `Phong`, `Pbr`, `Normal`, `Depth`, `Line`, `Points`). |
| 20 | `MeshToonMaterial` | `shade_toon` | `cherry3d.render.cpu`: sombreado por bandas cuantizadas. |
| 21 | `CubeTexture` / `PMREMGenerator` | `CubeTexture` / `PmremEnv` | `cherry3d.render.cpu`: `pmrem_from_cube` e `ibl_radiance`. |
| 22 | `WebGLRenderer` (contrato) | `Renderer` + `Frame`/`EncodedFrame`/`Submitted` | `cherry3d.render`: tokens lineales de 8 B para impedir uso fuera de orden. |
| 23 | Render queue / sorting | `RenderList` + `DrawItem` (56 B) | `cherry3d.render`: claves deterministas opaco/transparente + frustum culling. |
| 24 | Software fallback | `cherry3d.render.cpu` | Clipping homogéneo, interpolación perspectiva-correcta, texturas, blending y deformación. |
| 25 | `EffectComposer` / `RenderPass` / `UnrealBloomPass` / `ShaderPass` | `EffectComposer` + `PassGraph` + `HdrBuffer` | `cherry3d.render.post` + `cherry3d.render.gpu`: grafo topológico (`C3D-0051` ante ciclos). |
| 26 | `WebGLRenderTarget` | `RenderTargetDesc` + `TargetFormat` | `cherry3d.render.gpu`. |
| 27 | `Raycaster` | `PickIndex` + `Bvh` | `cherry3d.pick`: Möller–Trumbore y BVH SAH plano iterativo. |
| 28 | `OrbitControls` / `FirstPersonControls` | `Orbit` / `FirstPerson` | `cherry3d.controls`: estado puro sin DOM ni listeners ocultos. |
| 29 | `MapControls` / `TrackballControls` / `FlyControls` / `PointerLockControls` / `DragControls` | `extra.blood` | `cherry3d.controls`: guardias contra NaN/Inf y 0 allocs. |
| 30 | `AnimationClip` / `KeyframeTrack` | `Clip` / `Track` | `cherry3d.animation`: `Step`, `Linear`, `CubicSpline`, `Weights`. |
| 31 | `AnimationMixer` / `AnimationAction` | `PoseMixer` / `Action` / `Crossfade` | `cherry3d.animation`: `Once`/`Repeat`/`PingPong`, `EventMarker`, 0 allocs en `sample_blended`. |
| 32 | `AnimationObjectGroup` / `AnimationUtils` / `AnimationClipCreator` / `PropertyBinding` | `utils.blood` | `cherry3d.animation`: `clone_clip`, `subclip`, `to_additive`, `apply_trs_samples`. |
| 33 | `GLTFLoader` / `GLTFExporter` | `cherry3d.loaders.gltf` | `decode` (skins, morphs, anims, multi-prim, sparse) y `export_glb`/`export_obj`. |
| 34 | `OBJLoader` / `MTLLoader` / `PLYLoader` / `STLLoader` | `cherry3d.loaders.formats` | `parse_obj`, `parse_mtl`, `parse_ply` (ASCII/LE), `parse_stl` (ASCII/binario). |
| 35 | `RGBELoader` / `TGALoader` / `KTX2` / `DDS` / `DataUtils` | `cherry3d.loaders.textures` | `decode_rgbe_hdr`, `decode_tga`, `decode_ppm`, `parse_ktx2_header`, `parse_dds_header`, `f32_to_f16`/`f16_to_f32`. |
| 36 | `AxesHelper`, `GridHelper`, `BoxHelper`, `ArrowHelper`, `CameraHelper`, `SkeletonHelper`, `PolarGridHelper`, `PlaneHelper` | `cherry3d.debug` | Geometría pura `LineBuilder` (`LINE_STRIDE = 28`), `Stats` e `InspectorSnapshot`. |
| 37 | `LoadingManager` / caché | `AssetStore` + `SliceSource` | `cherry3d.assets`: LRU con pins, `budget_bytes` y errores `C3D-0052..0055`. |
| 38 | `Clock` / `Timer` / `MathUtils` | `Clock` / `Timer` / `mathdet` / `MathUtils` | `cherry3d.core`: reloj virtual y matemática determinista sin FMA/fast-math. |

## 2. Decisiones arquitectónicas clave

### D-03 · Eventos y mensajes en lugar de `EventDispatcher`

En three.js muchos objetos heredan de `EventDispatcher` y registran closures ocultos con `addEventListener`. En cherry3d **no hay dispatchers globales ni callbacks escondidos en el grafo**:

- Los controles (`cherry3d.controls`) y la animación (`cherry3d.animation`) devuelven valores y eventos explícitos (`collect_markers`, `PickHit`, estados actualizados).
- Las fallas de validación y carga devuelven errores tipados con códigos estables `C3D-XXXX` registrados en [`docs/errors.md`](errors.md), nunca excepciones silenciosas.

### D-04 · Descriptores de uniforms y `FrameRing` en lugar de `WebGLUniforms`

En lugar de mutar mapas dinámicos por string en cada draw:

- `cherry3d.shader` declara `Uniform` y `UniformsGroup` con layout WGSL estático sobre `pkg/shader`.
- `cherry3d.render.gpu` graba `GpuCommand` (`BindPipeline`, `BindGeometry`, `DrawIndexed`) eliminando binds redundantes y respetando el presupuesto del ring (`C3D-0035: TooManyDraws`).
- `cherry3d.host.web` reproduce el stream grabado con `replay_commands` sobre WebGL2.

## 3. Lista rápida de comprobación al portar una escena

1. **Colores:** convierte cualquier literal sRGB de entrada con `srgb_to_linear` antes de asignarlo a `Material` o `Lighting`.
2. **Propiedad de recursos:** cada `Scene`, `AssetStore` o buffer en `ResourceStore` tiene un único dueño; llama a `close()` al destruir.
3. **Handles en lugar de punteros:** guarda `NodeId`, `SkinId`, `MorphId`, `InstanceId` o `AssetId`; valida su existencia tras destrucciones de subárboles.
4. **Determinismo:** alimenta `Clock`/`Timer`, `PoseMixer.update` y `ParticleSystem.step` con `dt` fijo y semillas explícitas.
5. **Verificación sin GPU:** usa `cherry3d.render.cpu` y `tools/ai-gates.sh no-gpu` para validar visual y funcionalmente antes de ejecutar en un host GPU.
