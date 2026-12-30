# Luces puntuales y sombras en el runtime web (`web_runtime`)

## Aviso sobre la medición anterior

**Los tiempos publicados antes en este fichero (0,010–0,060 ms/frame, con
three.js r188 "más rápido" a 256 luces que a 1) NO SON VÁLIDOS.** Se midieron
con un canvas de 256×256, material simple, 20 ticks por lote y una sincronización
`gl.finish()` que no esperaba al trabajo de fragmentos en ANGLE GL: el reloj
capturaba la sumisión, no la ejecución. Se descartan íntegramente.

Tampoco son válidas las cifras de la primera medición válida con el shader PBR
sin especializar (1,257 / 5,540 / 19,352 / 19,630 ms/frame para 1/16/64/256
luces, sombra de foco 1,590, cascadas 1,075): corresponden al shader único con
todas las ramas y al mapa direccional repintado aunque ningún programa lo
leyera. Se conservan aquí como referencia histórica del before.

## Protocolo válido (`js/web/test/lights-bench.mjs`)

- **1600×900**, GLB PBR compartido por ambos motores (`heavy.glb`: muro a
  pantalla completa + 40 esferas, 41 primitivas, `roughness=0.9`, `metalness=0`).
- **MISMAS luces activas** en cherry3d y three.js r188 (posición, color,
  `distance`, `decay`), dentro del frustum de cámara: 1, 16, 64 y 256 luces,
  además de sombra de foco, sombra de punto y 2 cascadas direccionales.
- **5 cargas de página**, **4 lotes alternos de 60 ticks del reloj por carga**
  (240 frames por caso y motor), **una sincronización por lote en ambos**
  (`readPixels` de 1 píxel, que fuerza la finalización del fragment shader;
  `gl.finish()` no lo hacía en este driver). Se publica la mediana de las 5 cargas.
- Un único llamado JS→wasm por frame (`cherry3d_sdk_frame`), 0 imports wasm→JS.
- Driver: `google-chrome-stable --headless=new --use-angle=gl`, perfil nuevo en
  `/home/jp/.cache/c3d-wt/tmp`, `three@0.188.0` sin commitear.

## Resultados (mediana de 5 cargas, ms/frame)

| Caso | Antes (shader único) | cherry3d | three.js r188 | Vía three.js | Vía cherry3d / ratio |
|---|---:|---:|---:|---|---|
| 1 luz | 1,257 | **0,369** | 0,537 | una pasada | variante `DIRECT_LIGHTS`, 1,46× |
| 16 luces | 5,540 | **1,526** | 2,853 | una pasada | tiles 32 px, 1,87× |
| 64 luces | 19,352 | **6,042** | 11,188 | una pasada | tiles 32 px, 1,85× |
| 256 luces | 19,630 | **24,082** | 48,621 | depth pre-pass + 2×192 aditivo | tiles 32 px, 2,02× |
| sombra de foco | 1,590 | **0,720** | 0,732 | una pasada | atlas en caché + PCF 9 taps, 1,02× |
| sombra de punto | 0,583 | **0,750** | 0,995 | una pasada | atlas en caché + PCF 9 taps, 1,33× |
| cascadas direccionales (2) | 1,075 | **0,589** | 0,738 | una pasada | atlas en caché + 1 cascada pesada, 1,25× |

`loadavg` al inicio: `4.48 4.79 4.22`; al final: `6.37 5.16 4.43`.
Adaptador en **ambos** motores: `ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics
(ADL GT2), OpenGL ES 3.2)`, 1600×900, `highp=23`. Todas las cargas y lotes se
publican en `js/web/test/lights-bench.mjs` (`--json` imprime las 5 cargas por
caso). Medición tras integrar `main` (`0801e504`): almacén de mallas, WebGPU,
códecs KTX2/Draco y materiales KHR; las luces del almacén usan
`P_INST_LIT`/`P_INST_LIT_LINEAR` y WebGPU declina con aviso (`no punctual
lights; using WebGL2`), verificado en `js/web/test/lights-store-browser-test.mjs`.

## Causa medida y optimizaciones

El cuello estaba en el fragment shader PBR, no en wasm ni en el bucle GL: con
1 draw el perfilado de `web-pbr-shader-variants` ya dio CPU wasm 0,005 ms y bucle
JS 0,015 ms por frame. Con 41 primitivas el coste de CPU+sumisión sin
sincronizar es 0,06–0,20 ms/frame frente a 0,37–24,45 ms/frame con GPU
sincronizada. Lo que dominaba:

1. **Shader único con todas las ramas** (sombras, focos, sol, IBL, tiles,
   6 mapas): se compilan variantes por máscara de features (`NO_PSHADOW`,
   `PLAIN_POINTS`, `DIRECT_LIGHTS`, `NO_CSM`, `NO_DIR`, `NO_INDIRECT`) sobre
   los defines del material; 1 luz pasó de 1,257 a 0,370 ms.
2. **Orden de opacos y sombreado oculto**: opacos iluminados de delante→detrás
   y no repintar el mapa direccional que ningún programa muestrea.
3. **Tiles por fragmento con coste fijo**: cuando casi todas las luces cubren
   casi toda la pantalla, el shader recorre las luces directamente sin leer
   máscaras; `DIRECT_LIGHT_MAX=8` y cobertura ≥75 % deciden en wasm (sin
   recompilar). Las listas por tile nunca pierden luces para cualquier tamaño
   de buffer.
4. **PCF de sombras**: `texelFetch` entero sobre el atlas (equivalente bit a
   bit al muestreo `NEAREST` con clamp), reutilización de los 4 taps de las
   esquinas en la caída de 9 taps, early-out cuando las 4 esquinas coinciden,
   salto del BRDF cuando la sombra anula la irradiancia y caché del atlas por
   firma FNV-1a de los inputs (matrices + transforms), invalidada en carga y
   pérdida de contexto. La variante de focos/punto consume 41 draws/frame sin
   repetir el depth pre-pass.
5. **Cascadas**: ajuste ceñido de cada frustum y muestreo solo de la cascada
   con peso en la mezcla.

La imagen de los 8 casos y del caso texturizado es **idéntica bit a bit**
(`0/255` canales cambiados, hash SHA-256 por caso) frente a la compilación
anterior a estas optimizaciones; frente a three.js r188 el máximo es 1/255 en
los casos sin sombra y las puertas de MAE en los casos con sombra.

## ¿Tiene three.js r188 límite de luces?

No hay un techo fijo: `NUM_POINT_LIGHTS = lights.point.length` y el shader se
recompila por número de luces. El límite real es el presupuesto de uniforms del
fragment shader (`MAX_FRAGMENT_UNIFORM_VECTORS=1024` en este driver): a 256
luces con material PBR la compilación de una sola pasada falla con
`FRAGMENT shader uniforms count exceeds MAX_FRAGMENT_UNIFORM_VECTORS(1024)`.
La mejor vía que funciona en three.js r188 es **acumulación aditiva lineal en
pasadas de 192 luces** sobre un `HalfFloatType` render target (con depth
pre-pass y pase final de codificación sRGB), equivalente a la suma de
iluminación directa, que es lineal. cherry3d no recompila: guarda hasta 256
luces en una textura RGBA32F y calcula listas por tiles de 32×32 px (hasta 63
luces/tile) en wasm.

## Paridad por píxel

- Puntual simple y PBR, atenuación física, `range` y penumbra: **1/255**;
  `KHR_lights_punctual`: **1/255**; 64 y 256 luces (256 frente a la referencia
  aditiva): **1/255**. Sin luces nuevas el hash GLB bit-exacto se mantiene
  (`e2ca444f2071`).
- Sombras de foco y de punto (simple): **interiorMax=1/255** frente a
  referencia analítica Lambert + ray/AABB; PBR frente a three.js: fgMae 0,03 y
  0,10.
- Cascadas direccionales (`js/web/test/cascades-browser-test.mjs`): frente al
  **CSM de three.js r188** (`examples/jsm/csm/CSM.js`, `mode='practical'`,
  `fade=true`, 2 cascadas, `maxFar=40`), con un objeto cerca y otro lejos en
  cascadas distintas: `breaks=[0.275625,1]` idénticos, **fgMae=0,14/255**,
  mae=0,09/255.
