# AGENTS · cherry3d.video

Arnés determinista para que un agente de IA produzca vídeos con cherry.3d desde
código Blood. Es la única excepción acotada bajo `pkg/cherry3d/*` que nombra
`std.sys.Fs` y `std.os.args`: solo E/S del proyecto (assets declarados, PNG,
RGBA8 crudo y stats); sin reloj real, red ni entorno de negocio.

## Piezas

- `film.blood`: `Shot`, `FilmSpec` (`std.json`), `FilmError`, límites,
  `frame_time`, `frame_index_at`, `shot_at`, `total_frames`, `validate`.
- `frame.blood`: `JobArgs` (`--film`, `--out`, `--raw`, `--stats`, `--time-s`
  o `--frame`, overrides), `FrameCtx` (`fb`, `pixels_mut`, `seed`, `film`),
  `run(frame: (f32, mut FrameCtx) -> u8)` y códigos de error estables.
- `encode.blood`: `png_bytes`, `write_rgba_png`, `write_rgba_raw`,
  `hex_blake3`, `stats_json` (claves fijas, sin marcas de tiempo).
- `video_tests.blood`: 10 tests de contrato, límites y determinismo.

## L12a · Pipeline v2 repartido (mismo `namespace cherry3d.video`)

El pipeline v2 (contrato C7) se divide en cuatro ficheros de producción, cada
uno ≤ 600 LOC, sin cambiar ninguna firma ni doc comment `///` pública:

- `pipeline_v2_plan.blood`: `PlanErrorV2`, `ERR_ASSET`/`ERR_BACKEND`,
  `OverlaySpec`, `AudioSpec`, `FilmSpecV2` (+ `default`, `decode_film_v2`),
  `overlay_active`, `VideoJobV2` (+ `default`, `parse_args_v2`), `VideoPlanV2`,
  `resolve_plan_v2`, `plan_is_v1_compatible`, `VideoFrameCtxV2` (`asset`,
  `load_gltf`). Especificación, decodificación y resolución única del plan.
- `pipeline_v2_manifest.blood`: SHA-256 puro (`sha256_hex`) y
  `ManifestV2`/`manifest_v2_json` (metadatos deterministas sin timestamps).
- `pipeline_v2_frame.blood`: helpers por frame — overlays (`overlays_to_layers`,
  `apply_overlays`), conversión RGBA8↔HDR (`hdr_from_rgba8`, `hdr_has_data`,
  `rgba8_from_hdr`) y audio (`decode_wav_pcm16`, `audio_events_from_synth`,
  `audio_bytes_for_spec`).
- `pipeline_v2.blood`: orquestador con `execute_v2_session`, `execute_v2`,
  `run_v2_with_session` y `run_v2` (entry point nativo; lo localizan
  `tools/mcp/test_cherry3d_mcp.py` y los `scene.blood`).

En Blood los ficheros del mismo paquete comparten `namespace`: no hay imports
entre ellos y el orden de declaración no altera la semántica.

## Invariantes

- `time_s = frame_index / fps` con `frame_count = ceil(duration_s * fps)`:
  tiempo global, sin reloj real ni aleatoriedad del sistema.
- `--stats` emite `{"frame_index","time_s","width","height","pixel_blake3","seed"}`
  donde `pixel_blake3 = hex(std.hash.blake3(fb.pixels()))`.
- `--raw` emite `width*height*4` bytes RGBA8 idénticos al plano de color del PNG.
- `run` no imprime nada no determinista y devuelve 0 o un `ERR_*` estable.

## L12 · Transformación de color única

`execute_v2_session` aplica la gestión de color **una sola vez** para cualquier
`post`/`color`: `hdr_from_rgba8` decodifica el RGBA8 display de `ctx.fb` a HDR
lineal, y `apply_color_pipeline` (o `execute_post_stack`, cuyo último paso es
`apply_color_pipeline`) aplica exposición, balance, tonemap y la OETF sRGB
(`ColorPipeline.srgb_output`). `rgba8_from_hdr` **solo cuantiza** el plano
display-ready a RGBA8 con `linear_u8` (alfa lineal), sin volver a codificar
sRGB. Para `post: neutral` el viaje `sRGB⁻¹ → sRGB` es la identidad bit-exacta
en los 256 códigos; `color_pipeline_tests.blood` fija los valores de un gris
lineal (`0.5 → 188`, no `223`) y el round trip completo.

## L12 · Tabla única de calidad y orden de resolución

- `cherry3d.render.QualityPreset.spp` (`1/4/16/64` para `Draft/Preview/Final/Film`)
  y `QualityPreset.post_settings` son la única fuente de la escalera de calidad.
  `tools/mcp/cherry3d_mcp.py:DEFAULT_SPP_BY_QUALITY` y
  `DEFAULT_EXPOSURE_BY_POST` son espejos documentados verificados por
  `QualityAndResolutionSingleSourceTests`.
- `assets.blood`: `quality_to_options` (capa 1, tabla de calidad),
  `post_preset_to_settings` y `color_pipeline_for_post` (capa 2, preset de
  post/color) y `backend_ordinal`. `pipeline_v2_plan.blood:resolve_plan_v2` aplica
  el orden único una sola vez:
  **defaults de calidad → preset de post/color → claves explícitas de
  `film.json` → overrides de CLI (`--ssaa`) / MCP**.
  `quality` y `post` efectivos gobiernan los defaults de las capas 1 y 2;
  `samples_spp`/`ssaa` explícitos de `film.json` ganan a la escalera; CLI/MCP
  gana a `film.json`. `VideoPlanV2.options`, `.post`, `.color`, `.settings` y
  `.v2` son vistas coherentes del mismo resultado.
- `cherry3d.render.cpu.scene_render_v2.v2_effective_config` delega en
  `cherry3d.render.QualityPreset.post_settings` (sin tabla de respaldo), de modo
  que la escalera calidad→post tiene una única fuente en todo el workspace.

## L12c · Caché determinista de assets estáticos por receta

- `assets.blood`: `AssetTable.recipe_key(t, tag, seed)` (BLAKE3 de `tag`,
  `seed` y los pares ordenados `(nombre, hash)`) y `RecipeAssetCache`
  (`open`/`read`/`read_fast`/`write`/`has`) bajo
  `<film_dir>/.cherry3d/asset-cache/<recipe_key>/` (ignorado por `compute_recipe`
  de MCP, así que no altera el `recipe_hash` ni la firma del vídeo).
- Formato de cada entrada: `payload || BLAKE3(32) || len(8) || "B3DCACHE"(8)`.
  `read` verifica el contenido completo; `read_fast` valida magic y longitud
  sin recomputar BLAKE3 sobre decenas de MiB. Un fichero truncado se rechaza.
  Sin globales mutables: el dueño es el directorio del proyecto y el callback
  recibe `VideoFrameCtxV2.film_dir`.
- `service RecipeCacheIo` + `layer RecipeCacheIo.Host` exponen la E/S a las
  escenas sin que estas nombren `std.sys` (política C8 de `cherry3d-mcp`).
  Cambiar un asset, la semilla o `CACHE_TAG` de la escena invalida la caché.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check pkg/cherry3d/video
blood test pkg/cherry3d/video
blood lint pkg/cherry3d/video
```

## L11 · Composición, títulos, timeline y audio offline

Cuatro módulos nuevos, puros y deterministas (sin `std.sys`, sin reloj real,
sin aleatoriedad del sistema y sin globales mutables); todos los buffers calientes
son propiedad del llamador:

- `compose.blood`: `Layer`/`LayerKind` (`Solid`, `Gradient`, `Image`, `Rect`,
  `Circle`, `Line`, `Sprite`), `BlendMode` (`Normal`, `Additive`, `Multiply`),
  `Mask`, `OverlayScratch`, `composite_layer`, `render_overlay_stack(_hdr|_fb)`,
  `letterbox_bars`/`apply_letterbox`. Submuestreo fijo 2×2 en orden de fila y
  cobertura SDF analítica para formas; 0 asignaciones por capa (`@budget`).
- `text.blood`, `text_draw.blood`: fuente SDF 8×8 empotrada de 109 glifos
  (ASCII imprimible más `ÁÉÍÓÚÑáéíóúñ¿¡`) en `text.blood`; `TextStyle`,
  `measure_text`, `draw_text(_hdr|_fb|_with_scratch)`, kerning fijo y cargador
  opcional de glifos desde `[u8]` (`load_glyphs_from_bytes`) en
  `text_draw.blood` (mismo namespace, split literal).
- `timeline.blood`: `Transition`, `Track`, `TimelineSample`, `evaluate_timeline`,
  `Timeline.shot_at`/`transition_alpha`, easing (lineal, smoothstep, cúbico y
  Bézier) y sincronización por beat/time. Usa `Shot` y `FilmError` de
  `film.blood`: no introduce códigos `B3D-*` nuevos.
- `audio.blood`: `AudioBuffer` a `SAMPLE_RATE = 44100`, `synth_tone`,
  `synth_noise` (LCG sembrada de estado explícito), `synth_envelope` (ADSR),
  `mix_audio` (`Clamp`/`Soft`), `audio_from_clips` sobre eventos de `Timeline`,
  `encode_wav_pcm16` (RIFF/WAVE de 44 B de cabecera), `audio_rms`/`audio_peak`.

Invariantes L11:

1. Mezcla definida en RGBA premultiplicado normalizado `[0, 1]`: RGBA8 y
   RGBA16F producen el mismo resultado de overlay.
2. Toda transición no-`Cut` straddles el borde `±duration/2`: a cada instante
   le corresponde un único plano y como máximo una transición activa.
3. Las referencias congeladas (miniatura con título, texto con acentos y dos
   WAV) sirven de ancla bit-exacta para L12; no se regeneran sin acta.

Prueba rápida:

```sh
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/cherry3d/video --release --guard
blood test pkg/cherry3d/testing -k golden --release --guard
```
