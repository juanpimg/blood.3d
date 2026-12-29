# Inventario de paridad

Generado por `tools/parity/gen.sh --write` desde `docs/parity-manifest.json`
y `docs/parity-status.json`. No editar a mano.

three.js 0.188.0 (tag `r188`, commit `ef8cc6431ec0caea30aa9326dcf5d55d83f77391`).
Ficheros: `src/` 767 (766 `.js`), `examples/jsm/` 495 (488 `.js`).
Familias: 330 (P0 71 · P1 92 · P2 109 · P3 58).
Inventario sha256: `c62e1bacf1e26ed03b2db8e5a705739082d6457ee1342308c87edbba4fbc0a1e`.

## P0 (71)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| C-01 | Camera (src/cameras/Camera.js) | covered | M2 | pkg/cherry3d/scene/camera_tests.blood | — | — | cherry3d.scene |
| C-02 | PerspectiveCamera (src/cameras/PerspectiveCamera.js) | covered | M2 | pkg/cherry3d/scene/camera_tests.blood | examples/data-smoke | — | cherry3d.scene |
| C-03 | OrthographicCamera (src/cameras/OrthographicCamera.js) | covered | M2 | pkg/cherry3d/scene/camera_tests.blood | — | — | cherry3d.scene |
| Ct-01 | OrbitControls (examples/jsm/controls/OrbitControls.js) | covered | M12 | pkg/cherry3d/controls/orbit_tests.blood | — | — | cherry3d.controls |
| G-01 | BufferGeometry methods (src/core/BufferGeometry.js), BufferGeometryUtils (examples/jsm/utils/BufferGeometryUtils.js) | covered | M2 | pkg/cherry3d/geometry/utils_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-02 | BoxGeometry (src/geometries/BoxGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-03 | PlaneGeometry (src/geometries/PlaneGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-04 | SphereGeometry (src/geometries/SphereGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-05 | CylinderGeometry (src/geometries/CylinderGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-16 | InstancedBufferGeometry (src/core/InstancedBufferGeometry.js) | covered | M2 | pkg/cherry3d/geometry/instanced_tests.blood | — | — | cherry3d.geometry |
| H-01 | GridHelper (src/helpers/GridHelper.js), AxesHelper (src/helpers/AxesHelper.js) | covered | M4 | pkg/cherry3d/debug/helpers_tests.blood | — | — | cherry3d.debug |
| L-01 | Light (src/lights/Light.js) | covered | M2 | pkg/cherry3d/scene/light_tests.blood | — | — | cherry3d.scene |
| L-02 | AmbientLight (src/lights/AmbientLight.js) | covered | M2 | pkg/cherry3d/scene/light_tests.blood | — | — | cherry3d.scene |
| L-03 | DirectionalLight (src/lights/DirectionalLight.js) | covered | M2 | pkg/cherry3d/scene/light_tests.blood | examples/data-smoke | — | cherry3d.scene |
| L-04 | PointLight (src/lights/PointLight.js) | covered | M2 | pkg/cherry3d/scene/light_tests.blood | — | — | cherry3d.scene |
| L-05 | SpotLight (src/lights/SpotLight.js) | covered | M2 | pkg/cherry3d/scene/light_tests.blood | — | — | cherry3d.scene |
| L-09 | LightShadow (src/lights/LightShadow.js), DirectionalLightShadow (src/lights/DirectionalLightShadow.js), PointLightShadow (src/lights/PointLightShadow.js), SpotLightShadow (src/lights/SpotLightShadow.js) | covered | M5 | pkg/cherry3d/render/cpu/shadow_tests.blood | — | — | cherry3d.render.cpu |
| L-10 | BasicShadowMap/PCFShadowMap/PCFSoftShadowMap constants (src/constants.js), WebGLShadowMap (src/renderers/webgl/WebGLShadowMap.js) | covered | M5 | pkg/cherry3d/render/cpu/shadow_tests.blood | — | — | cherry3d.render.cpu |
| LD-01 | Loader (src/loaders/Loader.js), FileLoader (src/loaders/FileLoader.js), LoadingManager (src/loaders/LoadingManager.js), Cache (src/loaders/Cache.js) | covered | M15 | pkg/cherry3d/assets/store_tests.blood | — | — | cherry3d.loaders |
| LD-02 | ImageLoader (src/loaders/ImageLoader.js), ImageBitmapLoader (src/loaders/ImageBitmapLoader.js), TextureLoader (src/loaders/TextureLoader.js), CubeTextureLoader (src/loaders/CubeTextureLoader.js), CompressedTextureLoader (src/loaders/CompressedTextureLoader.js), DataTextureLoader (src/loaders/DataTextureLoader.js), TGALoader (examples/jsm/loaders/TGALoader.js) | covered | M16 | pkg/cherry3d/loaders/textures/load_tests.blood | — | — | cherry3d.loaders.textures |
| LD-03 | GLTFLoader (examples/jsm/loaders/GLTFLoader.js) | covered | M17 | pkg/cherry3d/loaders/gltf/glb_tests.blood | examples/web-gltf | — | cherry3d.loaders.gltf |
| M-01 | Vector2 (src/math/Vector2.js), Vector3 (src/math/Vector3.js), Vector4 (src/math/Vector4.js) | covered | M2 | pkg/cherry3d/geometry/mathx_tests.blood | — | — | cherry3d.core |
| M-02 | Matrix2 (src/math/Matrix2.js), Matrix3 (src/math/Matrix3.js), Matrix4 (src/math/Matrix4.js) | covered | M2 | pkg/cherry3d/geometry/mathx_tests.blood | — | — | cherry3d.core |
| M-03 | Quaternion (src/math/Quaternion.js) | covered | M2 | pkg/cherry3d/geometry/mathx_tests.blood | — | — | cherry3d.core |
| M-04 | Euler (src/math/Euler.js) | covered | M2 | pkg/cherry3d/geometry/mathx_tests.blood | — | — | cherry3d.core |
| M-05 | Color (src/math/Color.js), ColorManagement (src/math/ColorManagement.js) | covered | M2 | pkg/cherry3d/material/color_tests.blood | examples/data-smoke | — | cherry3d.core |
| M-06 | Box3 (src/math/Box3.js), Sphere (src/math/Sphere.js), Plane (src/math/Plane.js), Ray (src/math/Ray.js), Frustum (src/math/Frustum.js) | covered | M2 | pkg/cherry3d/geometry/mathx_tests.blood | — | — | cherry3d.core |
| M-10 | MathUtils (src/math/MathUtils.js) | covered | M2 | pkg/cherry3d/core/mathx_tests.blood | — | — | cherry3d.core |
| M-12 | BufferAttribute (src/core/BufferAttribute.js) | covered | M2 | pkg/cherry3d/geometry/layout_tests.blood | — | — | cherry3d.geometry |
| M-14 | InstancedBufferAttribute (src/core/InstancedBufferAttribute.js), InstancedInterleavedBuffer (src/core/InstancedInterleavedBuffer.js) | covered | M2 | pkg/cherry3d/geometry/instanced_tests.blood | — | — | cherry3d.geometry |
| M-16 | BufferGeometry (src/core/BufferGeometry.js) | covered | M2 | pkg/cherry3d/geometry/geometry_tests.blood | examples/data-smoke | — | cherry3d.geometry |
| M-17 | Object3D (src/core/Object3D.js), EventDispatcher (src/core/EventDispatcher.js), Layers (src/core/Layers.js) | covered | M1 | pkg/cherry3d/scene/node_tests.blood | — | — | cherry3d.scene |
| M-18 | Raycaster (src/core/Raycaster.js) | covered | M6 | pkg/cherry3d/pick/pick_tests.blood | — | — | cherry3d.scene |
| M-19 | RenderTarget (src/core/RenderTarget.js), RenderTarget3D (src/core/RenderTarget3D.js), WebGLRenderTarget (src/renderers/WebGLRenderTarget.js) | covered | M8 | pkg/cherry3d/render/gpu/pass_graph_tests.blood | — | — | cherry3d.render.gpu |
| M-20 | Uniform (src/core/Uniform.js), UniformsGroup (src/core/UniformsGroup.js) | covered | M2 | pkg/cherry3d/shader/uniform_tests.blood | — | — | cherry3d.render |
| M-21 | Clock (src/core/Clock.js) | covered | M2 | pkg/cherry3d/core/clock_tests.blood | — | — | cherry3d.core |
| M-26 | PMREMGenerator (src/extras/PMREMGenerator.js) | covered | M9 | pkg/cherry3d/render/cpu/ibl_tests.blood | — | — | cherry3d.render |
| Mat-01 | Material (src/materials/Material.js) | covered | M2 | pkg/cherry3d/material/material_tests.blood | examples/data-smoke | — | cherry3d.material |
| Mat-02 | MeshBasicMaterial (src/materials/MeshBasicMaterial.js) | covered | M4 | pkg/cherry3d/material/material_tests.blood | examples/data-smoke | — | cherry3d.material |
| Mat-03 | MeshStandardMaterial (src/materials/MeshStandardMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/shading_tests.blood | — | — | cherry3d.render.cpu |
| Mat-08 | MeshDepthMaterial (src/materials/MeshDepthMaterial.js) | covered | M2 | pkg/cherry3d/material/material_tests.blood | — | — | cherry3d.material |
| Mat-12 | LineBasicMaterial (src/materials/LineBasicMaterial.js) | covered | M4 | pkg/cherry3d/material/material_tests.blood | — | — | cherry3d.material |
| Mat-14 | PointsMaterial (src/materials/PointsMaterial.js) | covered | M4 | pkg/cherry3d/material/material_tests.blood | — | — | cherry3d.material |
| Mat-16 | ShaderMaterial (src/materials/ShaderMaterial.js) | covered | M4 | pkg/cherry3d/material/material_tests.blood | — | — | cherry3d.material |
| O-01 | Object3D (src/core/Object3D.js) | covered | M1 | pkg/cherry3d/scene/node_tests.blood | — | — | cherry3d.scene |
| O-02 | Group (src/objects/Group.js) | covered | M1 | pkg/cherry3d/scene/scene_tests.blood | — | — | cherry3d.scene |
| O-03 | Mesh (src/objects/Mesh.js) | covered | M1 | pkg/cherry3d/scene/scene_tests.blood | examples/scene-render | — | cherry3d.scene |
| O-04 | InstancedMesh (src/objects/InstancedMesh.js) | covered | M10 | pkg/cherry3d/scene/deform_stores_tests.blood | examples/web-instanced | — | cherry3d.scene |
| O-06 | Line (src/objects/Line.js), LineSegments (src/objects/LineSegments.js) | covered | M4 | pkg/cherry3d/render/cpu/scene_tests.blood | — | — | cherry3d.scene |
| O-08 | Points (src/objects/Points.js) | covered | M4 | pkg/cherry3d/render/cpu/scene_tests.blood | — | — | cherry3d.scene |
| O-13 | Scene (src/scenes/Scene.js) | covered | M1 | pkg/cherry3d/scene/scene_tests.blood | examples/scene-render | — | cherry3d.scene |
| O-15 | projectObject (src/renderers/WebGLRenderer.js), WebGLRenderLists painterSortStable/reversePainterSortStable (src/renderers/webgl/WebGLRenderLists.js) | covered | M1 | pkg/cherry3d/render/list_tests.blood | examples/scene-render | — | cherry3d.scene |
| R-01 | WebGLRenderer (src/renderers/WebGLRenderer.js), Renderer (src/renderers/common/Renderer.js) | covered | M3 | pkg/cherry3d/render/frame_tests.blood | examples/scene-render | — | cherry3d.render |
| R-02 | WebGLRenderer (src/renderers/WebGLRenderer.js), WebGLUtils (src/renderers/webgl/WebGLUtils.js) | covered | M7 | pkg/cherry3d/render/gpu/webgl2_tests.blood | examples/web-scene | — | cherry3d.host.web.gl |
| R-04 | WebGLCapabilities (src/renderers/webgl/WebGLCapabilities.js), WebGLExtensions (src/renderers/webgl/WebGLExtensions.js) | covered | M7 | pkg/cherry3d/render/gpu/caps_tests.blood | — | — | cherry3d.render.gpu |
| R-05 | WebGLPrograms (src/renderers/webgl/WebGLPrograms.js), WebGLProgram (src/renderers/webgl/WebGLProgram.js), WebGLShaderCache (src/renderers/webgl/WebGLShaderCache.js) | covered | M7 | pkg/cherry3d/render/gpu/record_tests.blood | — | — | cherry3d.render.gpu |
| R-06 | WebGLAttributes (src/renderers/webgl/WebGLAttributes.js), WebGLBindingStates (src/renderers/webgl/WebGLBindingStates.js) | covered | M7 | pkg/cherry3d/render/gpu/caps_tests.blood | — | — | cherry3d.render.gpu |
| R-07 | WebGLTextures (src/renderers/webgl/WebGLTextures.js) | covered | M7 | pkg/cherry3d/render/gpu/caps_tests.blood | — | — | cherry3d.render.gpu |
| R-08 | WebGLUniforms (src/renderers/webgl/WebGLUniforms.js), WebGLUniformsGroups (src/renderers/webgl/WebGLUniformsGroups.js) | covered | M7 | pkg/cherry3d/shader/uniform_tests.blood | — | — | cherry3d.shader |
| R-09 | WebGLRenderLists (src/renderers/webgl/WebGLRenderLists.js), WebGLRenderStates (src/renderers/webgl/WebGLRenderStates.js) | covered | M4 | pkg/cherry3d/render/list_tests.blood | — | — | cherry3d.render |
| R-10 | ColorManagement (src/math/ColorManagement.js), WebGLOutput (src/renderers/webgl/WebGLOutput.js), colorspace_fragment (src/renderers/shaders/ShaderChunk/colorspace_fragment.glsl.js) | covered | M7 | pkg/cherry3d/render/gpu/pass_graph_tests.blood | — | — | cherry3d.render.gpu |
| R-12 | WebGLShadowMap (src/renderers/webgl/WebGLShadowMap.js) | covered | M5 | pkg/cherry3d/render/cpu/shadow_tests.blood | — | — | cherry3d.render.cpu |
| R-13 | WebGLRenderLists reversePainterSortStable (src/renderers/webgl/WebGLRenderLists.js), WebGLState (src/renderers/webgl/WebGLState.js) | covered | M4 | pkg/cherry3d/render/list_tests.blood | — | — | cherry3d.render |
| R-14 | WebGLRenderTarget (src/renderers/WebGLRenderTarget.js), WebGLCubeRenderTarget (src/renderers/WebGLCubeRenderTarget.js), WebGL3DRenderTarget (src/renderers/WebGL3DRenderTarget.js), WebGLArrayRenderTarget (src/renderers/WebGLArrayRenderTarget.js) | covered | M8 | pkg/cherry3d/render/gpu/caps_tests.blood | — | — | cherry3d.render.gpu |
| R-15 | WebGLRenderer.setAnimationLoop (src/renderers/WebGLRenderer.js), WebGLAnimation (src/renderers/webgl/WebGLAnimation.js) | covered | M7 | pkg/cherry3d/render/gpu/caps_tests.blood | — | — | cherry3d.render.gpu |
| S-01 | ShaderMaterial (src/materials/ShaderMaterial.js) | covered | M4 | pkg/cherry3d/shader/program_tests.blood | — | — | cherry3d.shader |
| S-02 | ShaderLib (src/renderers/shaders/ShaderLib.js) | covered | M7 | pkg/cherry3d/shader/lib_tests.blood | — | — | cherry3d.shader |
| S-03 | UniformsLib (src/renderers/shaders/UniformsLib.js) | covered | M7 | pkg/cherry3d/shader/lib_tests.blood | — | — | cherry3d.shader |
| T-01 | Texture (src/textures/Texture.js) | covered | M2 | pkg/cherry3d/resource/store_tests.blood | examples/data-smoke | — | cherry3d.resource |
| T-03 | DataTexture (src/textures/DataTexture.js) | covered | M16 | pkg/cherry3d/resource/store_tests.blood | — | — | cherry3d.resource |
| T-05 | CubeTexture (src/textures/CubeTexture.js) | covered | M9 | pkg/cherry3d/render/cpu/ibl_tests.blood | — | — | cherry3d.resource |

## P1 (92)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| A-01 | AnimationMixer (src/animation/AnimationMixer.js) | covered | M18 | pkg/cherry3d/animation/runtime_tests.blood | — | — | cherry3d.animation |
| A-02 | AnimationClip (src/animation/AnimationClip.js) | covered | M18 | pkg/cherry3d/animation/clip_tests.blood | — | — | cherry3d.animation |
| A-03 | AnimationAction (src/animation/AnimationAction.js) | covered | M18 | pkg/cherry3d/animation/runtime_tests.blood | — | — | cherry3d.animation |
| A-04 | KeyframeTrack (src/animation/KeyframeTrack.js), tracks/* (src/animation/tracks/) | covered | M18 | pkg/cherry3d/animation/clip_tests.blood | — | — | cherry3d.animation |
| A-05 | PropertyBinding (src/animation/PropertyBinding.js), PropertyMixer (src/animation/PropertyMixer.js) | covered | M18 | pkg/cherry3d/animation/utils_tests.blood | — | — | cherry3d.animation |
| A-07 | AnimationObjectGroup (src/animation/AnimationObjectGroup.js) | covered | M18 | pkg/cherry3d/animation/utils_tests.blood | — | — | cherry3d.animation |
| A-10 | SkeletonUtils (examples/jsm/utils/SkeletonUtils.js) | covered | M18 | pkg/cherry3d/animation/skeleton_utils_tests.blood | — | — | cherry3d.animation |
| A-11 | AnimationClipCreator (examples/jsm/animation/AnimationClipCreator.js) | covered | M18 | pkg/cherry3d/animation/utils_tests.blood | — | — | cherry3d.animation |
| AO-14 | aomap chunks (src/renderers/shaders/ShaderChunk/aomap_pars_fragment.glsl.js, src/renderers/shaders/ShaderChunk/aomap_fragment.glsl.js), UniformsLib.aomap (src/renderers/shaders/UniformsLib.js) | covered | M9 | pkg/cherry3d/render/cpu/materials_ext_tests.blood | — | — | cherry3d.render.cpu |
| AO-21 | SSAONode (examples/jsm/tsl/display/SSAONode.js), GTAONode (examples/jsm/tsl/display/GTAONode.js), RoomEnvironment (examples/jsm/environments/RoomEnvironment.js) | covered | C1-10 | pkg/cherry3d/render/post/effects_tests.blood | — | — | cherry3d.render.post |
| C-05 | CubeCamera (src/cameras/CubeCamera.js), CubeRenderTarget (src/renderers/common/CubeRenderTarget.js) | covered | C1-08 | pkg/cherry3d/scene/c1_objects_tests.blood | — | — | cherry3d.scene |
| Ct-02 | MapControls (examples/jsm/controls/MapControls.js) | covered | M12 | pkg/cherry3d/controls/extra_tests.blood | — | — | cherry3d.controls |
| Ct-03 | TrackballControls (examples/jsm/controls/TrackballControls.js) | covered | M12 | pkg/cherry3d/controls/extra_tests.blood | — | — | cherry3d.controls |
| Ct-04 | DragControls (examples/jsm/controls/DragControls.js) | covered | M12 | pkg/cherry3d/controls/extra_tests.blood | — | — | cherry3d.controls |
| Ct-06 | PointerLockControls (examples/jsm/controls/PointerLockControls.js) | covered | M12 | pkg/cherry3d/controls/extra_tests.blood | — | — | cherry3d.controls |
| Ct-07 | FirstPersonControls (examples/jsm/controls/FirstPersonControls.js) | covered | M12 | pkg/cherry3d/controls/first_person_tests.blood | — | — | cherry3d.controls |
| Ct-08 | FlyControls (examples/jsm/controls/FlyControls.js) | covered | M12 | pkg/cherry3d/controls/extra_tests.blood | — | — | cherry3d.controls |
| E-01 | GLTFExporter (examples/jsm/exporters/GLTFExporter.js) | covered | M20 | pkg/cherry3d/loaders/gltf/export_tests.blood | — | — | cherry3d.loaders.formats |
| E-02 | OBJExporter (examples/jsm/exporters/OBJExporter.js) | covered | M20 | pkg/cherry3d/loaders/gltf/export_tests.blood | — | — | cherry3d.loaders.formats |
| E-03 | USDZExporter (examples/jsm/exporters/USDZExporter.js) | covered | M20 | pkg/cherry3d/loaders/gltf/usdz_tests.blood | — | — | cherry3d.loaders.gltf |
| G-06 | TorusGeometry (src/geometries/TorusGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-07 | TorusKnotGeometry (src/geometries/TorusKnotGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-08 | CapsuleGeometry (src/geometries/CapsuleGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-09 | CircleGeometry (src/geometries/CircleGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-10 | ConeGeometry (src/geometries/ConeGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-11 | RingGeometry (src/geometries/RingGeometry.js) | covered | M2 | pkg/cherry3d/geometry/builders_tests.blood | examples/geometry-gallery | — | cherry3d.geometry |
| G-12 | ShapeGeometry (src/geometries/ShapeGeometry.js) | covered | C1-07 | pkg/cherry3d/geometry/advanced_tests.blood | — | — | cherry3d.geometry |
| G-14 | ExtrudeGeometry (src/geometries/ExtrudeGeometry.js) | covered | C1-07 | pkg/cherry3d/geometry/advanced_tests.blood | — | — | cherry3d.geometry |
| G-17 | EdgesGeometry (src/geometries/EdgesGeometry.js) | covered | C1-07 | pkg/cherry3d/geometry/advanced_tests.blood | — | — | cherry3d.geometry |
| H-02 | ArrowHelper (src/helpers/ArrowHelper.js) | covered | M14 | pkg/cherry3d/debug/helpers_tests.blood | — | — | cherry3d.debug |
| H-03 | BoxHelper (src/helpers/BoxHelper.js) | covered | M14 | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| H-05 | CameraHelper (src/helpers/CameraHelper.js) | covered | M14 | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| L-06 | HemisphereLight (src/lights/HemisphereLight.js) | covered | M10 | pkg/cherry3d/render/cpu/ibl_tests.blood | — | — | cherry3d.scene |
| LD-04 | DRACOLoader (examples/jsm/loaders/DRACOLoader.js), draco decoder (examples/jsm/libs/draco/) | covered | M19 | pkg/cherry3d/loaders/gltf/draco_tests.blood | — | — | cherry3d.loaders.formats |
| LD-05 | EXRLoader (examples/jsm/loaders/EXRLoader.js) | covered | M16 | pkg/cherry3d/loaders/textures/exr_tests.blood | — | — | cherry3d.loaders.textures |
| LD-06 | PLYLoader (examples/jsm/loaders/PLYLoader.js) | covered | M21 | pkg/cherry3d/loaders/formats/formats_tests.blood | — | — | cherry3d.loaders.formats |
| LD-07 | STLLoader (examples/jsm/loaders/STLLoader.js) | covered | M21 | pkg/cherry3d/loaders/formats/formats_tests.blood | — | — | cherry3d.loaders.formats |
| LD-08 | OBJLoader (examples/jsm/loaders/OBJLoader.js), MTLLoader (examples/jsm/loaders/MTLLoader.js) | covered | M21 | pkg/cherry3d/loaders/formats/formats_tests.blood | — | — | cherry3d.loaders.obj |
| LD-09 | FBXLoader (examples/jsm/loaders/FBXLoader.js) | covered | M21 | pkg/cherry3d/loaders/formats/fbx_tests.blood | — | — | cherry3d.loaders.formats |
| LD-10 | RGBELoader (examples/jsm/loaders/RGBELoader.js) | covered | M16 | pkg/cherry3d/loaders/textures/decode_tests.blood | — | — | cherry3d.loaders.textures |
| LD-16 | open C1-09 slot, candidates: 3MFLoader (examples/jsm/loaders/3MFLoader.js), AMFLoader (examples/jsm/loaders/AMFLoader.js), TDSLoader (examples/jsm/loaders/TDSLoader.js), 3DMLoader (examples/jsm/loaders/3DMLoader.js) | covered | C1-09 | pkg/cherry3d/loaders/formats/ascii_extras_tests.blood | — | — | cherry3d.loaders.formats |
| M-07 | InterleavedBuffer (src/core/InterleavedBuffer.js), InterleavedBufferAttribute (src/core/InterleavedBufferAttribute.js) | covered | M2 | pkg/cherry3d/geometry/instanced_tests.blood | — | — | cherry3d.geometry |
| M-11 | AnimationUtils (src/animation/AnimationUtils.js) | covered | M18 | pkg/cherry3d/animation/utils_tests.blood | — | — | cherry3d.animation |
| M-13 | GLBufferAttribute (src/core/GLBufferAttribute.js) | covered | M2 | pkg/cherry3d/geometry/gl_buffer_tests.blood | — | — | cherry3d.geometry |
| M-22 | Timer (src/core/Timer.js) | covered | M2 | pkg/cherry3d/core/clock_tests.blood | — | — | cherry3d.core |
| M-23 | Curve (src/extras/core/Curve.js), CurvePath (src/extras/core/CurvePath.js) | covered | M2 | pkg/cherry3d/geometry/curves_tests.blood | — | — | cherry3d.core |
| M-24 | Shape (src/extras/core/Shape.js), ShapePath (src/extras/core/ShapePath.js), Path (src/extras/core/Path.js) | covered | M2 | pkg/cherry3d/geometry/curves_tests.blood | — | — | cherry3d.core |
| M-25 | Earcut (src/extras/Earcut.js), earcut port (src/extras/lib/earcut.js) | covered | C1-07 | pkg/cherry3d/geometry/advanced_tests.blood | — | — | cherry3d.geometry |
| M-28 | DataUtils (src/extras/DataUtils.js), ImageUtils (src/extras/ImageUtils.js) | covered | M16 | pkg/cherry3d/loaders/textures/extra_tests.blood | — | — | cherry3d.loaders.textures |
| M-29 | CatmullRomCurve3 (src/extras/curves/CatmullRomCurve3.js) | covered | M2 | pkg/cherry3d/geometry/curves_tests.blood | — | — | cherry3d.core |
| Mat-04 | MeshPhysicalMaterial (src/materials/MeshPhysicalMaterial.js) | covered | C1-01 | pkg/cherry3d/material/physical_tests.blood | — | — | cherry3d.material |
| Mat-05 | MeshPhongMaterial (src/materials/MeshPhongMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/shading_tests.blood | — | — | cherry3d.render.cpu |
| Mat-06 | MeshLambertMaterial (src/materials/MeshLambertMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/shading_tests.blood | — | — | cherry3d.render.cpu |
| Mat-07 | MeshToonMaterial (src/materials/MeshToonMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/ibl_tests.blood | — | — | cherry3d.material |
| Mat-13 | LineDashedMaterial (src/materials/LineDashedMaterial.js), linedashed ShaderLib (src/renderers/shaders/ShaderLib/linedashed.glsl.js) | covered | C1-02 | pkg/cherry3d/material/physical_tests.blood | — | — | cherry3d.material |
| Mat-15 | SpriteMaterial (src/materials/SpriteMaterial.js) | covered | M10 | pkg/cherry3d/scene/features_tests.blood | — | — | cherry3d.scene |
| Mat-17 | RawShaderMaterial (src/materials/RawShaderMaterial.js) | covered | M7 | pkg/cherry3d/shader/lib_tests.blood | — | — | cherry3d.shader |
| Mat-18 | MeshNormalMaterial (src/materials/MeshNormalMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/shading_tests.blood | — | — | cherry3d.render.cpu |
| Mat-19 | MeshMatcapMaterial (src/materials/MeshMatcapMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/materials_ext_tests.blood | — | — | cherry3d.render.cpu |
| Mat-20 | ShadowMaterial (src/materials/ShadowMaterial.js) | covered | M9 | pkg/cherry3d/render/cpu/materials_ext_tests.blood | — | — | cherry3d.render.cpu |
| Mat-21 | MeshDistanceMaterial (src/materials/MeshDistanceMaterial.js) | covered | M10 | pkg/cherry3d/scene/distance_mat_tests.blood | — | — | cherry3d.scene |
| O-05 | BatchedMesh (src/objects/BatchedMesh.js) | covered | C1-11 | pkg/cherry3d/scene/c1_objects_tests.blood | — | — | cherry3d.scene |
| O-07 | SkinnedMesh (src/objects/SkinnedMesh.js) | covered | M10 | pkg/cherry3d/testing/anim_e2e_tests.blood | — | — | cherry3d.scene |
| O-09 | Skeleton (src/objects/Skeleton.js) | covered | M10 | pkg/cherry3d/scene/deform_stores_tests.blood | — | — | cherry3d.scene |
| O-10 | Bone (src/objects/Bone.js) | covered | M10 | pkg/cherry3d/testing/anim_e2e_tests.blood | — | — | cherry3d.scene |
| O-11 | LOD (src/objects/LOD.js) | covered | M10 | pkg/cherry3d/scene/features_tests.blood | — | — | cherry3d.scene |
| O-14 | Sprite (src/objects/Sprite.js) | covered | M10 | pkg/cherry3d/scene/features_tests.blood | — | — | cherry3d.scene |
| P-01 | RenderPass (examples/jsm/postprocessing/RenderPass.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| P-02 | ShaderPass (examples/jsm/postprocessing/ShaderPass.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| P-04 | ShaderPass (examples/jsm/postprocessing/ShaderPass.js), CopyShader (examples/jsm/shaders/CopyShader.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| P-06 | FXAAPass (examples/jsm/postprocessing/FXAAPass.js), FXAAShader (examples/jsm/shaders/FXAAShader.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| P-07 | UnrealBloomPass (examples/jsm/postprocessing/UnrealBloomPass.js) | covered | C1-06 | pkg/cherry3d/render/post/effects_tests.blood | — | — | cherry3d.render.post |
| P-09 | SSAONode (examples/jsm/tsl/display/SSAONode.js) | covered | C1-06 | pkg/cherry3d/render/post/effects_tests.blood | — | — | cherry3d.render.post |
| P-15 | OutlinePass (examples/jsm/postprocessing/OutlinePass.js) | covered | C1-06 | pkg/cherry3d/render/post/effects_tests.blood | — | — | cherry3d.render.post |
| P-16 | BloomPass (examples/jsm/postprocessing/BloomPass.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| P-19 | OutputPass (examples/jsm/postprocessing/OutputPass.js), OutputShader (examples/jsm/shaders/OutputShader.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| R-03 | WebGPURenderer (src/renderers/webgpu/WebGPURenderer.js), WebGPUBackend (src/renderers/webgpu/WebGPUBackend.js) | covered | M7 | pkg/cherry3d/render/gpu/webgpu_tests.blood | — | — | cherry3d.render.gpu |
| R-11 | EffectComposer (examples/jsm/postprocessing/EffectComposer.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| R-16 | ClippingContext (src/renderers/common/ClippingContext.js), WebGLClipping (src/renderers/webgl/WebGLClipping.js), ClippingGroup (src/objects/ClippingGroup.js) | covered | C1-03 | pkg/cherry3d/scene/c1_objects_tests.blood | — | — | cherry3d.scene |
| R-17 | ComputeNode (src/nodes/gpgpu/ComputeNode.js), ComputePipeline (src/renderers/common/ComputePipeline.js), GPUComputationRenderer (examples/jsm/misc/GPUComputationRenderer.js) | covered | C1-04 | pkg/cherry3d/shader/chunks_tests.blood | — | — | cherry3d.shader |
| R-23 | Pass (examples/jsm/postprocessing/Pass.js), ShaderPass (examples/jsm/postprocessing/ShaderPass.js) | covered | M8 | pkg/cherry3d/render/post/composer_tests.blood | — | — | cherry3d.render.post |
| S-04 | ShaderChunk (src/renderers/shaders/ShaderChunk.js), ShaderChunk/*.glsl.js (src/renderers/shaders/ShaderChunk/) | covered | C1-05 | pkg/cherry3d/shader/chunks_tests.blood | — | — | cherry3d.shader |
| S-05 | Node (src/nodes/core/Node.js), NodeBuilder (src/nodes/core/NodeBuilder.js), TSLBase (src/nodes/tsl/TSLBase.js), Nodes (src/nodes/Nodes.js) | covered | C1-05 | pkg/cherry3d/shader/chunks_tests.blood | — | — | cherry3d.shader |
| S-06 | WGSLNodeBuilder (src/renderers/webgpu/nodes/WGSLNodeBuilder.js), GLSLNodeBuilder (src/renderers/webgl-fallback/nodes/GLSLNodeBuilder.js) | covered | C1-05 | pkg/cherry3d/shader/chunks_tests.blood | — | — | cherry3d.shader |
| T-02 | CanvasTexture (src/textures/CanvasTexture.js) | covered | M16 | pkg/cherry3d/resource/dynamic_tests.blood | — | — | cherry3d.resource |
| T-04 | Data3DTexture (src/textures/Data3DTexture.js), DataArrayTexture (src/textures/DataArrayTexture.js) | covered | C1-03 | pkg/cherry3d/resource/volume_tests.blood | — | — | cherry3d.resource |
| T-06 | VideoTexture (src/textures/VideoTexture.js) | covered | M16 | pkg/cherry3d/resource/dynamic_tests.blood | — | — | cherry3d.resource |
| T-07 | CompressedTexture (src/textures/CompressedTexture.js) | covered | M16 | pkg/cherry3d/loaders/textures/extra_tests.blood | — | — | cherry3d.loaders.textures |
| U-03 | BufferGeometryUtils (examples/jsm/utils/BufferGeometryUtils.js) | covered | M2 | pkg/cherry3d/geometry/utils_tests.blood | — | — | cherry3d.geometry |
| U-05 | TextureUtils (src/extras/TextureUtils.js) | covered | C1-03 | pkg/cherry3d/resource/volume_tests.blood | — | — | cherry3d.resource |
| U-06 | ColorUtils (examples/jsm/utils/ColorUtils.js) | covered | M9 | pkg/cherry3d/material/color_tests.blood | — | — | cherry3d.material |
| U-14 | ShapeUtils (src/extras/ShapeUtils.js) | covered | M2 | pkg/cherry3d/geometry/shape_utils_tests.blood | — | — | cherry3d.geometry |

## P2 (109)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| P2-animation-ccdik | CCDIKSolver (examples/jsm/animation/CCDIKSolver.js) | covered | — | pkg/cherry3d/animation/ik_tests.blood | — | — | cherry3d.animation |
| P2-audio-analyser | AudioAnalyser (src/audio/AudioAnalyser.js) | covered | — | pkg/cherry3d/host.web.audio/p2_tests.blood | — | — | cherry3d.host.web.audio |
| P2-audio-listener | AudioListener (src/audio/AudioListener.js), Audio (src/audio/Audio.js), PositionalAudio (src/audio/PositionalAudio.js), AudioContext (src/audio/AudioContext.js) | covered | — | pkg/cherry3d/scene/spatial_tests.blood | — | — | cherry3d.scene |
| P2-camera-array | ArrayCamera (src/cameras/ArrayCamera.js) | covered | — | pkg/cherry3d/scene/cameras_ext_tests.blood | — | — | cherry3d.scene |
| P2-camera-stereo | StereoCamera (src/cameras/StereoCamera.js) | covered | — | pkg/cherry3d/scene/cameras_ext_tests.blood | — | — | cherry3d.scene |
| P2-controls-arcball | ArcballControls (examples/jsm/controls/ArcballControls.js) | covered | — | pkg/cherry3d/controls/arcball_tests.blood | — | — | cherry3d.controls |
| P2-controls-transform | TransformControls (examples/jsm/controls/TransformControls.js) | covered | — | pkg/cherry3d/controls/arcball_tests.blood | — | — | cherry3d.controls |
| P2-curve-arc-ellipse | ArcCurve (src/extras/curves/ArcCurve.js), EllipseCurve (src/extras/curves/EllipseCurve.js), LineCurve (src/extras/curves/LineCurve.js), LineCurve3 (src/extras/curves/LineCurve3.js), SplineCurve (src/extras/curves/SplineCurve.js) | covered | — | pkg/cherry3d/core/curves_tests.blood | — | — | cherry3d.core |
| P2-curve-bezier | CubicBezierCurve (src/extras/curves/CubicBezierCurve.js), CubicBezierCurve3 (src/extras/curves/CubicBezierCurve3.js), QuadraticBezierCurve (src/extras/curves/QuadraticBezierCurve.js), QuadraticBezierCurve3 (src/extras/curves/QuadraticBezierCurve3.js) | covered | — | pkg/cherry3d/geometry/curves_tests.blood | — | — | cherry3d.geometry |
| P2-curve-nurbs | NURBSCurve (examples/jsm/curves/NURBSCurve.js), NURBSSurface (examples/jsm/curves/NURBSSurface.js), NURBSVolume (examples/jsm/curves/NURBSVolume.js), NURBSUtils (examples/jsm/curves/NURBSUtils.js), CurveExtras (examples/jsm/curves/CurveExtras.js) | covered | — | pkg/cherry3d/core/curves_tests.blood | — | — | cherry3d.core |
| P2-effects-anaglyph | AnaglyphEffect (examples/jsm/effects/AnaglyphEffect.js), AnaglyphPassNode (examples/jsm/tsl/display/AnaglyphPassNode.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P2-effects-ascii | AsciiEffect (examples/jsm/effects/AsciiEffect.js) | covered | — | pkg/cherry3d/host.web.dom/p2_tests.blood | — | — | cherry3d.host.web.dom |
| P2-effects-outline-stereo | OutlineEffect (examples/jsm/effects/OutlineEffect.js), StereoEffect (examples/jsm/effects/StereoEffect.js), ParallaxBarrierEffect (examples/jsm/effects/ParallaxBarrierEffect.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P2-environment-debug | DebugEnvironment (examples/jsm/environments/DebugEnvironment.js), ColorEnvironment (examples/jsm/environments/ColorEnvironment.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-environment-room | RoomEnvironment (examples/jsm/environments/RoomEnvironment.js) | covered | — | pkg/cherry3d/render/cpu/ibl_tests.blood | — | — | cherry3d.render.cpu |
| P2-exporter-draco | DRACOExporter (examples/jsm/exporters/DRACOExporter.js) | covered | — | pkg/cherry3d/loaders/formats/p2_formats_tests.blood | — | — | cherry3d.loaders.formats |
| P2-exporter-exr-ktx2 | EXRExporter (examples/jsm/exporters/EXRExporter.js), KTX2Exporter (examples/jsm/exporters/KTX2Exporter.js) | covered | M20 | pkg/cherry3d/loaders/textures/exporters_tests.blood | — | — | cherry3d.loaders.textures |
| P2-exporter-ply | PLYExporter (examples/jsm/exporters/PLYExporter.js) | covered | — | pkg/cherry3d/loaders/formats/exporters_tests.blood | — | — | cherry3d.loaders.formats |
| P2-exporter-stl | STLExporter (examples/jsm/exporters/STLExporter.js) | covered | — | pkg/cherry3d/loaders/formats/exporters_tests.blood | — | — | cherry3d.loaders.formats |
| P2-extras-generators | CubeMapGenerator (src/extras/CubeMapGenerator.js), BackgroundBlurGenerator (src/extras/BackgroundBlurGenerator.js) | covered | — | pkg/cherry3d/render/gpu/extras_gen_tests.blood | — | — | cherry3d.render.gpu |
| P2-generator-city | CityGenerator (examples/jsm/generators/CityGenerator.js), city/* (examples/jsm/generators/city/) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-generator-nature | ForestGenerator (examples/jsm/generators/ForestGenerator.js), TerrainGenerator (examples/jsm/generators/TerrainGenerator.js), TreeGenerator (examples/jsm/generators/TreeGenerator.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-geom-boxline-loft | BoxLineGeometry (examples/jsm/geometries/BoxLineGeometry.js), LoftGeometry (examples/jsm/geometries/LoftGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-convex | ConvexGeometry (examples/jsm/geometries/ConvexGeometry.js), ConvexHull (examples/jsm/math/ConvexHull.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-decal | DecalGeometry (examples/jsm/geometries/DecalGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-lathe | LatheGeometry (src/geometries/LatheGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_geoms_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-parametric | ParametricGeometry (examples/jsm/geometries/ParametricGeometry.js), ParametricFunctions (examples/jsm/geometries/ParametricFunctions.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-polyhedron | PolyhedronGeometry (src/geometries/PolyhedronGeometry.js), DodecahedronGeometry (src/geometries/DodecahedronGeometry.js), IcosahedronGeometry (src/geometries/IcosahedronGeometry.js), OctahedronGeometry (src/geometries/OctahedronGeometry.js), TetrahedronGeometry (src/geometries/TetrahedronGeometry.js) | covered | — | pkg/cherry3d/geometry/builders_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-rounded-box | RoundedBoxGeometry (examples/jsm/geometries/RoundedBoxGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_geoms_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-text | TextGeometry (examples/jsm/geometries/TextGeometry.js), FontLoader (examples/jsm/loaders/FontLoader.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-tube | TubeGeometry (src/geometries/TubeGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_geoms_tests.blood | — | — | cherry3d.geometry |
| P2-geometry-wireframe | WireframeGeometry (src/geometries/WireframeGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_geoms_tests.blood | — | — | cherry3d.geometry |
| P2-gpgpu-bitonic-sort | BitonicSort (examples/jsm/gpgpu/BitonicSort.js), ComputeNode (src/nodes/gpgpu/ComputeNode.js) | covered | — | pkg/cherry3d/render/cpu/p3_pipeline_tests.blood | — | — | cherry3d.render.cpu |
| P2-gpgpu-prefix-sum | PrefixSum (examples/jsm/gpgpu/PrefixSum.js), CountingSort (examples/jsm/gpgpu/CountingSort.js) | covered | — | pkg/cherry3d/render/cpu/p3_pipeline_tests.blood | — | — | cherry3d.render.cpu |
| P2-helper-box-plane | Box3Helper (src/helpers/Box3Helper.js), PlaneHelper (src/helpers/PlaneHelper.js) | covered | — | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| P2-helper-grid | PolarGridHelper (src/helpers/PolarGridHelper.js) | covered | — | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| P2-helper-light | DirectionalLightHelper (src/helpers/DirectionalLightHelper.js), HemisphereLightHelper (src/helpers/HemisphereLightHelper.js), PointLightHelper (src/helpers/PointLightHelper.js), SpotLightHelper (src/helpers/SpotLightHelper.js), RectAreaLightHelper (examples/jsm/helpers/RectAreaLightHelper.js) | covered | — | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| P2-helper-light-probe | LightProbeHelper (examples/jsm/helpers/LightProbeHelper.js), LightProbeGridHelper (examples/jsm/helpers/LightProbeGridHelper.js) | covered | — | pkg/cherry3d/debug/p2_helpers_tests.blood | — | — | cherry3d.debug |
| P2-helper-octree | OctreeHelper (examples/jsm/helpers/OctreeHelper.js), Octree (examples/jsm/math/Octree.js) | covered | — | pkg/cherry3d/debug/p2_helpers_tests.blood | — | — | cherry3d.debug |
| P2-helper-skeleton | SkeletonHelper (src/helpers/SkeletonHelper.js) | covered | — | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| P2-helper-texture-view | TextureHelper (examples/jsm/helpers/TextureHelper.js), ViewHelper (examples/jsm/helpers/ViewHelper.js) | covered | — | pkg/cherry3d/debug/p2_helpers_tests.blood | — | — | cherry3d.debug |
| P2-helper-vertex-normals | VertexNormalsHelper (examples/jsm/helpers/VertexNormalsHelper.js), VertexTangentsHelper (examples/jsm/helpers/VertexTangentsHelper.js) | covered | — | pkg/cherry3d/debug/p2_helpers_tests.blood | — | — | cherry3d.debug |
| P2-interactive-group | InteractiveGroup (examples/jsm/interactive/InteractiveGroup.js), InteractionManager (examples/jsm/interaction/InteractionManager.js) | covered | — | pkg/cherry3d/host.web.dom/p2_tests.blood | — | — | cherry3d.host.web.dom |
| P2-interactive-html-mesh | HTMLMesh (examples/jsm/interactive/HTMLMesh.js) | covered | — | pkg/cherry3d/host.web.dom/p2_tests.blood | — | — | cherry3d.host.web.dom |
| P2-interactive-selection | SelectionBox (examples/jsm/interactive/SelectionBox.js), SelectionHelper (examples/jsm/interactive/SelectionHelper.js) | covered | — | pkg/cherry3d/debug/p2_helpers_tests.blood | — | — | cherry3d.debug |
| P2-light-ies | IESSpotLight (src/lights/webgpu/IESSpotLight.js), IESLoader (examples/jsm/loaders/IESLoader.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-light-probe | LightProbe (src/lights/LightProbe.js), LightProbeGenerator (examples/jsm/lights/LightProbeGenerator.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-light-projector | ProjectorLight (src/lights/webgpu/ProjectorLight.js) | covered | — | pkg/cherry3d/scene/projector_light_tests.blood | — | — | cherry3d.scene |
| P2-light-rect-area | RectAreaLight (src/lights/RectAreaLight.js), RectAreaLightUniformsLib (examples/jsm/lights/RectAreaLightUniformsLib.js), RectAreaLightTexturesLib (examples/jsm/lights/RectAreaLightTexturesLib.js) | covered | — | pkg/cherry3d/scene/cameras_ext_tests.blood | — | — | cherry3d.scene |
| P2-light-sun | SunLight (examples/jsm/lights/SunLight.js), SunLightShadow (examples/jsm/lights/SunLightShadow.js), SunShadowNode (examples/jsm/lights/SunShadowNode.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-lines-line-segments2 | LineSegments2 (examples/jsm/lines/LineSegments2.js), LineSegmentsGeometry (examples/jsm/lines/LineSegmentsGeometry.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-lines-line2 | Line2 (examples/jsm/lines/Line2.js), LineGeometry (examples/jsm/lines/LineGeometry.js), LineMaterial (examples/jsm/lines/LineMaterial.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-lines-wireframe | Wireframe (examples/jsm/lines/Wireframe.js), WireframeGeometry2 (examples/jsm/lines/WireframeGeometry2.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-loader-dds | DDSLoader (examples/jsm/loaders/DDSLoader.js), PVRLoader (examples/jsm/loaders/PVRLoader.js), KTXLoader (examples/jsm/loaders/KTXLoader.js) | covered | — | pkg/cherry3d/loaders/textures/extra_tests.blood | — | — | cherry3d.loaders.textures |
| P2-loader-gaussian-splat | SPLATLoader (examples/jsm/loaders/SPLATLoader.js), KSPLATLoader (examples/jsm/loaders/KSPLATLoader.js), SPZLoader (examples/jsm/loaders/SPZLoader.js), GaussianSplatPLYLoader (examples/jsm/loaders/GaussianSplatPLYLoader.js), GLTFGaussianSplatLoaderExtension (examples/jsm/loaders/GLTFGaussianSplatLoaderExtension.js) | covered | — | pkg/cherry3d/loaders/formats/ascii_extras_tests.blood | — | — | cherry3d.loaders.formats |
| P2-loader-hdr | HDRLoader (examples/jsm/loaders/HDRLoader.js), HDRCubeTextureLoader (examples/jsm/loaders/HDRCubeTextureLoader.js), UltraHDRLoader (examples/jsm/loaders/UltraHDRLoader.js) | covered | — | pkg/cherry3d/loaders/textures/decode_tests.blood | — | — | cherry3d.loaders.textures |
| P2-loader-ktx2 | KTX2Loader (examples/jsm/loaders/KTX2Loader.js) | covered | — | pkg/cherry3d/loaders/textures/extra_tests.blood | — | — | cherry3d.loaders.textures |
| P2-loader-svg | SVGLoader (examples/jsm/loaders/SVGLoader.js) | covered | — | pkg/cherry3d/loaders/formats/ascii_extras_tests.blood | — | — | cherry3d.loaders.formats |
| P2-loader-usd | USDLoader (examples/jsm/loaders/USDLoader.js), USDZLoader (examples/jsm/loaders/USDZLoader.js), USDComposer (examples/jsm/loaders/usd/USDComposer.js) | covered | — | pkg/cherry3d/loaders/formats/p2_formats_tests.blood | — | — | cherry3d.loaders.formats |
| P2-math-box2 | Box2 (src/math/Box2.js) | covered | — | pkg/cherry3d/core/math_ext_tests.blood | — | — | cherry3d.core |
| P2-math-color-lut | Lut (examples/jsm/math/Lut.js), ColorConverter (examples/jsm/math/ColorConverter.js), ColorSpaces (examples/jsm/math/ColorSpaces.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-math-cylindrical | Cylindrical (src/math/Cylindrical.js) | covered | — | pkg/cherry3d/core/math_ext_tests.blood | — | — | cherry3d.core |
| P2-math-interpolant | Interpolant (src/math/Interpolant.js), interpolants/* (src/math/interpolants/) | covered | — | pkg/cherry3d/geometry/interpolant_tests.blood | — | — | cherry3d.geometry |
| P2-math-line3 | Line3 (src/math/Line3.js) | covered | — | pkg/cherry3d/core/math_ext_tests.blood | — | — | cherry3d.core |
| P2-math-noise-halton | ImprovedNoise (examples/jsm/math/ImprovedNoise.js), SimplexNoise (examples/jsm/math/SimplexNoise.js), Halton (examples/jsm/math/Halton.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-math-obb-capsule | OBB (examples/jsm/math/OBB.js), Capsule (examples/jsm/math/Capsule.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-math-spherical | Spherical (src/math/Spherical.js), SphericalHarmonics3 (src/math/SphericalHarmonics3.js) | covered | — | pkg/cherry3d/core/math_ext_tests.blood | — | — | cherry3d.core |
| P2-math-surface-sampler | MeshSurfaceSampler (examples/jsm/math/MeshSurfaceSampler.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-math-triangle | Triangle (src/math/Triangle.js) | covered | — | pkg/cherry3d/geometry/geometry_tests.blood | — | — | cherry3d.geometry |
| P2-modifier-curve | CurveModifier (examples/jsm/modifiers/CurveModifier.js), CurveModifierGPU (examples/jsm/modifiers/CurveModifierGPU.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-modifier-simplify | SimplifyModifier (examples/jsm/modifiers/SimplifyModifier.js), EdgeSplitModifier (examples/jsm/modifiers/EdgeSplitModifier.js), TessellateModifier (examples/jsm/modifiers/TessellateModifier.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-object-clipping-group | ClippingGroup (src/objects/ClippingGroup.js) | covered | — | pkg/cherry3d/scene/c1_objects_tests.blood | — | — | cherry3d.scene |
| P2-object-gaussian-splat | GaussianSplat (examples/jsm/objects/GaussianSplat.js), Impostor (examples/jsm/objects/Impostor.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-lensflare | Lensflare (examples/jsm/objects/Lensflare.js), LensflareMesh (examples/jsm/objects/LensflareMesh.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-line-loop | LineLoop (src/objects/LineLoop.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-marching-cubes | MarchingCubes (examples/jsm/objects/MarchingCubes.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-reflector | Reflector (examples/jsm/objects/Reflector.js), ReflectorNode (src/nodes/utils/ReflectorNode.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-shadow-mesh | ShadowMesh (examples/jsm/objects/ShadowMesh.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-sky | Sky (examples/jsm/objects/Sky.js), SkyMesh (examples/jsm/objects/SkyMesh.js), GroundedSkybox (examples/jsm/objects/GroundedSkybox.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-object-water | Water (examples/jsm/objects/Water.js), WaterMesh (examples/jsm/objects/WaterMesh.js), Water2Mesh (examples/jsm/objects/Water2Mesh.js) | covered | — | pkg/cherry3d/scene/features_p2_tests.blood | — | — | cherry3d.scene |
| P2-post-antialias | SMAAPass (examples/jsm/postprocessing/SMAAPass.js), SSAARenderPass (examples/jsm/postprocessing/SSAARenderPass.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P2-post-bloom | BloomPass (examples/jsm/postprocessing/BloomPass.js), BloomNode (examples/jsm/tsl/display/BloomNode.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P2-post-bokeh | BokehPass (examples/jsm/postprocessing/BokehPass.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P2-post-color | LUTPass (examples/jsm/postprocessing/LUTPass.js), TexturePass (examples/jsm/postprocessing/TexturePass.js), CubeTexturePass (examples/jsm/postprocessing/CubeTexturePass.js), ClearPass (examples/jsm/postprocessing/ClearPass.js), MaskPass (examples/jsm/postprocessing/MaskPass.js) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P2-post-pixelated | RenderPixelatedPass (examples/jsm/postprocessing/RenderPixelatedPass.js), RenderTransitionPass (examples/jsm/postprocessing/RenderTransitionPass.js) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P2-post-style | DotScreenPass (examples/jsm/postprocessing/DotScreenPass.js), HalftonePass (examples/jsm/postprocessing/HalftonePass.js), FilmPass (examples/jsm/postprocessing/FilmPass.js), AfterimagePass (examples/jsm/postprocessing/AfterimagePass.js), GlitchPass (examples/jsm/postprocessing/GlitchPass.js) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P2-scene-fog | Fog (src/scenes/Fog.js), FogExp2 (src/scenes/FogExp2.js) | covered | — | pkg/cherry3d/scene/features_tests.blood | — | — | cherry3d.scene |
| P2-shadow-vsm | VSMShadowMap (src/constants.js), vsm ShaderLib (src/renderers/shaders/ShaderLib/vsm.glsl.js), ShadowFilterNode (src/nodes/lighting/ShadowFilterNode.js) | covered | — | pkg/cherry3d/render/cpu/p2_shadows_tests.blood | — | — | cherry3d.render.cpu |
| P2-texture-compressed | CompressedArrayTexture (src/textures/CompressedArrayTexture.js), CompressedCubeTexture (src/textures/CompressedCubeTexture.js) | covered | — | pkg/cherry3d/resource/textures_ext_tests.blood | — | — | cherry3d.resource |
| P2-texture-depth | DepthTexture (src/textures/DepthTexture.js), CubeDepthTexture (src/textures/CubeDepthTexture.js) | covered | — | pkg/cherry3d/resource/textures_ext_tests.blood | — | — | cherry3d.resource |
| P2-texture-flakes | FlakesTexture (examples/jsm/textures/FlakesTexture.js) | covered | — | pkg/cherry3d/loaders/textures/flakes_tests.blood | — | — | cherry3d.loaders.textures |
| P2-texture-framebuffer | FramebufferTexture (src/textures/FramebufferTexture.js), ExternalTexture (src/textures/ExternalTexture.js) | covered | — | pkg/cherry3d/resource/textures_ext_tests.blood | — | — | cherry3d.resource |
| P2-texture-html | HTMLTexture (src/textures/HTMLTexture.js), VideoFrameTexture (src/textures/VideoFrameTexture.js) | covered | — | pkg/cherry3d/host.web.dom/p2_tests.blood | — | — | cherry3d.host.web.dom |
| P2-texture-source | TextureSource (src/textures/TextureSource.js) | covered | — | pkg/cherry3d/resource/textures_ext_tests.blood | — | — | cherry3d.resource |
| P2-tsl-display | BloomNode (examples/jsm/tsl/display/BloomNode.js), FXAANode (examples/jsm/tsl/display/FXAANode.js), SMAANode (examples/jsm/tsl/display/SMAANode.js), SSAONode (examples/jsm/tsl/display/SSAONode.js), GTAONode (examples/jsm/tsl/display/GTAONode.js), SSRNode (examples/jsm/tsl/display/SSRNode.js), SSGINode (examples/jsm/tsl/display/SSGINode.js), DepthOfFieldNode (examples/jsm/tsl/display/DepthOfFieldNode.js), MotionBlur (examples/jsm/tsl/display/MotionBlur.js), TAAUNode (examples/jsm/tsl/display/TAAUNode.js), TRAANode (examples/jsm/tsl/display/TRAANode.js) | covered | — | pkg/cherry3d/shader/tsl_p2_tests.blood | — | — | cherry3d.shader |
| P2-tsl-lighting | ClusteredLightsNode (examples/jsm/tsl/lighting/ClusteredLightsNode.js), DynamicLightsNode (examples/jsm/tsl/lighting/DynamicLightsNode.js), LightProbeGridNode (examples/jsm/tsl/lighting/LightProbeGridNode.js), AmbientLightDataNode (examples/jsm/tsl/lighting/data/AmbientLightDataNode.js), DirectionalLightDataNode (examples/jsm/tsl/lighting/data/DirectionalLightDataNode.js), HemisphereLightDataNode (examples/jsm/tsl/lighting/data/HemisphereLightDataNode.js), PointLightDataNode (examples/jsm/tsl/lighting/data/PointLightDataNode.js), SpotLightDataNode (examples/jsm/tsl/lighting/data/SpotLightDataNode.js) | covered | — | pkg/cherry3d/shader/tsl_p2_tests.blood | — | — | cherry3d.shader |
| P2-tsl-utils | Bayer (examples/jsm/tsl/math/Bayer.js), curlNoise (examples/jsm/tsl/math/curlNoise.js), voronoiNoise (examples/jsm/tsl/math/voronoiNoise.js), RNoise (examples/jsm/tsl/utils/RNoise.js), Raymarching (examples/jsm/tsl/utils/Raymarching.js), SoftParticles (examples/jsm/tsl/utils/SoftParticles.js), SpecularHelpers (examples/jsm/tsl/utils/SpecularHelpers.js), TAAUtils (examples/jsm/tsl/utils/TAAUtils.js) | covered | — | pkg/cherry3d/scene/features_tests.blood | — | — | cherry3d.scene |
| P2-utils-camera-sort | CameraUtils (examples/jsm/utils/CameraUtils.js), SortUtils (examples/jsm/utils/SortUtils.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-utils-gaussian-splat | GaussianSplatUtils (examples/jsm/utils/GaussianSplatUtils.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-utils-geom-compression | GeometryCompressionUtils (examples/jsm/utils/GeometryCompressionUtils.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-utils-scene | SceneUtils (examples/jsm/utils/SceneUtils.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-utils-scene-optimizer | SceneOptimizer (examples/jsm/utils/SceneOptimizer.js) | covered | — | pkg/cherry3d/scene/spatial_tests.blood | — | — | cherry3d.scene |
| P2-utils-shadow-map-viewer | ShadowMapViewer (examples/jsm/utils/ShadowMapViewer.js), ShadowMapViewerGPU (examples/jsm/utils/ShadowMapViewerGPU.js) | covered | — | pkg/cherry3d/debug/p2_helpers_tests.blood | — | — | cherry3d.debug |
| P2-utils-spacefilling | GeometryUtils (examples/jsm/utils/GeometryUtils.js) | covered | — | pkg/cherry3d/geometry/p2_extras_tests.blood | — | — | cherry3d.geometry |
| P2-utils-uv | unwrapUVs (examples/jsm/utils/unwrapUVs.js), UVsDebug (examples/jsm/utils/UVsDebug.js), GutterFillGenerator (examples/jsm/utils/GutterFillGenerator.js), SeamStitchGenerator (examples/jsm/utils/SeamStitchGenerator.js) | covered | — | pkg/cherry3d/geometry/p2_more_tests.blood | — | — | cherry3d.geometry |
| P2-utils-worker-pool | WorkerPool (examples/jsm/utils/WorkerPool.js), Reprojection (examples/jsm/utils/Reprojection.js) | covered | — | pkg/cherry3d/assets/pool_tests.blood | — | — | cherry3d.assets |
| P2-webxr-buttons | ARButton (examples/jsm/webxr/ARButton.js), VRButton (examples/jsm/webxr/VRButton.js), XRButton (examples/jsm/webxr/XRButton.js) | covered | — | pkg/cherry3d/host.web.xr/p2_tests.blood | — | — | cherry3d.host.web.xr |
| P2-webxr-controllers | XRControllerModelFactory (examples/jsm/webxr/XRControllerModelFactory.js), OculusHandModel (examples/jsm/webxr/OculusHandModel.js), OculusHandPointerModel (examples/jsm/webxr/OculusHandPointerModel.js), XRHandMeshModel (examples/jsm/webxr/XRHandMeshModel.js), XRHandModelFactory (examples/jsm/webxr/XRHandModelFactory.js), XRHandPrimitiveModel (examples/jsm/webxr/XRHandPrimitiveModel.js) | covered | — | pkg/cherry3d/host.web.xr/p2_tests.blood | — | — | cherry3d.host.web.xr |
| P2-webxr-planes | XRPlanes (examples/jsm/webxr/XRPlanes.js), XREstimatedLight (examples/jsm/webxr/XREstimatedLight.js) | covered | — | pkg/cherry3d/host.web.xr/p2_tests.blood | — | — | cherry3d.host.web.xr |

## P3 (58)

| ID | three.js | Estado | Hito | Test | Ejemplo | Decisión | Dueño |
|---|---|---|---|---|---|---|---|
| P3-csm | CSM (examples/jsm/csm/CSM.js), CSMFrustum (examples/jsm/csm/CSMFrustum.js), CSMHelper (examples/jsm/csm/CSMHelper.js), CSMShader (examples/jsm/csm/CSMShader.js), CSMShadowNode (examples/jsm/csm/CSMShadowNode.js) | covered | — | pkg/cherry3d/render/cpu/p2_shadows_tests.blood | — | — | cherry3d.render.cpu |
| P3-inspector-color-grading | ColorGrading (examples/jsm/inspector/extensions/color-grading/ColorGrading.js), modules/* (examples/jsm/inspector/extensions/color-grading/modules/) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P3-inspector-tsl-graph | TSLGraphEditor (examples/jsm/inspector/extensions/tsl-graph/TSLGraphEditor.js), TSLGraphLoader (examples/jsm/inspector/extensions/tsl-graph/TSLGraphLoader.js) | covered | — | pkg/cherry3d/debug/p3_tests.blood | — | — | cherry3d.debug |
| P3-inspector-ui | Inspector (examples/jsm/inspector/Inspector.js), tabs/* (examples/jsm/inspector/tabs/), ui/* (examples/jsm/inspector/ui/) | covered | — | pkg/cherry3d/debug/p3_tests.blood | — | — | cherry3d.debug |
| P3-libs-basis | basis_transcoder (examples/jsm/libs/basis/basis_transcoder.js) | covered | — | pkg/bindings.basisu/p3_tests.blood | — | — | bindings.basisu |
| P3-libs-chevrotain | chevrotain (examples/jsm/libs/chevrotain.module.min.js) | covered | — | pkg/cherry3d/shader/p3_tests.blood | — | — | cherry3d.shader |
| P3-libs-demuxer-mp4 | demuxer_mp4 (examples/jsm/libs/demuxer_mp4.js) | covered | — | pkg/cherry3d/loaders/formats/p3_tests.blood | — | — | cherry3d.loaders.formats |
| P3-libs-draco | draco_decoder (examples/jsm/libs/draco/draco_decoder.js), draco_wasm_wrapper (examples/jsm/libs/draco/draco_wasm_wrapper.js), gltf decoder (examples/jsm/libs/draco/gltf/draco_decoder.js) | covered | — | pkg/bindings.draco/p3_tests.blood | — | — | bindings.draco |
| P3-libs-fflate | fflate (examples/jsm/libs/fflate.module.js) | covered | — | pkg/cherry3d/loaders/formats/p3_tests.blood | — | — | cherry3d.loaders.formats |
| P3-libs-ktx-parse | ktx-parse (examples/jsm/libs/ktx-parse.module.js) | covered | — | pkg/cherry3d/loaders/textures/extra_tests.blood | — | — | cherry3d.loaders.textures |
| P3-libs-lil-gui | lil-gui (examples/jsm/libs/lil-gui.module.min.js) | covered | — | pkg/cherry3d/debug/p3_tests.blood | — | — | cherry3d.debug |
| P3-libs-meshopt | meshopt_decoder (examples/jsm/libs/meshopt_decoder.module.js), meshopt_simplifier (examples/jsm/libs/meshopt_simplifier.module.js), meshopt_clusterizer (examples/jsm/libs/meshopt_clusterizer.module.js) | covered | M19 | pkg/cherry3d/loaders/gltf/compression_tests.blood | — | — | cherry3d.loaders.gltf |
| P3-libs-mikktspace | mikktspace (examples/jsm/libs/mikktspace.module.js) | covered | — | pkg/cherry3d/geometry/p3_tests.blood | — | — | cherry3d.geometry |
| P3-libs-motion-controllers | motion-controllers (examples/jsm/libs/motion-controllers.module.js) | covered | — | pkg/cherry3d/host.web.xr/p3_tests.blood | — | — | cherry3d.host.web.xr |
| P3-libs-potpack | potpack (examples/jsm/libs/potpack.module.js) | covered | — | pkg/cherry3d/resource/p3_tests.blood | — | — | cherry3d.resource |
| P3-libs-stats | stats (examples/jsm/libs/stats.module.js) | covered | — | pkg/cherry3d/debug/extras_tests.blood | — | — | cherry3d.debug |
| P3-libs-tween | tween (examples/jsm/libs/tween.module.js) | covered | — | pkg/cherry3d/assets/pool_tests.blood | — | — | cherry3d.assets |
| P3-libs-utif | utif (examples/jsm/libs/utif.module.js) | covered | — | pkg/cherry3d/loaders/textures/p3_tests.blood | — | — | cherry3d.loaders.textures |
| P3-libs-zstddec | zstddec (examples/jsm/libs/zstddec.module.js) | covered | — | pkg/cherry3d/loaders/textures/p3_tests.blood | — | — | cherry3d.loaders.textures |
| P3-lighting-clustered | ClusteredLighting (examples/jsm/lighting/ClusteredLighting.js) | covered | — | pkg/cherry3d/render/cpu/p3_pipeline_tests.blood | — | — | cherry3d.render.cpu |
| P3-lighting-lightmapper | LightMapper (examples/jsm/lighting/LightMapper.js) | covered | — | pkg/cherry3d/render/gpu/p3_lighting_tests.blood | — | — | cherry3d.render.gpu |
| P3-lighting-radiosity | RayTracedRadiosity (examples/jsm/lighting/RayTracedRadiosity.js) | covered | — | pkg/cherry3d/render/gpu/p3_lighting_tests.blood | — | — | cherry3d.render.gpu |
| P3-lighting-vxgi | VXGINode (examples/jsm/lighting/vxgi/VXGINode.js), VXGIVolume (examples/jsm/lighting/vxgi/VXGIVolume.js), VXGISceneCollector (examples/jsm/lighting/vxgi/VXGISceneCollector.js), VXGIConeTracer (examples/jsm/lighting/vxgi/VXGIConeTracer.js) | covered | — | pkg/cherry3d/render/gpu/p3_lighting_tests.blood | — | — | cherry3d.render.gpu |
| P3-loader-ies | IESLoader (examples/jsm/loaders/IESLoader.js) | covered | — | pkg/cherry3d/loaders/textures/p3_tests.blood | — | — | cherry3d.loaders.textures |
| P3-loader-lut | LUT3dlLoader (examples/jsm/loaders/LUT3dlLoader.js), LUTCubeLoader (examples/jsm/loaders/LUTCubeLoader.js), LUTImageLoader (examples/jsm/loaders/LUTImageLoader.js) | covered | — | pkg/cherry3d/loaders/textures/p3_tests.blood | — | — | cherry3d.loaders.textures |
| P3-loader-tiff | TIFFLoader (examples/jsm/loaders/TIFFLoader.js) | covered | — | pkg/cherry3d/loaders/textures/p3_tests.blood | — | — | cherry3d.loaders.textures |
| P3-loader-vox-gcode | VOXLoader (examples/jsm/loaders/VOXLoader.js), GCodeLoader (examples/jsm/loaders/GCodeLoader.js) | covered | — | pkg/cherry3d/loaders/formats/p3_tests.blood | — | — | cherry3d.loaders.formats |
| P3-misc-convex-object-breaker | ConvexObjectBreaker (examples/jsm/misc/ConvexObjectBreaker.js) | covered | — | pkg/cherry3d/geometry/p3_tests.blood | — | — | cherry3d.geometry |
| P3-misc-gpu-computation | GPUComputationRenderer (examples/jsm/misc/GPUComputationRenderer.js) | covered | — | pkg/cherry3d/render/gpu/p3_lighting_tests.blood | — | — | cherry3d.render.gpu |
| P3-misc-gyroscope | Gyroscope (examples/jsm/misc/Gyroscope.js) | covered | — | pkg/cherry3d/scene/p3_tests.blood | — | — | cherry3d.scene |
| P3-misc-loading-screen | LoadingScreen (examples/jsm/misc/LoadingScreen.js) | covered | — | pkg/cherry3d/assets/pool_tests.blood | — | — | cherry3d.assets |
| P3-misc-md2-character | MD2Character (examples/jsm/misc/MD2Character.js), MD2CharacterComplex (examples/jsm/misc/MD2CharacterComplex.js), MorphAnimMesh (examples/jsm/misc/MorphAnimMesh.js), MorphBlendMesh (examples/jsm/misc/MorphBlendMesh.js), MD2Loader (examples/jsm/loaders/MD2Loader.js) | covered | — | pkg/cherry3d/animation/p3_tests.blood | — | — | cherry3d.animation |
| P3-misc-progressive-light-map | ProgressiveLightMapGPU (examples/jsm/misc/ProgressiveLightMapGPU.js) | covered | — | pkg/cherry3d/render/gpu/p3_lighting_tests.blood | — | — | cherry3d.render.gpu |
| P3-misc-roller-coaster | RollerCoaster (examples/jsm/misc/RollerCoaster.js) | covered | — | pkg/cherry3d/geometry/p3_tests.blood | — | — | cherry3d.geometry |
| P3-misc-sculptor | Sculptor (examples/jsm/misc/Sculptor.js), SculptorMesh (examples/jsm/misc/SculptorMesh.js), SculptorTools (examples/jsm/misc/SculptorTools.js), SculptorUtils (examples/jsm/misc/SculptorUtils.js) | covered | — | pkg/cherry3d/debug/p3_tests.blood | — | — | cherry3d.debug |
| P3-misc-tube-painter | TubePainter (examples/jsm/misc/TubePainter.js) | covered | — | pkg/cherry3d/geometry/p3_tests.blood | — | — | cherry3d.geometry |
| P3-misc-volume | Volume (examples/jsm/misc/Volume.js), VolumeSlice (examples/jsm/misc/VolumeSlice.js) | covered | — | pkg/cherry3d/loaders/formats/p3_tests.blood | — | — | cherry3d.loaders.formats |
| P3-offscreencanvas-jank | jank (examples/jsm/offscreen/jank.js) | covered | — | pkg/cherry3d/host.web.dom/p3_offscreen_tests.blood | — | — | cherry3d.host.web |
| P3-offscreencanvas-worker | offscreen (examples/jsm/offscreen/offscreen.js), scene (examples/jsm/offscreen/scene.js) | covered | — | pkg/cherry3d/host.web.dom/p3_offscreen_tests.blood | — | — | cherry3d.host.web |
| P3-physics-ammo | AmmoPhysics (examples/jsm/physics/AmmoPhysics.js) | covered | — | pkg/cherry3d.physics/p3_tests.blood | — | — | cherry3d.physics |
| P3-physics-jolt | JoltPhysics (examples/jsm/physics/JoltPhysics.js) | covered | — | pkg/cherry3d.physics/p3_tests.blood | — | — | cherry3d.physics |
| P3-physics-rapier | RapierPhysics (examples/jsm/physics/RapierPhysics.js) | covered | — | pkg/cherry3d.physics/p3_tests.blood | — | — | cherry3d.physics |
| P3-pipeline-meshlet | MeshletDrawingPipeline (examples/jsm/pipelines/MeshletDrawingPipeline.js), MeshletGeometryUtils (examples/jsm/utils/MeshletGeometryUtils.js) | covered | — | pkg/cherry3d/render/cpu/p3_pipeline_tests.blood | — | — | cherry3d.render.cpu |
| P3-pipeline-visibility-buffer | VisibilityBufferDrawingPipeline (examples/jsm/pipelines/VisibilityBufferDrawingPipeline.js) | covered | — | pkg/cherry3d/render/cpu/p3_pipeline_tests.blood | — | — | cherry3d.render.cpu |
| P3-renderer-css2d | CSS2DRenderer (examples/jsm/renderers/CSS2DRenderer.js), CSS3DRenderer (examples/jsm/renderers/CSS3DRenderer.js) | covered | — | pkg/cherry3d/host.web.dom/p3_tests.blood | — | — | cherry3d.host.web.dom |
| P3-renderer-svg | SVGRenderer (examples/jsm/renderers/SVGRenderer.js), Projector (examples/jsm/renderers/Projector.js) | covered | — | pkg/cherry3d/host.web.dom/p3_tests.blood | — | — | cherry3d.host.web.dom |
| P3-shader-blur | HorizontalBlurShader (examples/jsm/shaders/HorizontalBlurShader.js), VerticalBlurShader (examples/jsm/shaders/VerticalBlurShader.js), TriangleBlurShader (examples/jsm/shaders/TriangleBlurShader.js), FocusShader (examples/jsm/shaders/FocusShader.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-bokeh | BokehShader (examples/jsm/shaders/BokehShader.js), BokehShader2 (examples/jsm/shaders/BokehShader2.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-color | BrightnessContrastShader (examples/jsm/shaders/BrightnessContrastShader.js), ColorCorrectionShader (examples/jsm/shaders/ColorCorrectionShader.js), ColorifyShader (examples/jsm/shaders/ColorifyShader.js), HueSaturationShader (examples/jsm/shaders/HueSaturationShader.js), LuminosityShader (examples/jsm/shaders/LuminosityShader.js), SepiaShader (examples/jsm/shaders/SepiaShader.js), TechnicolorShader (examples/jsm/shaders/TechnicolorShader.js), VignetteShader (examples/jsm/shaders/VignetteShader.js), BleachBypassShader (examples/jsm/shaders/BleachBypassShader.js) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-convolution | ConvolutionShader (examples/jsm/shaders/ConvolutionShader.js), SobelOperatorShader (examples/jsm/shaders/SobelOperatorShader.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-copy-output | CopyShader (examples/jsm/shaders/CopyShader.js), OutputShader (examples/jsm/shaders/OutputShader.js), LuminosityHighPassShader (examples/jsm/shaders/LuminosityHighPassShader.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-film | FilmShader (examples/jsm/shaders/FilmShader.js), AfterimageShader (examples/jsm/shaders/AfterimageShader.js), ToonShader (examples/jsm/shaders/ToonShader.js), VelocityShader (examples/jsm/shaders/VelocityShader.js), VolumeShader (examples/jsm/shaders/VolumeShader.js) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-glitch | DigitalGlitch (examples/jsm/shaders/DigitalGlitch.js), RGBShiftShader (examples/jsm/shaders/RGBShiftShader.js), MirrorShader (examples/jsm/shaders/MirrorShader.js), KaleidoShader (examples/jsm/shaders/KaleidoShader.js) | covered | — | pkg/cherry3d/render/post/p2_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-halftone | DotScreenShader (examples/jsm/shaders/DotScreenShader.js), HalftoneShader (examples/jsm/shaders/HalftoneShader.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P3-shader-tilt-shift | HorizontalTiltShiftShader (examples/jsm/shaders/HorizontalTiltShiftShader.js), VerticalTiltShiftShader (examples/jsm/shaders/VerticalTiltShiftShader.js) | covered | — | pkg/cherry3d/render/post/p2_p3_passes_tests.blood | — | — | cherry3d.render.post |
| P3-transpiler | Transpiler (examples/jsm/transpiler/Transpiler.js), AST (examples/jsm/transpiler/AST.js), GLSLDecoder (examples/jsm/transpiler/GLSLDecoder.js), ShaderToyDecoder (examples/jsm/transpiler/ShaderToyDecoder.js), TSLEncoder (examples/jsm/transpiler/TSLEncoder.js), WGSLEncoder (examples/jsm/transpiler/WGSLEncoder.js), Linker (examples/jsm/transpiler/Linker.js), TranspilerUtils (examples/jsm/transpiler/TranspilerUtils.js) | covered | — | pkg/cherry3d/shader/p3_tests.blood | — | — | cherry3d.shader |
| P3-webxr-text2d | Text2D (examples/jsm/webxr/Text2D.js) | covered | — | pkg/cherry3d/host.web.xr/p3_tests.blood | — | — | cherry3d.host.web.xr |
| P3-webxr-webgl-fallback | WebGLXRFallback (examples/jsm/webxr/WebGLXRFallback.js) | covered | — | pkg/cherry3d/host.web.xr/p3_tests.blood | — | — | cherry3d.host.web.xr |
