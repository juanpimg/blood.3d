# cherry3d vs three.js — mediciones

> **Estado del acta:** las secciones «GPU real», «WebGPU no es medible en esta
> máquina» y «Lo que todavía NO está comparado» son actas históricas de distintas
> máquinas/fechas y se conservan con ese fin; el estado vigente de cobertura,
> adaptador y píxeles igualados es el de la sección superior «Comparativa en GPU
> real (Intel Iris Xe, 2026-12-24)». Los comandos reproducibles actuales son
> `bench/browser/compare-current.sh` y `tools/measure-gpu-budgets.sh`.

Comparaciones **medidas**, con el comando exacto al lado. Nada aquí es una
estimación: si una fila no tiene comando, no entra.

## Integración web-1 · medición en reposo (2026-12-30, GPU real)

Acta nueva de la integración `integration/web-1` (Blood 0.0.26 + batería
three.js + runtime wasm/glTF/PBR). No se reescriben las secciones históricas.
Comandos reproducibles: `bench/browser/suite.sh` y
`node js/web/test/bench-three.mjs`; Chrome `google-chrome-stable --headless=new
--use-angle=gl --ignore-gpu-blocklist` con perfil nuevo en `/tmp/opencode`, sin
tocar el Chrome del usuario. **Adaptador:** `ANGLE (Intel, Mesa Intel(R)
Iris(R) Xe Graphics (ADL GT2), OpenGL ES 3.2)` · **three.js:** r188 ·
**resolución:** 640×360 (batería) y 512×512 (runtime) · **loadavg 1 min al
arrancar:** suite #1 **1,56**, suite #2 **1,00**, glTF pequeño **2,01** (en
reposo 1,49 justo antes), glTF grande **1,30**, runtime **1,20**. Todas las
cargas se conservan (0 descartadas); los crudos están en
[`raw-integra-run1.json`](browser/out/threejs-suite/raw-integra-run1.json),
[`raw-integra-run2.json`](browser/out/threejs-suite/raw-integra-run2.json),
[`raw-integra-gltf20-small.json`](browser/out/threejs-suite/raw-integra-gltf20-small.json),
[`raw-integra-gltf20-large.json`](browser/out/threejs-suite/raw-integra-gltf20-large.json)
y [`raw-integra-runtime.json`](browser/out/threejs-suite/raw-integra-runtime.json);
`raw.json` es la última ejecución completa (suite #2).

### Batería completa cherry3d vs three.js r188 (suite #2)

Mismo método que la sección anterior: 5 cargas × 5 lotes por escenario,
`gl.finish()` + `readPixels(1,1)` por lote en ambos motores, calentamiento
simétrico de 800 ms, orden alterno y fase fija para píxeles. `ratio` =
más lento / más rápido (>1 gana cherry3d).

| Escenario | cherry3d ms (mediana · rango) | three.js ms (mediana · rango) | ratio | gana | draws c/t | píxeles exactos (Δ medio) |
|---|---:|---:|---:|---|---|---:|
| `many_static_400` | 0.2410 · 0.212–0.436 | 0.4361 · 0.347–0.524 | 1.810× | cherry3d | 400/400 | 100.000 % (0.0000) |
| `many_translate_400` | 0.2475 · 0.210–0.279 | 0.4282 · 0.420–0.442 | 1.730× | cherry3d | 400/400 | 100.000 % (0.0000) |
| `many_rotate_400` | 0.3154 · 0.263–0.407 | 0.6750 · 0.659–0.742 | 2.140× | cherry3d | 400/400 | 99.996 % (0.0000) |
| `many_static_2000` | 1.4667 · 1.240–2.100 | 5.4333 · 2.189–5.900 | 3.704× | cherry3d | 2000/2000 | 100.000 % (0.0000) |
| `many_translate_2000` | 1.5333 · 1.450–2.240 | 2.8800 · 2.575–6.233 | 1.878× | cherry3d | 2000/2000 | 100.000 % (0.0000) |
| `many_rotate_2000` | 2.0667 · 1.850–2.500 | 4.1667 · 3.467–5.917 | 2.016× | cherry3d | 2000/2000 | 99.998 % (0.0000) |
| `many_static_10000` | 4.0500 · 3.800–4.650 | 12.2000 · 11.700–13.000 | 3.012× | cherry3d | 10000/10000 | 100.000 % (0.0000) |
| `many_translate_10000` | 4.3000 · 3.950–4.300 | 12.6000 · 12.400–13.400 | 2.930× | cherry3d | 10000/10000 | 99.999 % (0.0000) |
| `many_rotate_10000` | 5.7000 · 5.400–6.000 | 19.3000 · 18.400–19.700 | 3.386× | cherry3d | 10000/10000 | 99.959 % (0.0001) |
| `instanced_1000` | 0.1400 · 0.115–0.190 | 0.1700 · 0.133–0.242 | 1.214× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `instanced_10000` | 0.2850 · 0.278–0.341 | 0.3750 · 0.350–0.428 | 1.316× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `instanced_100000` | 2.9200 · 2.700–3.060 | 3.7400 · 3.660–3.840 | 1.281× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `shadow_directional_900` | 0.1200 · 0.107–0.150 | 0.2300 · 0.198–0.282 | 1.917× | cherry3d | 2/2 | 93.087 % (1.3702) |
| `gltf_textured_first_frame` | 0.0900 · 0.075–0.100 | 0.0975 · 0.087–0.117 | 1.083× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `pbr_12_materials` | 1.4250 · 1.133–2.783 | 1.7833 · 1.617–3.433 | 1.251× | cherry3d | 23/23 | 95.248 % (0.0398) |

Repetibilidad entre las dos ejecuciones completas (ratio `cherry3d / three.js`):

| Escenario | suite #1 | suite #2 |
|---|---:|---:|
| `many_static_400` | 1.461 | 1.810 |
| `many_translate_400` | 1.419 | 1.730 |
| `many_rotate_400` | 1.852 | 2.140 |
| `many_static_2000` | 1.824 | 3.704 |
| `many_translate_2000` | 2.260 | 1.878 |
| `many_rotate_2000` | 2.255 | 2.016 |
| `many_static_10000` | 3.061 | 3.012 |
| `many_translate_10000` | 2.559 | 2.930 |
| `many_rotate_10000` | 3.169 | 3.386 |
| `instanced_1000` | 1.034 | 1.214 |
| `instanced_10000` | 1.270 | 1.316 |
| `instanced_100000` | 1.248 | 1.281 |
| `shadow_directional_900` | 1.952 | 1.917 |
| `gltf_textured_first_frame` | 1.050 | 1.083 |
| `pbr_12_materials` | 1.271 | 1.251 |

No hay derrotas en la batería completa. Quedan dos empates/márgenes <5 %:
`instanced_1000` en suite #1 (3,4 % a favor de cherry3d) y el frame
estacionario de `gltf_textured_first_frame` (1,05–1,08×, ~5–8 %). El resto
gana cherry3d con 1,21–3,70×. Brotli de lo que descarga cada escena:
`web-many.wasm` 11 573 B, `web-instanced.wasm` 9 850 B, `web-shadow.wasm`
12 260 B, `web-gltf.wasm` 42 609 B, host compartido 24 189 B, frente a
292 633 B de three.js core y 325 457 B con `GLTFLoader`.

### Carga glTF en frío (20 cargas por motor, sin descartes)

`SUITE_LOADS=20 SUITE_ROUNDS=5 SUITE_WARMUP=100
SUITE_ONLY=gltf_textured_first_frame` con `grid.glb` (15 088 B) y
`/tmp/opencode/large.glb` (6 356 272 B, 99 846 vértices, PNG 512²). Cada carga
mide contexto WebGL + instanciación/setup, copia del GLB (prefetch fuera del
cronómetro), parseo/decode + subida, imagen/textura, compilación de shaders y
primer draw + `gl.finish()` + `readPixels(1,1)`. Mediana [min–max] de 20
cargas; ratio emparejada por carga entre corchetes.

| GLB | Motor | Sin arranque de módulos (ms) | Con arranque de módulos (ms) | Frame estacionario (ms) |
|---|---|---:|---:|---:|
| pequeño | cherry3d | 10,70 [9,2–33,9] | **12,50** (+ wasm fetch 0,9 + compile 0,9) | 0,1075 |
| pequeño | three.js r188 | 13,45 [10,1–45,0] | **19,35** (+ `GLTFLoader` import 5,9) | 0,1125 |
| grande | cherry3d | 101,35 [97,8–153,9] | **103,55** (+ wasm fetch 1,4 + compile 0,8) | 73,20 |
| grande | three.js r188 | 123,00 [115,6–144,7] | **128,00** (+ `GLTFLoader` import 5,0) | 89,05 |

Ratios cherry3d/three.js: pequeño sin/con módulos **0,796 / 0,646** (ratio
emparejada 0,774 [0,453–1,183]); grande sin/con módulos **0,824 / 0,809**
(ratio emparejada 0,842 [0,765–1,106]). cherry3d gana la carga fría en ambos
tamaños, con y sin arranque de módulos, y el frame estacionario (1,047×
pequeño, 1,217× grande). La cifra «con arranque» suma el fetch+compile de
`web-gltf.wasm` a cherry3d y el `import()` dinámico de `GLTFLoader` a three.js;
el módulo ES estático de three.js (`three.module.min.js` + `three.core.js`,
292 633 B brotli) ya está cargado antes del cronómetro, igual que el módulo
wasm se compila una vez fuera de las cargas, así que la cifra de three.js es
conservadora a su favor. 20/20 cargas válidas por motor y GLB, sin descartes.

### Fox y DamagedHelmet del runtime (`js/web`, wasm)

`node js/web/test/bench-three.mjs --three /tmp/opencode/three-runtime
--loader-dir /tmp/opencode/three-addons --repo . --frames 20 --rounds 5
--json`: misma escena, cámara, luz direccional con sombra PCF y HDRI
`studio_small_09_1k.hdr`, 512×512, 5 rondas alternas de 20 frames, un
`readPixels(1,1)` por lote. Mediana de las 5 cargas (ms/frame):

| Modelo | cherry3d | three.js r188 | ratio (three/cherry) | resultado |
|---|---:|---:|---:|---|
| `Fox.glb` | **0,175** | 0,235 | 1,34× | gana cherry3d |
| `DamagedHelmet.glb` | 0,475 | **0,455** | 0,96× | three.js 4,2 % más rápido (empate <5 %) |

Cargas crudas: Fox cherry `[0,175, 0,175, 0,160, 0,170, 0,285]` vs three
`[0,245, 0,235, 0,250, 0,205, 0,230]`; DamagedHelmet cherry `[0,475, 0,535,
0,470, 0,390, 0,490]` vs three `[0,485, 0,610, 0,455, 0,395, 0,380]`.

## Carta de 12 materiales PBR · comparación perceptual (2026-12-25)

Misma carta `c3d-mat-v1` (12 esferas, 640×360, cámara/luces/HDRI/fondo/cadena de
color igualados) en **three.js r188** (`MeshPhysicalMaterial` + PMREM) y
**cherry3d WebGL2 L8a** (12 draws con los descriptores GLSL de
`pkg/cherry3d/host.web.gl/pbr.blood`), sobre la misma GPU Intel Iris Xe / Mesa:

| PSNR | SSIM 8×8 | ΔE CIE76 medio | ΔE p95 | C9 (`ΔE<2, SSIM>0,97, PSNR≥30 dB`) |
|---:|---:|---:|---:|---|
| **55,833 dB** | **0,999985** | **0,0957** | **0,7601** | **resuelta** (`ok: true`, dos capturas idénticas) |

Antes de la corrección: 14,717 dB / 0,948532 / 12,2419 / 52,2723 (`ok: false`).
Se corrigieron el empaquetado std140 del `LightBlock`, la rugosidad duplicada
sin ORM, el BRDF/IBL completo a r188 (GGX Smith-correlated, multiscatter, LUT
DFG exacta, PMREM GGX, clearcoat/sheen/transmisión/anisotropía/emisivo) y la
convención X del cubemap PMREM de r188; la presentación es RGBA8 sRGB con
`RGBA16F` solo offscreen para el búfer de transmisión (sin banda).

Capturas y heatmap: [`three.png`](out/material-chart/three.png),
[`blood.png`](out/material-chart/blood.png), [`diff.png`](out/material-chart/diff.png),
[`side-by-side.png`](out/material-chart/side-by-side.png). Acta completa,
comandos, per-material y causas raíz en
[`bench/calibration.md`](calibration.md) (secciones «Comparación perceptual real
de la carta de 12 materiales PBR» y «Resolución de la deuda perceptual»).
Reproducible con `python3 bench/compare-material-chart.py --capture`.

## Paridad perceptual CPU↔GPU del showcase (C9 · cerrada en 12A, 2026-12-26)

Frente a los goldens CPU 8B (`post: neutral`, OETF única), los 5 frames de
anclaje superan el umbral intacto **≥ 30 dB y SSIM global ≥ 0,95** en **ambos**
backends GPU reales: WebGL2 **34,93 / 0,977** (f0), **36,97 / 0,995** (f180),
**34,94 / 0,990** (f405), **32,36 / 0,976** (f540), **33,74 / 0,981** (f870);
WebGPU **34,86 / 0,976**, **37,73 / 0,996**, **34,60 / 0,989**, **32,26 / 0,974**,
**33,76 / 0,981**. Rendidos completos de **900 frames GPU** (30,000000 s, h264
1080×1920 + AAC, `gpu_error: null`), `verify_artifact ok: true` policy
`gpu-perceptual` con **0 mismatches** en `[0, 450, 899]` y `ffprobe` 900 frames
en ambos backends; las 5 anclas extraídas del farm reproducen las métricas.
La carta C9 PBR frente a three.js r188 de arriba sigue intacta (55,833 dB /
0,999985 / ΔE 0,0957). Actas, causas y evidencia en
[`calibration.md`](calibration.md) (Ola 12) y [`docs/state.md`](../docs/state.md).


## Comparativa en GPU real (Intel Iris Xe, 2026-12-24)

Corrección importante: el hardware de esta máquina **sí tiene GPU real**
(Intel Iris Xe + NVIDIA RTX 4060, `/dev/dri/card1`, Vulkan). Las mediciones
anteriores usaban `--enable-unsafe-swiftshader` y forzaban software; con
`--ignore-gpu-blocklist --use-gl=angle --use-angle=gl --enable-unsafe-webgpu
--enable-features=Vulkan`, Chrome headless usa WebGL2 sobre Mesa Iris Xe
(`ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL ES 3.2)`)
y expone adaptador WebGPU.

Mismo `grid.glb`, misma cámara (`cam.js`), 640x360, 30 frames:

| Motor | p50 | p95 | Draws | Píxeles | GPU |
|---|---:|---:|---:|---:|---|
| **cherry3d** | **0,80 ms** | 1,00 ms | **1** | **58 344** | Iris Xe / Mesa |
| three.js r188 | 1,50 ms | 1,90 ms | 300 | **58 344** | Iris Xe / Mesa |

**cherry3d es un ~47 % más rápido en GPU real** con cobertura idéntica, y un
~35 % más rápido en SwiftShader. Reproducible con
`bench/browser/compare-current.sh` añadiendo las banderas anteriores.


### Corrección de auditoría: la comparativa «texturizada» no muestreaba textura

La auditoría de `bench/browser/gl-host.js` encontró que `INSTANCED_FS` había
perdido `sampler2D base_map` / `use_map` al reescribir el host en M7/M11:
`gl_draw_stashed` llamaba `getUniformLocation(..., 'use_map')` → `null`, así que
cherry3d dibujaba **albedo plano** mientras three.js sí aplicaba el mapa.
`lit_pixels` solo mide cobertura, no color, por lo que no detectó el fallo.

Corregido el shader (vuelve a muestrear `base_map`) y verificado con capturas
de ambas páginas en Iris Xe: **85,4 % de píxeles dentro de 24/255**, media RGB
cherry3d `[21,1, 18,1, 21,8]` frente a three.js `[23,9, 20,0, 22,3]`. No son
idénticos (Lambert vs PBR + tone mapping de three.js), pero ahora la textura
realmente se aplica en los dos motores. Tras el arreglo y el caché de
`getUniformLocation`, cherry3d mide **0,60–0,70 ms** en GPU real.

Además se corrigió un desajuste de `layout(location)` entre `VERT_LIT`/
`VERT_SHADOW` y `gl_bind_instanced` (las columnas de la matriz de instancia
estaban desplazadas y se perdía la traslación en `web-shadow`), y se ajustó
`compare-current.sh` para usar por defecto las banderas de GPU real en vez de
SwiftShader.

Replay WebGPU real de `grid.glb` (`bench/browser/webgpu-replay.html`) sobre
**NVIDIA RTX 4060**: 302 instancias, 1 draw, 1 pass, 1 pipeline, p50 **0,10 ms**
/ p95 **0,80 ms**, 957 776 B de recursos GPU. El gate de píxeles se toma del
mismo `grid.glb` renderizado en WebGL2 (58 344 píxeles en ambos motores),
porque `mapAsync` sobre el canvas WebGPU falla en este driver headless.

Sonda de presupuestos GPU (`gpu-budgets.html` sobre el mismo adaptador):
`B-FRAME-GPU-WEBGL2` p50 0,60 / p95 1,10 ms, `B-DRAW-WEBGL2` 1 draw,
`B-PASSES` 1, `B-DRAW-WEBGPU` 1, `B-PIPELINE-COLD` 77 ms (supera el techo
provisional de 50 ms; requiere acta antes de promover).
## Comparativa válida sobre `main` actual (M26, 2026-12-24)

Reconstruida sobre `origin/main` (`80e83a7`) con `grid.glb` (300 cubos, textura
PNG embebida), **la misma view-projection** (`bench/browser/cam.js`) y la misma
puerta `lit_pixels` en las dos páginas, 640x360, 30 frames tras 5 de warmup,
SwiftShader WebGL2. three.js es r188 (`ef8cc643`), sin ficheros vendidos en el
repo: el arnés descarga los módulos a `/tmp` con `bench/browser/compare-current.sh`.

| Pasada | Motor | p50 | p95 | Draws | Píxeles | ns/píxel |
|---|---|---:|---:|---:|---:|---:|
| 1 | **cherry3d** | **2,40 ms** | 2,70 ms | **1** | **58 362** | 41,1 |
| 1 | three.js r188 | 3,80 ms | 4,40 ms | 300 | **58 362** | 65,1 |
| 2 | **cherry3d** | **2,50 ms** | 2,80 ms | **1** | **58 362** | 42,8 |
| 2 | three.js r188 | 3,60 ms | 4,20 ms | 300 | **58 362** | 61,7 |

**cherry3d es un ~35 % más rápido en las dos pasadas** con cobertura idéntica y
1 draw frente a 300. Es la primera comparación válida del motor posterior a
M5/M13; las filas de abajo son históricas y se conservan con sus advertencias.

El `web-gltf.wasm` de esa medición M26 pesaba **91 798 B brotli** (incluye el
servicio `Gl` completo de M7/M11), por encima de los 76 116 B de
`three.module.min.js` r188; es un acta histórica de Blood 0.0.19. Con la
toolchain pinneada 0.0.23 (Ola 11), `tools/size-check.sh dist/web-gltf.wasm`
mide **40 554 B brotli** y `dist/wasm-smoke.wasm` **5 718 B brotli**. Ambas
cifras históricas quedan registradas en `bench/calibration.md`.


## El precio de las texturas (medido hoy)

Añadir el decode de imágenes al loader glTF sube el wasm del ejemplo:

| Artefacto | crudo | brotli |
|---|---:|---:|
| `web-gltf.wasm` sin texturas | ~233 KB | — |
| `web-gltf.wasm` con `pkg/image` | 1 050 728 B | 292 181 B |
| **`web-gltf.wasm` con la textura y sin decoder** | **290 526 B** | **72 274 B** |

Y el motor de referencia:

| Artefacto | brotli |
|---|---:|
| `three.module.min.js` r188 | 76 116 B |
| cherry3d (core + escena + GPU + **decodificadores de imagen**) | 292 181 B |

Es decir: **con el decoder dentro, cherry3d dejaba de ganar en tamaño** (292 KB
frente a 76 KB).

**Arreglado sacando el decoder del wasm.** El loader entrega ahora
`ImageBytes` (los bytes PNG tal cual) y **el navegador decodifica** con su
propio `createImageBitmap`. Resultado: el wasm vuelve a **72 274 B brotli**,
por debajo de los 76 116 B de three.js, y sigue mostrando la textura.

Es la misma decisión que toma three.js: no lleva un decoder, usa el del
navegador. Los hosts nativos decodificarán offline o enlazarán `pkg/image`
ellos mismos, que es lo que dice M16 para los formatos por paquete.

## Tamaño del motor

| Artefacto | Crudo | Brotli | Qué incluye |
|---|---:|---:|---|
| three.js r188 (`three.module.min.js`, jsDelivr) | 401 053 B | **76 116 B** | Todo el motor, sin rasterizador software |
| cherry3d `core-probe.wasm` | 117 480 B | **35 536 B** | core + escena + geometría + materiales + recursos + contrato de render + **rasterizador CPU completo** |

**Resultado: cherry3d es 2,14× más pequeño en brotli** (35 536 B frente a
76 116 B) y además incluye un rasterizador software determinista que three.js
no tiene: three.js sin GPU no dibuja nada.

### Cómo reproducirlo

```sh
# three.js
curl -sL -o /tmp/three.min.js "https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.min.js"
stat -c%s /tmp/three.min.js                      # 401053
brotli -q 11 -c /tmp/three.min.js | wc -c        # 76116

# cherry3d
export PATH="$HOME/.blood/bin:$PATH"
blood build core_probe.main --release --target wasm32-unknown-unknown -o dist/core-probe.wasm
stat -c%s dist/core-probe.wasm                   # 117480
brotli -q 11 -c dist/core-probe.wasm | wc -c     # 35536
```

`examples/core-probe` no es un "hello world": construye una escena, una caja,
un material, una cámara, culla, ordena la lista y renderiza un frame completo
comprobando que hay fragmentos y píxeles no negros. Es el mínimo que ejercita
M0–M4 entero.

## ms/frame en navegador — la misma escena en los dos motores

Escena idéntica: un cubo de 1 m sobre un plano de 12 m, una luz direccional,
ambiente bajo, cámara en `(4.5, 3.4, 5.5)` mirando a `(0, 0.7, 0)`, 640x360,
fondo `#0d0f17`. **2 draw calls y 14 triángulos** en ambos.

| Motor | Cómo renderiza | p50 | p95 | Draw calls |
|---|---|---:|---:|---:|
| three.js r188 | WebGL2 sobre **SwiftShader** (software, headless) | **1,30 ms** | 1,80 ms | 2 |
| cherry3d | Rasterizador **CPU** propio, un hilo | **32,39 ms** | 32,55 ms | 2 |

**three.js es ~24× más rápido en esta configuración.** Es el resultado medido y
no se maquilla: SwiftShader es un rasterizador vectorizado y multihilo muy
optimizado, y cherry3d todavía no tiene backend GPU. La distancia a cerrar es
esta, no la que yo quisiera.

### Metodología

three.js: `bench/browser/three-bench.html`, 10 frames de calentamiento y 120
medidos, `performance.now()` alrededor de `render()` seguido de `gl.finish()` y
un `readPixels` de un píxel —sin ese readback el driver difiere los comandos y
el número sale falso (se midió: 0,045 ms con solo `finish()`).

```sh
cd bench/browser
python3 serve.py &                      # sirve y registra el resultado
google-chrome-stable --headless=new --no-sandbox \
  --enable-unsafe-swiftshader --window-size=640,360 \
  --user-data-dir=/tmp/three-prof \
  "http://127.0.0.1:8792/three-bench.html"
cat result.json
```

cherry3d: `blood bench -k cube_floor`, el `bench_cube_floor_640` de
`bench/benchmarks.blood`, que construye esa misma escena y la renderiza con el
pipeline CPU.

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood bench -k cube_floor
```

Hardware: la misma máquina de `bench/HARDWARE.md`; en el navegador el
rastrerizado lo hace SwiftShader (Vulkan 1.3, Subzero), no la RTX 4060, porque
el runner es headless. Con GPU real three.js sería aún más rápido: este número
es un **suelo**, no un techo, para la comparación.

## ms/frame en GPU — los dos motores sobre WebGL2

Misma escena, mismo navegador, **mismo driver (SwiftShader) en la misma
máquina**, mismo canvas de 640x360, **2 draw calls y 14 triángulos** en ambos.
Los dos cierran el frame con `gl.finish()` **y un `readPixels` de un píxel**,
sin el cual el driver difiere los comandos y la cifra es falsa.

| Motor | API | p50 | p95 | Draw calls | Triángulos |
|---|---|---:|---:|---:|---:|
| three.js r188 | WebGL2 | 1,30 ms | 1,90 ms | 2 | 14 |
| **cherry3d** | WebGL2 desde wasm | **0,20 ms** | 0,40 ms | 2 | 14 |

**cherry3d es 6,5× más rápido en este frame.** Reproducido en tres ejecuciones
independientes (p50 0,20 ms en las tres).

### Qué mide exactamente, y qué no

Mide el **coste por frame de CPU más la sincronización forzada**: emitir los
comandos, esperar al driver y leer un píxel. Ahí three.js paga su grafo de
escena en JavaScript (`updateMatrixWorld`, caché de estado de WebGL, diffing de
uniformes) y cherry3d paga un puñado de llamadas desde wasm con las matrices ya
calculadas.

Lo que **no** es: "cherry3d rasteriza más rápido". El rasterizado lo hace
SwiftShader en los dos casos y no se está midiendo por separado.

Salvedades honestas:

1. **La página de three.js anima el cubo** (`rotation.y += 0.01` por frame, una
   actualización de matriz); la de cherry3d manda matrices precalculadas. Es una
   asimetría real a favor de cherry3d de una matriz por frame.
2. El host JS **cachea programas y buffers por contenido**, porque Blood todavía
   no pasa ids de recurso: la gestión por frame vive en JavaScript, que es la
   deuda conocida de M7 (`GpuResources` ya la modela en Blood).
3. SwiftShader es software. Con GPU real cambiarían los absolutos; el reparto
   CPU/GPU también, y probablemente la ventaja se estreche al bajar el coste de
   sumisión de three.js.

### Reproducirlo

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd examples/web-scene
blood build --emit cdylib --release --target wasm32-unknown-unknown \
  -o ../../dist/web-scene.wasm
cd ../../bench/browser
cp ../../dist/web-scene.wasm .
python3 serve.py &
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --window-size=640,360 --user-data-dir=/tmp/bb \
  "http://127.0.0.1:8792/cherry3d-bench.html"
cat result.json          # cherry3d
# y la de three.js:
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --window-size=640,360 --user-data-dir=/tmp/tb \
  "http://127.0.0.1:8792/three-bench.html"
cat result.json          # three.js
```

## ms/frame con 900 objetos — la escena que mide gestión de recursos

900 cubos de 0,8 m en una rejilla de 30 columnas, tres albedos, una luz
direccional, cámara en `(18, 14, 22)`, 640x360. Geometría subida **una vez** y
reutilizada por todos los nodos; matrices por nodo; **culling de frustum activo
en los dos motores**.

Dos pasadas de cada uno, mismo Chrome y mismo driver:

| Motor | p50 (pasada 1) | p50 (pasada 2) | p95 | Draw calls |
|---|---:|---:|---:|---:|
| three.js r188 | **8,40 ms** | **8,00 ms** | 9,10 ms | 750 |
| cherry3d | 8,60 ms | 9,60 ms | 11,70 ms | 745 |

**three.js es un ~11 % más rápido a esta escala** (mediana 8,20 frente a 9,10
ms). No es paridad: es una derrota estrecha. Con 745 draws el coste lo domina el
rasterizado de SwiftShader y three.js sale algo mejor porque su estado de
pipeline está más pulido.

El detalle que explica las cifras: **`cherry3d` emite 745 draws y three.js 750**
—cada motor culla lo suyo y coinciden en 5 objetos de 900—, y `cherry3d` manda
10 800 triángulos frente a 9 000 porque three.js comparte el `BoxGeometry` y su
`info.render.triangles` cuenta instancias de otra forma. Es una diferencia de
contabilidad, no de trabajo.

### Lo que esto corrige de la medición anterior

Con **2 draws** cherry3d ganaba 6,5× (0,20 vs 1,30 ms). Con **745 draws** pierde
un 11 %. La lectura honesta: aquella victoria medía el coste de *sumisión* de
comandos por frame —donde three.js paga su grafo de escena en JavaScript y
cherry3d no— y **no** un rasterizado más rápido. Cuando el frame tiene trabajo
real de GPU, esa ventaja de sumisión deja de importar y three.js vuelve a
delante.

Conclusión del estado actual: **cherry3d gana en tamaño y en coste de sumisión
con pocos draws; pierde en throughput con muchos draws.** Ganar de verdad exige
reducir el coste por draw (instancing, batching y un estado de pipeline más
barato), que es trabajo de M10.

## ms/frame con instancing — 900 objetos en un solo draw

La misma rejilla de 900 cubos, pero cada motor dibuja la escena entera con
**una** llamada instanciada: en cherry3d un `drawElementsInstanced` con la
matriz por instancia en cuatro `vec4` con divisor 1; en three.js un
`InstancedMesh`. Culling de frustum en los dos.

Dos pasadas de cada uno:

| Motor | p50 (1) | p50 (2) | p95 | Draw calls | Triángulos |
|---|---:|---:|---:|---:|---:|
| three.js `InstancedMesh` | 7,10 ms | 7,10 ms | 8,30–8,50 ms | **1** | 10 800 |
| **cherry3d instanciado** | **6,00 ms** | **5,90 ms** | 7,20–7,70 ms | **1** | 10 800 |

**cherry3d es un ~16 % más rápido** con el mismo trabajo: 900 instancias,
10 800 triángulos, 1 draw, y reproducible en las dos pasadas.

### Lo que el instancing cambia

| Escena (900 objetos) | Draw calls | cherry3d p50 | three.js p50 |
|---|---:|---:|---:|
| Un mesh por objeto | 745 / 750 | 8,60–9,60 ms | 8,00–8,40 ms |
| Instanciado | 1 / 1 | **6,00 ms** | 7,10 ms |

Pasar de 745 draws a 1 baja a cherry3d de ~9,1 a 6,0 ms: el coste por draw era
el 34 % del frame. Y una vez que el coste por draw deja de dominar, la ventaja
de sumisión de cherry3d vuelve a aparecer, ahora con trabajo real de GPU.

Esa es la lección medible del proyecto hasta aquí: **cherry3d gana cuando el
frame tiene pocos draws o cuando instancia; pierde cuando emite cientos de draws
sueltos.** Instancing no es una optimización opcional, es la diferencia entre
ganar y perder.

## ms/frame con textura y sombra — la escena que se parece a una real

900 instancias, textura de cuadros procedural de 64x64, **shadow map de
1024x1024** desde una luz direccional y PCF en la consulta, 640x360.

| Versión de cherry3d | p50 | p95 | three.js | Resultado |
|---|---:|---:|---:|---|
| PCF 3x3 y luz en perspectiva | 26,7 ms | 29,4 ms | 17,1 ms | **pierde 56 %** |
| **PCF 4 taps y luz ortográfica** | **18,2–18,6 ms** | 20,4–21,2 ms | 17,1–17,4 ms | **pierde ~7 %** |

Los dos diagnósticos eran correctos: arreglarlos bajó el frame de **26,7 a
18,2 ms**, un 32 % menos. El mismo shader, el mismo número de draws, el mismo
shadow map de 1024x1024.

### Por qué perdía, medido y no supuesto

1. **PCF de 9 muestras frente a 4.** Un 3x3 completo son 9 lecturas de la shadow
   map por fragmento; `THREE.PCFShadowMap` usa 4. Con 900 cubos llenando la
   pantalla eso son cientos de miles de lecturas extra por frame.
2. **Proyección de la luz en perspectiva, no ortográfica.** Una luz en
   perspectiva desperdicia resolución del shadow map en un cono y cubre mucha
   más superficie que la rejilla.

Ninguna era una limitación de diseño: eran dos decisiones mías dentro del shader
y de la matriz de luz. Queda un **~7 % de desventaja** (medianas 18,4 frente a 17,2 ms) que no está
diagnosticada todavía.

### El bug que costó esta medición

La primera versión devolvía `draw_calls: 0` y 0,1 ms, que parecía un frame
rapidísimo. En realidad el host devolvía el objeto `WebGLTexture` en la ruta de
caché, y **un objeto JS cruzando a wasm se convierte en `0`**, así que el
`replay` fallaba y el export devolvía un código de error que la página pintaba
como si fuera el número de draws. Se arregló devolviendo siempre un número y el
export ahora devuelve códigos ≥ 90 en los caminos de fallo, para que un fallo
no pueda disfrazarse de éxito.

## ms/frame con un asset glTF real

Mismo fichero (`bench/browser/grid.glb`, 14 660 B, 300 cubos en rejilla con un
grupo anidado), misma cámara derivada de sus bounds, culling de frustum
desactivado en los dos motores, 640x360.

| Motor | p50 | p95 | Draw calls | Cómo lo dibuja |
|---|---:|---:|---:|---|
| three.js `GLTFLoader` | **0,5–0,6 ms** | 0,9–1,0 ms | 300 | 300 mallas, una por nodo |
| cherry3d | 3,4 ms | 3,6–3,7 ms | **1** | un `drawElementsInstanced` |

**cherry3d pierde por ~6× dibujando 300 objetos con 1 draw frente a los 300
draws de three.js.** Es el resultado más informativo del proyecto hasta ahora,
porque contradice la intuición:

- Emitir 300 draws en three.js cuesta **0,5 ms**; emitir **1** en cherry3d cuesta
  **3,4 ms**. El coste no está en el número de draws.
- Tres.js gana aquí porque su escena ya está **compilada y cacheada**: los 300
  objetos son instancias de un mismo programa con estado de WebGL ya ordenado.
- cherry3d paga, en cada frame, reconstruir la escena desde el fichero: el export
  vuelve a decodificar el GLB, vuelve a interleaved los vértices y vuelve a
  llenar el stream de instancias. **Ese es el coste, no el dibujo.**

Es decir: el trabajo pendiente no es "menos draws", es **no re-decodificar por
frame**. El loader ya produce datos estáticos; el siguiente paso es cachear su
salida en el host (o hacer que el export reciba el frame ya construido), y
entonces el número debería caer al orden de la escena instanciada (≈6 ms de
rasterizado con 900 cubos, o menos con 300).

### Comparación de asset con píxeles idénticos

Mismo `grid.glb`, **misma view-projection** (`bench/browser/cam.js`) y la misma
cobertura verificada, 640x360, 30 frames:

Con textura en los dos (el corpus lleva un PNG de cuadros embebido, y cherry3d
lo decodifica con el navegador):

| Motor | p50 | p95 | Draws | Píxeles dibujados | ns por píxel |
|---|---:|---:|---:|---:|---:|
| **cherry3d** | **2,50 ms** | 2,60 ms | **1** | **58 362** | 42,8 |
| three.js | 3,50–3,60 ms | 4,30–4,50 ms | 300 | **58 362** | 60,0 |

**Con los mismos píxeles, la misma matriz y la misma textura, cherry3d es un
~31 % más rápido**
(2,50 frente a 3,50 ms) y **un 29 % más eficiente por píxel** (42,8 frente a 60,0
ns). Es la primera fila del documento en la que las dos partes dibujan
exactamente lo mismo.

Lo que la sostiene: 1 `drawElementsInstanced` frente a 300 `drawElements`, con la
geometría subida una vez y el frame cacheado en el host.

### La causa de la cobertura: el stride del vértice

La cobertura distinta no era la cámara ni el culling. Era el **stride**:

- `cherry3d.loaders.gltf` emite **8 `f32` por vértice** (posición, normal, UV): 32 B.
- El shader instanciado lee posición y normal con stride **24 B**.

Con stride 24 sobre datos de 32 B, cada vértice de la GPU mezclaba la normal con
la UV del vértice anterior: los 300 cubos salían **deformados**, y por eso se
cubrían menos píxeles con la misma matriz. Corregido empaquetando solo los seis
floats que el shader lee, **las dos páginas dan exactamente 58 362 píxeles**.

Y una lección de validación: un test que comprueba que las matrices decodificadas
coinciden con las del generador (traslaciones, escala y ausencia de duplicados)
pasaba **antes** del arreglo — porque el fallo estaba en el layout del vértice, no
en la geometría. La puerta que lo cazó fue `lit_pixels`.

**La cobertura ya no depende de la cámara.** Las dos páginas calculan la misma
matriz con `bench/browser/cam.js` (que reproduce `perspective_rh_zo * look_at_rh`
de `pkg/math` en JavaScript) y la suben tal cual: Blood la recibe como argumento
del export; three.js la fija en `camera.projectionMatrix` con la vista en
identidad. **Y aun así la cobertura sigue siendo 35 383 contra 58 362 píxeles.**

Conclusión: la discrepancia **no es de cámara**, está en lo que cada motor
dibuja. Hipótesis a comprobar, en orden:

1. Que cherry3d esté dibujando menos instancias de las 300 (contador real por
   instancia, no solo `draw_calls`).
2. Que el escalado de la malla se aplique distinto: el cubo del corpus mide 0,8
   y las matrices son solo traslación, pero un fallo de orden de columnas
   dejaría cubos de otro tamaño.
3. Que el near plane recorte instancias en un motor y no en el otro.

Hasta que la cobertura coincida, esta fila sirve para una cosa: **cherry3d emite
1 draw donde three.js emite 300 y acaba antes en reloj con la misma matriz**.
No sirve para afirmar qué motor rasteriza más rápido.

### La fila de three.js no pasaba la puerta de píxeles

Al aplicar a la página de three.js el mismo contador de píxeles que ya usaba la
de cherry3d, el resultado es **`lit_pixels: 0`**: con `scene.background` igual al
color de clear y sus 300 draws, **no hay ni un píxel distinto del fondo**. Su
0,5–0,6 ms era otro frame vacío.

Causa raíz encontrada: mi generador omitía `min`/`max` del accessor `POSITION`
(obligatorios en la spec) y escribía `kind` en vez de `type`, así que three.js no
podía calcular bounds y dejaba la cámara dentro de la malla. Corregido el corpus,
la página dibuja. Consecuencia de lo anterior: **la comparación de glTF de las
filas previas no era válida**.
Ni la derrota de ~5× ni la de ~6× están demostradas; las dos partes necesitan
pasar la puerta de píxeles antes de que sus números cuenten. Lo que sí queda
medido de cherry3d es real (`lit_pixels: 6220`), pero comparado contra nada.

Queda anotado como el fallo más grave del documento: una medición sin contador
de píxeles no es una medición.

### Aislamiento del coste: no es el shader

Mismos buffers, mismas 300 instancias, mismo draw, cuatro variantes medidas 30
frames cada una, con `lit_pixels > 0` como puerta:

| Variante | p50 | lit_pixels |
|---|---:|---:|
| lit (mat3 + normalize + dot) — la que se envía | 2,40 ms | 6 220 |
| albedo only (sin normalize ni dot) | 2,50 ms | 6 220 |
| sin `mat3(model)` en el vertex | 2,40 ms | 6 220 |
| **solo clear (sin draw)** | **0,10 ms** | 0 |

**El shader no cuesta nada**: las tres variantes que dibujan dan lo mismo con un
margen de ruido. **El coste fijo del frame es 0,10 ms**; los 2,3 ms restantes son
el `drawElementsInstanced` de 300 instancias (3 600 triángulos, 6 220 píxeles
cubiertos).

Es decir: ~0,64 µs por triángulo, frente a los ~0,14 µs que implican los 0,5 ms
de three.js con los mismos 3 600 triángulos. La diferencia está en el **camino de
instancing de SwiftShader**, no en el sombreado.

**La hipótesis del instancing está refutada**: 300 draws separados con un
`model` por nodo cuestan **2,80 ms**, más que los 2,50 ms del draw instanciado.
En este driver el instancing no es el problema; es ligeramente mejor.

Así que en cherry3d el coste es 2,4 ms de draw sobre 6 220 píxeles, y **no hay
todavía una comparación válida contra three.js** con la que oponerlo.

### El cacheo: arreglado, y el diagnóstico era incompleto

| Ruta de cherry3d | p50 | p95 | lit_pixels |
|---|---:|---:|---:|
| one-shot (decodifica por frame) | 2,8–3,4 ms | 3,6 ms | 6 220 |
| **load una vez + draw por frame** | **2,50 ms** | 2,90 ms | **6 220** |
| three.js `GLTFLoader` (300 draws) | 0,5–0,6 ms | 0,9–1,0 ms | — |

El cacheo **funciona** (mismos píxeles, mismo draw, ~25 % menos) pero **no cierra
la brecha**: sigue habiendo un ~5× frente a three.js. Eso desmiente el
diagnóstico anterior de este documento, que atribuía la derrota a re-decodificar
el GLB. Re-decodificar costaba ~0,5 ms de los 3; **el resto es rasterizado**.

Corregido: el cuello de botella real de esta escena es el sombreado por
fragmento de 300 cubos en SwiftShader con nuestro shader, no el parser. La
hipótesis siguiente (sin medir aún) es el coste del shader instanciado: una
multiplicación `mat3(model)` por vértice y `normalize` por fragmento, frente al
camino más simple que usa three.js para `MeshStandardMaterial` sin luces
complejas.

### Un resultado falso que había que cazar

El primer intento de cachear el frame dio **0,1 ms con 1 draw**: 34× mejor que
los 3,4 ms. Era mentira. La página ahora cuenta los píxeles que difieren del
color de fondo, y ese frame daba **`lit_pixels: 0`**: no se dibujaba nada.

La causa: el host, en su ruta `gl_draw_stashed`, no bindea el `ARRAY_BUFFER`
antes de fijar los atributos con offset, y WebGL rechaza el `vertexAttribPointer`
con `INVALID_OPERATION`; la llamada y el `drawElementsInstanced` siguen, pero no
dibujan. El contador de draws subía y el reloj corría.

Estado: el split está **cableado y dibuja** (`lit_pixels: 6220`). Los dos bugs
eran de aridad en el ABI: un `[f32]` pasa `(ptr, len)` —dos argumentos— y la
longitud es en **elementos**, no en bytes.

**Regla que se queda**: ninguna medición de este documento vale sin un contador
de píxeles. Un frame vacío es el frame más rápido posible.

### Lo que este experimento ya demuestra

El cargador glTF funciona de punta a punta en wasm: la página lee el GLB, lo
copia en memoria de wasm, Blood lo decodifica (contenedor, accessors con stride,
material, luz y **jerarquía compuesta**) y lo dibuja en la GPU. Los mismos bytes
los carga three.js sin cambios.

## Puente wasm ↔ JavaScript (base del backend GPU)

`pkg/cherry3d/host.web` declara el host como `extern service` y el linker deja
los símbolos sin definir (`--allow-undefined`). El loader vive en
`bench/browser/cherry3d-loader.js`.

Verificado en Chrome headless el 2026-12-24:

```json
{"engine":"cherry3d wasm bridge","boot_status":0,
 "log":["cherry3d: bridge up","cherry3d: clock ok"],
 "js_called_blood":42,"bridge_ok":true}
```

Ida: `boot_status: 0` significa que Blood llamó a `js_log` y a `js_now_ms` y el
reloj del navegador volvió. Vuelta: JS llamó a `cherry3d_add(20, 22)` y leyó
`42`. Es la base sobre la que se emiten comandos de GPU.

### WebGPU (NVIDIA Lovelace, Chrome headless, adaptador real)

Medido con `performance.now()` + `onSubmittedWorkDone()` (sin cronometraje por
command encoder). Fuente: `js/web/test/bench-wgpu-gpu-draw.mjs` y
`js/web/test/wgpu-{lod,particles,gi}-browser-test.mjs`.

| Caso | cherry3d WebGPU | three.js r188 WebGPU | Nota |
|---|---:|---:|---|
| 50k estático GPU-driven | 3,4 ms | 27,6 ms (`InstancedMesh`) | cherry 8,1× más rápido |
| 50k en movimiento GPU-driven | 3,7 ms | 35,7 ms (`InstancedMesh`) | cherry 9,6× más rápido |
| LOD (lejos) | 1,28 ms | 0,74 ms | cherry más lento (geometría/simplificador distintos: quadric wasm vs `SimplifyModifier`+`THREE.LOD`) |
| Partículas 10k | 3,12 ms | 2,91 ms (TSL compute) | casi empate (simulación distinta; misma cuenta/cámara/paso/semilla) |
| GI sondas SH9 (frame) | 3,31 ms | 0,90 ms (`LightProbeGrid`, bake 166 ms) | **no equivalente** (MAE cherry-vs-three 25,4; ver nota) |

La nota «~3,8× más lento con 50 000 objetos» ya había sido corregida en
`13589a4` (3,5–3,7 vs 28,0 ms; la comparación de 1,1 ms era inválida porque el
banco pasaba arrays de color como materiales a `InstancedMesh`) y reapareció en
`2856526`; esta medición confirma la dirección de `13589a4`.

Nota de equivalencia GI (2026-04, `wgpu-gi-browser-test.mjs`, nvidia/lovelace):
la fila anterior (3,56 vs 0,80) no era equivalente (cherry:
DamagedHelmet.glb+HDR; three: esfera lisa sin glTF/HDR, 8 sondas). Banco con
mismos assets (`DamagedHelmet.glb` + `studio_small_09_1k.hdr`), misma
cámara/resolución (320×180, fov 0,9, z=2,8) y 512 sondas (8³, `[-4,4]^3`): cherry
`gpu_gi_ms` 3,305/3,300/3,320, three `frame_ms` 0,830/0,755/1,115, pero paridad
visual cherry-vs-three MAE 25,4 (max 245, 99,6 % px lejos; cherry avg 36,0 vs
three 10,6) => **comparación sigue no equivalente** (tonemapping/IBL/material path
distinto). No se declara victoria ni derrota de frame. `gpu_off_ms` cherry ~3,7 ms
sugiere coste base alto del frame glTF WebGPU (pendiente perfilar: pases, draws,
RT, buffer writes).

## Lo que todavía NO está comparado

- **Carga de glTF, animación y post-proceso**: sin implementar (M15–M21, M18,
  M8).
- **Draw calls reales**: `FrameRecording` ya los cuenta y los switches de
  pipeline, pero sin backend no hay número de GPU que oponer a three.js.

Una comparación de ms/frame antes de tener el backend GPU sería comparar un
rasterizador CPU con un driver WebGL: no mide lo mismo y no se publica aquí.

## Comparaciones que sí gana cherry3d hoy, con evidencia

| Propiedad | cherry3d | three.js | Evidencia |
|---|---|---|---|
| Determinismo bit-exacto | Hash BLAKE3 del framebuffer, igual en `--dev` y `--release` | No garantizado | `pkg/cherry3d/testing/frame_golden_tests.blood` |
| Asignaciones por frame | 0 (verificado con `@budget`) | GC en el camino caliente | `pkg/cherry3d/controls/orbit_tests.blood` · `@budget` wrappers |
| Render sin GPU | Rasterizador CPU completo | Ninguno | `examples/scene-render` |
| Verificación sin GPU | `tools/ai-gates.sh no-gpu` | Solo con navegador | CI |

## Batería de escenarios frente a three.js r188 (2026-12-29, GPU real)

Acta nueva, sin reescribir las secciones históricas. Comando único reproducible
desde la raíz del workspace:

```sh
bench/browser/suite.sh
```

Compila `examples/web-{many,instanced,shadow,gltf}` a wasm y descarga three.js
r188 a un directorio temporal bajo `/tmp/opencode` (acepta `WASM_DIR` y
`THREE_DIR`; no se commitea ni `.wasm` ni three.js). Sirve la página en un
puerto libre con `bench/browser/suite-server.py` y lanza
`google-chrome-stable --headless=new --no-sandbox --use-angle=gl
--ignore-gpu-blocklist --enable-precise-memory-info` con perfil nuevo en
`/tmp/opencode`. Datos crudos de **dos ejecuciones completas independientes**
(5 cargas × 5 lotes por escenario, todas las muestras conservadas):
[`raw-run1.json`](browser/out/threejs-suite/raw-run1.json),
[`raw-run2.json`](browser/out/threejs-suite/raw-run2.json);
`raw.json` es siempre la última ejecución. La tabla principal usa `raw-run2`.

**Adaptador:** `ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2),
OpenGL ES 3.2)` · **three.js:** r188 · **resolución:** 640×360 · **sincronización:**
una `gl.finish()` + `readPixels(1,1)` por lote en ambos motores · **calentamiento:**
800 ms simétrico alternando ambos motores más dos lotes de 10 frames por motor ·
**lotes:** alternan orden de motor en cada ronda; tamaño de lote idéntico fijado
por una sonda común (no contabilizada); ningún resultado descartado · **movimiento:**
fase fija `0.7` para la comparación de píxeles y fase avanzada por lote para
medir, idéntica en ambos.

**Igualdad de escena:** mismos draws (ver tabla), misma cámara y matrices,
mismo GLSL ES 3.00 literal en todos los escenarios salvo sombras y PBR, donde se
declara equivalencia (abajo). `píxeles exactos` = fracción de píxeles RGB
idénticos de 230 400 en la fase de referencia.

| Escenario | cherry3d ms (mediana · rango) | three.js ms (mediana · rango) | ratio | gana | draws c/t | píxeles exactos (Δ medio) |
|---|---:|---:|---:|---|---|---:|
TABLE PRINCIPAL (raw-run2)
| `many_static_400` | 0.736 · 0.671–0.850 | 1.600 · 0.871–2.850 | 2.175× | cherry3d | 400/400 | 100.000 % (0.0000) |
| `many_translate_400` | 0.543 · 0.530–0.950 | 0.906 · 0.704–1.290 | 1.668× | cherry3d | 400/400 | 100.000 % (0.0000) |
| `many_rotate_400` | 0.871 · 0.584–0.946 | 1.400 · 1.238–3.086 | 1.607× | cherry3d | 400/400 | 99.996 % (0.0000) |
| `many_static_2000` | 2.383 · 2.080–3.333 | 4.400 · 3.833–9.533 | 1.846× | cherry3d | 2000/2000 | 100.000 % (0.0000) |
| `many_translate_2000` | 2.717 · 1.880–4.367 | 4.740 · 4.283–7.200 | 1.745× | cherry3d | 2000/2000 | 100.000 % (0.0000) |
| `many_rotate_2000` | 3.267 · 3.033–3.700 | 8.300 · 7.233–9.633 | 2.541× | cherry3d | 2000/2000 | 99.998 % (0.0000) |
| `many_static_10000` | 13.000 · 11.000–14.600 | 34.600 · 27.900–54.100 | 2.662× | cherry3d | 10000/10000 | 100.000 % (0.0000) |
| `many_translate_10000` | 12.500 · 10.900–14.900 | 30.900 · 24.300–46.000 | 2.472× | cherry3d | 10000/10000 | 99.999 % (0.0007) |
| `many_rotate_10000` | 15.100 · 13.800–19.500 | 45.300 · 37.600–102.900 | 3.000× | cherry3d | 10000/10000 | 99.959 % (0.0001) |
| `instanced_1000` | 0.316 · 0.236–0.537 | 0.300 · 0.234–0.521 | 1.053× | three.js r188 | 1/1 | 100.000 % (0.0000) |
| `instanced_10000` | 2.010 · 1.767–2.362 | 2.382 · 1.970–2.722 | 1.185× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `instanced_100000` | 21.800 · 20.900–22.600 | 24.200 · 20.700–26.200 | 1.110× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `shadow_directional_900` | 1.315 · 1.062–1.350 | 0.900 · 0.669–1.023 | 1.462× | three.js r188 | 2/2 | 84.137 % (12.2313) |
| `gltf_textured_first_frame` | 0.269 · 0.225–0.371 | 0.310 · 0.240–0.403 | 1.152× | cherry3d | 1/1 | 100.000 % (0.0000) |
| `pbr_12_materials` | 4.460 · 3.960–8.033 | 5.340 · 4.900–8.033 | 1.197× | cherry3d | 23/23 | 95.248 % (0.0398) |

Rango entre las dos ejecuciones completas (ratio `cherry3d / three.js`, mediana de las 5 cargas): los escenarios de mallas individuales y PBR ganan siempre cherry3d con ratio 0,23–0,62; `instanced_1000` 1,030–1,053; `instanced_10000` 0,844–0,935; `instanced_100000` 0,901–1,043; `shadow_directional_900` 1,400–1,462; `gltf_textured_first_frame` 0,868–0,958 en frame estacionario. Tabla de repetibilidad completa:

| Escenario | ratio run1 | ratio run2 |
|---|---:|---:|
| `many_static_400` | 0.571 | 0.460 |
| `many_translate_400` | 0.411 | 0.600 |
| `many_rotate_400` | 0.324 | 0.622 |
| `many_static_2000` | 0.300 | 0.542 |
| `many_translate_2000` | 0.519 | 0.573 |
| `many_rotate_2000` | 0.422 | 0.394 |
| `many_static_10000` | 0.229 | 0.376 |
| `many_translate_10000` | 0.357 | 0.405 |
| `many_rotate_10000` | 0.302 | 0.333 |
| `instanced_1000` | 1.030 | 1.053 |
| `instanced_10000` | 0.935 | 0.844 |
| `instanced_100000` | 1.043 | 0.901 |
| `shadow_directional_900` | 1.400 | 1.462 |
| `gltf_textured_first_frame` | 0.958 | 0.868 |
| `pbr_12_materials` | 0.871 | 0.835 |


### Equivalencia de shaders y diferencia de imagen

- `many_*` (estático/traslación): `VERT_ONE_MAT` + `FRAG_SRC` literales
  (`pkg/cherry3d/host.web/gl/replay.blood:43,29`) en ambos motores.
- `many_rotate_*`: `VERT_SRC` + `FRAG_SRC` literales
  (`pkg/cherry3d/host.web/gl/replay.blood:8,29`); `VERT_ONE_MAT` no sirve para
  rotación porque asume `mat3(model) = I`. Las diferencias residuales
  (≤ 0,041 % de píxeles) vienen de `std.f32.sin/cos` en wasm frente a `Math.sin/cos`
  en JS.
- `instanced_*`: `VERT_INSTANCED` + `FRAG_INSTANCED` literales
  (`pkg/cherry3d/host.web/gl/replay.blood:63,87`), con atributos por instancia
  en ubicaciones 2–5, 1 draw y píxeles 100 % idénticos.
- `gltf_textured_first_frame`: `IV` + `IF` de `bench/browser/gl-host.js:2,56`,
  más la textura PNG incrustada en `grid.glb`, 1 draw y píxeles 100 % idénticos.
- `shadow_directional_900`: **equivalente declarado**. Ambos usan 900 cubos
  instanciados, mapa de profundidad ortográfico 1024² de la misma luz y
  textura checker; cherry3d usa `VERT_SHADOW`/`FRAG_SHADOW` y `VERT_LIT`/`FRAG_LIT`
  con PCF de 4 taps (`pkg/cherry3d/host.web/gl/lit.blood:11,36,65`), mientras
  three.js usa `DirectionalLight.castShadow` + `MeshLambertMaterial` +
  `PCFShadowMap` (9 taps) e iluminación física de r188. Por eso los píxeles
  **sí difieren** y se publica la diferencia en la tabla.
- `pbr_12_materials`: **equivalente declarado**. Carta canónica `c3d-mat-v1`
  (12 esferas, 3 luces direccionales, HDRI analítico + PMREM, DFG LUT, ACES,
  sRGB), extraída sin duplicar lógica de
  `bench/browser/cherry3d-material-chart.html` (`GLSL_PBR_VS/FS` de
  `pkg/cherry3d/host.web/gl/pbr.blood:158,225`) y
  `bench/browser/material-chart.html` (`MeshPhysicalMaterial` + PMREM) mediante
  `bench/browser/suite-pbr-gen.py`.

### Causa probable de cada derrota

- **Sombras direccionales (three.js 1,40× y 1,46× más rápido en las dos
  ejecuciones):** `gl_begin_depth_pass` guarda 14 estados GL con
  `gl.getParameter`/`gl.isEnabled` **en cada frame**
  (`bench/browser/gl-host.js:129`) y `gl_end_depth_pass` los restaura
  (`bench/browser/gl-host.js:130`); en Mesa/Iris Xe esas consultas sincrónicas
  rompen el streaming de comandos. Además `suite_shadow_frame`
  (`examples/web-shadow/main.blood:244`) emite ~20 llamadas FFI por frame
  (8 uniforms, 2 binds de textura, 2 `bind_instanced`, 2 draws) frente al
  estado cacheado de `WebGLRenderer`. Nota de instrumentación:
  `gl_begin_frame` reinicia `drawCalls` (`bench/browser/gl-host.js:118`), así
  que el export de cherry3d cuenta solo la pasada principal; la tabla suma la
  pasada de depth para igualar los 2 draws reales de cada motor.
- **Carga y primer frame de glTF con textura (three.js 35,0 vs 42,7 ms en
  run1 y 42,0 vs 59,9 ms en run2, 1,22–1,43× más rápido):** el escenario
  mide desde la descarga del GLB hasta el primer frame sincronizado; en el
  frame estacionario de 1 draw cherry3d gana por 1,04–1,15×. Causa probable:
  `cherry3d_gltf_load` decodifica el GLB en Blood
  (`examples/web-gltf/main.blood:138`) y vuelve a recorrer cabeceras + JSON
  para localizar la imagen (`examples/web-gltf/main.blood:99-127`, llamado en
  `:154`); después `bench/browser/gl-host.js:98` calcula hash de tres buffers
  y `bench/browser/suite-cherry.js:48-56` decodifica el PNG con
  `createImageBitmap` + canvas 2D. three.js `GLTFLoader.parse` hace una sola
  pasada y sube el `ImageBitmap` directamente
  (`bench/browser/suite-threejs.js:createThreeGltf`).
- **`instanced_1000` (three.js 1,03× y 1,05× más rápido; margen dentro del
  ruido de ejecución):** coste fijo de ~10 cruces wasm→JS por frame en
  `examples/web-instanced/main.blood:193` y resolución de nombres de uniform
  con `nm()` (`bench/browser/gl-host.js:80`), frente a los VAO/uniform
  cacheados de three.js; a 1000 instancias el coste de CPU iguala al de GPU.
  En 10 000 y 100 000 instancias cherry3d gana en ambas ejecuciones (1,07–1,19×),
  así que no hay una regresión clara de instancing.

### Descarga brotli, arranque hasta primer frame y memoria

Medido por escenario (brotli calidad 11 sobre los ficheros necesarios; host
compartido cherry3d = `gl-host.js` + `gl-host-bench.js` + `shaders.js` =
23 166 B; three.js núcleo = `build/three.module.min.js` + `three.core.js` =
292 633 B; `grid.glb` = 1 681 B adicionales en ambos):

| Escena | brotli cherry3d (host + wasm) | brotli three.js | arranque+1er frame c3d (mediana ms) | arranque+1er frame r188 (mediana ms) | wasm heap / GL buffers estimados c3d |
|---|---:|---:|---:|---:|---|
| many (400/2000/10000) | 35 244 B (`web-many.wasm` 12 078 B) | 292 633 B | 13,5–30,1 ms | 17,4–113,1 ms | 1,13–3,54 MiB / 144 B |
| instanced (1000/10000/100000) | 33 017 B (`web-instanced.wasm` 9 851 B) | 292 633 B | 17,8–54,8 ms | 17,5–73,6 ms | 1,19–15,13 MiB / 64 B–6,40 MiB |
| shadow (900) | 35 671 B (`web-shadow.wasm` 12 505 B) | 292 633 B | 22,0 ms | 28,0 ms | 1,19 MiB / 4,07 MiB (shadow map 1024²) |
| glTF texturizado | 63 722 B (`web-gltf.wasm` 40 556 B) | 325 457 B (incl. `GLTFLoader`) | 63,7 ms (carga+1er frame: 59,9 ms) | 45,3 ms (carga+1er frame: 42,0 ms) | 1,25 MiB / 19 KiB |
| PBR (12 materiales) | 32 310 B (sin wasm) | 292 633 B | 114,8 ms | 141,5 ms | 0 / 1 geometría, 6 texturas (r188) |

Todas las medianas de arranque son de `raw-run2`; la de carga+primer frame del
glTF incluye `fetch('./grid.glb')` desde localhost, por lo que no mide latencia
de red. En `raw.json` están además los 5 valores por carga.

`js_heap_bytes` (si `performance.memory` está disponible con
`--enable-precise-memory-info`) está en `raw.json` por carga; varía con el GC
y no se usa para decidir ganador.

### No soportado en cherry3d web y no verificado

- **PBR desde wasm: no soportado.** No existe ningún `@export` en `examples/web-*`
  que conduzca `gl_pbr_program` / `gl_draw_pbr` (`bench/browser/gl-host-bench.js:247,658`);
  `pkg/cherry3d/host.web/gl/pbr.blood` aporta los descriptores GLSL, pero la
  carta PBR web se ejecuta desde JS (`bench/browser/cherry3d-material-chart.html:340`).
  Lo medido arriba es ese backend WebGL2 de cherry3d, **no** un camino Blood→wasm.
- **No verificado en esta batería:** WebGPU (se pidió `--use-angle=gl`),
  ejecución nativa, animación/esqueletado/morphs, CSM de varias cascadas,
  MSAA, compresión de texturas, carga remota (solo `grid.glb` por localhost),
  memoria GPU real (solo estimación de buffers/texturas + heap JS y wasm) y
  ejecución de wasm bajo un runtime (0.0.23 no lo instala; decisión Q-12 en
  `docs/spikes.md`).

## Corrección de las tres derrotas (2026-12-29, mismas 5 cargas × 5 lotes)

Tres commits sobre esta rama, uno por arreglo (`5471b067`, `84463489`,
`95dabde1`), TDD y entradas en `bench/perf-log.jsonl`. Raw de las dos
ejecuciones completas posteriores:
[`raw-after1.json`](browser/out/threejs-suite/raw-after1.json) y
[`raw-after2.json`](browser/out/threejs-suite/raw-after2.json).
**Errata del acta anterior:** three.js r188 `PCFShadowMap` usa **5 taps Vogel**
sobre `sampler2DShadow` (`three.module.js:473`), no 9; la comparación previa
era aún más desfavorable a cherry3d de lo documentado.

| Escenario | antes c3d / r188 (ms) | antes ratio | después c3d / r188 (ms) | después ratio | gana | píxeles exactos |
|---|---:|---:|---:|---:|---|---:|
| `shadow_directional_900` | 1,3154 / 0,9000 | 1,462× (r188) | 0,1400 / 0,2925 · 0,1100 / 0,2125 | 2,089× · 1,932× | cherry3d | 84,14 % → 93,09 % (Δ 12,23 → 1,37) |
| `instanced_1000` | 0,3158 / 0,3000 | 1,053× (r188) | 0,1025 / 0,1375 · 0,1000 / 0,1275 | 1,341× · 1,275× | cherry3d | 100 % → 100 % |
| `gltf_textured_first_frame` (frame) | 0,2692 / 0,3100 | 1,152× (c3d) | 0,0600 / 0,0925 · 0,0575 / 0,0975 | 1,542× · 1,696× | cherry3d | 100 % → 100 % |
| `gltf_textured_first_frame` (carga+1er frame) | 59,9 / 42,0 | 1,426× (r188) | 15,5 / 14,9 · 23,3 / 17,2 | 1,040× · 1,355× (r188) | **r188 (residual)** | 100 % |

`ratio` = más lento / más rápido; los dos valores «después» son `raw-after1.json`
y `raw-after2.json` (5 cargas × 5 lotes cada uno). **No hay regresiones** en los
12 escenarios restantes: todos siguen ganando cherry3d con ratios 1,14–4,76×
(detalle en los dos ficheros raw).

### Desglose por fase de la carga de glTF (mediana de 5 cargas, ms)

| Fase | cherry3d antes | cherry3d después | three.js r188 |
|---|---:|---:|---:|
| instanciación / setup | 7,6 | 4,9–5,4 | 6,2–6,8 |
| copia GLB + decode y subida | 10,5 | 5,4–6,0 | 7,4–7,4 (`GLTFLoader.parse`) |
| decodificación de imagen + textura | 5,2 | 1,3–1,7 | 0,4–0,5 (en lote) |
| primer draw + sync | 8,0 | 3,8–5,3 | 4,0–5,3 |
| **total carga + primer frame** | **28,6** | **15,5–23,3** | **14,9–17,2** |

Antes: dos recorridos del GLB (`decode` + `first_image_range`),
`hashBytes` sobre tres búferes y `createImageBitmap` → canvas 2D →
`getImageData` → `gl_stash_texture`. Después: `cherry3d_gltf_load_fast`
reutiliza `g.images` del único `decode`, `gl_upload_once` sube los tres
búferes sin hash y `gl_stash_texture_bitmap` (`gl-host-bench.js`) sube el
`ImageBitmap` directo con `texImage2D`. three.js conserva `GLTFLoader.parse`
sin cambios.

### Cambios y causas

- `5471b067`: `FRAG_LIT` (`pkg/cherry3d/host.web/gl/lit.blood:65`) replica los
  5 taps Vogel + `sampler2DShadow` + IGN + 1/PI de `PCFShadowMap` (r188),
  `lit.blood:183` alinea `shadow_bias = -0,002`, `gl_create_depth_target`
  activa `COMPARE_REF_TO_TEXTURE`/`LEQUAL`, `gl-host.js` rastrea el estado GL
  en `s.state` (0 `gl.getParameter` por pasada) y `gl_shadow_frame` fusiona
  las dos pasadas en **1 cruce wasm→JS** (antes 28) con un bloque de 47 f32
  preparado en `examples/web-shadow/main.blood`. B-JS-GLUE sigue congelado
  en 20 477 B (≤ 20 480 B).
- `84463489`: `cherry3d_gltf_load_fast`
  (`examples/web-gltf/main.blood:166`), `gl_upload_once` y
  `gl_stash_texture_bitmap`; cero `parse_glb`/`decode_json` extra y cero hash
  de búferes en la carga.
- `95dabde1`: `suite_inst_frame` (`examples/web-instanced/main.blood:193`)
  guarda en un estado explícito de 21 f32 los handles y la última `view_proj`;
  en régimen estable no resuelve `map_resource` ni resube uniforms
  (14 → 4 cruces/frame, 5 → 0 subidas de uniform).

### Derrota residual y no verificado

- **Carga+primer frame de glTF**: cherry3d recortó su tiempo absoluto de
  59,9 a 15,5–23,3 ms y gana el frame estacionario 1,54–1,70×, pero
  `GLTFLoader` sigue siendo 0,6–6,1 ms más rápido en la carga fría
  (1,04–1,36× en las dos ejecuciones); no se ha eliminado por completo.
- Sin cambios en WebGPU, backend nativo ni `js/web` / `examples/web-runtime`.

## Carga glTF: medición equivalente, 20 cargas en frío y GLB grande (2026-12-29)

### Equivalencia de la medida

El arnés anterior no medía lo mismo en ambos motores: cherry3d compilaba
`web-gltf.wasm` dentro de cada carga (`WebAssembly.instantiate(bytes)`),
mientras three.js ya tenía parseados/compilados `three.module.min.js` y
`GLTFLoader.js` al cargar la página; además la primera carga de glTF incluía
`import('three/addons/loaders/GLTFLoader.js')` dentro del cronómetro. Corregido
en ambos: `suite.js` descarga y compila el wasm una sola vez con
`WebAssembly.compileStreaming` antes de las cargas y `instantiateBlood` recibe
el `WebAssembly.Module`; `GLTFLoader` se importa una vez antes del bucle. La
carga fría de módulos se publica aparte en `config.module_startup_ms` (wasm
41 883 B brotli: fetch 7,4–24,3 ms + compile 7,7–14,2 ms; `GLTFLoader` 33,9–71,2
ms de import). Por carga se mide ahora lo mismo en ambos: contexto WebGL +
instanciación/creación del renderer, copia del GLB (descarga prefetch fuera del
cronómetro en ambos), parseo/decodificación, decodificación de imagen, subida
de buffers/textura, compilación de shaders (dentro del primer draw) y primer
draw + `gl.finish()` + `readPixels(1,1)`. El GLB se prefetchea antes de las
cargas para ambos; la compilación de shaders de cherry3d arranca al guardar el
stash y se espera en el primer draw (en paralelo a `createImageBitmap`).

### Varianza y método

La máquina estuvo compartida con otros agentes (loadavg 1 min entre 28 y 95
durante las medidas). Cada ejecución hace 20 cargas frías por motor con orden
alterno (pares: carga par cherry3d primero, impar three.js primero), 5 lotes de
frames por carga. El rango por carga es enorme (p. ej. 22–416 ms en cherry3d)
por contención de CPU/GPU y page faults; por eso la comparación fiable es la
ratio emparejada por carga (mismo estado de la máquina para ambos motores) y no
la mediana absoluta entre ejecuciones distintas. Raw:
[`raw-gltf20-before-small.json`](browser/out/threejs-suite/raw-gltf20-before-small.json),
[`raw-gltf20-after-small.json`](browser/out/threejs-suite/raw-gltf20-after-small.json),
[`raw-gltf20-before-large.json`](browser/out/threejs-suite/raw-gltf20-before-large.json),
[`raw-gltf20-after-large.json`](browser/out/threejs-suite/raw-gltf20-after-large.json).
«Antes» es `93e9b930` (wasm y host sin optimizar) con el arnés ya equivalente;
«después» es el commit de esta sección.

GLB pequeño = `grid.glb` (15 088 B, 300 nodos, PNG 64²). GLB grande generado
en `/tmp/opencode/large.glb` (no commiteado): 6 356 272 B, 99 846 vértices,
589 824 índices u32, PNG 512² de 787 252 B, 300 nodos, misma malla/material que
la rejilla; ambos motores dan 100 % de píxeles exactos y 1 draw.

### GLB pequeño (mediana [min, max] de 20 cargas, ms)

| Fase | c3d antes | c3d después | r188 antes | r188 después |
|---|---:|---:|---:|---:|
| contexto / setup | 14,7 [6,0–38,0] | 29,3 [8,3–67,4] | 26,9 [12,9–98,5] | 59,1 [26,5–153,0] |
| instancia wasm | 0,1 [0,0–0,3] | 0,1 [0,0–0,3] | — | — |
| copia GLB | 0,1 [0,0–0,6] | 0,1 [0,0–0,2] | (en parse) | (en parse) |
| decode + upload / parse | 15,4 [10,7–35,7] | 18,8 [10,6–65,0] | 28,6 [13,5–61,1] | 54,6 [21,4–248,4] |
| imagen / batch+textura | 6,2 [1,4–29,9] | 11,6 [2,8–224,3] | 0,7 [0,4–7,2] | 0,9 [0,5–19,5] |
| primer draw + sync | 12,6 [3,3–59,0] | 22,9 [4,4–50,3] | 15,4 [6,7–43,5] | 18,9 [6,8–107,0] |
| **total carga + 1er frame** | **53,7 [32,9–134,8]** | **97,2 [43,3–416,4]** | **76,2 [36,9–197,8]** | **141,3 [62,6–428,0]** |
| ratio c/t por carga (mediana) | 0,734 | **0,630** | — | — |
| frame estacionario c/t (ms) | 0,386 / 0,432 | 0,559 / 0,784 | — | — |

### GLB grande (mediana [min, max] de 20 cargas, ms)

| Fase | c3d antes | c3d después | r188 antes | r188 después |
|---|---:|---:|---:|---:|
| contexto / setup | 31,7 [4,1–101,1] | 29,9 [7,4–134,7] | 50,3 [12,6–171,6] | 92,7 [7,7–248,3] |
| copia GLB | 11,1 [2,9–50,2] | 14,8 [2,9–47,0] | (en parse) | (en parse) |
| decode + upload / parse | 96,5 [39,8–397,2] | 145,5 [39,1–371,7] | 127,3 [24,8–279,5] | 143,0 [22,3–412,0] |
| imagen / batch+textura | 28,3 [4,9–64,8] | 43,1 [5,1–187,5] | 2,3 [0,4–11,4] | 1,8 [0,9–29,1] |
| primer draw + sync | 103,2 [77,0–184,5] | 117,0 [76,4–312,6] | 165,8 [103,2–250,2] | 207,2 [117,7–345,5] |
| **total carga + 1er frame** | **288,3 [131,2–693,4]** | **362,7 [131,2–850,6]** | **346,5 [141,7–567,8]** | **497,3 [149,0–924,3]** |
| ratio c/t por carga (mediana) | 0,868 | **0,783** | — | — |
| frame estacionario c/t (ms) | 92,6 / 113,7 | 94,1 / 118,6 | — | — |

(La carga de la máquina fue ~41–53 en el pequeño «antes» y ~28–59 en el grande
«antes», y ~92–95 en las medidas «después»; los valores absolutos no son comparables entre ejecuciones, la ratio
emparejada sí. En una ejecución previa con carga ~48–55 el total pequeño fue
41,4 vs 65,3 ms y el grande 153,8 vs 188,7 ms.)

### Optimizaciones y qué queda

- `json_scan.blood`: `jc_skip_string` valida/salta cadenas sin asignar y
  `jc_key_match` compara claves ASCII sin asignar (con fallback validado para
  escapes/UTF-8); elimina decenas de miles de `str` por GLB.
- `examples/web-gltf/main.blood`: `frame_of` reserva capacidad exacta, copia
  índices con `append_copy`, ruta rápida de normales/UV completos y copia el PNG
  con `std.slice.copy_bytes` en vez de byte a byte.
- `gl-host-bench.js`: compilación paralela del programa del stash con
  `KHR_parallel_shader_compile` (arranca en `gl_stash_instanced` y espera en
  `gl_draw_stashed`), solapada con la decodificación de imagen; `gl-host.js`
  sigue en 20 477 B (B-JS-GLUE ≤ 20 480 B; el host compartido brotli pasa de
  23 655 a 24 189 B y `web-gltf.wasm` de 41 134 a 41 883 B).
- `suite-cherry.js`: sin `.slice()` extra del PNG y buffer de imagen del tamaño
  del GLB para admitir texturas grandes.
- **No queda derrota en el total**: cherry3d gana la mediana en las 4
  ejecuciones (pequeño y grande, antes y después) y la ratio emparejada mejora
  de 0,734→0,630 (pequeño) y 0,868→0,783 (grande). Sigue perdiendo la fase
  aislada de decode+upload del GLB grande frente al `parse` de r188 (que no
  intercala ni sube buffers hasta el primer draw; cherry3d sube en el load y
  aun así gana el total) y la decodificación de imagen aislada frente al
  `batch` de r188 (que la hace dentro de `parse`). El frame estacionario sigue
  ganando 1,12–1,40×. No se pudo remedir en máquina ociosa por la carga
  externa sostenida (loadavg 40–95).

## Carga de GLB con Draco y KTX2: 10 cargas alternas por motor (2026-12-30)

Medido con `js/web/test/bench-load.mjs --states cold,warm,page --runs 10`
sobre `Avocado-Draco.glb`, `CarConcept-Draco-KTX2.glb` y
`FlightHelmet-KTX2.glb`, alternando `cherry` (esta rama), `base` (`6d621513`)
y `three` (r188) en cada carga. Todas las cargas, `loadavg`, adaptador,
formatos y niveles de mip quedan publicados en
[`raw-web-load-final10.json`](browser/out/threejs-suite/raw-web-load-final10.json).
Adaptador: `ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2),
OpenGL ES 3.2)` en los tres motores; `loadavg` 1 min entre 6,4 y 13,6 durante
la serie (otras sesiones en la máquina). `google-chrome-stable --headless=new
--use-angle=gl`, perfil y caché Mesa nuevos por carga en `cold`.

**Equivalencia comprobada:** el cronómetro arranca justo antes de `load` y para
tras el primer frame completo (`readPixels(1,1)` tras el primer draw); se
ocultan `WEBGL_compressed_texture_astc`, `_etc` y `_etc1` en ambas páginas para
que los 15/14/3 KTX2 suban **BC7** (`36492`/`36493`) con los **mismos niveles
de mip** en ambos motores (comprobado en `uploads`), y se instrumentan los
`Worker` para contarlos. Los 9 volcados RGBA 512² (`--frames`) de `base` y
`cherry` son byte a byte idénticos; los hashes de frame de `cherry` coinciden
con `base` en los 9 estados.

| Modelo | Estado | `base` ms | `cherry` ms | r188 ms | cherry/r188 | ratio pareada |
|---|---|---:|---:|---:|---:|---:|
| Avocado | fría | 510,85 | **308,05** | 304,15 | 1,01× | 1,02 |
| Avocado | caliente | 265,55 | **143,10** | 162,95 | **0,88×** | 0,87 |
| Avocado | página | 239,30 | **115,75** | 150,05 | **0,77×** | 0,78 |
| CarConcept | fría | 1643,70 | **1631,15** | 1589,30 | 1,03× | 1,03 |
| CarConcept | caliente | 472,60 | **387,55** | 310,80 | 1,25× | 1,22 |
| CarConcept | página | 319,35 | **203,65** | 254,65 | **0,80×** | 0,80 |
| FlightHelmet | fría | 1215,35 | 1234,45 | **1201,40** | 1,03× | 1,02 |
| FlightHelmet | caliente | 808,85 | **696,85** | 740,85 | **0,94×** | 0,97 |
| FlightHelmet | página | 557,30 | **460,35** | 518,80 | **0,89×** | 0,94 |

(Ratio pareada: mediana de `cherry/r188` por índice de carga en el mismo
estado. En una repetición con `loadavg` 1,5–2,9: CarConcept caliente 312,0
frente a 262,0 ms, página 151,3 frente a 208,4; FlightHelmet página 412,0
frente a 440,3 y caliente 449,6 frente a 483,4; Avocado página 124,9 frente a
124,4 y caliente 131,7 frente a 146,3.)

**Ruta crítica recortada:**
1. PNG/JPEG se decodifican con `createImageBitmap` en paralelo entre sí y con
   los workers, y se suben directamente con `texImage2D` (sin ida y vuelta por
   canvas 2D ni `getImageData`); el backend WebGPU convierte a bytes bajo
   demanda (`js/web/workers.js`, `js/web/load.js`).
2. Draco se divide por primitiva en tareas de un worker (hasta 8) y se
   reensambla en orden plano, en vez de decodificar el GLB entero en un solo
   worker; KTX2 y Draco comparten el pool.
3. `texStorage2D` + `compressedTexSubImage2D` sustituye a
   `compressedTexImage2D` por nivel (evita reasignar almacenamiento por mip:
   FlightHelmet 107,5 → 48,5 ms de subida).
4. `CODEC_FLAG_HOST_PAYLOAD` en `examples/web-runtime/codec.blood` permite que
   el puente conserve el blob KTX2 por índice sin copiarlo al `db` de wasm ni
   leerlo de vuelta (antes dos copias de ~80 MiB en FlightHelmet).
5. De los commits previos de la rama: Draco y KTX2 en paralelo, sidecars
   compilados una vez, JSON numérico sin copias y banco por fases.

**Memoria** (medición `--memory` emparejada con `base`, pico PSS del árbol de
Chrome menos `before`, y KiB DRM): FlightHelmet página 47 frente a 104 MiB,
caliente 246 frente a 312 MiB, GPU 230 frente a 275 MiB; CarConcept página 10
frente a 75 MiB, caliente 93 frente a 101 MiB, GPU 109 frente a 121 MiB. No
sube respecto a `base`; `js/web/index.js` sigue en 4 748 B brotli (≤ 5 120).

**Derrotas y descartes:**
- **CarConcept caliente**: 387,55 frente a 310,80 ms (1,25×). `three` solapa
  el parse de `GLTFLoader` con los 8 workers de decodificación; `cherry` espera
  a los workers y luego ejecuta `sdk_load_glb` (~41 ms) en serie, más el
  enlazado síncrono de 30 variantes PBR (~118–152 ms, mismo coste total que
  r188 pero concentrado antes del primer draw). Sin cambios en la imagen.
- **Fría**: empatada o ligeramente detrás (1,01–1,03×) porque el arranque de Chrome
  y la descarga del GLB dominan y ambos motores pagan lo mismo.
- **SIMD en el códec KTX2** (`-msimd128`): descartado; 110,8 ms frente a
  104,0 ms de mediana al transcodificar una imagen 2048² de FlightHelmet en
  aislamiento, y +24 KB de wasm. El binario commiteado es idéntico al base.

## Solapamiento de carga/parseo/decodificación (2026-12-30, 10 cargas por estado)

Segunda serie de 10 cargas alternas por motor y estado (`cherry` sobre
`98ed3b0b`, `base` = `98ed3b0b`, `three` = r188) con el mismo arnés y la misma
equivalencia que la sección anterior (BC7 `36492`/`36493`, mismos mips y
workers, 9 volcados RGBA `base==cherry` byte a byte). Adaptador: `ANGLE (Intel,
Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL ES 3.2)`; `loadavg` 1 min
entre 4,2 y 7,7. Todas las cargas y `loadavg` publicados en
[`raw-web-load-overlap10.json`](browser/out/threejs-suite/raw-web-load-overlap10.json).

| Modelo | Estado | `base` ms | `cherry` ms | r188 ms | cherry/r188 | ratio pareada |
|---|---|---:|---:|---:|---:|---:|
| Avocado | fría | 414,00 | **443,50** | 451,70 | **0,98×** | 1,02 |
| Avocado | caliente | 175,40 | **171,30** | 224,20 | **0,76×** | 0,73 |
| Avocado | página | 171,85 | 178,30 | **190,50** | **0,94×** | 0,98 |
| CarConcept | fría | 1803,90 | 1806,20 | **1703,35** | 1,06× | 1,08 |
| CarConcept | caliente | 414,70 | **375,35** | 303,50 | 1,24× | 1,11 |
| CarConcept | página | 163,25 | **152,40** | 220,25 | **0,69×** | 0,72 |
| FlightHelmet | fría | 1466,85 | 1465,70 | **1393,10** | 1,05× | 1,07 |
| FlightHelmet | caliente | 483,95 | **530,75** | 560,80 | **0,95×** | 0,93 |
| FlightHelmet | página | 534,25 | **553,05** | 598,15 | **0,92×** | 0,95 |

**Qué se solapó:**
- `CODEC_FLAG_DEFER_KTX2` (`examples/web-runtime/codec.blood`): `gltf_load`
  reserva el almacenamiento de cada KTX2 a partir de la cabecera sin llamar al
  decodificador, así que `sdk_load_glb` corre mientras los workers siguen
  transcodiendo; el puente recoge cada blob por índice y solo recurre al
  sidecar del hilo principal si un worker lo rechazó (o en `data:` URI).
  `C3D-0082` sigue reportándose sin traps.
- `workers.js` reparte el presupuesto de 8 workers en dos pools (4 Draco + 4
  KTX2) y devuelve `dracoReady` / `done` por fases: wasm arranca el parseo en
  cuanto Draco termina, sin esperar a los KTX2. En series tranquilas
  (`loadavg` 3,4–4,9) CarConcept caliente bajó a 286,5 ms frente a 331,7 ms
  de `base` y 248,2 ms de r188 (1,16×).
- `KHR_parallel_shader_compile` + resolución de uniforms por uniformes activos
  en `js/web/index.js`: los 30 programas PBR se enlazan en paralelo y
  `getUniformLocation` deja de consultar nombres ausentes (141,8 → ~1 ms).
  `js/web/index.js` = 5 017 B brotli (≤ 5 120).

**Memoria** (`--memory` emparejado, pico PSS del árbol menos `before`):
CarConcept página 65,5 frente a 83,5 MiB de `base`, caliente 93,5 frente a
102 MiB, GPU 366 frente a 387,5 MiB (r188 416,5); FlightHelmet página 135,5
frente a 151,5 MiB, caliente 286 frente a 300 MiB, GPU 774 frente a 830,5.
No sube respecto a `base`.

**Derrota residual declarada:** CarConcept caliente sigue en 375,35 frente a
303,50 ms (1,24× absoluto, 1,11× pareada). `three` solapa por completo el
parse de `GLTFLoader` con sus 8 workers (montado ~88 ms); `cherry` necesita
los ~55 ms del pool Draco antes de `sdk_load_glb` (~46 ms) porque Blood
consume la geometría Draco dentro del propio parse, lo que deja el montado en
~115–137 ms. Repartir 5+3, 6+2 o 12 workers no cerró la diferencia y aumentó
el pico de memoria en FlightHelmet; se descartó. El resto de estados calientes
y de página igualan o superan a r188.

## Perfil por fases y carga comprimida optimizada (2026-12-30, 15 cargas alternas por caso)

Partiendo de la derrota de CarConcept caliente (375,35 frente a 303,50 ms,
1,24×) se instrumentó primero el camino crítico de **ambos** motores con
`js/web/test/bench-load.mjs --timeline` y se agregó con
`js/web/test/phase-report.mjs` (marcas de `fetch`, `instantiate`, tareas Draco y
KTX2 por `op`, `sdk_codec`, `compileShader`/`linkProgram`,
`COMPLETION_STATUS_KHR`, `bufferData`/`texStorage2D`/`compressedTexSubImage2D`,
`drawElements*` y `readPixels`). Todas las cargas, `loadavg`, hashes, formatos y
eventos quedan publicados en
[`raw-web-load-opt15.json`](browser/out/threejs-suite/raw-web-load-opt15.json).
Adaptador: `ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL
ES 3.2)` en los tres motores; `loadavg` 1 min entre 2,7 y 6,2; `google-chrome-stable
--headless=new --use-angle=gl`, perfil y caché Mesa nuevos por carga en `cold`.
Se ocultan ASTC/ETC2/ETC1 en ambas páginas para subir BC7 (`36492`/`36493`)
con los mismos mips y se cuentan los `Worker` de igual forma.

**Perfil de CarConcept caliente (medianas de 15 cargas, ms):**

| fase | cherry | base | r188 |
|---|---:|---:|---:|
| fetch GLB | 2,7 | 2,6 | 2,9 |
| fetch códecs | 20,1 | 17,5 | 3,7 |
| init wasm | 8,7 | — | — |
| Draco (workers) | 31,3 | 56,2 | 67,7 |
| KTX2 (workers) | 58,1 | 47,8 | 69,4 |
| parseo (`sdk_load_glb` / `GLTFLoader.parse`) | 43,2 | 113,9 | 83,6 |
| `mounted` (tiempo absoluto) | 116,3 | 128,3 | 95,8 |
| compilación/enlace de shaders (vanos) | 107,7 | 121,2 | 136,2 |
| sondeo `COMPLETION_STATUS_KHR` | 0 (0 llamadas) | 1,8 (4302) | 0 |
| subida a GPU | 7,0 | 7,1 | 7,5 |
| primer frame (desde `mounted`) | 135,5 | 144,2 | 152,2 |
| `readPixels` | 4,1 | 4,1 | 4,1 |

El perfil localiza dos cuellos: (1) `base` esperaba al pool Draco antes de
`sdk_load_glb` y además sondeaba `COMPLETION_STATUS_KHR` miles de veces por
carga; (2) `r188` solapa su parse (~84 ms) con los 8 workers, de modo que su
`mounted` llega a ~96 ms frente a ~116 ms de cherry. El resto del tiempo
(compilación de shaders en Mesa, ~108–136 ms) es común y cherry lo solapa
mejor: su primer frame es 17 ms más corto que el de r188. El coste serial
residual tras Draco es `decode_json` en Blood (~23 ms sobre los 110 KB de JSON
del GLB) más la copia del payload Draco (~4 ms).

**Ruta crítica recortada:**
1. `js/web/index.js`: se eliminó el bucle de sondeo `COMPLETION_STATUS_KHR`
   (0 llamadas frente a 4302–50 000 por carga) y se reutilizó la lista de
   listeners para eventos, quedando en **5060 B brotli (≤ 5120)**.
2. `js/web/workers.js`: un único pool compartido de 8 workers que decodifica
   primero Draco (primitivas grandes primero, así el parseo wasm arranca antes)
   y luego reutiliza los mismos workers para KTX2, liberando la instancia Draco
   antes de cargar el heap KTX2. Los módulos códec se compilan solo para los
   `op` que el GLB necesita y en paralelo con el arranque de workers; la
   terminación de workers se difiere al siguiente tick (sin solapamiento con la
   carga siguiente gracias a `lingering`).
3. `js/web/load.js`: importación de `workers.js` durante el fetch, adelgazamiento
   del chunk JSON en GLB grandes (>16 KB) sin cambiar índices ni offset del BIN,
   y pre-encolado de variantes PBR (solo con ≥8 materiales) para que Mesa
   compile en segundo plano mientras terminan los últimos workers y bitmaps.
4. `js/web/test/bench-load.mjs` y `js/web/test/phase-report.mjs` amplían el
   arnés con fases, y `js/web/test/load-lifecycle-browser-test.mjs` verifica
   cargas repetidas, `dispose` y cancelación a mitad de carga sin workers ni
   errores colgados.

| Modelo | Estado | `base` ms | `cherry` ms | r188 ms | cherry/r188 | ratio pareada |
|---|---|---:|---:|---:|---:|---:|
| Avocado | fría | 245,20 | **232,30** | 246,50 | **0,94×** | 0,98 |
| Avocado | caliente | 113,80 | **112,30** | 142,10 | **0,79×** | 0,79 |
| Avocado | página | 91,90 | **94,50** | 120,70 | **0,78×** | 0,78 |
| CarConcept | fría | 1225,20 | **1233,30** | 1300,10 | **0,95×** | 0,95 |
| CarConcept | caliente | 271,70 | **252,60** | 248,40 | 1,02× | 1,03 |
| CarConcept | página | 154,20 | **137,70** | 213,70 | **0,64×** | 0,64 |
| FlightHelmet | fría | 1039,80 | **1032,10** | 981,00 | 1,05× | 1,07 |
| FlightHelmet | caliente | 518,60 | **525,10** | 546,30 | **0,96×** | 0,90 |
| FlightHelmet | página | 500,90 | **491,00** | 509,00 | **0,97×** | 1,01 |

(Ratio pareada: mediana de `cherry/r188` por índice de carga en el mismo
estado.) CarConcept caliente pasa de 1,24× a **1,02× (empate <5 %)** y
ningún otro estado empeora frente a r188 respecto a la serie anterior.

**Equivalencia comprobada:** los 6 volcados RGBA 512² de `warm` y `page`
(`cherry` frente a `base`) son byte a byte idénticos; los hashes de frame se
mantienen en los 9 estados (Avocado `539a0a9b29d695e0`, CarConcept
`c0efc3a6481abe93`, FlightHelmet `36c587c105e829b8`) y las cargas repetidas,
`dispose` y cancelación a mitad de carga no dejan workers ni errores de página.

**Memoria** (`--memory`, 15 cargas emparejadas con `base`, pico PSS del árbol de
Chrome menos `before`, pico absoluto y KiB DRM): Avocado caliente +103 frente a
+113 MiB (934 frente a 900; GPU 831 frente a 829), página +84 frente a +95
(612 frente a 601; GPU 226 frente a 227); CarConcept caliente +111 frente a
+98 (1329 frente a 1331; GPU 473 frente a 465), página +41 frente a +33 (732
frente a 736; GPU 161 frente a 174); FlightHelmet caliente +328 frente a +350
(2239 frente a 2237; GPU 947 frente a 957), página +74 frente a +177 (797
frente a 955; GPU 258 frente a 266). El pico absoluto es menor o comparable en
todos los casos salvo Avocado caliente (+34 MiB, con `before` 44 MiB más alto);
los +13 MiB de delta en CarConcept caliente están dentro del ruido.

**Derrotas y descartes declarados:**
- **FlightHelmet fría**: 1032,10 frente a 981,00 ms (1,05×, pareada 1,07×).
  El arranque de Chrome y la descarga del GLB de 34 MB dominan; `r188` evalúa
  sus módulos JS antes de que arranque el cronómetro y usa 4 workers KTX2,
  mientras cherry paga ~24 ms de `wasm_init` dentro de la ventana y 8 workers.
  Sondear 4 workers solo en KTX2 mejoró la fría (922 ms) pero empeoró la
  caliente (673 frente a 545 ms de `base`) y la de página, así que se descartó.
- **CarConcept caliente**: 252,60 frente a 248,40 ms (1,02×, empate <5 %,
  pareada 1,03×). `r188` sigue solapando completamente el parse con los
  workers; en Blood `decode_json` (~23 ms) y la geometría Draco se consumen
  dentro de `sdk_load_glb` y no se pueden solapar sin dividir el cargador.
- Adelgazar el JSON en todos los GLB añadía copias del GLB en Avocado (8 MB)
  sin ahorro apreciable: se limitó a chunks >16 KB.
- Adelantar el `fetch` del GLB al inicio de `mount` contiende con la descarga
  e instanciación del wasm principal en fría (FlightHelmet fría 1121 ms) y
  retrasa el fetch del GLB en caliente sin ganancia neta: se descartó.

## Calidad de SSAO y TAA con referencias independientes (2026-12-30)

Acta nueva sobre `feat/quality`, sin reescribir las secciones históricas. Se
reprodujeron primero las cifras de partida del acta
`web-post-quality-vs-three-2026-12-30` (`bench/perf-log.jsonl`) con
`js/web/test/bench-post.mjs --quality --json`: SSAO `affected_mae`
0,0232–0,0285 (según la semilla aleatoria del kernel 128 de referencia) frente a
0,0181 de three.js; TAA estático `edge_rmse` **16,724** frente a **16,062** de
three.js (menor es mejor). Adaptador: `ANGLE (Intel, Mesa Intel(R) Iris(R) Xe
Graphics (ADL GT2), OpenGL ES 3.2)`; three.js core r188 con `SSAOPass` y
`TAARenderPass` reales de 0.187.0 (r188 los eliminó).

### Causa diagnosticada antes de cambiar nada

- **SSAO:** el pase de 96 taps usaba un kernel hemisférico binario
  (`occ += 1` si `diff > bias`), rotación degenerada `vec3(rnd)` con un tes
  repeatitivo de 4×4 píxeles y un desenfoque caja 5×5 ciego a profundidad y
  normales. Eso produce ruido estructurado, halos en siluetas y una respuesta
  que no coincide con la integral de visibilidad del hemisferio.
- **TAA:** la acumulación estática ya era exacta `1/(n+1)` con 32 puntos
  Halton/Vogel idénticos a `_JitterVectors[5]` de three.js, pero recortaba el
  historial al mínimo/máximo 3×3 **del frame jittered actual**. En un borde de
  alto contraste ese intervalo excluye el color convergido y sesga el result;
  además el historial en movimiento no filtraba por profundidad ni usaba
  reconstrucción cúbica.

### Método independiente y común a ambos motores

`node js/web/test/bench-post-quality.mjs --three <build r188> --addons <addons 0.187>
--repo . --out <raw.json> --frames 20 --rounds 5`:

- **Referencia AO:** `post-quality-ref.mjs` parsea cada GLB, construye un BVH
  sobre sus triángulos en espacio mundo y traza **128 rayos coseno-ponderados
  por píxel** (Halton 2,3 + desplazamiento Cranley-Patterson por píxel, radio
  0,25) sobre la rejilla de paso 2 (256×256). No usa shader, G-buffer ni kernel
  de ninguno de los dos motores.
- **Referencia AA:** un único render supersampleado en luz lineal (8×8 estático,
  4×4 por frame en movimiento) de la misma escena y cámara, compartido por
  ambos motores.
- **Escenas:** `DamagedHelmet.glb`, `corner.glb` y `arch.glb` (estas dos
  generadas por `post-quality-scene.mjs`): 2 vistas estáticas + 1 secuencia de
  8 frames con avance de cámara (`dyaw = 0,018 rad/frame`) por escena. 5 rondas
  de 20 frames, orden alterno C/T y `readPixels(1,1)` por lote en ambos.
  `loadavg` al medir: antes `4,85 4,79 6,10`, después `5,85 4,56 3,63`.
  Sin GPU timer queries disponibles en este Chrome/ANGLE; ms/frame = tiempo de
  pared con sincronización `finish`+`readPixels`, medido igual en ambos.

### Antes / después: SSAO frente al AO por trazado (MAE del factor AO)

`affected` = píxeles donde la referencia o el motor tienen AO < 0,98.
Menor es mejor; `c/t` = ms/frame cherry3d / three.js en el mismo lote.

| Escena · vista | c3d antes | c3d después | three r188 | MAE global c3d → después / three | ms c3d antes → después / three |
|---|---:|---:|---:|---:|---:|
| helmet · v0 | 0,0864 | **0,0846** | 0,0837 | 0,0066 → 0,0066 / 0,0066 | 0,905 → 1,285 / 1,370 |
| helmet · v1 | **0,0767** | 0,0746 | 0,0715 | 0,0078 → 0,0078 / 0,0078 | 1,010 → 0,675 / 0,775 |
| helmet · moving | 0,0864 | **0,0846** | 0,0837 | 0,0066 → 0,0066 / 0,0066 | 0,765 → 0,810 / 0,775 |
| corner · v0 | 0,2399 | **0,1624** | 0,2394 | 0,0449 → 0,0288 / 0,0448 | 1,900 → 1,280 / 1,250 |
| corner · v1 | 0,2632 | **0,1559** | 0,2642 | 0,0780 → 0,0444 / 0,0780 | 1,980 → 1,355 / 1,340 |
| corner · moving | 0,2399 | **0,1624** | 0,2438 | 0,0449 → 0,0288 / 0,0451 | 1,900 → 1,280 / 1,200 |
| arch · v0 | 0,2453 | **0,1377** | 0,2399 | 0,0382 → 0,0208 / 0,0384 | 1,435 → 1,010 / 0,925 |
| arch · v1 | 0,2291 | **0,1352** | 0,2250 | 0,0605 → 0,0312 / 0,0602 | 1,685 → 0,915 / 1,100 |
| arch · moving | 0,2453 | **0,1377** | 0,2451 | 0,0382 → 0,0208 / 0,0385 | 1,560 → 0,915 / 1,015 |

Gana cherry3d en 8/9 configuraciones (empate funcional en MAE global de helmet,
derrota de 0,0031 en `affected_mae` de helmet · v1) y es más rápido en 6/9;
las dos diferencias de velocidad en `corner` (0,03–0,05 ms) están dentro del
ruido de carga. Media AO de helmet · v0: 0,9909 frente a 0,9881 del trazado y
0,9923 de three.js.

### Antes / después: TAA estático (32 frames) y en movimiento (8 frames)

| Escena · vista | edge RMSE c3d antes → después | three | MAE c3d antes → después | three | ms c3d → three |
|---|---:|---:|---:|---:|---:|
| helmet · v0 estático | 16,737 → 16,654 | **16,062** | 1,153 → 1,145 | **1,011** | 0,390 / 0,540 |
| helmet · v1 estático | 17,564 → 17,544 | **16,877** | 1,485 → 1,480 | **1,194** | 0,360 / 0,435 |
| corner · v0 estático | 8,172 → 8,233 | **2,862** | 6,753 → 6,773 | **0,786** | 0,435 / 0,500 |
| corner · v1 estático | 6,705 → 6,727 | **1,801** | 6,506 → 6,570 | **0,733** | 0,445 / 0,510 |
| arch · v0 estático | 8,502 → 8,514 | **4,217** | 3,552 → 3,572 | **0,476** | 0,380 / 0,435 |
| arch · v1 estático | 7,041 → 7,075 | **2,689** | 3,896 → 3,933 | **0,385** | 0,405 / 0,475 |

| Escena · moving | MAE medio c3d antes → después | three | edge RMSE medio c3d → three | MAE último frame c3d → three | ms c3d / three |
|---|---:|---:|---:|---:|---:|
| helmet | 2,068 → **1,887** | 3,913 | **28,191** / 47,533 | **1,998** / 5,540 | 0,375 / 0,465 |
| corner | 6,816 → 6,792 | **1,235** | **28,709** / 39,455 | 6,797 / **2,212** | 0,435 / 0,525 |
| arch | 4,399 → **4,059** | 4,937 | **45,898** / 74,917 | **4,008** / 8,906 | 0,960 / 1,135 |

TAA es más rápido en 9/9 configuraciones.

### Derrotas y empates declarados

- **TAA estático absoluto:** no supera a three.js en ninguna vista. La causa no
  es el filtro temporal: el render base de cherry3d difiere del de three.js en
  esas escenas (edge RMSE base 23,60 frente a 22,60 en helmet · v0, y 24,765
  frente a 24,652 en corner · v0 contra su propia referencia 8×8). Sobre su
  propia referencia 8×8, cherry3d TAA alcanza edge RMSE 16,736 y 4,429 frente
  a 16,062 y 2,862 de three.js; en helmet el filtro reduce el error de borde
  en 6,95 frente a 6,54 de three.js. Cerrar la brecha absoluta exige trabajar
  la paridad PBR base, fuera del área de post-proceso de esta tarea.
- **corner · moving:** cherry3d pierde en MAE (6,792 frente a 1,235) por la
  diferencia de base PBR de esa escena procedural, aunque gana en edge RMSE
  (28,709 frente a 39,455).
- **Referencia heuristic anterior (`bench-post.mjs --quality`):** al medir
  SSAO contra el `SSAOPass` de 128 taps de three.js en vez del trazado
  independiente, el nuevo SSAO puntúa `affected_mae` 0,0437 (RMSE 0,0184)
  frente a 0,0208 (RMSE 0,0073) de three.js, y `mean_ao` 0,9907 frente a 0,9923
  de esa referencia y 0,9881 del AO por trazado. Esa referencia tiene un radio
  efectivo menor y no se modificó para ganar; las cifras de decisión de esta
  acta son las del trazado independiente.

### Implementación y verificación

- WebGL2 (`pkg/cherry3d/host.web/gl/post.blood`): GTAO de 8 sectores × 6 pasos
  con ruido IGN, integración suave de horizonte, ponderación de alcance y
  sondas de silueta; bilateral 5x5 en 9 taps con peso de profundidad y normal
  derivada de la profundidad. TAA: recorte de varianza YCoCg (γ=3 estático,
  1,25 en movimiento), historial Catmull-Rom de 4 taps bilineales, rechazo por
  profundidad usando la profundidad del frame anterior en el canal alfa del
  historial y mezcla mínima 0,35 en movimiento.
- WebGPU (`js/web/wgsl/post.wgsl`): mismo GTAO, bilateral y TAA; la cadena
  completa WebGL2/WebGPU mantiene `mae` 1,787 (< 2) en
  `js/web/test/wgpu-fallback-browser-test.mjs`, con `ALL POST CHECKS PASSED`,
  `blood check`, `blood lint`, `tools/ai-gates.sh no-gpu`, `docs`, `size` y
  `js/web/test/*browser-test.mjs` en verde. Flags a 0 siguen bit a bit
  idénticos al camino directo. Entrada en `bench/perf-log.jsonl`:
  `web-post-ssao-gtao-taa-ycocg-2026-12-30`.

## Carga comprimida: plantilla de shaders y parser JSON (2027-01-01, 15 cargas alternas)

Partiendo del acta anterior (FlightHelmet fría 1032,10 frente a 981,00 ms,
1,05×; CarConcept caliente 252,60 frente a 248,40, 1,02×) se perfiló de nuevo
**ambos motores** por fases con `js/web/test/bench-load.mjs --timeline` y
`js/web/test/phase-report.mjs`, alternando `cherry` (esta rama), `base`
(`5ca55bc`) y `three` (r188) 15 veces por estado. Adaptador
`ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL ES 3.2)`,
`google-chrome-stable --headless=new --use-angle=gl`, perfil y caché Mesa
nuevos en `cold`, ASTC/ETC2/ETC1 ocultos en ambas páginas para subir BC7
idéntico, `loadavg` 1 min entre 0,9 y 4,9. Todas las cargas, hashes y versiones
están en [`raw-web-load-coldload15.json`](browser/out/threejs-suite/raw-web-load-coldload15.json),
las medianas por fase en
[`raw-web-load-coldload-phases15.json`](browser/out/threejs-suite/raw-web-load-coldload-phases15.json)
y la memoria en
[`raw-web-load-coldload-memory15.json`](browser/out/threejs-suite/raw-web-load-coldload-memory15.json).

| Modelo | Estado | `base` ms | `cherry` ms | r188 ms | cherry/r188 | ratio pareada |
|---|---|---:|---:|---:|---:|---:|
| Avocado | fría | 193,5 | **194,2** | 212,3 | **0,915×** | 0,911 |
| Avocado | caliente | 103,4 | **100,6** | 132,9 | **0,757×** | 0,769 |
| Avocado | página | 84,7 | **83,1** | 110,4 | **0,753×** | 0,779 |
| CarConcept | fría | 1154,1 | **1156,0** | 1235,1 | **0,936×** | 0,938 |
| CarConcept | caliente | 212,2 | **211,5** | 228,4 | **0,926×** | 0,929 |
| CarConcept | página | 108,0 | **102,9** | 184,9 | **0,557×** | 0,547 |
| FlightHelmet | fría | 845,6 | **731,4** | 805,1 | **0,908×** | 0,901 |
| FlightHelmet | caliente | 383,1 | **350,3** | 430,0 | **0,815×** | 0,819 |
| FlightHelmet | página | 359,5 | **345,2** | 384,2 | **0,898×** | 0,905 |

(Ratio pareada: mediana de `cherry/r188` por índice de carga en el mismo
estado.) Los 9 estados ganan ahora >5 % frente a r188 tanto en mediana como
pareada; las dos derrotas/empates del acta anterior desaparecen.

**Perfil por fases (medianas de 15 cargas, ms):**

| fase | CarConcept caliente cherry / base / r188 | FlightHelmet fría cherry / base / r188 |
|---|---|---|
| `fetch GLB` | 2,4 / 2,5 / 2,6 | 30,6 / 27,8 / 35,9 |
| `fetch códecs` | 15,7 / 19,2 / 3,6 | 67,9 / 67,0 / 2,5 |
| `init wasm` | 7,6 / 0 / 0 | 15,7 / 0 / 0 |
| Draco (workers) | 28,4 / 28,6 / 59,1 | 0 / 0 / 0 |
| KTX2 (workers) | 40,2 / 40,3 / 55,1 | 384,5 / 380,0 / 389,9 |
| `cherry3d_sdk_load_glb` | **24,9** / 80,2 / 73,4 | 50,0 / 513,5 / 439,1 |
| `mounted` (absoluto) | 88,5 / 93,3 / 84,2 | 545,7 / 565,7 / 492,9 |
| primer frame (desde `mounted`) | 122,8 / 120,2 / 142,6 | **185,9** / 276,9 / 314,5 |
| compilación/enlace shaders (vanos) | 79,0 / 85,0 / 126,5 | 535,7 / 553,2 / 235,3 |
| subida a GPU | 6,9 / 6,4 / 6,6 | 44,1 / 43,3 / 61,8 |

El primer frame de FlightHelmet fría cae 91 ms (276,9 → 185,9) porque Mesa
compila las variantes PBR en paralelo con los 380 ms de workers KTX2 en vez de
bloquear `getProgramParameter` tras `mounted`. En CarConcept caliente el parseo
wasm baja de 36,4 (acta anterior) a 24,9 ms y `mounted` de 103,1 a 88,5 ms.

**Ruta crítica recortada:**
1. `pkg/cherry3d/loaders/gltf/{raw_json_doc,json_scan}.blood` y
   `raw_json.blood`: pase único de las claves raíz en `j_decode_raw_doc`
   (antes 22 búsquedas `jc_find` que reescanneaban el documento), rutas ASCII
   rápidas en `jc_string`/`jc_skip_string`, `std.u64.div_rem_wide` en la
   división exacta decimal→f64 y eliminación de `@inline(never)` en los
   helpers pequeños. El JSON de 110.932 B de CarConcept pasa de **22,6 a 6,25 ms**
   por llamada, bit a bit idéntico (`raw_json_tests.blood` y `std.num.parse_f64`).
2. `examples/web-runtime/{main,gltf_load,codec}.blood` y `js/web/load.js`:
   `cherry3d_sdk_load_plan` divide la carga en planificación y montado; la
   primera carga de un documento con KTX2 sin Draco parsea el JSON y escribe
   las variantes PBR en un `plan` de 1 MiB para encolar `k.prog` mientras los
   workers transcodifican. `write_variant_shader` comparte `variant_defines`
   con `plan_variant_shader` (slice de origen y destino disjuntos).
3. `js/web/load.js`: se eliminó la copia redundante del blob KTX2 codificado
   desde `db` a JS (`bytes().slice` para `kind === 2`, ~34 MB en FlightHelmet,
   ~43 ms de trabajo muerto tras los workers); se retiró `slim()` (con el
   parser a 6,25 ms el re-serializado en JS ya no compensa) y `read_f32s`/
   `read_u32s`/`read_u16s` leen sobre un slice acotado con puntero incremental.
4. `js/web/test/bench-load.mjs`: `--net <kbps>` añade un cubo de tokens
   compartido (ancho de banda agregado + 20 ms RTT) para medir red 4G.

**Equivalencia comprobada:** los hashes de frame se mantienen en los 9
estados (Avocado `539a0a9b29d695e0`, CarConcept `c0efc3a6481abe93`,
FlightHelmet `36c587c105e829b8`) y son idénticos entre `base` y `cherry`;
`js/web/test/load-lifecycle-browser-test.mjs` pasa (3 cargas repetidas,
`dispose`, cancelación a mitad de carga y hash estable).

**Memoria** (`--memory`, 15 cargas emparejadas, pico PSS del árbol de Chrome
menos `before`, pico absoluto y KiB DRM): FlightHelmet fría +461 frente a
+456 MiB de `base` (937 frente a 933; GPU 224 frente a 223), caliente +338
frente a +365 (2393 frente a 2537; GPU 1133 frente a 1123), página +83 frente
a +83 (1177 frente a 1192; GPU 302 frente a 304). Sin aumento de memoria
respecto a `base`; dos cargas menos de blobs KTX2 en JS.

**Carga de glTF sin comprimir y red 4G** (15 cargas alternas, mismos motores;
[`raw-web-load-coldload-raw15.json`](browser/out/threejs-suite/raw-web-load-coldload-raw15.json)
y [`raw-web-load-coldload-net4g15.json`](browser/out/threejs-suite/raw-web-load-coldload-net4g15.json)):

| Caso | Estado | `base` ms | `cherry` ms | r188 ms | cherry/r188 |
|---|---|---:|---:|---:|---:|
| RiggedFigure-Binary (50 KiB) | fría | 86,3 | **87,2** | 94,1 | **0,927×** |
| RiggedFigure-Binary | caliente | 20,0 | **20,0** | 25,3 | **0,791×** |
| Avocado-Binary (8,1 MB) | fría | 191,2 | **193,8** | 207,3 | **0,935×** |
| CarConcept-Binary (11,8 MB) | fría | 1091,5 | **1099,2** | 1104,5 | **0,995×** (empate) |
| CarConcept-Draco-KTX2 · 4G 10 Mbit/s | fría | 5045,7 | **5036,5** | 4394,1 | 1,146× (derrota) |
| RiggedFigure-Binary · 4G 10 Mbit/s | fría | 844,1 | **848,1** | 152,4 | 5,57× (derrota) |

**Derrota en 4G declarada:** el cronómetro de `bench-load.mjs` arranca tras
importar los módulos ES de la página. r188 descarga `three.core.js` (1,5 MB) y
`three.module.js` (675 KB) *antes* de `begin()`, mientras cherry descarga
`cherry3d-web.wasm` (811 KB), `index.js` (15 KB), `load.js` (13 KB) y los
códecs (687 KB) *dentro* de la ventana. Con enlace compartido a 10 Mbit/s esa
asimetría domina en fría, aunque el total transferido de cherry es menor
(~5,0 frente a ~6,7 MB en CarConcept-Draco-KTX2). Medir desde la navegación
completa exigiría cambiar el inicio del cronómetro de ambos motores, fuera de
esta acta.

**Descartes medidos:** preenqueue de variantes en modelos con Draco antes de
los workers (0,975 → 1,016 pareada por contención con 8 workers Draco) y tras
ellos (0,943 → 0,957 pareada por contención con KTX2); lector de objetos de
pase único `js_field` (revertido: con claves ausentes obligaba a reescanear y
rompía `C3D-0042`/`0043`, sin ganancia neta frente al pase único de raíz más
`@inline` de los helpers); `prewarmShaders` en GLB sin comprimir (bimodalidad
de +37 ms en Avocado-Binary fría, acotado a `ops.length && ops[0] !== 1`).

## Verificación del método y corrección de IBL/TAA/SSAO (2026-01-01)

Acta sobre `feat/taa`, sin borrar las derrotas del acta anterior ni cambiar su
referencia. Se verificó primero la sospecha del acta anterior («la diferencia
del PBR base»): **`bench-post-quality.mjs` comparaba ambos motores contra una
única referencia SSAA común** (`window.ssaa('three', ...)`), no contra la
referencia SSAA de cada motor. Por tanto la métrica anterior mezclaba error de
antialiasing y error del PBR base. Se publican ahora tres métricas separadas:

- **AA aislado** (`*_own`): error de cada motor contra **su propio** SSAA 8×8
  estático / 4×4 por frame en movimiento.
- **PBR base neutral** (`neutral_base`): `js/web/test/post-quality-neutral.mjs`
  implementa la ecuación glTF 2.0 metallic-roughness en un shader GLSL
  independiente (ni cherry3d ni three.js) con un atlas de irradiancia HDR
  coseno-ponderada calculado por cuadratura esférica determinista en JS desde
  el mismo `.hdr`; geometría, cámara, texturas GLB, sombras y luz direccional
  comunes.
- **Referencia común antigua** (sin cambios): SSAA 8×8/4×4 de three.js y AO
  por trazado de 128 rayos/píxel de `post-quality-ref.mjs`.

### Causa real del PBR base: IBL difusa, no el filtro temporal

El último mip de `prefilter_ggx_cube_mips`
(`pkg/cherry3d/render/cpu/texture.blood`) integraba tres caras plegadas con
pesos GGX en vez de la convolución coseno del hemisferio; contra la irradiancia
neutral exacta daba 0,797 frente a 0,831 (+Y) y 0,592 frente a 0,828 (−X).
Se sustituyó por integración determinista ponderada por ángulo sólido
(`prefilter_cosine_irradiance_level_ibl` en `pkg/cherry3d/render/cpu/ibl.blood`),
sin coste por frame. Test `l3: the coarsest IBL mip is an exact
cosine-weighted irradiance convolution`. Se comprobó también que el pase de
sombras direccional por defecto del runtime GLB sí está activo sin luces
puntuales (`gltf_frame.blood`), de modo que el banco mantiene sombras activadas
en ambos motores como en el acta anterior.

### Otras correcciones

- **TAA estático no convergente:** `GLSL_WEB_POST_TAA` y `fs_taa` de
  `js/web/wgsl/post.wgsl` recortaban el historial estático a la varianza YCoCg
  3×3 del frame jittered actual, excluyendo el color convergido en bordes.
  Con cámara estática no hay disoclusión: se desactiva el recorte y la
  acumulación `1/(n+1)` converge a la media exacta de las 32 muestras jitter.
- **SSAO:** el sesgo de horizonte `F_POST_SSAO_BIAS` de 0,01 excluía oclusiones
  de contacto reales; 0,0 minimiza `affected_mae` frente al trazado en las 9
  configuraciones sin añadir taps ni coste.

### Después: SSAO (`affected_mae`, menor es mejor; `ms/frame` medido igual)

| Escena · vista | antes c3d | después c3d | three r188 | ms c3d / three |
|---|---:|---:|---:|---:|
| helmet · v0 | 0,0846 | **0,0757** | 0,0862 | 0,630 / 0,755 |
| helmet · v1 | 0,0746 | **0,0688** | 0,0716 | 0,905 / 1,060 |
| helmet · moving | 0,0846 | **0,0757** | 0,0818 | 0,845 / 1,010 |
| corner · v0 | 0,1624 | **0,0575** | 0,2447 | 1,300 / 1,295 |
| corner · v1 | 0,1559 | **0,0656** | 0,2714 | 2,145 / 2,170 |
| corner · moving | 0,1624 | **0,0575** | 0,2275 | 1,170 / 1,205 |
| arch · v0 | 0,1377 | **0,0602** | 0,2482 | 1,070 / 1,065 |
| arch · v1 | 0,1352 | **0,0692** | 0,2267 | 0,985 / 1,010 |
| arch · moving | 0,1377 | **0,0602** | 0,2389 | 0,915 / 0,985 |

SSAO gana en 9/9 configuraciones sin añadir taps (solo cambia el valor del
sesgo), con ms/frame igual o menor que three en 8/9 y sin regresión frente al
acta anterior.

### Después: TAA estático (32 frames) y en movimiento (8 frames)

`común` = referencia SSAA de three (antigua); `propio` = SSAA del mismo motor
(aisla el filtro); `neutral` = MAE del PBR base contra la referencia glTF.

| Escena · vista | edge RMSE común antes → después / three | edge RMSE propio c3d / three | MAE propio c3d / three | MAE neutral c3d / three | ms c3d / three |
|---|---:|---:|---:|---:|---:|
| helmet · v0 | 16,654 → 16,658 / **16,062** | 16,790 / **16,062** | 1,026 / **1,011** | 6,619 / **6,386** | 0,375 / 0,505 |
| helmet · v1 | 17,544 → 17,518 / **16,877** | 17,824 / **16,877** | 1,235 / **1,194** | 7,999 / **7,759** | 0,530 / 0,690 |
| corner · v0 | 8,233 → 4,699 / **2,862** | 2,924 / **2,862** | **0,451** / 0,786 | **22,304** / 25,207 | 0,410 / 0,510 |
| corner · v1 | 6,727 → 3,604 / **1,801** | **1,473** / 1,801 | **0,385** / 0,733 | **27,745** / 30,470 | 0,475 / 0,580 |
| arch · v0 | 8,514 → 5,954 / **4,217** | 4,394 / **4,217** | **0,399** / 0,476 | **9,466** / 11,070 | 0,350 / 0,425 |
| arch · v1 | 7,075 → 4,322 / **2,689** | 2,898 / **2,689** | **0,342** / 0,385 | **12,652** / 14,269 | 0,380 / 0,465 |

| Escena · moving | MAE medio común antes → después / three | edge RMSE común c3d / three | MAE propio c3d / three | edge RMSE propio c3d / three | ms c3d / three |
|---|---:|---:|---:|---:|---:|
| helmet | 1,887 → **1,857** / 3,913 | **28,111** / 47,533 | **1,778** / 3,913 | **28,114** / 47,533 | 0,385 / 0,490 |
| corner | 6,792 → 3,107 / **1,235** | **28,291** / 39,455 | **0,862** / 1,235 | **28,127** / 39,455 | 0,440 / 0,500 |
| arch | 4,059 → **2,302** / 4,937 | **45,706** / 74,917 | **1,229** / 4,937 | **45,335** / 74,917 | 0,350 / 0,420 |

TAA es más rápido en 9/9 configuraciones, gana el AA aislado en MAE en
corner/arch (estático y en movimiento) y en los tres escenarios en movimiento,
y gana `edge_rmse` propio en `corner · v1`.

### Derrotas que quedan (declaradas, sin borrar las anteriores)

- **TAA estático absoluto frente a la SSAA común de three:** sigue perdiendo
  en las 6 vistas (0,60–1,80 de `edge_rmse`). El filtro ya no es la causa
  principal: el AA aislado iguala al de three (peor margen 5,7 %) y la
  diferencia absoluta viene del ~3 sRGB de brillo entre la PMREM de three y la
  convolución coseno exacta de cherry, más un pequeño desajuste del PCF de
  sombras. No se hinchó artificialmente la IBL para igualar a three: la
  referencia neutral coloca a cherry ~2–3 sRGB más cerca que a three en
  corner/arch.
- **Corner · moving en la referencia común:** MAE 3,107 frente a 1,235 por
  esa misma diferencia de brillo base, aunque el AA aislado gana (0,862 frente
  a 1,235) y `edge_rmse` gana en común y propio.
- **Helmet · neutral:** three queda 0,23–0,24 sRGB más cerca de la referencia
  glTF neutral porque el shader neutral no modela el multiscatter especular
  completo de materiales metálicos/texturizados.

Golden afectado (commit separado): `GLTF_OFF_HASH` en
`js/web/test/post-browser-test.mjs` pasa de `53ef6d06…` a `7d37c52f…` por la
corrección IBL; medido en ese frame 512×512: 25230/262144 px cambiados, máx.
6/255, media 1,47/255 sobre canales cambiados. `tools/pictures.sh --check`
(19/19 goldens PNG) permanece sin diff.

Comandos y scripts: `js/web/test/bench-post-quality.mjs`,
`post-quality-neutral.mjs`, `post-quality-ref.mjs`, `post-quality-scene.mjs`.
Entrada en `bench/perf-log.jsonl`: `web-post-quality-taa-ssao-ibl-2027-01-01`.
