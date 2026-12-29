# AGENTS · cherry3d.render.pt

Path tracer offline progresivo determinista de la línea **L7** (contrato C8,
nivel `offline-film`: bit-exacto en CPU). Núcleo puro: solo nombra `std`,
`math`, `cherry3d.core`, `cherry3d.geometry`, `cherry3d.material`,
`cherry3d.resource`, `cherry3d.scene`, `cherry3d.render`, `cherry3d.render.cpu`,
`cherry3d.render.post` y `cherry3d.pick`. Sin `std.sys`, sin reloj real y sin
globales mutables.

## Ficheros

| Fichero | Qué es |
|---|---|
| `bvh_scene.blood`, `bvh_build.blood` | `PtTriangle`, `PtScene` (con `tex: Vec<PtMaterialMaps>`), `PtBvhNode`, `pt_scene_from_importer`, `pt_scene_from_importer_with_textures`, `pt_scene_add_material_with_maps`, `pt_scene_set_material_maps`, `pt_uv_tangent`, `pt_scene_enable_stochastic_env` (escena) y `pt_build_bvh` (SAH binado), `pt_intersect`, `pt_occluded`, `pt_hit_surface`, `pt_hit_normal`, `pt_hit_surface_filtered` (BVH y shading, split literal) |
| `pt_textures.blood` | `PtMaterialMaps` (6 slots RGBA8 + descriptores/samplers), `PtMaterialMaps.count`, `pt_material_maps_of`, `pt_sample_material_maps`, `pt_mip_chain`, `pt_mip_slot_of`, `pt_sample_material_maps_deriv` |
| `pt_deform.blood` | `PtDeformedMesh`, `pt_deformed_mesh_from_views`, `pt_scene_from_deformed` (skinning/morphs hechos por el llamador) |
| `sampling.blood` | `RngState` (PCG sembrado por pixel/sample/seed), `sample_sobol`/`sample_halton`, cos-weighted y GGX VNDF, `PtLightTable`/`sample_light_alias`, `PtEnv`/`sample_env_importance`, `mis_power` (con rescale si cuadrados desbordan f32) |
| `pt_ibl.blood` | `PtIbl` (equirect HDR f32, mips GGX prefiltrados, LUT split-sum, SH9, CDF de importancia por texel), `PtIbl.from_equirect`, `pt_ibl_background`, `pt_ibl_specular`, `pt_ibl_diffuse`, `pt_ibl_brdf_term`, `pt_ibl_sample_env`, `pt_ibl_env_pdf` |
| `integrator.blood` | `PtCamera`, `pt_surface_of` (PBR + texturas), `pt_brdf_cos`, `pt_spec_prob`, `pt_bsdf_pdf`, `pt_trace_path` (IBL analítica o estocástica + NEE+MIS, RR ≥3), `PtProgress`/`pt_accumulate` |
| `denoise.blood` | `PtDenoiseParams` (1..=5 escalas), `pt_denoise_into`, `pt_denoise_progress`/`_with`/`_parallel`, `pt_render_tile`, `pt_render_frame`, `pt_render_frame_parallel`/`_with_denoise` (hilos reales vía `std.tasks.Tasks`) |
| `exr.blood` | `pt_frame_to_hdr`, `pt_hdr_from_denoise`, `pt_frame_to_exr`, `pt_exr_from_hdr`, `pt_frame_to_rgba8`, `pt_rgba8_from_hdr` (OETF sRGB **una sola vez**) |
| `*_tests.blood` | 53 tests: BVH, RNG/Sobol, PDF, MIS overflow, NEE+MIS, IBL GGX/SH9/split-sum/CDF estocástica, NEE+MIS de entorno con sombras, NEE sobre emisores texturizados, RR, DOF, shutter, texturas, mip/aniso, malla deformada, 0 allocs, bit-exactitud serial↔paralelo (trazado y denoise), golden BLAKE3, EXR/PNG y OETF sRGB única |

## API de texturas PBR

Los mapas ya están decodificados a RGBA8 en `cherry3d.resource.ResourceStore`
(lo hace `import_gltf`); `render.pt` no decodifica imágenes:

1. `pt_material_maps_of(mat: Material, textures: view ResourceStore) -> PtMaterialMaps`
   resuelve los seis slots `MapSlot` con muestreo lineal `Repeat`. Base color y
   emisivo se marcan sRGB; normal, ORM, oclusión y alpha son lineales (igual que
   `cherry3d.render.cpu.pbr_maps_of`).
2. `pt_scene_from_importer_with_textures(scene, geometries, materials, textures,
   bindings, ext)` enlaza texturas y calcula tangentes por derivadas de UV0.
   `pt_scene_from_importer` (sin `textures`) queda intacto: sin mapas el render
   es byte a byte idéntico y el golden Cornell no cambia.
3. Alternativamente `pt_scene_add_material_with_maps` +
   `pt_scene_set_material_maps` permiten construir `PtScene` a mano.

En `pt_hit_surface` se interpola UV0, se muestrean los mapas con
`sample_pbr_maps` (bilinear determinista, centros de texel, transform UV de
`MaterialExtV2`), se perturba la normal con TBN (`apply_normal_map`,
`ext.normal_scale`) y se evalúa la emisión por texel. `pt_surface_of` aplica
albedo × base color (sRGB→lineal), `apply_orm` (G→roughness, B→metalness), AO y
alpha; `pt_spec_prob` usa `surf.metalness` (no `mat.metalness`). Los guías del
denoiser usan albedo/normal texturizados.

## API de geometría deformada (skinning / morphs)

El path tracer no conoce la animación: `PtDeformedMesh` recibe posiciones,
normales, UV0 e índices **ya deformados** (p. ej. salida de
`cherry3d.render.cpu.deform_batch_full` / `deform_vertex_skin` /
`apply_morph_positions`) más una `math.Mat4` de mundo.
`pt_deformed_mesh_from_views(...)` copia almacenamientos temporales en buffers
propios; `pt_scene_from_deformed(meshes, materials, ext, tex)` construye y
devuelve un `PtScene` listo para trazar. Dos poses distintas producen triángulos
y renders distintos sin acoplamiento con `cherry3d.animation`.

## Paralelismo real

- `pt_render_frame(...)`, sin `needs`: `workers` **solo particiona** los tiles
  según `ParallelPlan` y los ejecuta en secuencia en el hilo llamador. No hay
  speedup: a 1080×1920×1 spp, 1 y 8 workers tardan ~3,5 s (591 kspp/s). No lo
  llames «paralelismo».
- `pt_render_frame_parallel(...) needs { std.tasks.Tasks }`: usa
  `std.tasks.run_workers` sobre los mismos rangos canónicos; cada worker
  acumula en un `PtWorkerAccum` propio y la fusión en orden canónico de rango y
  píxel hace `progress.sum` **bit-exacto** al camino secuencial. Con
  `provide { std.tasks.PoolTasks }` el hostnative usa hilos reales del pool;
  bajo `Tasks.Deterministic` o wasm son fibras deterministas (sin speedup).
  Medido en `DamagedHelmet` + `Fox` deformado, 360×640×8 spp, 8 workers:
  **3,0–4,7× speedup**, 0 palabras f32 distintas vs secuencial. El denoiser se
  ejecuta una vez tras la fusión.

## Invariantes

1. **Determinismo bit-exacto:** sin `std.random`, sin reloj real, sin FMA ni
   reasociación; trascendentes vía `mathdet`; mismos `(seed, spp, workers)`
   producen los mismos bytes y el mismo hash BLAKE3.
2. **Sin globales mutables:** todo estado (BVH, tabla alias, pilas, progreso,
   ping-pong de denoise, texturas) pertenece al llamador.
3. **BVH SAH binado** (8 bins × 3 ejes, hojas ≤ 4) con partición acotada;
   desempate por índice más bajo; `det == 0` se descarta.
4. **Intersección a `time ∈ [-0.5, 0.5]`:** `p + v * time`, AABB expandido por
   `0.5 * |v|`. La geometría deformada se congela en la pose elegida (`v = 0`).
5. **NEE + MIS** (heurística de potencia β=2, con rescale si `pdf²` desborda
   f32). Los emisores con mapa emisivo se registran como luces de área acotadas
   (potencia `area * lum ≥ 0.0008`, máximo 24) usando la emisión media como peso
   de importancia y evaluando la emisión texturizada exacta en el punto NEE; el
   peso MIS usa el mismo `pdf_area`, así que no hay doble conteo.
6. **0 asignaciones steady-state** en `pt_trace_path`, `pt_render_tile` y
   `pt_render_tile_sparse` tras preparar scratch (ver `pt_budget_tests.blood`).
7. **Robustez del denoiser:** un sample no finito se sustituye por la media de
   su vecindad antes del à-trous, para que un único píxel no contamine un bloque.
8. **Progreso y salida:** `PtProgress.sum` acumula RGBA32F en orden ascendente
   de `sample_index`; los valores lineares pasan a RGBA16F/EXR o RGBA8
   sRGB/ACES solo en `exr.blood`. El contrato de `pt_rgba8_from_hdr` /
   `pt_frame_to_rgba8` es HDR lineal → exposición/balance → tonemap → **una
   sola OETF sRGB** (`apply_color_pipeline`) → cuantización `linear_u8` (RGB y
   alfa); `encode_rgba8` aquí codificaría sRGB dos veces. Gris lineal 0,5 →
   188 (no 223); `render_frame_cpu_pt` de `cherry3d.video` usa este mismo
   camino.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check pkg/cherry3d/render/pt
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/cherry3d/render/pt
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/cherry3d/render/pt --release --guard
blood lint pkg/cherry3d/render/pt
blood bench -k pt --samples 10
tools/no-mutable-globals.sh
```

Golden: Cornell box 64×64 × 16 spp, BLAKE3 de los bytes RGBA16F empaquetados
= `d629e8d9a2ef360c7fefba7b21ba2fcc454b0daf282cee60ad259ddb3b055cf8`.

## IBL prefiltrada (`PtIbl`)

`PtScene.ibl` es opcional (`PtIbl.none()` por defecto, de modo que los goldens
y el camino sin IBL son bit-idénticos). `pt_scene_set_ibl(mut scene, move ibl)`
adjunta un payload construido por el llamador desde un equirect HDR lineal f32:

- `PtIbl.from_equirect` genera 6 caras × `size²` × `levels` mips con muestreo GGX
  Hammersley determinista (`mathdet`), una LUT split-sum 32×32 y SH9 por
  proyección de sólido angular.
- En `pt_trace_path`, cada superficie no emisiva recibe `SH9/π * albedo *
  (1-metalness) * ao` más `cube_mip(roughness) * (f0*scale + offset)` con
  decaimiento por bounce (`1`, `0.55`, `0.25`); los rayos primarios que escapan
  leen el equirect HDR y los rebotes que escapan devuelven 0.
- Cuando `ibl.enabled`, `pt_prepare_scratch` anula la ranura de entorno de la
  tabla alias para evitar doble conteo con NEE; las luces directas y de área
  conservan NEE + MIS.
- `pt_scene_enable_ao(scene, rays, distance)` activa hasta 4 rayos coseno
  deterministas de oclusión de corto alcance en el hit primario para corregir
  el término IBL analítico frente a geometría cercana (sombras de contacto del
  pedestal y del zorro). Por defecto `ao_rays = 0`: sin coste ni cambio de bits
  en los goldens.

## Denoise parametrizable

`pt_denoise_progress_with` y `pt_render_frame_parallel_with_denoise` aceptan
`PtDenoiseParams` explícitos (sigma de normal/albedo/profundidad, `firefly_k` e
iteraciones) sin alterar la acumulación lineal; los entry points históricos
siguen usando `PtDenoiseParams.default()`. Medido en el póster PT a 180×320
frente a una referencia de 32 spp: `firefly_k=3`, `sigma_normal=0.16`,
`sigma_albedo=0.18`, `sigma_depth=0.20` sube PSNR 24,98 → 25,72 dB y SSIM
0,9260 → 0,9374 a 2 spp; los rayos AO añaden +0,33 dB / +0,0062 SSIM con
+14 % de coste de trazado.

## Filtrado por derivadas de cono (`PtScene.filter_maps`)

`pt_scene_enable_mipmaps(mut scene, max_mips, aniso)` genera cadenas de mips box
( hasta `PT_MAP_MIPS = 6` niveles ) y samplers `mip_filter + max_aniso` para los
seis slots de cada material, almacenando los bytes en `PtScene.mip_bytes` y los
descriptores en `PtScene.mip_slots` (6 entradas por material). Por defecto
`filter_maps = false`: `pt_hit_surface` y `pt_trace_path` siguen el camino
bilinear nivel 0 y el golden Cornell es byte a byte idéntico.

Cuando `filter_maps = true`, `pt_trace_path` propaga un cono de rayo
(`cone_spread = 2·tan(fov_y/2)/height`, ensanchado según el lóbulo BSDF de cada
bounce), `pt_hit_surface_filtered` deriva `(du, dv)` de la jacobiana UV/mundo
del triángulo y `pt_sample_material_maps_deriv` aplica LOD por derivadas y taps
anisotrópicos deterministas reutilizando `cherry3d.render.cpu`. Cero asignaciones
en el camino caliente y fusión serial↔paralelo bit-exacta.

Medición A/B en `pt-showcase` 180×320 (2 spp vs referencia 16 spp, 8 workers):
PSNR 30,25 → 30,40 dB (+0,15 dB), SSIM 0,9640 → 0,9653; coste 170 → 192 ms
(+13 %) más ~0,34 s de construcción de mips por escena. En tablero 8×8 oblicuo
el error cuadrático frente a 0,5 cae >10× con huella de 2 texeles/píxel.

## Deuda conocida

- Solo `UV0`: `MaterialExtV2.uv_set` sobre UV0 y tangentes derivadas de UV;
  sin mapas de microsuperficie (`pt_scene_enable_mipmaps` filtra por cono).
- Sin volúmenes participativos ni SSS completa (subsurface-lite usa L2).
- Denoiser guiado por G-buffer aproximado (primaria), no por todos los bounces.
- Alpha blend por cobertura estocástica en la primaria; alpha mask usa
  `alpha_coverage` de `Material`.

## Entorno estocástico MIS y traversal rápido

`pt_scene_enable_stochastic_env` (requiere `scene.ibl.enabled`) combina NEE
sobre la CDF luminancia×sólido angular del equirect (`pt_ibl_sample_env` /
`pt_ibl_env_pdf`) con oclusión real y el escape BSDF vía `mis_power`,
sustituyendo SH9/split-sum y el AO analítico. `env_stochastic = false` por
defecto: los goldens son bit-idénticos. El BVH usa planos f32 preacolchados,
`1/dir` por rayo y `time == 0` sin velocidad. En 180×320×4 spp/8 workers
(release, carga comparable): 235–250 → 413–429 kspp/s (~1,74×); póster
1080×1920×32 spp en 157,7 s (420,9 kspp/s).

## Denoise à-trous paralelo

`pt_denoise_progress_parallel` usa franjas con halo de 64 filas
(`2·sum(1,2,4,8,16) = 62`) y fusión canónica: bit-exacto al secuencial. Peso
de guía con LUT de 256 entradas sobre `mathdet.exp([-20,0])`, clamp de
fireflies consciente de guías, `PtDenoiseScratch.mean` reutilizado (0 allocs)
y hasta 5 escalas. Contra referencia 64 spp cruda en 180×320: 2 spp 15,63 →
21,71 dB / SSIM 0,6133 → 0,8358; 4 spp 17,73 → 22,67 dB / 0,7027 → 0,8461.
