# AGENTS · blood3d.animation

Clips, tracks e interpolación. Código puro, sin escena ni render.

## Qué es

- `Track` (tiempos, valores, interpolación Linear/Step/CubicSpline) con `sample`.
- `Clip` (tracks + duración) con `sample` sobre un `Vec<Sample>`.
- `Mixer` (tiempo, velocidad, loop) con `advance` y `sample`.
- `AnimError`: códigos `B3D-0046..0049`, uno por forma inválida.

## Invariantes

1. `Track.sample` devuelve `false` si no hay claves; antes de la primera y
   después de la última clave se mantiene el valor (glTF).
2. La rotación se renormaliza; una degenerada cae a identidad.
3. `Mixer.advance` ignora `dt` no finito o negativo.
4. Los barridos de claves son O(log n) (`key_before` binario).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/animation
```

## Deuda

- Skin/morph e integración con `Scene` (M18b) no están aquí: el muestreo es
  puro y el llamador aplica el `Sample` a un `Trs`.
- `CubicSpline` no tiene test exhaustivo; solo un caso de suavidad.
