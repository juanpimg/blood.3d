# AGENTS · blood3d.render.pt

Path tracer offline progresivo determinista de la línea **L7** (contrato C8,
nivel `offline-film`: bit-exacto en CPU). Núcleo puro: solo nombra `std`,
`math`, `blood3d.core`, `blood3d.geometry`, `blood3d.material`,
`blood3d.scene`, `blood3d.render`, `blood3d.render.cpu`,
`blood3d.render.post` y `blood3d.pick`.

## Ficheros

| Fichero | Qué es |
|---|---|
| `bvh_scene.blood` | `PtTriangle`, `PtScene`, `PtBvhNode`, `pt_scene_from_importer`, `pt_scene_add_triangle`, `pt_build_bvh` (SAH binado), `pt_intersect` (Möller–Trumbore robusto), `pt_occluded`, `pt_hit_surface` |
| `sampling.blood` | `RngState` (PCG sembrado por pixel/sample/seed), `sample_sobol`/`sample_halton` (de `scheduler_v2`), cos-weighted y GGX VNDF, `PtLightTable`/`sample_light_alias` (Walker), `PtEnv`/`sample_env_importance` (SH9/cubemap) |
| `integrator.blood` | `PtCamera` (thin-lens DOF, motion blur), `pt_trace_path` (NEE+MIS power heuristic, BRDF L2, clearcoat/sheen/transmisión/IBL, Russian roulette ≥3), `PtProgress`/`pt_accumulate` |
| `denoise.blood` | `PtDenoiseParams`, `pt_denoise_into` (B3-spline 5 taps × 4 iteraciones, guiado por albedo/normal/profundidad con firefly clamp), `pt_render_tile`, `pt_render_frame` sobre `ParallelPlan` |
| `exr.blood` | `pt_frame_to_hdr`, `pt_frame_to_exr` (reutiliza `encode_exr_bytes`), `pt_frame_to_rgba8` (reutiliza `apply_color_pipeline`) |
| `*_tests.blood` | 25 tests: BVH vs oráculo lineal, RNG/Sobol, PDF GGX, alias/entorno, NEE+MIS, RR, DOF, shutter, 0 allocs, 1 vs 4 workers, golden BLAKE3, EXR/PNG |

## Invariantes

1. **Determinismo bit-exacto:** sin `std.random`, sin reloj real, sin FMA ni
   reasociación; trascendentes vía `mathdet`; mismos `(seed, spp, workers)`
   producen los mismos bytes y el mismo hash BLAKE3.
2. **Sin globales mutables:** todo estado (BVH, tabla alias, pilas, progreso,
   ping-pong de denoise) pertenece al llamador y se pasa explícitamente.
3. **BVH SAH binado** (8 bins × 3 ejes, hojas ≤ 4 triángulos) con partición
   acotada: sin ordenación cuadrática ni trampas con triángulos degenerados
   (`det == 0` se descarta). Desempate por índice de triángulo más bajo.
4. **Intersección a `time ∈ [-0.5, 0.5]`:** los vértices se desplazan por
   `p + v * time` y los AABB del BVH expanden `0.5 * |v|` para ser conservadores
   con motion blur.
5. **NEE + MIS:** una fuente por bounce de la tabla alias (luces directas,
   entorno o triángulos emisivos) con heurística de potencia β=2; la emisión
   vista por el BSDF usa el mismo peso, evitando doble conteo incluidas luces
   traseras y emisores double-sided.
6. **0 asignaciones steady-state** en `pt_trace_path` y `pt_render_tile` tras
   `pt_prepare_scratch` (ver `@budget` en `pt_budget_tests.blood`).
7. **Progreso y salida:** `PtProgress.sum` acumula RGBA32F en orden ascendente
   de `sample_index`; los valores lineares se convierten a RGBA16F/EXR o a
   RGBA8 sRGB/ACES solo en `exr.blood`.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check pkg/blood3d/render/pt
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/blood3d/render/pt
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/blood3d/render/pt --release --guard
blood lint pkg/blood3d/render/pt
blood bench -k pt --samples 10
tools/no-mutable-globals.sh
```

Golden: Cornell box 64×64 × 16 spp, BLAKE3 de los bytes RGBA16F empaquetados
= `d629e8d9a2ef360c7fefba7b21ba2fcc454b0daf282cee60ad259ddb3b055cf8`.

## Deuda conocida

- No hay volúmenes participativos ni dispersión bajo la superficie completa
  (subsurface-lite se evalúa con el BRDF de L2).
- El denoiser à-trous es guiado por G-buffer aproximado (primaria), no por
  features de todos los bounces.
