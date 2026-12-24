# AGENTS · blood3d.render.post

Cadena de post-proceso declarativa sobre `blood3d.render.gpu.PassGraph` (M8).

## Qué es

- `HdrBuffer`: imagen lineal HDR RGBA (`f32`) reutilizable sin asignaciones.
- `PostPassKind` / `PostPass`: `Render`, `Copy`, `Bloom`, `Fxaa`, `Output`.
- `EffectComposer`: compila los passes en orden topológico determinista con
  `PassGraph` y los ejecuta en software HDR sobre buffers ping-pong.
- `copy_pass`, `bloom_pass`, `fxaa_pass`, `output_pass` y
  `unreal_bloom_pass_with_scratch`: rutinas puras con 0 asignaciones por frame
  en steady state.

## Invariantes

1. `OutputPass` es el único sitio que aplica tonemap (`TonemapKind`) y
   codificación sRGB; ningún pass previo codifica sRGB (sin doble codificación).
2. `BloomPass` preserva exactamente la imagen cuando `strength == 0`.
3. `EffectComposer.execute` reutiliza buffers pre-alocados (`@budget` 0 allocs).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/render/post
```

- `p2_p3_passes.blood`: anaglyph, outline stereo, edge AA, bloom, bokeh,
  blur, convolution, copy output, halftone y tilt-shift (11 familias P2/P3).
