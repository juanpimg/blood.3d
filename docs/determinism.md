# Determinismo y goldens

Política de §5.2 del
[roadmap](superpowers/plans/2026-12-23-blood-3d-roadmap.md), completa.

**Aritmética fijada.** `blood3d.core.mathdet` implementa `exp`, `log`, `pow`,
`sin` y `cos` con tabla de ULP y las usan el rasterizador y el intérprete de
shaders. Se prohíbe la contracción FMA, la reasociación por autovectorización y
el fast-math; los flags de compilación están pinneados y verificados en CI. Si
la bit-exactitud entre `x86-64` y `aarch64` no se puede garantizar, se declara y
el golden se guarda por target (hash por target), nunca como un hash universal
falso.

Timestep fijo, semilla fija, reloj virtual, MSAA fijo, pipeline sRGB fijado y
cámara fija.

## Matriz única de comparación

Todos los hitos citan esta tabla; ninguno inventa su criterio.

| Comparador | Ámbito | Criterio numérico | Clase | Desde |
|---|---|---|---|---|
| Hash BLAKE3 | CPU nativo, rasterizador software | exacto | dura | M3 |
| ≤ 1 LSB por canal | CPU wasm frente a golden nativo | ≤ 1 LSB y ≤ 0,1 % de píxeles afectados; ningún píxel > 1 LSB | dura | M3 |
| Perceptual GPU | GPU frente a software | raster: SSIM ≥ 0,995 ∧ FLIP ≤ 0,05 ∧ PSNR ≥ 40 dB; materiales/IBL: SSIM ≥ 0,99 ∧ FLIP ≤ 0,08 ∧ PSNR ≥ 38 dB; post: SSIM ≥ 0,99 ∧ FLIP ≤ 0,08 ∧ PSNR ≥ 38 dB | referencia | M7 |
| Perceptual laxa | GPU lavapipe en CI sin GPU | SSIM ≥ 0,98 ∧ FLIP ≤ 0,12 | referencia (advisory) | M7 |
| Traza normalizada | `Gpu.Sim` frente a backend | comandos idénticos tras normalizar ids de recurso | dura | M7 |
| WebGPU vs WebGL2 | imágenes | SSIM/FLIP con umbral por escena, calibrado en M11 | referencia | M11 |

- **Máscara:** 2 px alrededor de discontinuidades de profundidad/normal y
  bordes de triángulo; se comparan solo píxeles cubiertos por la misma
  geometría.
- **Espacio de color único:** render lineal en RGBA16F → readback → tonemap +
  encode sRGB en código Blood compartido → diff. Tests de gris al 50 % y de
  gradiente detectan doble codificación. El formato del swapchain se declara.
- **MSAA:** las puertas base son `samples = 1`; MSAA 4× tiene presupuestos y
  goldens separados. El software usa SSAA y no emula posiciones de muestra de
  MSAA: la comparación usa la máscara de bordes.
- **Actualización:** un golden solo se actualiza con `--update` revisado y una
  explicación en el commit. Subir un umbral exige justificación escrita.
