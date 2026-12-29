# AGENTS · cherry3d.animation

Clips, tracks e interpolación. Código puro, sin escena ni render.

## Qué es

- `Track` (tiempos, valores, interpolación Linear/Step/CubicSpline, `Path`:
  Translation/Rotation/Scale/Weights) con `sample` (in-tangent y offset central
  en bordes de `CubicSpline` verificados).
- `Clip` (tracks + duración) con `sample` sobre un `Vec<Sample>`.
- `Mixer` (simple) y `PoseMixer` (M18b: `ClipId`, `LoopMode` Once/Repeat/PingPong,
  `Action`, `Crossfade`, `EventMarker`, mezcla ponderada y aditiva sin allocs).
- `AnimError`: códigos `C3D-0046..0049`, uno por forma inválida.

## Invariantes

1. `Track.sample` devuelve `false` si no hay claves; antes de la primera y
   después de la última clave se mantiene el valor (glTF).
2. La rotación se renormaliza; una degenerada cae a identidad.
3. `Mixer.advance` y `Action.advance` ignoran `dt` no finito o negativo;
   el wrap de `Action.advance` usa `std.f64.floor` para no desbordar con
   `dt` extremos y mantiene `time ∈ [0, duration]`.
4. `add_sample` compone rotaciones aditivas por Hamilton
   (`base * slerp(identity, delta, weight)`), shortest-path y normalizadas;
   el resto de paths siguen siendo aditivos lineales.
5. Los barridos de claves son O(log n) (`key_before` binario).
6. `PoseMixer.update` y `Clip.sample` asignan 0 bytes en steady state (`@budget`).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/animation
```

## Deuda

- La aplicación automática a `Scene` / retargeting y máquina de estados quedan
  para el siguiente paso sobre `apply_samples` libre.
