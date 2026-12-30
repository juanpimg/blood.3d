# Informe de M3 · Rasterizador CPU de referencia y contrato `Renderer`

Rama `m3-cpu-raster`, worktree `/home/jp/Escritorio/Proyectos/cherry3d-m3`,
partiendo de `08bc3b3` (los briefs M1–M3 sobre `main`). Ocho commits, 43
ficheros, +5 259 / −20 líneas.

| Commit | Qué entrega |
|---|---|
| `a985a1f` | `m3(1)`: `mathdet` con `exp/log/pow/sin/cos`, `ulp_distance` y la tabla ULP |
| `f3f3c98` | `m3(2)`: el contrato backend-agnóstico `cherry3d.render` |
| `76cdc25` | `m3(3)`: `Framebuffer`, el encode sRGB y el rasterizador de referencia |
| `5f66339` | `m3(4)`: la capa `Renderer.Cpu`, el ciclo de frame y `CpuTape` |
| `21d1e9c` | `m3(5)`: la tabla ULP de la BRDF y el bench 640×360 / 10k |
| `4a0a5d8` | `m3(6)`: goldens de frame, hashes BLAKE3 y comparador de 1 LSB |
| `cb3acaf` | `m3(7)`: puertas, acta de calibración y docs de M3 |
| `77d0dda` | `m3`: layouts medidos y corrección del overhead de `Framebuffer` |

Estado final: `blood check`, `blood lint` (0 findings propios), `blood test`
(143 tests, 143 verdes) y `tools/ai-gates.sh no-gpu` en verde.

---

## 1 · `cherry3d.core.mathdet` (bloque 1)

**Entregado.** `pkg/cherry3d/core/mathdet.blood` implementa `exp`, `log`, `pow`,
`sin`, `cos` en f32 y `ulp_distance`. Reducción de rango en f64 (Cody-Waite de
tres partes para `pi/2`, `k*ln2` partido en dos), polinomios de Taylor con
coeficientes de factoriales exactos, escalado exacto por potencia de dos y
estrechamiento a f32 **una sola vez**. `pow(x, y) = exp(y·log|x|)` con el signo
resuelto aparte. Cero llamadas a `std.f32.{exp,ln,pow,sin,cos}` en la
implementación; los tests usan las f64 como oráculo.

**TDD.** RED: `blood test -k mathdet` dio `unbound_name: mathdet` en 7 puntos
(el módulo no existía). GREEN tras la implementación. Tres fallos reales
encontrados y corregidos por los tests, no por inspección:

1. El polinomio de `exp` saltaba el término `1/1!` (`exp(1) = 2.3408` en vez de
   `2.71828`); lo cazó `exp is within 2 ULP over its table domain`.
2. `sin(-0.0)` devolvía `+0`; lo cazó el test de bits exactos.
3. `ulp_distance(0.0, -0.0)` daba 1, no 0; lo cazó el test de ceros con signo.

**Números reales** (tabla en `docs/determinism.md`, barrido de 262 144 muestras
por función con oráculo f64):

| Función | Dominio | Max ULP medido | Techo |
|---|---|---:|---:|
| `exp` | `[-87, 88]` | 0 | 2 |
| `log` | `[2^-126, 3.4e38]` | 0 | 2 |
| `pow` | `x>0`, `y ∈ [-16,16]` | 0 | 4 |
| `sin` | `[-2π, 2π]` | 0 | 2 |
| `cos` | `[-2π, 2π]` | 0 | 2 |

El barrido tiene señal propia: afirma que `ulp_distance` ve una perturbación de
tres bits, así que un bucle vacío no puede pasar.

---

## 2 · Contrato `cherry3d.render` (bloque 2)

**Entregado.** `target.blood` (`RenderTarget`, `Viewport`, `ReadRect`,
`LoadOp`, `StoreOp`, `ClearValue`, constantes), `frame.blood` (`Frame`,
`EncodedFrame`, `Submitted` lineales, `FrameDesc`, `PassDesc`, `service
Renderer`), `stats.blood` (`PassStats`, `FrameStats`) y `error.blood`
(`RenderError` con las 14 variantes). Sin dependencias de host: no nombra
`render.cpu`, `gpu`, `std.sys` ni `ui`.

**Verificado antes de escribirlo:** un `layer` de un paquete puede extender un
servicio de otro (`layer pa.Thing.Impl(): pa.Thing, Tape` en un paquete
separado compila y se provee), que es la desviación (a) del brief.

**TDD.** RED: `blood test pkg/cherry3d/render` rechazó 15 definiciones por
`unbound_name` de todos los tipos. GREEN: 15/15.

**Layouts medidos** (`std.mem.size_of`, pineados en test): `Frame`,
`EncodedFrame`, `Submitted` = **8 B**; `Viewport`, `ReadRect` = **16 B**;
`ClearValue` = **20 B**; `RenderTarget` = **20 B** (techo 32); `PassDesc` =
**60 B** (techo 64).

**Códigos C3D:** `C3D-0010`..`C3D-0023`, consecutivos desde donde M1 dejó el
registro (`C3D-0009`), con fila en `docs/errors.md` y test que afirma cada uno.
`tools/check-c3d.sh` en verde con 18 códigos registrados y emitidos.

---

## 3 · `cherry3d.render.cpu`: framebuffer, sRGB y rasterizador (bloque 3)

**Entregado.** `framebuffer.blood` (`ColorBuffer`, `DepthBuffer`,
`Framebuffer`), `color.blood` (la función única de sRGB), `shade.blood`
(`Fragment`, `shade_fragment`) y `raster.blood` (viewport, snapping, edge
functions i64, fill rule top-left, depth `LessEqual`, interpolación afín).

**TDD y hallazgos reales.** RED inicial por tipos ausentes. Los tests
encontraron dos bugs de verdad en el rasterizador:

1. **El paso incremental de los edges era por unidad de subpíxel, no por
   píxel.** El ancla 4×4 daba 4 píxeles en vez de 10 (`####` en la primera fila
   y nada más). Arreglado a `e -= dy * 256`; sigue siendo exacto porque
   `|dy·256| ≤ 2^35` y `|e| ≤ 2^55`.
2. **`srgb_encode(1.0)` daba `0.99999994`**, un ULP por debajo de 1. Es la
   fórmula del estándar en f32; el test ahora afirma el ULP y el código de 8
   bits, que sí es exacto (255). `srgb_encode_u8(0.18) = 118` (mi primer valor a
   ojo, 124, era erróneo: lo corrigió el cálculo con la curva real).

**Ancla del fill rule, verificada:** el cuadrado 4×4 partido por la diagonal da
**10 + 6 = 16**, y para los 16 píxeles `maskA + maskB == 1` exacto. Predicado
`is_top_left`: los cuatro casos del brief, incluido `(0,0) == false`.

**Tabla de `snap_subpixel`:** los 8 valores del brief exactos, más `0.499 →
128` y `0.497 → 127`, que fijan half-away-from-zero y no truncado.

**Propiedad de 10 000 triángulos** (`raster_property_tests.blood`, semilla
`0xB1D3_0003`): cada triángulo se parte en tres subtriángulos por su baricentro
y se exige `max(count) <= 1` y `(count[i] > 0) == mask_original[i]` sobre los
1024 píxeles del target 32×32. Green con 10 000 trials; el test afirma
`trials_run == 10_000`, y `skipped <= 10` para los casi planos. Coste: ~1,3 s.

**Profundidad monótona:** la tabla de 8 pasos del brief (clear, 1.0, 0.75,
0.25, 0.5 rechazado, 0.25 empatado que gana, 1.25 y −0.25 y NaN rechazados)
pasa exacta gracias al atajo de atributo constante.

**Guard band:** triángulo con vértices en `±1e30` no trapa, `clamped == true` y
cubierto > 0; la cota analítica `8·C² = 2^55` se afirma `< 2^56`.

**Layouts medidos:** `Vertex` = **28 B**, `Fragment` = **28 B**, `ScreenVertex`
= 40 B, `RasterState` = 20 B, `RasterStats` = 32 B.

**`@budget`:** `raster_no_alloc` y `shade_no_alloc` envuelven el mismo símbolo
público con los mismos tipos; el test compara el wrapper con una llamada directa
**byte a byte** y afirma 0 allocs y 0 copies.

---

## 4 · Capa `Renderer.Cpu` y ciclo de frame (bloque 4)

**Entregado.** `renderer.blood` con `CpuState` en `Shared<Mutex<...>>` dentro
del `provide` scope (mismo patrón que `Gpu.Sim`, sin globales), las transiciones
del estado lineal, el servicio `CpuTape` y la capa
`cherry3d.render.Renderer.Cpu`.

**TDD.** RED: 22 definiciones rechazadas por `unbound_name` de `CpuTape`.
GREEN: 20 tests de frame.

**Semántica cubierta:** un pass y dos passes con índices 0/1; segundo
`begin_pass` → `C3D-0012` y `finish` → `C3D-0011` con `live_frames() == 0`;
`abort` sobre envenenado → 0 vivos y 1 target en el pool; `end_pass` sin pass →
`C3D-0013`; primer pass `Load` → `C3D-0019`; `Discard` y readback →
`C3D-0023`; target 0×0 / `MAX_TARGET_DIM+1` / `samples = 2` → `C3D-0014`, id 1 →
`C3D-0015`; otro target en el pass → `C3D-0017`; viewport fuera → `C3D-0016`;
`clear.depth = 1.5` y `−0.5` → `C3D-0018`; readback sin wait → `C3D-0022`, rect
fuera → `C3D-0020`, `dst` corto → `C3D-0021`; id forjado → `C3D-0010` con
`abort` que lo consume; dos scopes `provide` empiezan en id 1 sin frames.

**Cero allocs, medido y con contraprueba.** Tras 10 frames de warmup, **100
frames completos no mueven `std.perf.heap_allocs()` ni
`std.perf.buffer_copies()`**, y `pooled_targets()`/`pixel_bytes()` quedan
constantes. Para demostrar que el test tiene dientes, quité el reciclado de la
lista de passes (`spare_passes`): el test falló con **118 allocs frente a 18**,
y volvió a verde al restaurarlo.

**Tres decisiones de lenguaje documentadas en el código:**

- Las operaciones que fallan se envuelven en `try_*` (`Result`) porque el cuerpo
  de un `test` es raíz: un `?` temprano filtraría un token lineal y
  `live_frames() == 0` no podría detectarlo.
- El readback copia byte a byte dentro del mutex: pasar `mut dst` a
  `Framebuffer.read_pixels` desde dentro de `with_mutex` lo rechaza el techo de
  escape de callbacks (`block_expand`), y devolver un buffer propio asignaría
  en cada llamada. Un test fija que las dos rutas coinciden byte a byte.
- `finish`, `submit`, `abort`, `discard` y `present` liberan el frame en toda
  salida, incluida la de error, porque el token ya se consumió.

---

## 5 · BRDF y bench (bloque 5)

**BRDF.** `eval_brdf(n_dot_l, n_dot_v, roughness, f0)` con
`D_GGX · V_SmithGGXCorrelated · F_Schlick`, sin FMA. Tabla de **32 filas** con
los bits f32 congelados. **Max ULP medido: 4** (techo 4), en `f0 = 0.04`,
`roughness = 0.05`, vista casi frontal.

Hallazgo real: `n_dot_h²·(a²−1) + 1` en f32 pierde todos los dígitos
significativos de `a²` por cancelación cuando `a²` es pequeño (error de 32 045
ULP). Se reescribió algebraicamente igual, `(1 − n_dot_h²) + n_dot_h²·a²`, que
no cancela. También retiré una invariante que yo había supuesto y que es falsa
en este corte degenerado ("a grazing view is darker"): la sustituí por una que
sí se cumple (más liso = más energía en el pico).

**Bench `bench_raster_640x360_10k`.** 640×360, 10 000 triángulos de ~8 px con
semilla fija `0xB1D3_0010`, clear + raster por iteración, un hilo. El LCG usa
`wrapping_mul`/`wrapping_add` a propósito (Blood trapa en un multiply que
desborda, y un LCG está definido módulo 2^64). Medición con
`blood bench -k raster --samples 60`, gobernador `powersave`:

| Medición | Valor |
|---|---:|
| p50 | **11,67 ms/frame** |
| p95 | **12,20 ms/frame** (peor de tres corridas: 12,20 / 11,96 / 11,81) |
| p99 | **12,55 ms/frame** |
| allocs/iter | **0** |
| buffer copies/iter | **0** |
| heap/iter | **0 B** |
| checksum | 6 582 848 fragmentos |

Techo del hito: 33 ms. Margen ≈ 2,7×. `B-SW-640` y `B-SW-MEM` siguen
`provisional` (M5, otra escena).

---

## 6 · Goldens de frame (bloque 6)

**Entregado.** `pkg/cherry3d/testing/frame_golden.blood` (fixtures, hashes,
volcado y carga de PNG), `frame_golden_tests.blood`, y
`goldens/m3_triangle.png` (1 488 B) y `goldens/m3_cube.png` (176 B), ambos
RGBA8 lógico de 64×64.

**Hashes congelados** (BLAKE3 del **plano de color**, no del depth):

- `M3_TRIANGLE_HASH` = `59d722e4 2b70f71e 548d4407 b40252ac 9a7f33bc 9b47386c b0049e5d 0714fd5e`
- `M3_CUBE_HASH` = `911277cc be392312 102e7475 b93e801b 85c7a690 893b9ed3 6fd8a236 267de992`

**Revisión visual antes de congelar:** decodifiqué los dos PNG a mano (inflate +
filtros PNG) y los pinté en ASCII; el triángulo es un triángulo con el degradado
de sus tres colores y el cubo es un cubo con la cara lejana detrás de la
cercana.

**TDD y contrapruebas reales:**

- **100 ejecuciones por fixture** dan el mismo hash.
- **Mismo hash en `--dev`, `--release` y `--release --guard`** (13/13 en los tres).
- **El PNG versionado es byte a byte el que emite `Golden.to_png`** (re-codifica
  y compara los bytes con el fichero).
- **Contraprueba de mutación:** cambié un dígito de la constante del encode sRGB
  (`0.055 → 0.0551`) y **tres tests de golden fallaron**
  (`max_delta = 1`); restaurado, verde otra vez. El golden no es decorativo.
- **Comparador de 1 LSB:** acepta 1 LSB en 1 y en 10 de 10 000 píxeles (el
  umbral exacto), rechaza 12 de 10 000 y rechaza 2 LSB en un píxel.

---

## 7 · Puertas, presupuestos y docs (bloque 7)

- `tools/ai-gates.sh goldens` ejecuta los goldens en `--dev`, `--release` y
  `--release --guard` (antes solo `--dev`); `no-gpu` reutiliza los tres pasos y
  añade `check-docs.sh`, la suite completa y `no-mutable-globals.sh`.
- `tools/ai-gates.sh no-gpu`: **verde**, ~8,5 s.
- `B-ALLOC-HOT` pasa a **`.Calibrado`** con medición 0/0, acta en
  `bench/calibration.md`. El test de presupuestos ahora afirma exactamente una
  fila calibrada (antes exigía 42 provisionales).
- `docs/determinism.md`: tabla ULP de `mathdet` y las reglas fijadas del
  rasterizador (viewport, snapping, fill, edges, depth, interpolación, color,
  hash por target).
- `docs/layouts.md`: 11 filas nuevas de M3 con los **tamaños medidos**.
- `docs/errors.md`: 14 filas de `RenderError`.
- `docs/packages.md` regenerado; `tools/gen-packages.sh --check` sin diff.
- `AGENTS.md` raíz actualizado (mapa y tabla de paquetes con `render` y
  `render.cpu`), 203 líneas; `AGENTS.md` nuevos de `render` y `render.cpu` (≤ 200
  líneas); actualizados los de `core` y `testing`.
- Gate de tamaño ejecutado: `dist/wasm-smoke.wasm` brotli = **5 802 B** de
  51 200 (provisional); `render.cpu` no entra en el bundle mínimo.
- `tools/parity/check.sh`: 313 familias (71/87/97/58), sin cambio.

---

## 8 · Desviaciones del brief

1. **El readback no delega en `Framebuffer.read_pixels`.** Lo impide el techo de
   escape de callbacks de `with_mutex` (`block_expand`) al pasar `mut dst`
   desde dentro del closure. `state_read_pixels` copia fila a fila con el mismo
   orden y empaquetado, y un test compara las dos rutas byte a byte. Un buffer
   propio habría asignado en cada readback y roto `B-ALLOC-HOT`.
2. **La tabla de la BRDF tiene 32 filas con una rejilla elegida por mí, no las
   150 combinaciones completas** de `5 × 5 × 3 × 2` que sugiere el brief. La
   tabla cubre 27 combinaciones de la rejilla `3×3×3` a `f0 = 0.04` más 5 filas
   a `f0 = 1.0`; el test separado barre las 150 y exige que todas sean finitas y
   no negativas. El brief fija "32 filas" y "cada fila guarda los bits", y eso
   se cumple; lo que no hice fue congelar 150.
3. **`eval_brdf` no usa `pow` para el término de Fresnel.** En este corte
   `voh = 1`, así que `(1 − voh)⁵` es 0 y escribirlo con `mathdet.pow` sería un
   gasto sin efecto. La forma del polinomio está escrita explícitamente para que
   M9 la sustituya por la real.
4. **`ScreenVertex` ocupa 40 B, no 32.** El brief no fija su tamaño (solo
   `Vertex ≤ 32` y `Fragment ≤ 32`); es un valor intermedio. El test afirma 40 y
   el techo 48.
5. **`eval_brdf` se reescribió algebraicamente** para no cancelar en f32 (ver
   §5). Los bits congelados se generaron con el oráculo f64 sobre la fórmula
   canónica, así que la tabla sigue midiendo la fórmula del brief.
6. **`blood-lint.json` gana `lex_stutter_type`** (igual que M2), porque el
   contrato fija `RenderTarget`. 0.0.19 solo lee el config de la raíz, así que el
   waiver es del workspace; está documentado en `pkg/cherry3d/render/AGENTS.md`.
7. **`Framebuffer` overhead: 64 B.** Mi primer valor (56 B) era una estimación;
   el test lo desmintió y corregí docs y test a 64 B.

---

## 9 · Deuda declarada

- **Carril wasm de ejecución (Q-12):** el comparador de 1 LSB se entrega y se
  prueba con casos sintéticos, pero no hay píxeles wasm reales. El hash BLAKE3
  es exacto en CPU nativo; si `aarch64` difiere, el golden se guardará por
  target (política ya escrita, sin golden aarch64 todavía).
- **Clipping, perspectiva, culling, texturas, blending, orden de lista, MSAA,
  SSAA, SIMD y GPU** quedan fuera por brief (M4/M5/M7/M8). `render.cpu` dibuja
  un triángulo en NDC; M4 conecta `RenderList`/`DrawItem`.
- **`blood bench --compare` sigue sin comparar** (deuda de M0, no la toco):
  `B-BENCH` no se recalibra. Los números de M3 se publican con
  `blood bench -k raster` directo, como el brief pide.
- **El gobernador está en `powersave`, no en `performance`:** no hay `sudo` sin
  contraseña en esta máquina. El número publicado (p95 12,20 ms) es el peor de
  tres corridas y aun así está 2,7× por debajo del techo, así que el presupuesto
  no depende de cambiarlo. Queda anotado en el acta.
- **`B-SW-640` (100 000 triángulos) y `B-SW-MEM` (32 MiB) no se extrapolan** de
  la escena de M3: siguen `provisional` hasta M5 con su propia escena.
- **Sin `draw` en el contrato:** el brief lo deja para M4; el rasterizador se
  prueba sobre `Framebuffer` y `FrameStats.draws/triangles` quedan a 0, como el
  brief manda.
- **`docs/history/briefs` no está en el mapa del `AGENTS.md` raíz** porque es material de
  los milestones en curso; no lo moví.

---

## 10 · Cómo reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd /home/jp/Escritorio/Proyectos/cherry3d-m3

blood check && blood test && blood lint
tools/ai-gates.sh no-gpu
tools/gen-packages.sh --check
tools/parity/check.sh

blood test pkg/cherry3d/render/cpu                      # 57 tests
blood test pkg/cherry3d/render/cpu -k watertight        # 10 000 triángulos
blood test pkg/cherry3d/render/cpu -k frame             # ciclo y 0 allocs
blood test pkg/cherry3d/testing -k golden               # goldens (3 modos)
blood bench -k raster --samples 60                     # B-SW-640 provisional
```
