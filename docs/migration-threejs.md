# Guía de migración desde three.js

Esta guía mapea los conceptos más habituales de **three.js** a sus equivalentes en **xerry.3d** (Blood 0.0.19). Está pensada tanto para humanos como para sesiones de IA que portan escenas, utilidades o flujos de render.

> **Principio general:** xerry.3d sustituye referencias mutables con GC por **handles generacionales** de 8 B (`Handle`, `NodeId`, `AssetId`, …), ownership explícito con `close()` y servicios explícitos sin globales mutables ni singletons ocultos.

## 1. Tabla de equivalencias (35+ conceptos)

| # | three.js | xerry.3d | Paquete / Notas |
|---|---|---|---|
| 1 | `Object3D` | `Node` + `NodeId` | `xerry3d.scene`: grafo plano por generaciones (`SceneGraph`). |
| 2 | `Group` | `Scene.add_group` | `xerry3d.scene`: payload `Payload.Group`. |
| 3 | `Scene` | `Scene` | `xerry3d.scene`: dueño único de grafo, nombres, stores y `close()`. |
| 4 | `Mesh` | `Scene.add_mesh` + `Geometry` + `Material` | Datos separados: nodo en `scene`, buffers en `geometry`/`resource`, material en `material`. |
| 5 | `InstancedMesh` | `Instance` / `Scene.add_instance` | `xerry3d.scene` + `xerry3d.geometry` (`instancing`). |
| 6 | `SkinnedMesh` / `Skeleton` | `Skin` / `Scene.add_skin` / `update_skins` | `xerry3d.scene`: valida joints generacionalmente (`B3D-0050` si muere un joint). |
| 7 | `LOD` | `LodGroup` | `xerry3d.scene`: selección discreta y dithering Bayer 4×4 determinista. |
| 8 | `Sprite` / `SpriteMaterial` | `Sprite` / `SpriteDesc` | `xerry3d.scene`: datos de billboard sin estado GPU. |
| 9 | `Points` / partículas | `ParticleSystem` | `xerry3d.scene`: simulación CPU de capacidad fija (0 allocs por `step`). |
| 10 | `Fog` / `FogExp2` | `Fog` / `FogKind` | `xerry3d.scene`: factor lineal o exponencial cuadrático determinista. |
| 11 | `BufferGeometry` | `Geometry` + `VertexLayout` | `xerry3d.geometry`: layout explícito interleaved, índices validados. |
| 12 | `BoxGeometry`, `SphereGeometry`, … | 11 builders (`box`, `sphere`, `plane`, `cylinder`, `cone`, `torus`, …) | `xerry3d.geometry`: construcción determinista sin renderizador. |
| 13 | `BufferAttribute` | `VertexAttribute` + `ResourceStore` | `xerry3d.geometry` / `xerry3d.resource`: memoria con `MemoryBudget`. |
| 14 | `PerspectiveCamera` / `OrthographicCamera` | `Camera` | `xerry3d.scene`: proyección, vista, frustum y planos explícitos. |
| 15 | `DirectionalLight` / `PointLight` / `SpotLight` / `AmbientLight` | `Light` + `DirLight` / `Lighting` | `xerry3d.scene` + `xerry3d.render.cpu`. |
| 16 | `HemisphereLight` | `hemisphere_light` | `xerry3d.render.cpu`: interpolación cielo/suelo en `ibl.blood`. |
| 17 | `LightShadow` / `PCFShadowMap` / `PCFSoftShadowMap` | `ShadowMap` + `ShadowMode` | `xerry3d.render.cpu`: depth-only CPU con `Basic`, `Pcf3x3` y `PcfSoft5x5`. |
| 18 | `Color` (sRGB/linear) | `Color` (siempre lineal) | `xerry3d.material` + `linear_to_srgb`/`srgb_to_linear` en `xerry3d.render.gpu`. |
| 19 | `MeshBasicMaterial` / `MeshLambertMaterial` / `MeshPhongMaterial` / `MeshStandardMaterial` | `Material` + `ShadingModel` | `xerry3d.material` (`Unlit`, `Lambert`, `Phong`, `Pbr`, `Normal`, `Depth`, `Line`, `Points`). |
| 20 | `MeshToonMaterial` | `shade_toon` | `xerry3d.render.cpu`: sombreado por bandas cuantizadas. |
| 21 | `CubeTexture` / `PMREMGenerator` | `CubeTexture` / `PmremEnv` | `xerry3d.render.cpu`: `pmrem_from_cube` e `ibl_radiance`. |
| 22 | `WebGLRenderer` (contrato) | `Renderer` + `Frame`/`EncodedFrame`/`Submitted` | `xerry3d.render`: tokens lineales de 8 B para impedir uso fuera de orden. |
| 23 | Render queue / sorting | `RenderList` + `DrawItem` (56 B) | `xerry3d.render`: claves deterministas opaco/transparente + frustum culling. |
| 24 | Software fallback | `xerry3d.render.cpu` | Clipping homogéneo, interpolación perspectiva-correcta, texturas, blending y deformación. |
| 25 | `EffectComposer` / `RenderPass` / `UnrealBloomPass` / `ShaderPass` | `EffectComposer` + `PassGraph` + `HdrBuffer` | `xerry3d.render.post` + `xerry3d.render.gpu`: grafo topológico (`B3D-0051` ante ciclos). |
| 26 | `WebGLRenderTarget` | `RenderTargetDesc` + `TargetFormat` | `xerry3d.render.gpu`. |
| 27 | `Raycaster` | `PickIndex` + `Bvh` | `xerry3d.pick`: Möller–Trumbore y BVH SAH plano iterativo. |
| 28 | `OrbitControls` / `FirstPersonControls` | `Orbit` / `FirstPerson` | `xerry3d.controls`: estado puro sin DOM ni listeners ocultos. |
| 29 | `MapControls` / `TrackballControls` / `FlyControls` / `PointerLockControls` / `DragControls` | `extra.blood` | `xerry3d.controls`: guardias contra NaN/Inf y 0 allocs. |
| 30 | `AnimationClip` / `KeyframeTrack` | `Clip` / `Track` | `xerry3d.animation`: `Step`, `Linear`, `CubicSpline`, `Weights`. |
| 31 | `AnimationMixer` / `AnimationAction` | `PoseMixer` / `Action` / `Crossfade` | `xerry3d.animation`: `Once`/`Repeat`/`PingPong`, `EventMarker`, 0 allocs en `sample_blended`. |
| 32 | `AnimationObjectGroup` / `AnimationUtils` / `AnimationClipCreator` / `PropertyBinding` | `utils.blood` | `xerry3d.animation`: `clone_clip`, `subclip`, `to_additive`, `apply_trs_samples`. |
| 33 | `GLTFLoader` / `GLTFExporter` | `xerry3d.loaders.gltf` | `decode` (skins, morphs, anims, multi-prim, sparse) y `export_glb`/`export_obj`. |
| 34 | `OBJLoader` / `MTLLoader` / `PLYLoader` / `STLLoader` | `xerry3d.loaders.formats` | `parse_obj`, `parse_mtl`, `parse_ply` (ASCII/LE), `parse_stl` (ASCII/binario). |
| 35 | `RGBELoader` / `TGALoader` / `KTX2` / `DDS` / `DataUtils` | `xerry3d.loaders.textures` | `decode_rgbe_hdr`, `decode_tga`, `decode_ppm`, `parse_ktx2_header`, `parse_dds_header`, `f32_to_f16`/`f16_to_f32`. |
| 36 | `AxesHelper`, `GridHelper`, `BoxHelper`, `ArrowHelper`, `CameraHelper`, `SkeletonHelper`, `PolarGridHelper`, `PlaneHelper` | `xerry3d.debug` | Geometría pura `LineBuilder` (`LINE_STRIDE = 28`), `Stats` e `InspectorSnapshot`. |
| 37 | `LoadingManager` / caché | `AssetStore` + `SliceSource` | `xerry3d.assets`: LRU con pins, `budget_bytes` y errores `B3D-0052..0055`. |
| 38 | `Clock` / `Timer` / `MathUtils` | `Clock` / `Timer` / `mathdet` / `MathUtils` | `xerry3d.core`: reloj virtual y matemática determinista sin FMA/fast-math. |

## 2. Decisiones arquitectónicas clave

### D-03 · Eventos y mensajes en lugar de `EventDispatcher`

En three.js muchos objetos heredan de `EventDispatcher` y registran closures ocultos con `addEventListener`. En xerry.3d **no hay dispatchers globales ni callbacks escondidos en el grafo**:

- Los controles (`xerry3d.controls`) y la animación (`xerry3d.animation`) devuelven valores y eventos explícitos (`collect_markers`, `PickHit`, estados actualizados).
- Las fallas de validación y carga devuelven errores tipados con códigos estables `B3D-XXXX` registrados en [`docs/errors.md`](errors.md), nunca excepciones silenciosas.

### D-04 · Descriptores de uniforms y `FrameRing` en lugar de `WebGLUniforms`

En lugar de mutar mapas dinámicos por string en cada draw:

- `xerry3d.shader` declara `Uniform` y `UniformsGroup` con layout WGSL estático sobre `pkg/shader`.
- `xerry3d.render.gpu` graba `GpuCommand` (`BindPipeline`, `BindGeometry`, `DrawIndexed`) eliminando binds redundantes y respetando el presupuesto del ring (`B3D-0035: TooManyDraws`).
- `xerry3d.host.web` reproduce el stream grabado con `replay_commands` sobre WebGL2.

## 3. Lista rápida de comprobación al portar una escena

1. **Colores:** convierte cualquier literal sRGB de entrada con `srgb_to_linear` antes de asignarlo a `Material` o `Lighting`.
2. **Propiedad de recursos:** cada `Scene`, `AssetStore` o buffer en `ResourceStore` tiene un único dueño; llama a `close()` al destruir.
3. **Handles en lugar de punteros:** guarda `NodeId`, `SkinId`, `MorphId`, `InstanceId` o `AssetId`; valida su existencia tras destrucciones de subárboles.
4. **Determinismo:** alimenta `Clock`/`Timer`, `PoseMixer.update` y `ParticleSystem.step` con `dt` fijo y semillas explícitas.
5. **Verificación sin GPU:** usa `xerry3d.render.cpu` y `tools/ai-gates.sh no-gpu` para validar visual y funcionalmente antes de ejecutar en un host GPU.
