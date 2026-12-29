# Plan · Motor de render realista cherry.3d «x100»

Sin calendario ni sprints: **líneas paralelas** con contratos congelados, trenes
de integración y criterios de aceptación medibles. Cada línea es un ámbito de
ficheros exclusivo que puede llevar un subagente (o varios con sub-ámbitos
disjuntos) contra stubs/mocks de los contratos de L0.

## 0. Norte y definición de «x100»

**Meta:** que un agente de IA (vía MCP) pueda producir animaciones 3D de nivel
cinematográfico —personajes glTF animados, materiales PBR con texturas y normal
maps, iluminación multi-luz + IBL, sombras suaves, cámara con lente, post de
cine, títulos y audio— con calidad de escaparate y rendimiento real, sin tocar
código del motor.

El «x100» se mide con esta tabla antes/después (todos verificables con tests,
goldens y benchmarks):

| Capacidad | Hoy | Objetivo «x100» |
|---|---|---|
| Materiales | `pbr_colored` + 1 BRDF fijo | Metallic-roughness completo (GGX NDF, Smith, Fresnel, multiscatter), clearcoat, sheen, transmission/IOR, anisotropía, subsurface-lite, emisivo HDR; **6 mapas** (base, normal, ORM, emisivo, AO, alpha) + 2 UVs + vertex color + `KHR_texture_transform` |
| Luces | 1 direccional + ambiente constante | Hasta **16 luces** (dir, point, spot, hemisphere/area-lite) con atenuación, conos, culling y **cada una con sombra**; ambiente por SH9 + IBL + skybox procedural/HDR |
| Sombras | Pase posterior de oscurecido | Integradas en el shading: **CSM 4 cascadas** estabilizadas + PCF/PCSS/VSM + sombras de contacto, bias/normal-offset automáticos |
| HDR/Color | RGBA8 directo | Pipeline lineal **RGBA16F** de punta a punta, ACES/AgX/exposure/white balance, LUT de grading, EXR de salida |
| Post-proceso | Funciones sueltas sin conectar | Stack integrado: bloom multinivel, DOF con bokeh, motion blur, TAA/SSAA, FXAA, SSAO/GTAO, SSR, SSGI aprox., lens flare, CA, viñeta, grano, dithering |
| Assets | Sin importador escena↔render | **glTF 2.0 completo** → Scene/MaterialStore/ResourceStore: PBR + mapas + tangentes + skins + morphs + clips + cámaras + luces; KTX2/Basis, Draco y meshopt reales |
| Animación | Clips/PoseMixer/IK básicos | Skinning 4 influencias + dual-quat opcional, morphs, blend trees/state machine, root motion, IK de dos huesos/FABRIK, foot/look-at, rigs de cámara, spring/cloth |
| Offline | Raster CPU 640×360 sin AA | **Raster HDR determinista** 1080p/4K + **path tracer progresivo** (NEE/MIS/IBL/DOF/motion blur/denoise determinista) |
| GPU | Shaders demo Lambert | Backends **WebGL2 y WebGPU de producción** con el mismo renderer PBR+IBL+CSM+post y skinning |
| Rendimiento | `canonical_640` 15,95 ms (100k tris, 1 luz) | GPU: 1080p escena PBR con 8 luces y post **≤ 16,7 ms (60 fps)** en RTX 4060; CPU offline: 1080p raster ≤ 2 s/frame y path tracer 256 spp ≤ 60 s/frame (multinúcleo determinista) |
| Paridad/calidad | Sin referencia visual rica | Suite perceptual vs three.js r188 (ΔE < 2, SSIM > 0,97 en material/light chart) + galería de goldens; **corto de escaparate 1080×1920, 30 s** con personaje, IBL, sombras, post, títulos y audio, renderizado por MCP y verificado |
| MCP/video | `FrameCtx` sin assets; solo CPU; sin post | `FrameCtxV2` con assets/glTF/entorno/post/calidades/backend/spp; edición multi-shot, audio, títulos, EXR/PNG/MP4, render en paralelo y verificación |

**Anti-metas:** no convertir cherry.3d en un editor; no depender de servicios
externos; no sacrificar determinismo (cada modo declara su nivel); no romper la
frontera núcleo/hosts ni los techos `B-*` sin acta; no inflar wasm sin
presupuesto.

## 1. Arquitectura objetivo

```text
          ┌───────────── Datos de escena (Scene, MaterialV2, LightsV2, Camera, Animation) ─────────────┐
          │                                                                                             │
   Importador glTF / texturas ──► AssetScene (mallas+tangentes+skins+morphs+mapas+luces+cámaras)         │
          │                                                                                             │
          ▼                                                                                             │
   L0 Contratos (HDR targets, MaterialV2, LightingV2, RenderGraph, Backend, FrameCtxV2)                │
          │                                                                                             │
   ┌──────┴───────────────┬─────────────────────┬───────────────────────┐                              │
   ▼                      ▼                     ▼                       ▼                              │
 Raster CPU HDR      Path tracer offline    WebGL2 producción      WebGPU producción                  │
 (L6, paralelo      (L7, progresivo,       (L8, GLSL ES 3.00)     (L8, WGSL)                          │
  determinista)       determinista)              │                       │                              │
   └──────┬───────────────┴─────────────────────┴───────────────────────┘                              │
          ▼                                                                                             │
   Post stack (L1): bloom, DOF, motion blur, SSAO/SSR, TAA/FXAA, ACES/AgX, LUT, grain/CA/vignette       │
          ▼                                                                                             │
   Composición (L11): títulos/2D, transiciones, audio offline                                             │
          ▼                                                                                             │
   MCP/video v2 (L12): preview fiel, render multi-backend, farm, manifiesto, verify                      │
```

**Niveles de determinismo** (contrato C8):

1. `bit-exact`: raster CPU software y rasterizador de path tracer; misma entrada
   y target ⇒ mismos bytes y mismo hash BLAKE3/SHA-256.
2. `gpu-perceptual`: WebGL2/WebGPU mismos píxeles dentro de tolerancia
   (PSNR/SSIM documentados); el manifiesto marca backend + GPU + versión de
   driver; `verify_artifact` usa la política del backend.
3. `offline-film`: path tracer con secuencia de muestras fija (`seed`, `spp`,
   jitter determinista); bit-exacto en CPU.

**Espacios de color:** trabajo en lineal HDR (`Rgba16Float`); texturas sRGB se
decodifican exactas; tonemap y sRGB únicamente en la salida; toda la cadena
pasa por ACES/AgX y LUT de grading opcional.

## 2. Contratos congelados (L0, se mergean ANTES de abrir líneas)

Ninguna línea cambia estos tipos por su cuenta; las ampliaciones pasan por L0
con acta y tests. Los ficheros de contrato viven en `pkg/cherry3d/render`,
`pkg/cherry3d/material`, `pkg/cherry3d/render.gpu`, `pkg/cherry3d/video`.

- **C1 · Color/HDR** (`render/frame_target.blood`, `render/post`):
  `TargetFormat { Rgba8, Rgba16Float, R32Float }`, `FrameTarget { color,
  depth, velocity, object_id }`, `HdrBuffer` compatible, `Tonemap { Linear,
  Aces, Agx }`, `ColorPipeline { exposure, white_balance, tonemap, lut, dither }`.
- **C2 · MaterialV2** (`material/material.blood`, `material/maps.blood`):
  conserva layout/identidad; añade parámetros PBR extendidos versionados
  (`clearcoat`, `clearcoat_roughness`, `sheen`, `sheen_roughness`, `transmission`,
  `ior`, `anisotropy`, `anisotropy_rotation`, `attenuation_color`,
  `attenuation_distance`, `emissive_strength`, `normal_scale`, `occlusion_strength`,
  `uv_transform`, `uv_set`, `alpha_mode`, `double_sided`) y acceso a los 6
  `MapSlot`. Tests de tamaño/versión y migración de `Material` v1.
- **C3 · LightingV2** (`render/lighting.blood`):
  `LightKindV2 { Directional, Point, Spot, Hemisphere, Ambient }`,
  `LightV2 { kind, position, direction, color, intensity, range, inner_angle,
  outer_angle, casts_shadow, shadow_index }`,
  `LightingV2 { lights: [LightV2; 16], count, ambient, sh: [f32; 27], env:
  Option<EnvMapId> }`, `ShadowSettingsV2 { kind: Hard|Pcf|Pcss|Vsm, cascades,
  map_size, distance, softness, bias, normal_bias, strength }`.
- **C4 · RenderOptionsV2 / RenderGraph** (`render/options.blood`,
  `render/passes.blood`): `QualityPreset { Draft, Preview, Final, Film }`,
  `RenderOptionsV2 { lighting, shadow, post: PostSettings, msaa, taa, ssaa,
  dof, motion_blur, max_lights }`, `PassDescV2` con recursos tipados (color,
  depth, normal, albedo, velocity, env, shadow_map) y dependencias validadas
  por `PassGraph`.
- **C5 · AssetScene** (`loaders/gltf/scene_import.blood` + nuevo
  `pkg/cherry3d/scene/importer.blood` o `loaders.io`):
  `ImportedScene { scene, geometries, materials, textures, skeletons, clips,
  cameras, lights, diagnostics, content_hash }`; `import_gltf(bytes, options,
  mut out) -> ImportedScene`; `instance_in_scene(imported, scene)`.
- **C6 · Backend** (`render/backend.blood`): interfaz de grabado/ejecución
  común `RenderBackend` con `begin_frame(target)`, `submit(RenderGraph)`,
  `read_rgba/exr`, `capabilities`; implementaciones CPU, WebGL2, WebGPU.
- **C7 · Video/MCP v2** (`pkg/cherry3d/video/frame.blood`, `video/pipeline.blood`):
  `FrameCtxV2` añade `asset(name) -> [u8]`, `load_gltf(asset_name) ->
  GltfHandle`, `environment(asset_or_preset)`, `post_preset(id)`,
  `quality(QualityPreset)`, `backend`, `spp`, `camera_rig`; helpers de
  escena/luces/materiales. `film.json` admite `quality`, `backend`,
  `post`, `audio`, `overlays`, `samples_spp`, `render_steps` (extensiones
  opcionales compatibles con v1).
- **C8 · Determinismo/color** (`docs/determinism.md`, `docs/architecture.md`):
  espacio lineal, tonemappers por ID, semillas de TAA/path tracer, política de
  hash por backend y tolerancias GPU; formato golden (PNG 8-bit + EXR/raw
  16F + manifests).
- **C9 · Presupuestos/QA**: nuevos IDs `B-RENDER-*` (ms/frame CPU, ms/frame
  GPU, spp/s, memoria, tamaño wasm, PSNR/SSIM/ΔE) y `bench/goldens` nuevos.

## 3. Líneas paralelas (propiedad exclusiva de ficheros)

Convención: **una línea = un subagente** (puede dividirse en sub-líneas por
subcarpeta). Nadie toca ficheros de otra línea; si necesita un cambio de
contrato, lo pide a L0. Cada línea entrega código + tests + goldens + bench +
docs `///` + `AGENTS.md` de su ámbito + acta de presupuesto si aplica.

### L0 · Contratos, esqueleto y verdad de color *(bloqueante inicial; dueño: integrador)*
- **Ficheros:** `pkg/cherry3d/render/{frame_target,options,lighting,backend}.blood`
  (nuevos), ampliaciones de `material/material.blood`, `pkg/cherry3d/render.gpu/**`,
  `pkg/cherry3d/video/frame.blood` (tipos), `docs/architecture.md`,
  `docs/determinism.md`, `docs/layouts.md`.
- **Entregables:** structs/enums de C1–C9 compilando con stubs; tests de
  contrato y sizes; `AGENTS.md` con mapa de propiedad; plantilla de golden
  perceptual y manifiesto v2.
- **Done:** `blood check`; `blood test` de contratos; ninguna línea necesita
  tocar ficheros compartidos.

### L1 · Pipeline HDR, color y post-proceso
- **Ficheros:** `pkg/cherry3d/render/post/**`, `pkg/cherry3d/render/cpu/{color,framebuffer,renderer}.blood`,
  nuevo `pkg/cherry3d/render/post/grade.blood`, `render/post/tonemap.blood`.
- **Entregables:** target RGBA16F lineal; `apply_color_pipeline` (exposición,
  white balance, ACES, AgX, LUT 3D, dithering, sRGB); `EffectComposer` v2 sobre
  `RenderGraph`; bloom piramidal (ya existe) integrado; DOF con CoC desde depth;
  motion blur desde velocity; TAA con jitter Halton y clamp de historia; FXAA;
  SSAO/GTAO; SSR simple; lens flare/CA/viñeta/grano; salida PNG/EXR 16F;
  presets `cinematic/neutral/neon`.
- **Tests/aceptación:** chart de tonemap con valores conocidos (Δ<1/255);
  golden HDR→PNG; `@budget` 0 allocs; 1080p post ≤ X ms CPU / GPU (presupuesto
  propio); paridad visual con `OutputPass`/`UnrealBloomPass` de three.js.

### L2 · Materiales PBR v2 y BRDF
- **Ficheros:** `pkg/cherry3d/material/**`, `pkg/cherry3d/render/cpu/{shading,shade,materials_ext,brdf}.blood`,
  nuevo `render/cpu/pbr.blood`, `render/cpu/tex_sample.blood`.
- **Entregables:** BRDF Cook-Torrance completo (GGX, Smith-GGX correlacionado,
  Schlick, multiscatter), diffuse Lambert, clearcoat, sheen, transmission/IOR,
  anisotropía, subsurface-lite, emissive HDR, alpha opaque/mask/blend con
  pre-pass; view-dependent (usa dirección de cámara real); muestreo de los 6
  mapas con mips, `uv_transform`, 2 UVs, vertex color; normal mapping con TBN
  correcto (tangentes MikkTSpace); compilación de flags por material para
  evitar ramas.
- **Tests/aceptación:** tablas BRDF bit-exactas vs referencia three.js r188;
  material chart (12 esferas: metal oro/cobre/cromo, dielectric, rugoso, wet,
  clearcoat, sheen tela, transmisivo vidrio, emisivo, mármol con normal map)
  con PSNR/SSIM/ΔE vs three.js; `B-SW-*` sin regresión >5 % o acta.

### L3 · Iluminación multi-luz, IBL y atmósfera
- **Ficheros:** `pkg/cherry3d/render/cpu/{lighting,ibl}.blood`,
  `pkg/cherry3d/scene/{light,light_shadow,features_p2}.blood`,
  nuevo `render/cpu/atmosphere.blood`, `scene/environment.blood`.
- **Entregables:** hasta 16 luces de los 5 tipos con unidades físicas,
  atenuación, spot, hemisphere; culling de luces por tiles (CPU/GPU); SH9 +
  cubemap/equirect HDR → irradiancia difusa + prefiltrado GGX con mips + BRDF
  LUT 2D; skybox/cielo analítico + sol + estrellas/nubes procedurales; fog
  exponencial/altura + dispersión aérea + god rays opcional; presets de
  entorno procedural (estudio, atardecer, noche neón, interior).
- **Tests/aceptación:** esfera metálica refleja el entorno, difusa recibe SH,
  light rig de 8 luces; escena día/noche; determinismo bit-exacto; bench de
  `MAX_LIGHTS` con culling.

### L4 · Sombras cinematográficas
- **Ficheros:** `pkg/cherry3d/render/cpu/{shadow,p2_shadows}.blood`, nuevo
  `render/cpu/csm.blood`, `scene/light_shadow.blood`.
- **Entregables:** sombreado de sombra integrado en el BRDF (no post); CSM
  4 cascadas estabilizadas con texel snapping y transición suave; PCF 3×3/5×5
  y PCSS (búsqueda de blocker + Poisson) y VSM; atlas de sombras para varias
  luces; sombras de contacto; bias/normal-offset automáticos por resolución;
  configuración por luz y por preset de calidad.
- **Tests/aceptación:** goldens de esfera sobre plano (sin acne/peter-pan),
  escalera de cascadas sin costura, PCF vs PCSS vs VSM; rendimiento bajo
  presupuesto; sombra activa en `render_list` unificado.

### L5 · Importador glTF 2.0 → escena/render + tangentes + texturas comprimidas
- **Ficheros:** `pkg/cherry3d/loaders/gltf/**`, `pkg/cherry3d/loaders/io/**`,
  `pkg/cherry3d/loaders/textures/**`, nuevo `loaders/gltf/scene_import.blood`,
  `geometry/p3.blood` (tangentes), `pkg/cherry3d/scene/**` (store de clips/skins).
- **Entregables:** `import_gltf(bytes, options, mut out) -> ImportedScene`:
  materiales PBR completos con mapas (base/normal/orm/emisivo/occlusion/alpha),
  sRGB/lineal correcto, factor/UV transform/UV2/vertex color; geometrías con
  tangentes MikkTSpace si faltan; skins (paleta inicial), morph targets, clips;
  cámaras y luces `KHR_lights_punctual`; nodos jerárquicos; `KHR_materials_*`
  (clearcoat, sheen, transmission, ior, emissive_strength, anisotropy,
  volume); KTX2/BasisU real vía bindings, Draco real vía bindings, meshopt
  completo; imágenes embebidas/URI data/PNG/JPEG decodificadas a ResourceStore;
  hashes de contenido y caché; importación incrementally/streaming para GLB
  grandes.
- **Tests/aceptación:** corpus glTF PBR con texturas (incl. normal maps) y
  personajes animados; paridad de propiedades material↔glTF; tiempo de carga
  y pico de memoria en `B-ASSET-*`; round-trip export cuando aplique.

### L6 · Rasterizador CPU de producción (HDR, PBR, tiling, SIMD, multihilo)
- **Ficheros:** `pkg/cherry3d/render/cpu/{draw,raster,pipeline,clip,band,scene_render,deform}.blood`,
  nuevos `render/cpu/gbuffer.blood`, `render/cpu/cluster.blood`, `render/cpu/simd_shade.blood`.
- **Entregables:** pipeline HDR forward+ o deferred híbrido (G-buffer: albedo,
  normal, ORM, emissivo, depth, velocity, objectId) con shading PBR; tiling
  32×32 + binning por tiles (extiende el binning por bandas), early-Z,
  antialiasing geométrico opcional; kernels SIMD bit-exactos y paralelismo
  determinista por tiles/frames (sin carreras, semillas fijas); skinning/morph
  en vertex stage; culling por frustum/LOD; integración de sombras/IBL/post de
  L1–L4.
- **Tests/aceptación:** igualdad byte a byte 1 hilo vs N hilos y vs ruta
  escalar; goldens; 1080p escena de escaparate CPU ≤ 2 s/frame (8 hilos) y
  preview ≤ 0,5 s; `B-FRAME-CPU`, `B-SW-*` documentados.

### L7 · Path tracer offline progresivo determinista (calidad cine)
- **Ficheros:** nuevo `pkg/cherry3d/render/pt/**` (bvh_scene, integrator,
  sampling, denoise, film) + adaptación de `geometry/p3.blood` (tangentes) y
  `pick/bvh` como base reutilizada.
- **Entregables:** escena BVH SAH (triángulos con UV/normal/tangente/material/
  instancia), intersección robusta; path tracing con NEE + MIS, muestreo de
  área lights/luces puntuales/direccionales/entorno HDR, GGX VNDF, clearcoat/
  sheen/transmisión, DOF thin-lens y motion blur por sub-frames; secuencia de
  muestras determinista (Sobol/Halton con seed), acumulación RGBA16F/32F;
  denoiser determinista À-trous guiado por albedo/normal/depth; tiles
  multihilo deterministas; salida EXR/PNG HDR + tonemap; modo preview 16 spp y
  final 256–1024 spp.
- **Tests/aceptación:** Cornell box / material chart / escena con IBL vs
  referencia analítica o three.js path tracer; sin fireflies tras denoise con
  criterio objetivo; bit-exacto con misma semilla/spp/hilos; benchmark spp/s y
  presupuesto `B-PT-*`; escena 1080p 256 spp ≤ 60 s/frame CPU (8 hilos).

### L8 · Backends GPU de producción WebGL2 y WebGPU
- **Ficheros:** `bench/browser/{gl-host.js,gl-host-bench.js,wgpu-host.js}`,
  `pkg/cherry3d/host.web/gl/**`, `pkg/cherry3d/host.web.wgpu/**`,
  `pkg/cherry3d/render/gpu/**`, nuevos shaders GLSL/WGSL compartidos/generados.
- **Entregables:** generador único de shaders PBR (GLSL ES 3.00 + WGSL) con
  todas las variantes (mapas, luces, sombras CSM/PCSS, IBL, skinning, morphs,
  instancing, transparencia); pipeline HDR RGBA16F + G-buffer/TBDR y post GPUs
  (bloom, DOF, motion blur, TAA, SSAO, tonemap) en ambas APIs; subidas
  incrementales/UBO/bind groups; culling GPU/indirect opcional; timestamp
  queries y perfiles; selección de backend desde el MCP y captura headless
  determinista por tolerancia.
- **Tests/aceptación:** paridad perceptual vs CPU (SSIM > 0,95/PSNR > 30 dB
  en fixtures), todos los presets GPU; 1080p escena de escaparate con 8 luces
  PBR ≤ 16,7 ms (60 fps) en RTX 4060; `B-JS-GLUE`/`B-WASM-*` con acta;
  pruebas en Chrome real documentadas.

### L9 · Animación realista, personajes y cámara virtual
- **Ficheros:** `pkg/cherry3d/animation/**`, `pkg/cherry3d/scene/{deform*,stores}.blood`,
  `pkg/cherry3d/render/cpu/deform.blood`, nuevo `pkg/cherry3d/animation/{blend_tree,camera_rig,secondary}.blood`.
- **Entregables:** runtime de esqueleto (LBS 4 influencias + dual-quat
  opcional), morph targets ponderados, muestreo de curvas step/linear/cubic/
  bezier; PoseMixer con blend trees y state machine, crossfade, capas
  aditivas, root motion, eventos; IK de dos huesos analítico + FABRIK además
  de CCD, foot IK/ground clamp, look-at, constraints; rigs de cámara (orbit,
  dolly, crane, handheld con ruido sembrado, focus pull); timeline de planos y
  transiciones; spring bones/hair/cloth verlet determinista; retargeting básico.
- **Tests/aceptación:** personaje glTF caminando/corriendo/saltando con IK de
  pies y cámara que lo sigue; morph facial animado; determinismo bit-exacto;
  goldens de pose y benchmark de skinning.

### L10 · Texturas procedurales, riqueza superficial y compresión
- **Ficheros:** `pkg/cherry3d/loaders/textures/**`, nuevo
  `loaders/textures/procedural.blood`, `render/cpu/texture.blood`,
  `render/cpu/aniso.blood`.
- **Entregables:** generadores deterministas tileables: ruido/FBM/Worley,
  ladrillo, madera, piedra, tela, metal cepillado, óxido, arañazos, mármol,
  paneles neón; height→normal/AO/roughness/emissive; decals y texturas de
  partículas; LUTs de color; compresión KTX2/BC/ETC/ASTC (decodificar y
  empaquetar cuando aplique); atlas/cubemaps/texture arrays; filtrado
  anisotrópico y mip correcto.
- **Tests/aceptación:** material chart sin assets externos con detalle de
  cerca; paridad sRGB/lineal; memory/VRAM budgets; goldens de close-ups.

### L11 · Composición, títulos, audio y edición determinista
- **Ficheros:** nuevo `pkg/cherry3d/video/{compose,text,audio,timeline}.blood`,
  `host.web.audio` como base de síntesis, `render/post` overlays.
- **Entregables:** compositor 2D determinista (formas, degradados, sprites,
  máscaras, letterbox, subtítulos); render de texto vectorial/SDF (fuente
  empotrada u OTF/TTF parser simple); transiciones cut/fade/dissolve/wipe;
  timeline multi-shot con curvas de velocidad; audio offline determinista
  (síntesis FM/ruido/ sampler WAV, mezcla, normalización, WAV/AAC vía ffmpeg
  bitexact, sync con beats); manifiesto de capas.
- **Tests/aceptación:** corto con títulos, transición y música reproducible
  bit a bit (hashes); goldens de texto/overlays; sin reloj real/azar.

### L12 · MCP/video v2, corpus, QA visual y benchmarks
- **Ficheros:** `pkg/cherry3d/video/**`, `tools/mcp/**`, `docs/mcp.md`,
  `bench/**`, `pkg/cherry3d/testing/**`, `tools/{check-budgets,ci,ai-gates}.sh`,
  ejemplos/corpus `films/**`.
- **Entregables:** `FrameCtxV2` con assets/glTF/entorno/post/calidad/backend/
  spp/timeline/audio/títulos; MCP con `project_assets`, preview con
  calidad/backend y advertencia de fidelidad, `render_video` multi-formato
  (MP4/WebM/PNG/EXR + audio), `render_farm` (frames en paralelo), `verify_artifact`
  por política de backend; plantillas `minimal`, `pbr-showcase`, `character`,
  `product`; corpus de escenas y assets CC0 con hashes; suite perceptual
  (PSNR/SSIM/ΔE) vs three.js r188 y goldens propias; escenas de benchmark y
  presupuestos `B-RENDER-*`, `B-PT-*`, `B-GPU-*`; CI con lane CPU completa y
  lane GPU programable; **corto de escaparate 1080×1920 × 30 s** con glTF
  animado + IBL + sombras + post + título + música.
- **Tests/aceptación:** los 4 presets producen vídeo; `preview == frame final`
  en backend bit-exacto; métricas perceptuales pasan umbrales; `tools/ai-gates.sh
  no-gpu` verde y lane GPU documentada; showcase verificado con `verify_artifact`.

### L13 · Plataforma, rendimiento, memoria y determinismo
- **Ficheros:** `pkg/cherry3d/core/**` (scheduling/arenas), `render/gpu/**`,
  `host.*`, `tools/{bench-baseline,measure-*}.sh`, `docs/performance.md`,
  `bench/`.
- **Entregables:** job system determinista (tiles/frames por hilos con
  reducción ordenada); frame arenas/sin allocs; buffers half-float y
  compresión de texturas; perfiladores CPU/GPU (timestamps); nuevos budgets y
  baselines normalizados; tracking de regresiones; política de hashes
  multi-backend; compilación/iteración rápida; tamaño wasm por perfil
  (core/PBR/full) con acta; lane GPU programada.
- **Tests/aceptación:** `B-*` nuevos calibrados/congelados con acta;
  speedups medidos; no regresión de determinismo; memoria pico documentada.

## 4. Dependencias y trenes de integración (sin calendario)

```text
L0 contratos
 ├─► L1 HDR/color/post ─────────────┐
 ├─► L3 luces/IBL/atmósfera ────────┤
 ├─► L10 texturas procedurales ─────┤
 ├─► L11 composición/audio ─────────┤
 ├─► L13 plataforma/perf ───────────┤
 │                                   ├─► (stubs) L2 PBR ──┬─► L6 raster CPU ──┐
 │                                   │                     ├─► L7 path tracer ──┤
 │                                   │                     └─► L8 GPU backends ─┤
 │                                   ├─► L4 sombras ───────────────────────────┤
 │                                   ├─► L5 assets glTF ────────────────────────┤
 │                                   └─► L9 animación/personajes ───────────────┤
 └──────────────────────────────────────────────────────────────────────────► L12 MCP/v2 + QA + showcase
```

- **Tren 0 (contratos):** L0 + stubs/mocks que compilan para todas las líneas.
  Es el único bloqueo inicial. Se congela la API con tests y se publica el mapa
  de propiedad de ficheros.
- **Tren 1 (en paralelo con stubs):** L1, L2, L3, L4, L5, L9, L10, L11, L13.
  Pueden avanzar sin esperar a otras: cada una usa stubs de los contratos y sus
  propios tests unitarios/goldens; los benches usan escenas propias mientras L12
  no exista.
- **Tren 2 (integración vertical):** L6 (raster CPU) y L8 (GPU) consumen L1–L5,
  L9; L7 consume L1–L5 y la escena BVH; se integran por feature flags
  (`QualityPreset`, `Backend`) sin retirar la ruta v1.
- **Tren 3 (producto):** L12 cablea MCP/video v2, corpus, benchmarks y el
  corto de escaparate; se actualizan docs/goldens/budgets/CI y se estabiliza
  la v2 como camino por defecto con la v1 bit-exacta como referencia.
- Un merge solo entra si su línea deja `blood check` global, sus tests,
  `blood lint`, `no-mutable-globals`, docs generadas y presupuestos en verde;
  los conflictos de contrato se resuelven en L0 y se rebasan al resto.

## 5. Protocolo de trabajo con subagentes

1. **Un subagente por línea** (o subagente por sub-ámbito dentro de la línea:
   p. ej. L8-GL y L8-WGPU; L2-maps y L2-BRDF; L7-integrador y L7-denoise).
2. **Brief obligatorio:** contrato Cx que implementa, ficheros que posee y que
   no debe tocar, entregables, tests/goldens/bench, presupuesto y criterio de
   «Done», APIs de Blood 0.0.19 verificadas con `blood guide std`/`blood map`.
3. **TDD y evidencia:** test que falla primero; al terminar pega salidas de
   `blood check`, tests `--release --guard`, goldens en las 3 modalidades, lint,
   `no-mutable-globals`, bench antes/después y capturas visuales (storyboard o
   PNG revisados con la herramienta de imagen).
4. **Aislamiento:** scopes de ficheros disjuntos; para dudas de contrato se
   para y se eleva a L0 en lugar de improvisar cambios compartidos.
5. **Integración:** el dueño de L0/L12 revisa, ejecuta las puertas completas,
   regenera docs y hace un commit por línea con mensaje `feat(render): Lx …`.
6. **No dar por bueno un render sin mirarlo:** QA visual humana/asistida sobre
   hoja de contactos y frames a resolución completa; métricas objetivas
   (ΔE/SSIM/PSNR, histéresis de ruido) acompañan siempre a la imagen.

## 6. Definición de «terminado» global (el x100 demostrado)

1. `films/showcase` (o similar) de 30 s 1080×1920, 30 fps: personaje glTF
   animado (skinning + morph + IK), arquitectura/objetos con materiales PBR y
   texturas/normal maps, entorno IBL, 8+ luces con sombras CSM/PCSS, lente con
   DOF y motion blur, bloom/tonemap/grading, títulos y música; renderizado con
   `cherry3d-mcp` en backend CPU bit-exacto y en GPU (WebGL2/WebGPU), verificado
   con `verify_artifact`.
2. Suite QA con material chart, light rig, shadow rig, Cornell box, escena HDR,
   personaje y cámara: goldens y métricas perceptuales vs three.js r188 dentro
   de umbral; benchmarks y presupuestos `B-RENDER-*`/`B-PT-*`/`B-GPU-*`
   registrados en `bench/calibration.md`.
3. `docs/llms*.txt`, `docs/packages.md`, `AGENTS.md` y `docs/mcp.md`
   actualizados; `tools/ai-gates.sh no-gpu` verde; lane GPU documentada y
   ejecutable; 0 deudas críticas de las líneas abiertas.

## 7. Riesgos y mitigaciones

- **Determinismo vs GPU/paralelismo:** niveles C8 y tests de igualdad por tile;
  nunca comparar hashes GPU con CPU sin política; path tracer y raster CPU
  bit-exactos.
- **Scope creep:** cada línea tiene Done explícito y no toca otras; las
  capacidades «extra» van a un backlog al final de su AGENTS.md, no al merge.
- **Layouts congelados (`Material`, `DrawItem`, `ClipPolygon`…):** ampliaciones
  versionadas en C2; cualquier cambio de tamaño exige test y acta en
  `docs/layouts.md`/`bench/calibration.md`.
- **Assets y licencias:** corpus CC0/generado con hashes; nada de binarios
  enormes en git (usar descarga cacheada o generadores procedurales).
- **Rendimiento del path tracer/raster CPU:** presupuestos por escena, tiles y
  multihilo determinista; si un objetivo no se alcanza, se documenta medición y
  se ajusta la estrategia sin apagar tests.
- **Wasm:** PBR+post+glTF puede crecer; perfiles de build y `size-budget.json`
  con acta por perfil; DCE ya funciona, vigilar `B-WASM-*`.
- **Compilador Blood 0.0.19:** APIs verificadas con `blood map/show/guide` antes
  de cada línea; los stubs permiten avanzar sin bloqueos cruzados.
