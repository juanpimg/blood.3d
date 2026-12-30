# Luces puntuales y sombras en el runtime web (`web_runtime`)

## Aviso sobre la medición anterior

**Los tiempos publicados antes en este fichero (0,010–0,060 ms/frame, con
three.js r188 "más rápido" a 256 luces que a 1) NO SON VÁLIDOS.** Se midieron
con un canvas de 256×256, material simple, 20 ticks por lote y una sincronización
`gl.finish()` que no esperaba al trabajo de fragmentos en ANGLE GL: el reloj
capturaba la sumisión, no la ejecución. Se descartan íntegramente.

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

| Caso | cherry3d | three.js r188 | Vía three.js |
|---|---:|---:|---|
| 1 luz | 1,257 | 0,542 | una pasada |
| 16 luces | 5,540 | 2,858 | una pasada |
| 64 luces | 19,352 | 11,190 | una pasada |
| 256 luces | 19,630 | 67,612 | 4×64 aditivo lineal |
| sombra de foco | 1,590 | 0,908 | una pasada |
| sombra de punto | 0,583 | 0,795 | una pasada |
| cascadas direccionales (2) | 1,075 | 0,797 | una pasada |

`loadavg` al inicio: `5.50 5.15 6.57`; al final: `9.95 6.48 6.77`.
Todas las cargas y lotes se publican en `js/web/test/lights-bench.mjs`
(`--json` imprime las 5 cargas por caso). Con 256 luces cherry3d es ~3,4×
más rápido que la mejor vía de three.js r188 en este driver; con 1–64 luces
three.js es ~1,7× más rápido en este escenario PBR de 41 primitivas (el coste
de cherry3d domina el bucle de tiles por fragmento). Las sombras de punto y
cascadas de three.js se midieron en ~0,8 ms, por debajo de 1 ms en este driver;
son mediciones reales y verificadas con sincronización, no artefactos del reloj.

## ¿Tiene three.js r188 límite de luces?

No hay un techo fijo: `NUM_POINT_LIGHTS = lights.point.length` y el shader se
recompila por número de luces. El límite real es el presupuesto de uniforms del
fragment shader (`MAX_FRAGMENT_UNIFORM_VECTORS=1024` en este driver): a 256
luces con material PBR la compilación de una sola pasada falla con
`FRAGMENT shader uniforms count exceeds MAX_FRAGMENT_UNIFORM_VECTORS(1024)`.
La mejor vía que funciona en three.js r188 es **acumulación aditiva lineal en
4 pasadas de 64 luces** sobre un `HalfFloatType` render target, con pase final
de codificación sRGB (equivalente a la suma de iluminación directa, que es
lineal). cherry3d no recompila: guarda hasta 256 luces en una textura RGBA32F
y calcula listas por tiles de 32×32 px (hasta 63 luces/tile) en wasm.

## Paridad por píxel

- Puntual simple y PBR, atenuación física, `range` y penumbra: **1/255**;
  `KHR_lights_punctual`: **1/255**; 64 y 256 luces (256 frente a la referencia
  aditiva 4×64): **1/255**. Sin luces nuevas el hash GLB bit-exacto se mantiene
  (`e2ca444f2071`).
- Sombras de foco y de punto (simple): **interiorMax=1/255** frente a
  referencia analítica Lambert + ray/AABB; PBR frente a three.js: fgMae 0,03 y 0,24.
- Cascadas direccionales (`js/web/test/cascades-browser-test.mjs`): frente al
  **CSM de three.js r188** (`examples/jsm/csm/CSM.js`, `mode='practical'`,
  `fade=true`, 2 cascadas, `maxFar=40`), con un objeto cerca y otro lejos en
  cascadas distintas: `breaks=[0.275625,1]` idénticos, **fgMae=0,28/255**
  (926 píxeles de borde con error >5 sobre 262144; 0,35 %).
