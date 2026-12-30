# Luces puntuales y sombras en el runtime web (`web_runtime`)

Medición de `js/web/test/lights-bench.mjs` frente a **three.js r188**
(`/home/jp/.cache/c3d-wt/tmp/node_modules/three`, sin commitear) en
`google-chrome-stable --headless=new --use-angle=gl`, 256×256, perfil nuevo en
`/home/jp/.cache/c3d-wt/tmp`. Protocolo: **5 cargas de página**, lotes
alternos cherry/three de 20 frames, **una sincronización `gl.finish()` por
lote en ambos motores**, mediana de las 5 cargas por caso. Un único llamado
JS→wasm por frame (`cherry3d_sdk_frame`), 0 imports wasm→JS.

| Caso | cherry ms/frame | three.js ms/frame | Nota |
|---|---:|---:|---|
| 1 luz | 0,020 | 0,025 | |
| 16 luces | 0,020 | 0,015 | |
| 64 luces | 0,025 | 0,020 | |
| 256 luces | 0,060 | 0,010 (una pasada) / 1,350 (4×64 aditivo) | listas por tiles en wasm |
| sombra de foco | 0,025 | 0,020 | atlas 1024², slot 512² |
| sombra de punto | 0,030 | 0,025 | 6 caras 170² en slot 512² |
| cascadas direccionales (2) | 0,010 | 0,025 | split logarítmico en wasm |

`loadavg` al inicio: `3.73 5.60 11.05`; al final: `3.51 5.53 11.00`.
Límites del driver: `MAX_FRAGMENT_UNIFORM_VECTORS=1024`,
`MAX_COMBINED_TEXTURE_IMAGE_UNITS=64`.

## ¿Tiene three.js r188 límite de luces?

No hay un techo fijo en el código: `NUM_POINT_LIGHTS = lights.point.length` y
el shader se recompila por número de luces. El límite real es el presupuesto de
uniforms del fragment shader (`MAX_FRAGMENT_UNIFORM_VECTORS`, 1024 en este
driver ANGLE GL): cada `PointLight` ocupa varios `vec4`, por lo que con 256
luces y materiales con mapas el programa puede exceder 1024 y fallar al
compilar (`FRAGMENT shader uniforms count exceeds
MAX_FRAGMENT_UNIFORM_VECTORS(1024)`, observado en esta sesión). cherry3d no
recompila: guarda hasta 256 luces en una textura RGBA32F y sube listas por
tiles (32×32 px, hasta 63 luces/tile) calculadas en wasm.

## Paridad por píxel (`js/web/test/lights-browser-test.mjs`)

- Puntual simple y PBR, atenuación física con `range` y penumbra de cono:
  **error máximo en primer plano 1/255**, MAE 0,00 (centro, borde, fuera del
  cono); sin luces nuevas la imagen sigue idéntica bit a bit
  (`flags=0 GLB hash e2ca444f2071`).
- `KHR_lights_punctual` (point, spot con `spot.innerConeAngle` y
  `outerConeAngle`, intensidad y `range`): **1/255**.
- 64 y 256 luces: **1/255** (256 frente a referencia aditiva 4×64 de
  three.js, por el límite de uniforms de una sola pasada).
- Sombras de foco y de punto (material simple): **interiorMax=1/255** frente a
  referencia analítica Lambert + ray/AABB; en PBR frente a three.js, MAE de
  primer plano 0,03 y 0,24 respectivamente.

## Deuda abierta

- Las cascadas direccionales calculan 2 splits logarítmicos y 2 matrices en
  wasm (`cascade_split`), pero la selección/muestreo de cascada en el headless
  ANGLE GL de esta sesión no produce aún una sombra visible (error en primer
  plano 238/255 simple, 115/255 PBR con `fgMae=0,09`). Queda por ajustar el
  mapeo de profundidad de cascada y verificarlo con GPU real.
- La sombra de foco y de punto usa PCF 3×3 sobre `sampler2D` con atlas de
  profundidad; no se ha probado aún con `EXT_color_buffer_float` ausente.
