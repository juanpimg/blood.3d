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

## `mathdet`: tabla ULP (M3)

`blood3d.core.mathdet` es la **única** fuente de `exp`, `log`, `pow`, `sin` y
`cos` en el núcleo. La implementación no llama a las trascendentes de `std`
(solo los tests usan las versiones f64 como oráculo), reduce el rango con
constantes f64 y evalúa polinomios de coeficientes fijos con el orden de
operaciones explícito; el resultado se estrecha a f32 **una vez**. Sin FMA, sin
`std.f32.fma`, sin `@overflow(wrap)`.

| Función | Dominio de la tabla | Muestras medidas | Max ULP medido | Techo ULP |
|---|---|---|---:|---:|
| `exp` | `[-87.0, 88.0]` | 262 144 | 0 | 2 |
| `log` | `[2^-126, 3.4e38]` | 262 144 | 0 | 2 |
| `pow` | `x ∈ [2^-126, 3.4e38]`, `y ∈ [-16, 16]` | 262 144 | 0 | 4 |
| `sin` | `[-2π, 2π]` | 262 144 | 0 | 2 |
| `cos` | `[-2π, 2π]` | 262 144 | 0 | 2 |

- **Oráculo:** `std.f64.{exp,ln,pow,sin,cos}` sobre el argumento estrechado a
  f64, y el resultado estrechado a f32 una vez.
- **Medición:** `pkg/blood3d/core/mathdet_tests.blood` · `mathdet: a dense scan
  stays inside the documented ULP ceilings` (linux-x64, Blood 0.0.19,
  2026-12-23). El test tiene señal propia: afirma que `ulp_distance` ve una
  perturbación de tres bits, así que un barrido vacío no puede pasar.
- **Fuera del dominio** de la tabla el resultado sigue siendo determinista pero
  no tiene garantía ULP. Casos declarados: `|x| >= 1e7` en `sin`/`cos` (la
  reducción no es representable) devuelve NaN; `pow` con exponente no entero y
  base negativa devuelve NaN; `log` de un negativo devuelve NaN.
- **Casos especiales con bits exactos:** `exp(0) == 1`, `exp(-inf) == 0`,
  `exp(+inf) == +inf`, `log(1) == +0`, `log(0) == -inf`, `log(+inf) == +inf`,
  `sin(0) == +0`, `cos(0) == 1`, `pow(x, 0) == 1`, `pow(1, y) == 1`,
  `pow(-2, 3) == -8`, `pow(-2, 0.5)` NaN. NaN se propaga como NaN.
- **`ulp_distance(a, b)`** mapea cada f32 a un entero monótono
  (`bits ^ 0x8000_0000` si el signo es 0, `!bits` si es 1) y devuelve
  `|key(a) - key(b)|`. Dos NaN están a 0 y `+0`/`-0` a 0. Un NaN frente a un
  finito devuelve `std.u32.MAX`: no es una distancia, es "no comparable", y
  las tablas nunca los mezclan.

La tabla es el golden: cambiar un coeficiente o el orden de las operaciones
cambia los bits y rompe este documento.

## Rasterizador: reglas fijadas (M3)

Las reglas del rasterizador de referencia son normativas; si una implementación
se desvía, el golden cambia y hay que justificarlo.

- **Viewport:** `wx = (x * 0.5 + 0.5) * width + x0` y
  `wy = (0.5 - y * 0.5) * height + y0` en f64, con ese orden exacto de
  evaluación (sin FMA). `z` pasa tal cual en `[0, 1]`.
- **Snapping:** 8 bits de subpíxel (`256` unidades/píxel), redondeo **half away
  from zero** (no half-even, no truncado) y clamp al guard band
  `±MAX_SUBPIXEL_COORD = ±2^26`. Un vértice con `x` o `y` no finito rechaza el
  triángulo entero.
- **Fill rule:** top-left. Para una arista `a → b`, `is_top_left(dx, dy) =
  (dy < 0) || (dy == 0 && dx > 0)` y el píxel se incluye cuando
  `e > 0 || (e == 0 && is_top_left)`. El ancla es el cuadrado 4×4 partido por la
  diagonal: 10 + 6 = 16 píxeles, sin solape.
- **Edge functions:** i64 exacto sobre subpíxeles; el guard band de 2^26
  mantiene `|edge| ≤ 2^55 < 2^63 - 1`, así que no hay overflow ni trap en
  `--dev`, `--release` ni `--release --guard`.
- **Profundidad:** ZO `[0, 1]`, `LessEqual` (`z == stored` pasa y escribe), clear
  a `1.0`, `depth_test == false` implica ni test ni escritura. Un `z` no finito
  se rechaza por píxel.
- **Interpolación:** afín en f64 con paréntesis explícitos
  (`((l0*a0) + (l1*a1)) + (l2*a2)`) y un atajo exacto cuando los tres atributos
  son iguales. Sin corrección de perspectiva hasta M4.
- **Color:** se rasteriza en lineal f32 y se guarda **codificado en sRGB** por la
  función única `srgb_encode`/`srgb_encode_u8` (alfa lineal), la misma que M8/M9
  reutilizan con el target lineal RGBA16F.
- **Hash por target:** el hash BLAKE3 del framebuffer es exacto en CPU nativo. Si
  `x86-64` y `aarch64` no coinciden, el golden se guarda por target (hash por
  target), nunca como un hash universal falso.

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
