# Changelog

## 1.0.0 (Blood 0.0.19)

Hito M28 completo. 46 paquetes, 841 tests en verde, 318/318 familias de paridad
cubiertas, 75 códigos `B3D` registrados sin duplicados, 42 presupuestos
calibrados o congelados (`bench/calibration.md`), 18 goldens bit-exactos,
comparativa por píxeles igualados frente a three.js r188 en GPU real
(`bench/comparison-threejs.md`) y auditoría de corrección cerrada
(`docs/superpowers/plans/2026-12-24-audit-remediation.md`).

### Cambios de esta versión

### Núcleo, Escena y Pipeline (M0–M10, M12, M14, C1-01..C1-11)
- `blood3d.core`: `Handle` (8 B), `StrId` (8 B), `Names`, `Arena`, `CoreError` (`B3D-0001..0014`), `mathdet`, `Clock`, `Timer`, `Box2`, `Cylindrical`, `Spherical`, `Line3`, `SphericalHarmonics3`.
- `blood3d.scene`: grafo generacional, TRS, cámaras (`Perspective`, `Orthographic`, `ArrayCamera`, `StereoCamera`, `CubeCameraDesc`), `Frustum`, luces (`RectAreaLight`), `Skin`/`Morph`/`Instance`, `LodGroup` + Bayer 4×4, `ParticleSystem` 0-alloc, `Fog`/`FogExp2`, `BatchedMesh`, `ClippingContext`, audio espacial.
- `blood3d.geometry` & `blood3d.material`: 11 builders + `earcut_polygon`, `shape_geometry`, `extrude_geometry`, `edges_geometry`, `lathe_vertices`, `wireframe_edges`, `Material`, `PhysicalParams`, `LineDashedParams`, `ExternalBufferAttr`.
- `blood3d.render` / `render.cpu` / `render.gpu` / `render.post` / `shader`: tokens lineales de 8 B, `RenderList`, pipeline CPU completo con sombras (`Basic`, `Pcf3x3`, `PcfSoft5x5`, `VSM`, `CSM` splits), `PassGraph` (`B3D-0051`), `GpuCapabilities`, `EffectComposer`, `unreal_bloom_pass`, `ssao_pass`, `outline_pass`, `color_grade_pass`, `ShaderLib`, `UniformsLib`, `ShaderChunk`, `ComputeDispatch`.
- `blood3d.pick`, `blood3d.controls`, `blood3d.debug`: BVH SAH, `Orbit`/`FirstPerson`/`Map`/`Trackball`/`Fly`/`PointerLock`/`Drag`/`Arcball`/`TransformControlState`, `Stats`, `InspectorSnapshot` iterativo y helpers wireframe.

### Assets, Loaders, Exporters y Hosts (M11, M13, M15–M24)
- `blood3d.assets` & `blood3d.host.native`: `AssetStore` LRU con pins (`B3D-0052..0055`), `ChunkedReader` + `CancelToken`, `TaskScheduler` + `SimClock` (M22), `NativeBackend` + `CaptureMeta`.
- `blood3d.loaders.gltf` / `formats` / `textures`: glTF/GLB (skins, morphs, anims, multi-prim, sparse, `KHR_mesh_quantization`, `EXT_meshopt_compression` LEB128/zigzag, `EXT_mesh_gpu_instancing`, `KHR_materials_variants`), OBJ/MTL, PLY, STL, SPLAT, SVG, 3MF, HDR, TGA, PPM, KTX2/DDS/EXR cabeceras, `f32↔f16`, exportadores `GLB`, `OBJ`, `USDA`, `PLY`, `STL`, `PPM`, `TGA`, `HDR`, `EXR`.
- `blood3d.animation`: `PoseMixer`, `Action`, `Crossfade`, `CCDIKSolver`, `SkeletonUtils`, `AnimationObjectGroup`.
- `examples/web-colossus` (**El Coloso de Cristal**): juego de acción 3D táctil para iPhone en WASM + WebGL2 con shadow map PCF, textura procedural, glow, post FBO, IK de 8 patas, picking BVH, partículas, audio sintetizado y carga de `skinned.glb`; lógica determinista en `blood3d.game` con 17 tests y hash de replay.
