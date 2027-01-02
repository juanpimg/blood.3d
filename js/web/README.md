# @cherry3d/web

Puente mínimo entre el navegador y el runtime wasm de cherry3d. El usuario no
escribe JavaScript de aplicación: la escena, la animación, la cámara, el
picking, el culling, el orden de transparencias y la caché de estado GL viven
en `examples/web-runtime` (Blood).

## Uso

```sh
bash js/web/build.sh          # genera los 3 wasm (web, core, gltf) y los códecs on-demand
python3 -m http.server 8000   # desde la raíz del repo
```

 `build.sh` compila tres wasm con la misma ABI: `dist/cherry3d-web.wasm`
(completo), `dist/cherry3d-core.wasm` (escena, geometrías, cámara, materiales y
luz básica) y `dist/cherry3d-gltf.wasm` (núcleo + glTF/PBR/IBL). `index.js`
elige `core` o `gltf` automáticamente según `data-gltf`/`data-env`/`data-features`
y `api.js` según las opciones de `createScene`; las opciones avanzadas cargan
el runtime completo, de modo que la API y la imagen no cambian. Llama a
`build-codecs.sh`, que descarga con versiones fijadas Draco 1.5.9 y
KTX-Software 4.4.2 + wasi-sdk en `CHERRY3D_WEB_CODEC_DEPS` (por defecto
`/tmp/opencode/c3d-web-codecs`) y genera `dist/cherry3d-draco.wasm` y
`dist/cherry3d-ktx2.wasm`. Ninguno de los tres `.wasm` se versiona.

Abre `http://localhost:8000/js/web/examples/cube.html`. El HTML solo declara
un `<canvas data-cherry3d data-wasm="...">` y carga `../index.js`: cero líneas
de JavaScript de aplicación. `js/web/examples/gltf.html` hace lo mismo con
`data-gltf="..."` y `data-env="..."` y carga `films/showcase/assets/Fox.glb`
(CC0 1.0) con el HDR `studio_small_09_1k.hdr` (CC0 1.0). `data-aniso="4"`
solicita anisotropía (por defecto 1, como three.js).

## Paquete publicable (`@cherry3d/web`)

`package.json` declara `files` con todo lo que el runtime carga (los shaders
`wgsl/*.wgsl`, `dist/load.js`, `dist/workers.js`, los módulos `.wasm`, `assets/` y
los ejemplos), más `LICENSE`, `NOTICE` y `THIRD-PARTY-NOTICES.md` (Draco,
Basis/KTX2, DejaVu Sans, FXAA y assets de ejemplo), y nada de tests, codecs
fuente ni scripts de build. Sigue en `"private": true`: `npm pack` genera un
tarball para instalar en proyectos locales sin publicar en npm ni crear tokens.

`api.js` + `api.d.ts` (`@cherry3d/web/api`) ofrecen una capa opcional y tipada
sobre la memoria compartida del wasm: `createScene`, `mesh`, `geometry`,
`material`, `mesh`, `instances`, `light`, `pointLight`, `camera`, `crowd`, `clip`,
`post`, `animate`, `onPick`, `resize`, `frame`, `pause`, `resume`, `dispose`.
`index.js` sigue en 5110 B brotli de 5120; `api.js` añade 8390 B brotli propios
(geometrías compartidas, liberación de huecos, validación y `InstancedMesh`).
Funciona sin configuración
con `<script type="module">` y con Vite. Guía y tabla three.js → cherry3d en
`docs/migration-threejs.md` del repositorio.

```sh
sh js/web/test/api-npm-check.sh   # pack + instalación en proyectos vacíos + Chrome
```

## Qué funciona

- Cubo girando, esfera transparente y plano con luz ambiente y direccional.
- GLB 2.0 en wasm: jerarquía, mallas multi-primitiva, PBR metálico-rugoso con
  mapas, alpha OPAQUE/MASK/BLEND, doble cara, animación de nodos, skinning en
  GPU y morph targets. Samplers glTF completos (wrap, filtro, mipmaps,
  anisotropía opcional), `KHR_texture_transform` y `texCoord` por slot.
- Compresión bajo demanda: `KHR_draco_mesh_compression` (posiciones, normales,
  UV, joints/weights e índices) y `KHR_texture_basisu` (KTX2 ETC1S/UASTC con
  mips y sRGB), transcodificados a ASTC, BC7, ETC2 o RGBA8 según lo que admita
  la GPU. Draco y KTX2 comparten un pool de hasta 8 Web Workers planos
  (`dist/workers.js`, cargado bajo demanda; sin `SharedArrayBuffer`, sin
  cabeceras COOP/COEP) y el puente sirve los resultados desde caché en el
  reintento de carga. El puente solo descarga el sidecar que el modelo necesita;
  un GLB corrupto devuelve `C3D-0081`/`C3D-0082`/`C3D-0040` sin trap.
  Carga comprimida frente a three.js r188 (15 cargas alternas): Avocado caliente
  112,30 vs 142,10 ms (0,79×), CarConcept página 137,70 vs 213,70 ms (0,64×);
  **FlightHelmet fría 1032,10 vs 981,00 ms (1,05×, derrota declarada)**.
- Extensiones físicas glTF por variante de shader (solo las paga el material que
  las usa): `KHR_materials_clearcoat`, `KHR_materials_transmission` (con
  `ior`, `thickness` y atenuación volumétrica mediante buffer de transmisión),
  `KHR_materials_iridescence`, `KHR_materials_sheen`, `KHR_materials_specular`
  y `KHR_materials_unlit`.
- IBL HDR real preparado en Blood (RGBE → cubo equirectangular → mips GGX
  compatibles con PMREM de three.js + BRDF LUT) con fallback hemisférico;
  sombras direccionales PCF 3×3 (también en skinning y morph).
- El navegador solo decodifica PNG/JPEG con `createImageBitmap` en paralelo y
  los sube directo como `ImageBitmap`; ejecuta el búfer de comandos GL y el
  reloj entra como parámetro del frame (`frame(segundos)`). El staging `db`
  arranca en 64 MiB y crece bajo demanda (`72` → `I_GLTF_NEED_BYTES`), así
  los modelos KTX2 grandes no tienen techo fijo y las escenas pequeñas no
  pagan más memoria.
- Órbita con ratón o un dedo, zoom con **Ctrl/Cmd + rueda** o pellizco de dos dedos,
  paneo con botón derecho. La rueda sin modificador no captura el scroll de la página.
- Picking por clic (resultado en `si[I_LAST_PICK]` dentro de wasm).
- Culling por frustum, opacos antes que transparentes y transparentes de atrás
  hacia delante con `BLEND` sin escritura de profundidad.
- Escenas grandes: `app.instances({geometry,count})` (equivalente a `InstancedMesh`, con `setMatrix`/`setColor`) y la escena de estrés `app.crowd(n)` usan el almacén de mallas (`store.blood`, hasta 1 048 576) que agrupa
  solo las mallas con la misma geometría en draws instanciados, descarta por
  frustum cada instancia y conserva el orden de las transparentes; la imagen es
  bit a bit la de un draw por malla.
- Redimensionado con `devicePixelRatio`, recuperación de `webglcontextlost` y
  `dispose()`.
- Efectos dirigidos desde Blood por flags (desactivados por defecto; con todos
  a 0 la imagen y el coste son los del camino directo original):
  - **Post-proceso** (`si[I_POST_FLAGS]`): HDR RGBA16F (fallback RGBA8), tone
    mapping neutro/ACES/AgX, MSAA 4x, bloom de 5 niveles, **GTAO** (8 sectores
    × 6 pasos con ruido IGN y blur bilateral 5x5 guiado por profundidad y
    normal), FXAA 3.11, **TAA** (jitter de 32 puntos, recorte YCoCg, filtro
    Catmull-Rom y rechazo por profundidad) y DOF con CoC. SSAO gana en 8/9
    vistas frente al AO por trazado independiente; **TAA estático sigue detrás
    de three.js** por la diferencia del PBR base (`bench/comparison-threejs.md`).
  - **LOD automático** (`si[I_LOD_ENABLED]`): selección por cuádrica y error en
    píxel con histéresis.
  - **Partículas GPU** (`si[I_PARTICLE_ENABLED]`): transform feedback
    determinista hasta 1 M de partículas en WebGL2 (`effects.js` se importa
    bajo demanda al primer centinela, sin importarlo antes de `mount`) y
    compute WGSL (`wgsl/particles.wgsl`, carga diferida) en WebGPU.
  - **SSR jerárquico** (`POST_FLAG_SSR`): refinado, rugosidad y fallback IBL.
  - **GI por sondas SH9** (`si[I_GI_ENABLED]`): rejilla precalculada en Blood
    mezclada en la irradiancia indirecta del PBR.
  - **Luces** (`api.pointLight`): puntuales, focales y direccionales/cascadas
    con atlas de sombras (hasta 4 focos y 1 puntual con sombra; 1 foco usa el
    hueco completo 512×512 y 2-4 lo reparten en cuadrantes 256×256; el resto
    sin sombra o error C3D-0085); hasta 256 luces puntuales. **Cambio
    incompatible:** `pointLight.direction` es ahora la dirección en la que
    brilla el foco (por defecto `[0,-1,0]`, como `SpotLight`); antes se
    guardaba objetivo→luz, así que una `direction` explícita antigua debe
    negarse para conservar la imagen. `light({color})` y `pointLight({color})`
    aceptan los mismos formatos que `mesh` (array lineal, `0xRRGGBB` o
    `'#rrggbb'` sRGB). `app.geometry()`/`app.material()` explícitos se liberan
    con `disposeGeometry`/`disposeMaterial` (error si están en uso);
    `instances().dispose()` libera su tramo del almacén.
  - **Resolución dinámica** (`si[I_DYNRES_ENABLE]`): EMA, histéresis 14,5–24 ms,
    pasos del 10 %, suelo 60 % y cooldown de 30 frames; off por defecto y nunca
    activa en la comparativa.
- Primitivas instanciadas desde Blood (`prims.blood`): líneas de grosor en
  píxeles (guiones y uniones), puntos y sprites con textura y orden
  transparente, texto SDF nítido a cualquier escala (atlas R8 de DejaVu Sans,
  licencia libre en `THIRD-PARTY-NOTICES.md`, descargado solo si se usa;
  multilinea, alineación, kerning, acentos y ñ) y extrusión de polígonos 2D.
  Un draw instanciado por lote; sin primitivas activas la imagen legacy es
  bit-exacta. `bridge.whenReady()` resuelve cuando se han descargado las
  texturas solicitadas.

## WebGPU

`<canvas data-backend="webgpu">` (o `canvas.dataset.backend`) dibuja la misma
escena con WebGPU; `webgpu.js` y los shaders de `wgsl/` solo se descargan en
ese caso (sirve `wgsl/` junto a `webgpu.js`). Sin adaptador o sin los shaders se
usa WebGL2. Cubre mallas (las 128 del estado clásico y el almacén de hasta
1 048 576), transparencias, GLB con PBR (también instanciado en el almacén), texturas,
IBL, sombras (2 cascadas, 4 focos y 1 luz puntual; C3D-0085 al superar los huecos),
skinning y morph, líneas, puntos/sprites y texto SDF, redimensionado,
pérdida de dispositivo y `dispose()`, y GLB con Draco o KTX2 (las texturas KTX2
se suben en RGBA8). `bridge.adapter` dice qué adaptador dibuja.

Cubre también la cadena completa de post-proceso (destino HDR, tone mapping
neutro/ACES/AgX, MSAA 4x, bloom, GTAO, FXAA, TAA y DOF), los materiales
`KHR_materials_*` (clearcoat, transmission, iridescence, sheen, specular y
unlit), las luces puntuales/focales/cascadas con atlas de sombras y el draw
dirigido por GPU (compute culling, `drawIndexedIndirect` y Hi-Z temporal), con
los mismos flags y parámetros que WebGL2. LOD, partículas por compute, SSR y sondas GI son nativas; solo declina
(con `WG_NO_EFFECTS`) si el canvas ya tiene otro contexto o faltan los ficheros WGSL; en ese caso mantiene el estado wasm y
emite `cherry3d:fallback`. Las texturas KTX2 cargadas por esta vía quedan en
RGBA8. **Derrota declarada:** con 50 000 objetos el camino GPU-driven tarda
4,2 ms frente a 1,1 ms de `three.js` r188 WebGPURenderer (~3,8× más lento) en
RTX 4060; el camino CPU de cherry3d en WebGPU tarda 3,8 ms.

Pruebas píxel contra WebGL2 (Chrome headless): `test/wgpu-browser-test.mjs`,
`test/wgpu-gltf-browser-test.mjs`, `test/store-gltf-browser-test.mjs`,
`test/wgpu-prims-browser-test.mjs` y `test/wgpu-fallback-browser-test.mjs`;
paridad de cada efecto y material en `test/bench-wgpu-fx.mjs`. Bancos frente a
three.js r188: `node test/bench-wgpu.mjs --three <three@0.188.0> --repo <raíz>`
y `node test/bench-wgpu-three-fx.mjs --three <three@0.188.0> --repo <raíz>`.

## Puente

`index.js` está minificado y cabe en ≤ 5120 B brotli (hoy 5110 B; la carga de
HDR/GLB, los códecs y el despacho KTX2 viven en `dist/load.js` y `dist/ktx2.js`, bajo
demanda). Carga el
wasm, ejecuta el búfer lineal de comandos GL en una pasada (una sola llamada
JS→wasm por frame), reenvía eventos crudos a memoria wasm y gestiona
`requestAnimationFrame`. No tiene clases ni dependencias. Para medir el camino
alternativo de imports GL, `bridge.setImports(true)`. Los códecs se cargan como
hermanos de `wasmUrl`: `cherry3d-draco.wasm` y `cherry3d-ktx2.wasm`.

El `.wasm` no se versiona: se genera con `build.sh` y se incluye al empaquetar
con `npm pack`.
