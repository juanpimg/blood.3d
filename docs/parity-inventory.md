# Inventario de paridad

Generado por `tools/parity/gen.sh --write` desde `docs/parity-manifest.json`
y `docs/parity-status.json`. No editar a mano.

three.js 0.188.0 (tag `r188`, commit `ef8cc6431ec0caea30aa9326dcf5d55d83f77391`).
Ficheros: `src/` 767 (766 `.js`), `examples/jsm/` 495 (488 `.js`).
Familias: 313 (P0 71 · P1 87 · P2 97 · P3 58).
Inventario sha256: `d596a81420b32e9fb44146487802e47b70f9bdb9c87d8f61d305b160b8212eba`.

## P0 (71)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| C-01 | Camera | covered | M2 | pkg/blood3d/scene/camera_tests.blood · camera: projection matches math and round-trips | data-smoke | — | blood3d.scene |
| C-02 | PerspectiveCamera | covered | M2 | pkg/blood3d/scene/camera_tests.blood · camera: projection matches math and round-trips | data-smoke | — | blood3d.scene |
| C-03 | OrthographicCamera | covered | M2 | pkg/blood3d/scene/camera_tests.blood · camera: orthographic projection matches math | data-smoke | — | blood3d.scene |
| Ct-01 | OrbitControls | pending | M12 | — | — | — | blood3d.controls |
| G-01 | BufferGeometry utilities | covered | M2 | pkg/blood3d/geometry/utils_tests.blood · geometry utils: merge and to_non_indexed preserve triangles | geometry-gallery | — | blood3d.geometry |
| G-02 | BoxGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: primitive counts are exact | geometry-gallery | — | blood3d.geometry |
| G-03 | PlaneGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: plane faces +Z with 0..1 uvs | geometry-gallery | — | blood3d.geometry |
| G-04 | SphereGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: sphere normals point outwards and stay unit | geometry-gallery | — | blood3d.geometry |
| G-05 | CylinderGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: primitive counts are exact | geometry-gallery | — | blood3d.geometry |
| G-16 | InstancedBufferGeometry | covered | M2 | pkg/blood3d/geometry/instanced_tests.blood · instanced: a real buffer id is accepted and instances are independent of the base | geometry-gallery | — | blood3d.geometry |
| H-01 | GridHelper, AxesHelper | pending | M4 | — | — | — | blood3d.debug |
| L-01 | Light | covered | M2 | pkg/blood3d/scene/light_tests.blood · light: every kind validates its own fields | data-smoke | — | blood3d.scene |
| L-02 | AmbientLight | covered | M2 | pkg/blood3d/scene/light_tests.blood · light: every kind validates its own fields | data-smoke | — | blood3d.scene |
| L-03 | DirectionalLight | covered | M2 | pkg/blood3d/scene/light_tests.blood · light: every kind validates its own fields | data-smoke | — | blood3d.scene |
| L-04 | PointLight | covered | M2 | pkg/blood3d/scene/light_tests.blood · light: every kind validates its own fields | data-smoke | — | blood3d.scene |
| L-05 | SpotLight | covered | M2 | pkg/blood3d/scene/light_tests.blood · light: fits the ceiling and validates cones | data-smoke | — | blood3d.scene |
| L-09 | LightShadow | pending | M5 | — | — | — | blood3d.render |
| L-10 | Shadow maps: Basic, PCF, PCFSoft | pending | M5 | — | — | — | blood3d.render |
| LD-01 | FileLoader, Loader, LoadingManager, Cache | pending | M15 | — | — | — | blood3d.loaders |
| LD-02 | Image and texture loaders | pending | M16 | — | — | — | blood3d.loaders.textures |
| LD-03 | GLTFLoader | pending | M17 | — | — | — | blood3d.loaders.gltf |
| M-01 | Vector2/3/4 | covered | M2 | pkg/blood3d/geometry/mathx_tests.blood · mathx: array bridges are lossless | data-smoke | — | blood3d.geometry |
| M-02 | Matrix2/3/4 | covered | M2 | pkg/blood3d/geometry/mathx_tests.blood · mathx: mat2 and mat3 inverse round-trip | data-smoke | — | blood3d.geometry |
| M-03 | Quaternion | covered | M2 | pkg/blood3d/geometry/mathx_tests.blood · mathx: quaternions normalize | data-smoke | — | blood3d.geometry |
| M-04 | Euler | covered | M2 | pkg/blood3d/geometry/mathx_tests.blood · mathx: euler to quaternion matches math and round-trips | data-smoke | — | blood3d.geometry |
| M-05 | Color, ColorManagement | covered | M2 | pkg/blood3d/material/color_tests.blood · material: srgb round-trips for every byte | data-smoke | — | blood3d.material |
| M-06 | Box3, Sphere, Plane, Ray, Frustum | covered | M2 | pkg/blood3d/geometry/mathx_tests.blood · mathx: sphere contains, intersects and fits an aabb | data-smoke | — | blood3d.geometry |
| M-10 | MathUtils | covered | M2 | pkg/blood3d/core/mathx_tests.blood · mathx: smoothstep, ping_pong and euclidean_mod | data-smoke | — | blood3d.core |
| M-12 | BufferAttribute | covered | M2 | pkg/blood3d/geometry/layout_tests.blood · layout: the typical vertex is 32 B interleaved | data-smoke | — | blood3d.geometry |
| M-14 | InstancedBufferAttribute, InstancedInterleavedBuffer | covered | M2 | pkg/blood3d/geometry/instanced_tests.blood · instanced: a real buffer id is accepted and instances are independent of the base | data-smoke | — | blood3d.geometry |
| M-16 | BufferGeometry | covered | M2 | pkg/blood3d/geometry/geometry_tests.blood · geometry: push allocates nothing and reserves exactly | data-smoke | — | blood3d.geometry |
| M-17 | Object3D, EventDispatcher, Layers | pending | M1 | — | — | — | blood3d.scene |
| M-18 | Raycaster | pending | M6 | — | — | — | blood3d.scene |
| M-19 | RenderTarget, RenderTarget3D | pending | M8 | — | — | — | blood3d.resource |
| M-20 | Uniform, UniformsGroup | covered | M2 | pkg/blood3d/shader/uniform_tests.blood · shader: uniform offsets follow WGSL alignment | data-smoke | — | blood3d.shader |
| M-21 | Clock | covered | M2 | pkg/blood3d/core/clock_tests.blood · clock: virtual time only advances with the host timestamp | data-smoke | — | blood3d.core |
| M-26 | PMREMGenerator | pending | M9 | — | — | — | blood3d.render |
| Mat-01 | Material | covered | M2 | pkg/blood3d/material/material_tests.blood · material: every MaterialKind has exactly one ShadingModel | data-smoke | — | blood3d.material |
| Mat-02 | MeshBasicMaterial | pending | M4 | — | — | — | blood3d.material |
| Mat-03 | MeshStandardMaterial | pending | M9 | — | — | — | blood3d.material |
| Mat-08 | MeshDepthMaterial | covered | M2 | pkg/blood3d/material/material_tests.blood · material: the builders produce the right kind and shading | data-smoke | — | blood3d.material |
| Mat-12 | LineBasicMaterial | pending | M4 | — | — | — | blood3d.material |
| Mat-14 | PointsMaterial | pending | M4 | — | — | — | blood3d.material |
| Mat-16 | ShaderMaterial | pending | M4 | — | — | — | blood3d.material |
| O-01 | Object3D | pending | M1 | — | — | — | blood3d.scene |
| O-02 | Group | pending | M1 | — | — | — | blood3d.scene |
| O-03 | Mesh | pending | M1 | — | — | — | blood3d.scene |
| O-04 | InstancedMesh | pending | M10 | — | — | — | blood3d.scene |
| O-06 | Line, LineSegments | pending | M4 | — | — | — | blood3d.scene |
| O-08 | Points | pending | M4 | — | — | — | blood3d.scene |
| O-13 | Scene | pending | M1 | — | — | — | blood3d.scene |
| O-15 | Matrices, frustum culling, render order | pending | M1 | — | — | — | blood3d.scene |
| R-01 | Renderer core: context, size, clear, render, sort, cull | pending | M3 | — | — | — | blood3d.render |
| R-02 | WebGL2 backend | pending | M7 | — | — | — | blood3d.host.web.gl |
| R-04 | Capabilities and extensions | pending | M7 | — | — | — | blood3d.render.gpu |
| R-05 | Program cache and defines | pending | M7 | — | — | — | blood3d.render.gpu |
| R-06 | Attributes, VAO and binding states | pending | M7 | — | — | — | blood3d.render.gpu |
| R-07 | Texture management | pending | M7 | — | — | — | blood3d.render.gpu |
| R-08 | Uniforms and uniform buffers | pending | M7 | — | — | — | blood3d.render.gpu |
| R-09 | Render lists and render objects | pending | M4 | — | — | — | blood3d.render |
| R-10 | Color management and output color space | pending | M7 | — | — | — | blood3d.render |
| R-12 | Shadow map pass | pending | M5 | — | — | — | blood3d.render |
| R-13 | Transparency order and alpha modes | pending | M4 | — | — | — | blood3d.render |
| R-14 | Render targets: 2D, MSAA, mips, cube, array, 3D | pending | M8 | — | — | — | blood3d.render.gpu |
| R-15 | setAnimationLoop / animation loop | pending | M7 | — | — | — | blood3d.host |
| S-01 | ShaderMaterial | pending | M4 | — | — | — | blood3d.shader |
| S-02 | ShaderLib | pending | M7 | — | — | — | blood3d.shader |
| S-03 | UniformsLib | pending | M7 | — | — | — | blood3d.shader |
| T-01 | Texture | covered | M2 | pkg/blood3d/resource/store_tests.blood · resource: release at users == 0 waits for gc | data-smoke | — | blood3d.resource |
| T-03 | DataTexture | pending | M16 | — | — | — | blood3d.resource |
| T-05 | CubeTexture | pending | M9 | — | — | — | blood3d.resource |

## P1 (87)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| A-01 | AnimationMixer | pending | M18 | — | — | — | blood3d.animation |
| A-02 | AnimationClip | pending | M18 | — | — | — | blood3d.animation |
| A-03 | AnimationAction | pending | M18 | — | — | — | blood3d.animation |
| A-04 | KeyframeTrack | pending | M18 | — | — | — | blood3d.animation |
| A-05 | PropertyBinding | pending | M18 | — | — | — | blood3d.animation |
| A-07 | AnimationObjectGroup | pending | M18 | — | — | — | blood3d.animation |
| A-10 | SkeletonUtils | pending | M18 | — | — | — | blood3d.animation |
| A-11 | AnimationClipCreator | pending | M18 | — | — | — | blood3d.animation |
| AO-14 | Ambient occlusion map (aoMap) | pending | M9 | — | — | — | blood3d.material |
| AO-21 | AO and environment extras | pending | C1-10 | — | — | — | blood3d.material.procedural |
| C-05 | CubeCamera | pending | C1-08 | — | — | — | blood3d.scene |
| Ct-02 | MapControls | pending | M12 | — | — | — | blood3d.controls |
| Ct-03 | TrackballControls | pending | M12 | — | — | — | blood3d.controls |
| Ct-04 | DragControls | pending | M12 | — | — | — | blood3d.controls |
| Ct-06 | PointerLockControls | pending | M12 | — | — | — | blood3d.controls |
| Ct-07 | FirstPersonControls | pending | M12 | — | — | — | blood3d.controls |
| Ct-08 | FlyControls | pending | M12 | — | — | — | blood3d.controls |
| E-01 | GLTFExporter | pending | M20 | — | — | — | blood3d.loaders.formats |
| E-02 | OBJExporter | pending | M20 | — | — | — | blood3d.loaders.formats |
| E-03 | USDZExporter | pending | M20 | — | — | — | blood3d.loaders.formats |
| G-06 | TorusGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: the closed builders are watertight | geometry-gallery | — | blood3d.geometry |
| G-07 | TorusKnotGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: the closed builders are watertight | geometry-gallery | — | blood3d.geometry |
| G-08 | CapsuleGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: primitive counts are exact | geometry-gallery | — | blood3d.geometry |
| G-09 | CircleGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: primitive counts are exact | geometry-gallery | — | blood3d.geometry |
| G-10 | ConeGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: primitive counts are exact | geometry-gallery | — | blood3d.geometry |
| G-11 | RingGeometry | covered | M2 | pkg/blood3d/geometry/builders_tests.blood · geometry: primitive counts are exact | geometry-gallery | — | blood3d.geometry |
| G-12 | ShapeGeometry | pending | C1-07 | — | — | — | blood3d.geometry |
| G-14 | ExtrudeGeometry | pending | C1-07 | — | — | — | blood3d.geometry |
| G-17 | EdgesGeometry | pending | C1-07 | — | — | — | blood3d.geometry |
| H-02 | ArrowHelper | pending | M14 | — | — | — | blood3d.debug |
| H-03 | BoxHelper | pending | M14 | — | — | — | blood3d.debug |
| H-05 | CameraHelper | pending | M14 | — | — | — | blood3d.debug |
| L-06 | HemisphereLight | pending | M10 | — | — | — | blood3d.scene |
| LD-04 | DRACOLoader | pending | M19 | — | — | — | blood3d.loaders.formats |
| LD-05 | EXRLoader | pending | M16 | — | — | — | blood3d.loaders.textures |
| LD-06 | PLYLoader | pending | M21 | — | — | — | blood3d.loaders.formats |
| LD-07 | STLLoader | pending | M21 | — | — | — | blood3d.loaders.formats |
| LD-08 | OBJLoader, MTLLoader | pending | M21 | — | — | — | blood3d.loaders.obj |
| LD-09 | FBXLoader | pending | M21 | — | — | — | blood3d.loaders.formats |
| LD-10 | RGBELoader | pending | M16 | — | — | — | blood3d.loaders.textures |
| LD-16 | Additional loader format | pending | C1-09 | — | — | — | blood3d.loaders.formats |
| M-07 | InterleavedBuffer, InterleavedBufferAttribute | covered | M2 | pkg/blood3d/geometry/instanced_tests.blood · instanced: an interleaved attribute resolves to its offset and stride | data-smoke | — | blood3d.geometry |
| M-11 | AnimationUtils | pending | M18 | — | — | — | blood3d.animation |
| M-13 | GLBufferAttribute | covered | M2 | pkg/blood3d/geometry/instanced_tests.blood · instanced: an instance attribute needs a real buffer id | data-smoke | — | blood3d.geometry |
| M-22 | Timer | covered | M2 | pkg/blood3d/core/clock_tests.blood · timer: fires once at the duration and stays finished | data-smoke | — | blood3d.core |
| M-23 | Curve, CurvePath | covered | M2 | pkg/blood3d/geometry/curves_tests.blood · curves: a curve path concatenates its curves | geometry-gallery | — | blood3d.core |
| M-24 | Shape, ShapePath, Path | covered | M2 | pkg/blood3d/geometry/curves_tests.blood · curves: a shape extracts its outline and holes | geometry-gallery | — | blood3d.core |
| M-25 | Earcut | pending | C1-07 | — | — | — | blood3d.geometry |
| M-28 | DataUtils, ImageUtils | pending | M16 | — | — | — | blood3d.core |
| Mat-04 | MeshPhysicalMaterial | pending | C1-01 | — | — | — | blood3d.material |
| Mat-05 | MeshPhongMaterial | pending | M9 | — | — | — | blood3d.material |
| Mat-06 | MeshLambertMaterial | pending | M9 | — | — | — | blood3d.material |
| Mat-07 | MeshToonMaterial | pending | M9 | — | — | — | blood3d.material |
| Mat-13 | LineDashedMaterial | pending | C1-02 | — | — | — | blood3d.material |
| Mat-15 | SpriteMaterial | pending | M10 | — | — | — | blood3d.material |
| Mat-17 | RawShaderMaterial | pending | M7 | — | — | — | blood3d.material |
| O-05 | BatchedMesh | pending | C1-11 | — | — | — | blood3d.scene |
| O-07 | SkinnedMesh | pending | M10 | — | — | — | blood3d.scene |
| O-09 | Skeleton | pending | M10 | — | — | — | blood3d.scene |
| O-10 | Bone | pending | M10 | — | — | — | blood3d.scene |
| O-11 | LOD | pending | M10 | — | — | — | blood3d.scene |
| O-14 | Sprite | pending | M10 | — | — | — | blood3d.scene |
| P-01 | RenderPass | pending | M8 | — | — | — | blood3d.render.post |
| P-02 | ShaderPass | pending | M8 | — | — | — | blood3d.render.post |
| P-04 | CopyPass | pending | M8 | — | — | — | blood3d.render.post |
| P-06 | FXAAPass | pending | M8 | — | — | — | blood3d.render.post |
| P-07 | UnrealBloomPass | pending | C1-06 | — | — | — | blood3d.render.post |
| P-09 | SSAOPass | pending | C1-06 | — | — | — | blood3d.render.post |
| P-15 | OutlinePass | pending | C1-06 | — | — | — | blood3d.render.post |
| P-16 | BloomPass | pending | M8 | — | — | — | blood3d.render.post |
| P-19 | OutputPass | pending | M8 | — | — | — | blood3d.render.post |
| R-03 | WebGPU backend | pending | M7 | — | — | — | blood3d.render.gpu |
| R-11 | EffectComposer | pending | M8 | — | — | — | blood3d.render.post |
| R-16 | Clipping planes | pending | C1-03 | — | — | — | blood3d.render |
| R-17 | Compute and GPGPU | pending | C1-04 | — | — | — | blood3d.render.gpu |
| R-23 | Pass and ShaderPass plumbing | pending | M8 | — | — | — | blood3d.render.post |
| S-04 | Shader chunks | pending | C1-05 | — | — | — | blood3d.shader |
| S-05 | Node system and TSL | pending | C1-05 | — | — | — | blood3d.shader |
| S-06 | TSL to WGSL escape | pending | C1-05 | — | — | — | blood3d.shader |
| T-02 | CanvasTexture | pending | M16 | — | — | — | blood3d.resource |
| T-04 | Data3DTexture, DataArrayTexture | pending | C1-03 | — | — | — | blood3d.resource |
| T-06 | VideoTexture | pending | M16 | — | — | — | blood3d.resource |
| T-07 | CompressedTexture | pending | M16 | — | — | — | blood3d.resource |
| U-03 | BufferGeometryUtils | covered | M2 | pkg/blood3d/geometry/utils_tests.blood · geometry utils: edges and wireframe topology | geometry-gallery | — | blood3d.geometry |
| U-05 | TextureUtils | pending | C1-03 | — | — | — | blood3d.resource |
| U-06 | ColorUtils | pending | M9 | — | — | — | blood3d.core |
| U-14 | ShapeUtils | covered | M2 | pkg/blood3d/geometry/shape_utils_tests.blood · shape utils: area, winding and triangulation | geometry-gallery | — | blood3d.geometry |

## P2 (97)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| P2-animation-ccdik | CCDIKSolver | pending | — | — | — | — | unassigned |
| P2-audio-analyser | AudioAnalyser | pending | — | — | — | — | unassigned |
| P2-audio-listener | AudioListener, Audio, PositionalAudio, AudioContext | pending | — | — | — | — | unassigned |
| P2-camera-array | ArrayCamera | pending | — | — | — | — | unassigned |
| P2-camera-stereo | StereoCamera | pending | — | — | — | — | unassigned |
| P2-controls-arcball | ArcballControls | pending | — | — | — | — | unassigned |
| P2-controls-transform | TransformControls | pending | — | — | — | — | unassigned |
| P2-curve-arc-ellipse | ArcCurve, EllipseCurve, LineCurve, LineCurve3, SplineCurve | pending | — | — | — | — | unassigned |
| P2-curve-bezier | CubicBezierCurve, CubicBezierCurve3, QuadraticBezierCurve, QuadraticBezierCurve3 | pending | — | — | — | — | unassigned |
| P2-curve-nurbs | NURBSCurve, NURBSSurface, NURBSVolume, NURBSUtils, CurveExtras | pending | — | — | — | — | unassigned |
| P2-effects-anaglyph | AnaglyphEffect | pending | — | — | — | — | unassigned |
| P2-effects-ascii | AsciiEffect | pending | — | — | — | — | unassigned |
| P2-effects-outline-stereo | OutlineEffect, StereoEffect, ParallaxBarrierEffect | pending | — | — | — | — | unassigned |
| P2-environment-debug | DebugEnvironment, ColorEnvironment | pending | — | — | — | — | unassigned |
| P2-environment-room | RoomEnvironment | pending | — | — | — | — | unassigned |
| P2-exporter-draco | DRACOExporter | pending | — | — | — | — | unassigned |
| P2-exporter-exr-ktx2 | EXRExporter, KTX2Exporter | pending | — | — | — | — | unassigned |
| P2-exporter-ply | PLYExporter | pending | — | — | — | — | unassigned |
| P2-exporter-stl | STLExporter | pending | — | — | — | — | unassigned |
| P2-extras-generators | CubeMapGenerator, BackgroundBlurGenerator | pending | — | — | — | — | unassigned |
| P2-generator-city | CityGenerator, city/* | pending | — | — | — | — | unassigned |
| P2-generator-nature | ForestGenerator, TerrainGenerator, TreeGenerator | pending | — | — | — | — | unassigned |
| P2-geometry-convex | ConvexGeometry | pending | — | — | — | — | unassigned |
| P2-geometry-decal | DecalGeometry | pending | — | — | — | — | unassigned |
| P2-geometry-lathe | LatheGeometry | pending | — | — | — | — | unassigned |
| P2-geometry-parametric | ParametricGeometry, ParametricFunctions | pending | — | — | — | — | unassigned |
| P2-geometry-polyhedron | PolyhedronGeometry, DodecahedronGeometry, IcosahedronGeometry, OctahedronGeometry, TetrahedronGeometry | pending | — | — | — | — | unassigned |
| P2-geometry-rounded-box | RoundedBoxGeometry | pending | — | — | — | — | unassigned |
| P2-geometry-text | TextGeometry, FontLoader | pending | — | — | — | — | unassigned |
| P2-geometry-tube | TubeGeometry | pending | — | — | — | — | unassigned |
| P2-geometry-wireframe | WireframeGeometry | pending | — | — | — | — | unassigned |
| P2-gpgpu-bitonic-sort | BitonicSort | pending | — | — | — | — | unassigned |
| P2-gpgpu-prefix-sum | PrefixSum, CountingSort | pending | — | — | — | — | unassigned |
| P2-helper-box-plane | Box3Helper, PlaneHelper | pending | — | — | — | — | unassigned |
| P2-helper-grid | PolarGridHelper | pending | — | — | — | — | unassigned |
| P2-helper-light | DirectionalLightHelper, HemisphereLightHelper, PointLightHelper, SpotLightHelper | pending | — | — | — | — | unassigned |
| P2-helper-light-probe | LightProbeHelper, LightProbeGridHelper | pending | — | — | — | — | unassigned |
| P2-helper-octree | OctreeHelper | pending | — | — | — | — | unassigned |
| P2-helper-skeleton | SkeletonHelper | pending | — | — | — | — | unassigned |
| P2-helper-texture-view | TextureHelper, ViewHelper | pending | — | — | — | — | unassigned |
| P2-helper-vertex-normals | VertexNormalsHelper, VertexTangentsHelper | pending | — | — | — | — | unassigned |
| P2-interactive-group | InteractiveGroup, InteractionManager | pending | — | — | — | — | unassigned |
| P2-interactive-html-mesh | HTMLMesh | pending | — | — | — | — | unassigned |
| P2-interactive-selection | SelectionBox, SelectionHelper | pending | — | — | — | — | unassigned |
| P2-light-ies | IESSpotLight | pending | — | — | — | — | unassigned |
| P2-light-probe | LightProbe, LightProbeGenerator | pending | — | — | — | — | unassigned |
| P2-light-rect-area | RectAreaLight, RectAreaLightUniformsLib, RectAreaLightTexturesLib | pending | — | — | — | — | unassigned |
| P2-light-sun | SunLight, SunLightShadow, SunShadowNode | pending | — | — | — | — | unassigned |
| P2-lines-line-segments2 | LineSegments2, LineSegmentsGeometry | pending | — | — | — | — | unassigned |
| P2-lines-line2 | Line2, LineGeometry, LineMaterial | pending | — | — | — | — | unassigned |
| P2-lines-wireframe | Wireframe, WireframeGeometry2 | pending | — | — | — | — | unassigned |
| P2-loader-dds | DDSLoader, PVRLoader, KTXLoader | pending | — | — | — | — | unassigned |
| P2-loader-gaussian-splat | SPLATLoader, KSPLATLoader, SPZLoader, GaussianSplatPLYLoader, GLTFGaussianSplatLoaderExtension | pending | — | — | — | — | unassigned |
| P2-loader-hdr | HDRLoader, HDRCubeTextureLoader, UltraHDRLoader | pending | — | — | — | — | unassigned |
| P2-loader-ktx2 | KTX2Loader | pending | — | — | — | — | unassigned |
| P2-loader-svg | SVGLoader | pending | — | — | — | — | unassigned |
| P2-loader-usd | USDLoader, USDZLoader, USDComposer | pending | — | — | — | — | unassigned |
| P2-math-box2 | Box2 | pending | — | — | — | — | unassigned |
| P2-math-cylindrical | Cylindrical | pending | — | — | — | — | unassigned |
| P2-math-interpolant | Interpolant | pending | — | — | — | — | unassigned |
| P2-math-line3 | Line3 | pending | — | — | — | — | unassigned |
| P2-math-spherical | Spherical, SphericalHarmonics3 | pending | — | — | — | — | unassigned |
| P2-math-triangle | Triangle | pending | — | — | — | — | unassigned |
| P2-modifier-curve | CurveModifier, CurveModifierGPU | pending | — | — | — | — | unassigned |
| P2-modifier-simplify | SimplifyModifier, EdgeSplitModifier, TessellateModifier | pending | — | — | — | — | unassigned |
| P2-object-clipping-group | ClippingGroup | pending | — | — | — | — | unassigned |
| P2-object-gaussian-splat | GaussianSplat, Impostor | pending | — | — | — | — | unassigned |
| P2-object-lensflare | Lensflare, LensflareMesh | pending | — | — | — | — | unassigned |
| P2-object-line-loop | LineLoop | pending | — | — | — | — | unassigned |
| P2-object-marching-cubes | MarchingCubes | pending | — | — | — | — | unassigned |
| P2-object-reflector | Reflector, Refractor | pending | — | — | — | — | unassigned |
| P2-object-shadow-mesh | ShadowMesh | pending | — | — | — | — | unassigned |
| P2-object-sky | Sky, SkyMesh, GroundedSkybox | pending | — | — | — | — | unassigned |
| P2-object-water | Water, Water2Mesh, WaterMesh | pending | — | — | — | — | unassigned |
| P2-post-antialias | SMAAPass, SSAARenderPass | pending | — | — | — | — | unassigned |
| P2-post-bloom | BloomPass | pending | — | — | — | — | unassigned |
| P2-post-bokeh | BokehPass | pending | — | — | — | — | unassigned |
| P2-post-color | LUTPass, TexturePass, CubeTexturePass, ClearPass, MaskPass | pending | — | — | — | — | unassigned |
| P2-post-pixelated | RenderPixelatedPass, RenderTransitionPass | pending | — | — | — | — | unassigned |
| P2-post-style | DotScreenPass, HalftonePass, FilmPass, AfterimagePass, GlitchPass | pending | — | — | — | — | unassigned |
| P2-scene-fog | Fog, FogExp2 | pending | — | — | — | — | unassigned |
| P2-shadow-vsm | VSMShadowMap | pending | — | — | — | — | unassigned |
| P2-texture-compressed | CompressedArrayTexture, CompressedCubeTexture | pending | — | — | — | — | unassigned |
| P2-texture-depth | DepthTexture, CubeDepthTexture | pending | — | — | — | — | unassigned |
| P2-texture-framebuffer | FramebufferTexture, ExternalTexture | pending | — | — | — | — | unassigned |
| P2-texture-html | HTMLTexture, VideoFrameTexture | pending | — | — | — | — | unassigned |
| P2-texture-source | TextureSource | pending | — | — | — | — | unassigned |
| P2-tsl-display | BloomNode, FXAANode, SMAANode, SSAONode, GTAONode, SSRNode, SSGINode, DepthOfFieldNode, MotionBlur, TAAUNode, TRAANode | pending | — | — | — | — | unassigned |
| P2-tsl-lighting | ClusteredLightsNode, DynamicLightsNode, LightProbeGridNode, AmbientLightDataNode, DirectionalLightDataNode, HemisphereLightDataNode, PointLightDataNode, SpotLightDataNode | pending | — | — | — | — | unassigned |
| P2-tsl-utils | Bayer, curlNoise, voronoiNoise, RNoise, Raymarching, SoftParticles, SpecularHelpers, TAAUtils | pending | — | — | — | — | unassigned |
| P2-utils-scene-optimizer | SceneOptimizer | pending | — | — | — | — | unassigned |
| P2-utils-shadow-map-viewer | ShadowMapViewer, ShadowMapViewerGPU | pending | — | — | — | — | unassigned |
| P2-utils-uv | unwrapUVs, UVsDebug, GutterFillGenerator, SeamStitchGenerator | pending | — | — | — | — | unassigned |
| P2-utils-worker-pool | WorkerPool, Reprojection | pending | — | — | — | — | unassigned |
| P2-webxr-buttons | ARButton, VRButton, XRButton | pending | — | — | — | — | unassigned |
| P2-webxr-controllers | XRControllerModelFactory, OculusHandModel, OculusHandPointerModel, XRHandMeshModel, XRHandModelFactory, XRHandPrimitiveModel | pending | — | — | — | — | unassigned |
| P2-webxr-planes | XRPlanes, XREstimatedLight | pending | — | — | — | — | unassigned |

## P3 (58)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| P3-csm | CSM, CSMFrustum, CSMHelper, CSMShader, CSMShadowNode | pending | — | — | — | — | unassigned |
| P3-inspector-color-grading | ColorGrading extension | pending | — | — | — | — | unassigned |
| P3-inspector-tsl-graph | TSLGraphEditor, TSLGraphLoader | pending | — | — | — | — | unassigned |
| P3-inspector-ui | Inspector, tabs/*, ui/* | pending | — | — | — | — | unassigned |
| P3-libs-basis | basis_transcoder | pending | — | — | — | — | unassigned |
| P3-libs-chevrotain | chevrotain | pending | — | — | — | — | unassigned |
| P3-libs-demuxer-mp4 | demuxer_mp4 | pending | — | — | — | — | unassigned |
| P3-libs-draco | draco | pending | — | — | — | — | unassigned |
| P3-libs-fflate | fflate | pending | — | — | — | — | unassigned |
| P3-libs-ktx-parse | ktx-parse | pending | — | — | — | — | unassigned |
| P3-libs-lil-gui | lil-gui | pending | — | — | — | — | unassigned |
| P3-libs-meshopt | meshopt_decoder, meshopt_simplifier, meshopt_clusterizer | pending | — | — | — | — | unassigned |
| P3-libs-mikktspace | mikktspace | pending | — | — | — | — | unassigned |
| P3-libs-motion-controllers | motion-controllers | pending | — | — | — | — | unassigned |
| P3-libs-potpack | potpack | pending | — | — | — | — | unassigned |
| P3-libs-stats | stats | pending | — | — | — | — | unassigned |
| P3-libs-tween | tween | pending | — | — | — | — | unassigned |
| P3-libs-utif | utif | pending | — | — | — | — | unassigned |
| P3-libs-zstddec | zstddec | pending | — | — | — | — | unassigned |
| P3-lighting-clustered | ClusteredLighting | pending | — | — | — | — | unassigned |
| P3-lighting-lightmapper | LightMapper | pending | — | — | — | — | unassigned |
| P3-lighting-radiosity | RayTracedRadiosity | pending | — | — | — | — | unassigned |
| P3-lighting-vxgi | VXGI | pending | — | — | — | — | unassigned |
| P3-loader-ies | IESLoader | pending | — | — | — | — | unassigned |
| P3-loader-lut | LUT3dlLoader, LUTCubeLoader, LUTImageLoader | pending | — | — | — | — | unassigned |
| P3-loader-tiff | TIFFLoader | pending | — | — | — | — | unassigned |
| P3-loader-vox-gcode | VOXLoader, GCodeLoader | pending | — | — | — | — | unassigned |
| P3-misc-convex-object-breaker | ConvexObjectBreaker | pending | — | — | — | — | unassigned |
| P3-misc-gpu-computation | GPUComputationRenderer | pending | — | — | — | — | unassigned |
| P3-misc-gyroscope | Gyroscope | pending | — | — | — | — | unassigned |
| P3-misc-loading-screen | LoadingScreen | pending | — | — | — | — | unassigned |
| P3-misc-md2-character | MD2Character, MD2CharacterComplex, MorphAnimMesh, MorphBlendMesh | pending | — | — | — | — | unassigned |
| P3-misc-progressive-light-map | ProgressiveLightMapGPU | pending | — | — | — | — | unassigned |
| P3-misc-roller-coaster | RollerCoaster | pending | — | — | — | — | unassigned |
| P3-misc-sculptor | Sculptor, SculptorMesh, SculptorTools, SculptorUtils | pending | — | — | — | — | unassigned |
| P3-misc-tube-painter | TubePainter | pending | — | — | — | — | unassigned |
| P3-misc-volume | Volume, VolumeSlice | pending | — | — | — | — | unassigned |
| P3-offscreencanvas-jank | jank | pending | — | — | — | — | unassigned |
| P3-offscreencanvas-worker | offscreen, scene | pending | — | — | — | — | unassigned |
| P3-physics-ammo | AmmoPhysics | pending | — | — | — | — | unassigned |
| P3-physics-jolt | JoltPhysics | pending | — | — | — | — | unassigned |
| P3-physics-rapier | RapierPhysics | pending | — | — | — | — | unassigned |
| P3-pipeline-meshlet | MeshletDrawingPipeline | pending | — | — | — | — | unassigned |
| P3-pipeline-visibility-buffer | VisibilityBufferDrawingPipeline | pending | — | — | — | — | unassigned |
| P3-renderer-css2d | CSS2DRenderer, CSS3DRenderer | pending | — | — | — | — | unassigned |
| P3-renderer-svg | SVGRenderer, Projector | pending | — | — | — | — | unassigned |
| P3-shader-blur | HorizontalBlurShader, VerticalBlurShader, TriangleBlurShader, FocusShader | pending | — | — | — | — | unassigned |
| P3-shader-bokeh | BokehShader, BokehShader2 | pending | — | — | — | — | unassigned |
| P3-shader-color | BrightnessContrastShader, ColorCorrectionShader, ColorifyShader, HueSaturationShader, LuminosityShader, SepiaShader, TechnicolorShader, VignetteShader, BleachBypassShader | pending | — | — | — | — | unassigned |
| P3-shader-convolution | ConvolutionShader, SobelOperatorShader | pending | — | — | — | — | unassigned |
| P3-shader-copy-output | CopyShader, OutputShader, LuminosityHighPassShader | pending | — | — | — | — | unassigned |
| P3-shader-film | FilmShader, AfterimageShader, ToonShader, VelocityShader, VolumeShader | pending | — | — | — | — | unassigned |
| P3-shader-glitch | DigitalGlitch, RGBShiftShader, MirrorShader, KaleidoShader | pending | — | — | — | — | unassigned |
| P3-shader-halftone | DotScreenShader, HalftoneShader | pending | — | — | — | — | unassigned |
| P3-shader-tilt-shift | HorizontalTiltShiftShader, VerticalTiltShiftShader | pending | — | — | — | — | unassigned |
| P3-transpiler | Transpiler, AST, GLSLDecoder, ShaderToyDecoder, TSLEncoder, WGSLEncoder, Linker, TranspilerUtils | pending | — | — | — | — | unassigned |
| P3-webxr-text2d | Text2D | pending | — | — | — | — | unassigned |
| P3-webxr-webgl-fallback | WebGLXRFallback | pending | — | — | — | — | unassigned |
