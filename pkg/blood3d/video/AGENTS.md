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
