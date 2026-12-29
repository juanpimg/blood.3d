# AGENTS · cherry3d.render.post

Cadena de post-proceso declarativa sobre `cherry3d.render.gpu.PassGraph` (M8).

## Qué es

- `HdrBuffer`: imagen lineal HDR RGBA (`f32`) reutilizable sin asignaciones.
- `PostPassKind` / `PostPass`: `Render`, `Copy`, `Bloom`, `Fxaa`, `Output`.
- `EffectComposer`: compila los passes en orden topológico determinista con
  `PassGraph` y los ejecuta en software HDR sobre buffers ping-pong.
- `copy_pass`, `bloom_pass`, `fxaa_pass`, `output_pass` y
  `unreal_bloom_pass_with_scratch`: rutinas puras con 0 asignaciones por frame
  en steady state.
- `bloom_pyramid_pass` / `unreal_bloom_pyramid` (`effects.blood`): ruta **nueva
  y opcional** de bloom multinivel con `BloomPyramidParams` y
  `BloomPyramidScratch`; no sustituye a `bloom_pass` ni a
  `unreal_bloom_pass` y no cambia ningún golden.

## Invariantes

1. `OutputPass` es el único sitio que aplica tonemap (`TonemapKind`) y
   codificación sRGB; ningún pass previo codifica sRGB (sin doble codificación).
2. `BloomPass` preserva exactamente la imagen cuando `strength == 0`.
   `bloom_pyramid_pass` cumple la misma propiedad (copia bit-exacta,
   incluyendo `-0.0`) cuando `strength == 0` o `levels == 0`.
3. `EffectComposer.execute` reutiliza buffers pre-alocados (`@budget` 0 allocs).
4. `bloom_pyramid_pass` reutiliza 5 buffers del llamador (`bright` a tamaño
   completo y `half`/`quarter`/`eighth`/`sixteenth` con dimensiones `ceil`), con
   `@budget(max_heap_allocs: 0, max_buffer_copies: 0)`; downsample 2×2,
   upsample bilineal aditivo en orden fijo de grueso a fino y tamaños impares
   seguros (nunca colapsan a 0).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/render/post
```

- `p2_p3_passes.blood`: anaglyph, outline stereo, edge AA, bloom, bokeh,
  blur, convolution, copy output, halftone y tilt-shift (11 familias P2/P3).
- `bloom_pyramid_tests.blood`: propiedades del bloom multinivel (strength 0,
  determinismo, orden de niveles, tamaños impares y comparación de energía
  frente al bloom clásico).
