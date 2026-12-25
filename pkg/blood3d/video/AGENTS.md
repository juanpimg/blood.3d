# AGENTS · blood3d.video

Arnés determinista para que un agente de IA produzca vídeos con blood.3d desde
código Blood. Es la única excepción acotada bajo `pkg/blood3d/*` que nombra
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

## Invariantes

- `time_s = frame_index / fps` con `frame_count = ceil(duration_s * fps)`:
  tiempo global, sin reloj real ni aleatoriedad del sistema.
- `--stats` emite `{"frame_index","time_s","width","height","pixel_blake3","seed"}`
  donde `pixel_blake3 = hex(std.hash.blake3(fb.pixels()))`.
- `--raw` emite `width*height*4` bytes RGBA8 idénticos al plano de color del PNG.
- `run` no imprime nada no determinista y devuelve 0 o un `ERR_*` estable.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check pkg/blood3d/video
blood test pkg/blood3d/video
blood lint pkg/blood3d/video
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
- `text.blood`: fuente SDF 8×8 empotrada de 109 glifos (ASCII imprimible más
  `ÁÉÍÓÚÑáéíóúñ¿¡`), `measure_text`, `draw_text(_hdr|_fb|_with_scratch)`,
  `TextStyle` (escala, color, sombra, contorno, alineación), kerning fijo y
  cargador opcional de glifos desde `[u8]` (`load_glyphs_from_bytes`).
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
BLOOD_NO_VERDICT_CACHE=1 blood test pkg/blood3d/video --release --guard
blood test pkg/blood3d/testing -k golden --release --guard
```
