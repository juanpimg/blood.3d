# Changelog

## No publicado · migración a Blood 0.0.30

- **Toolchain:** `workspace.blood` y `package.lock` actualizados de Blood
  0.0.28 a **0.0.30** (`blood pkg update` + `blood rewrite --to 0.0.30 --apply`);
  referencias vigentes, acción de setup, ejemplos, skill, MCP y docs generadas
  alineadas con 0.0.30. Las actas, mediciones históricas y entradas anteriores
  de este changelog conservan la versión con la que se tomaron.
- **Lint:** con 0.0.30 `blood lint` emite 62 avisos de nivel `advice` nuevos
  (0 errores, rc 0); bajo 0.0.28 eran 0.

## No publicado · banco de dispositivos

- **Banco web para varias máquinas** (`js/web/test/device/`): escenas reales,
  comprobaciones del motor y resultados por equipo, servido en local, por la red
  (HTTPS) o como carpeta autónoma.
- **Corregido:** desde unas 50 000 mallas en movimiento se descartaban órdenes de
  dibujo y faltaba parte de la escena, en WebGL2 y WebGPU.

## 0.1.0 (2026-12-30) · pre-release

**Primera versión pública del proyecto** (paquete web `@cherry3d/web`,
`private: true`, distribuido por tarball; sin publicación en npm). Toolchain
**Blood 0.0.28**, 54 paquetes, **1698 tests**, 330/330 familias de paridad
funcional con three.js r188 (43 huecos documentados), 51 presupuestos `B-*`
(31 congelados, 11 calibrados, 9 provisionales), 83 códigos `C3D` y
comparativas por píxeles igualados frente a three.js r188
(`bench/comparison-threejs.md`).

> **Sobre el nombre «M28 · Release 1.0»:** es el nombre de un hito del roadmap
> interno, **no una versión publicada**. Toda la documentación «1.0» previa
> describía el alcance del hito, no un paquete liberado. La entrada
> `1.0.0 (Blood 0.0.19)` de abajo **nunca se publicó** y se conserva solo como
> registro histórico del hito.

### Novedades del runtime web y wasm

- **API npm y ejemplos:** `@cherry3d/web` (`index.js`, `api.js` + `api.d.ts`,
  seis ejemplos y guía de migración), `npm pack` verificado con LICENSE, NOTICE
  y `THIRD-PARTY-NOTICES.md` (Draco, Basis/KTX2, DejaVu Sans, assets de ejemplo).
- **Carga de assets comprimidos:** Draco y KTX2 bajo demanda con pool compartido
  de hasta 8 workers, precalentamiento selectivo, `createImageBitmap` en
  paralelo y solapamiento de parseo/transcodificación; carga de `FlightHelmet`
  fría en 1032,10 ms frente a 981,00 ms de r188 (1,05×, derrota declarada).
- **Calidad de imagen:** LOD automático por cuádrica con histéresis, partículas
  GPU (transform feedback determinista hasta 1 M), SSR jerárquico con fallback
  IBL, GI por rejilla de sondas SH9 precalculada en Blood, GTAO con bilateral
  y TAA YCoCg/Catmull-Rom en WebGL2 y WGSL. Flags desactivados por defecto:
  con ellos a 0 la imagen es bit a bit idéntica.
- **Luces y draw dirigido por GPU en WebGPU:** luces puntuales, focales,
  direccionales y cascadas con atlas de sombras; culling por compute shader,
  `drawIndexedIndirect` y pirámide Hi-Z temporal.
- **Móvil y determinismo:** controlador de resolución dinámica determinista en
  Blood (desactivado por defecto), sustitución de canvas para iOS Safari,
  topes móviles y actualización del hash determinista del PT showcase a
  Blood 0.0.24+ (`fnv64=13692206702135032400`), con causa documentada.
- **Documentación y CI:** actas cerradas movidas a `docs/history/`; los
  disparadores automáticos de GitHub Actions están desactivados, las
  verificaciones se ejecutan en local (`tools/ai-gates.sh no-gpu`).

### Límites conocidos (medidos, no estimados)

- 50 000 objetos con el camino GPU-driven de WebGPU: **4,2 ms** frente a
  **1,1 ms** de `three.js` r188 WebGPURenderer (~3,8× más lento; el camino CPU
  de cherry3d en WebGPU es 3,8 ms).
- TAA estático sigue detrás de three.js (p. ej. `corner · v0` edge RMSE 8,23
  frente a 2,86) por diferencias del PBR base; SSAO gana en 8/9 vistas frente
  al AO por trazado independiente.
- Carga fría de `FlightHelmet`: 1,05× más lenta que r188; la última build **no está
  probada en iPhone** y el **giro del dispositivo no está probado**.
  Una build anterior (antes de SSAO/TAA, carga, WebGPU y efectos) sí se probó en un iPhone: 9/9 demos, comparativa (3 victorias, 1 empate) y 3 min de carga a 60 fps.

## 1.0.0 (Blood 0.0.19) — **nunca publicada (registro histórico del hito M28)**

Hito M28 completo. 46 paquetes, 841 tests en verde, 318/318 familias de paridad
cubiertas, 75 códigos `C3D` registrados sin duplicados, 42 presupuestos
calibrados o congelados (`bench/calibration.md`), 18 goldens bit-exactos,
comparativa por píxeles igualados frente a three.js r188 en GPU real
(`bench/comparison-threejs.md`) y auditoría de corrección cerrada
(`docs/history/superpowers/plans/2026-12-24-audit-remediation.md`).

### Cambios de esta versión

### Núcleo, Escena y Pipeline (M0–M10, M12, M14, C1-01..C1-11)
- `cherry3d.core`: `Handle` (8 B), `StrId` (8 B), `Names`, `Arena`, `CoreError` (`C3D-0001..0014`), `mathdet`, `Clock`, `Timer`, `Box2`, `Cylindrical`, `Spherical`, `Line3`, `SphericalHarmonics3`.
- `cherry3d.scene`: grafo generacional, TRS, cámaras (`Perspective`, `Orthographic`, `ArrayCamera`, `StereoCamera`, `CubeCameraDesc`), `Frustum`, luces (`RectAreaLight`), `Skin`/`Morph`/`Instance`, `LodGroup` + Bayer 4×4, `ParticleSystem` 0-alloc, `Fog`/`FogExp2`, `BatchedMesh`, `ClippingContext`, audio espacial.
- `cherry3d.geometry` & `cherry3d.material`: 11 builders + `earcut_polygon`, `shape_geometry`, `extrude_geometry`, `edges_geometry`, `lathe_vertices`, `wireframe_edges`, `Material`, `PhysicalParams`, `LineDashedParams`, `ExternalBufferAttr`.
- `cherry3d.render` / `render.cpu` / `render.gpu` / `render.post` / `shader`: tokens lineales de 8 B, `RenderList`, pipeline CPU completo con sombras (`Basic`, `Pcf3x3`, `PcfSoft5x5`, `VSM`, `CSM` splits), `PassGraph` (`C3D-0051`), `GpuCapabilities`, `EffectComposer`, `unreal_bloom_pass`, `ssao_pass`, `outline_pass`, `color_grade_pass`, `ShaderLib`, `UniformsLib`, `ShaderChunk`, `ComputeDispatch`.
- `cherry3d.pick`, `cherry3d.controls`, `cherry3d.debug`: BVH SAH, `Orbit`/`FirstPerson`/`Map`/`Trackball`/`Fly`/`PointerLock`/`Drag`/`Arcball`/`TransformControlState`, `Stats`, `InspectorSnapshot` iterativo y helpers wireframe.

### Assets, Loaders, Exporters y Hosts (M11, M13, M15–M24)
- `cherry3d.assets` & `cherry3d.host.native`: `AssetStore` LRU con pins (`C3D-0052..0055`), `ChunkedReader` + `CancelToken`, `TaskScheduler` + `SimClock` (M22), `NativeBackend` + `CaptureMeta`.
- `cherry3d.loaders.gltf` / `formats` / `textures`: glTF/GLB (skins, morphs, anims, multi-prim, sparse, `KHR_mesh_quantization`, `EXT_meshopt_compression` LEB128/zigzag, `EXT_mesh_gpu_instancing`, `KHR_materials_variants`), OBJ/MTL, PLY, STL, SPLAT, SVG, 3MF, HDR, TGA, PPM, KTX2/DDS/EXR cabeceras, `f32↔f16`, exportadores `GLB`, `OBJ`, `USDA`, `PLY`, `STL`, `PPM`, `TGA`, `HDR`, `EXR`.
- `cherry3d.animation`: `PoseMixer`, `Action`, `Crossfade`, `CCDIKSolver`, `SkeletonUtils`, `AnimationObjectGroup`.
