# @cherry3d/web

Puente mínimo entre el navegador y el runtime wasm de cherry3d. El usuario no
escribe JavaScript de aplicación: la escena, la animación, la cámara, el
picking, el culling, el orden de transparencias y la caché de estado GL viven
en `examples/web-runtime` (Blood).

## Uso

```sh
bash js/web/build.sh          # genera cherry3d-web.wasm y los códecs on-demand
python3 -m http.server 8000   # desde la raíz del repo
```

`build.sh` compila el wasm base (`dist/cherry3d-web.wasm`) y llama a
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

`package.json` declara `files` con todo lo que el runtime carga (los cuatro
`wgsl/*.wgsl`, `dist/load.js`, `dist/workers.js`, los tres `.wasm`, `assets/` y
los ejemplos) y nada de tests, codecs fuente ni scripts de build. Sigue en
`"private": true`: `npm pack` genera un tarball para instalar en proyectos
locales sin publicar en npm ni crear tokens.

`api.js` + `api.d.ts` (`@cherry3d/web/api`) ofrecen una capa opcional y tipada
sobre la memoria compartida del wasm: `createScene`, `mesh`, `geometry`,
`material`, `light`, `pointLight`, `camera`, `crowd`, `clip`, `post`, `animate`,
`onPick`, `resize`, `frame`, `pause`, `resume`, `dispose`. `index.js` sigue en
5118 B de 5120; `api.js` añade 3855 B brotli propios. Funciona sin configuración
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
  la GPU. Las texturas KTX2 se reparten entre hasta 4 Web Workers planos
  (`dist/ktx2.js`, cargado solo cuando el GLB lo pide; sin `SharedArrayBuffer`,
  sin cabeceras COOP/COEP) y el puente sirve los resultados desde caché en el
  reintento de carga. El puente solo descarga el sidecar que el modelo necesita;
  un GLB corrupto devuelve `C3D-0081`/`C3D-0082`/`C3D-0040` sin trap.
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
- Escenas grandes: el almacén de mallas (`store.blood`, hasta 65536) agrupa
  solo las mallas con la misma geometría en draws instanciados, descarta por
  frustum cada instancia y conserva el orden de las transparentes; la imagen es
  bit a bit la de un draw por malla.
- Redimensionado con `devicePixelRatio`, recuperación de `webglcontextlost` y
  `dispose()`.
- Post-proceso dirigido desde Blood con flags en `si[I_POST_FLAGS]`: HDR
  RGBA16F (fallback RGBA8), tone mapping neutro/ACES/AgX, MSAA 4x, bloom
  (5 niveles con downsample/upsample progresivo), SSAO (pase de normales +
  96 taps hemisferio + blur 5x5), FXAA 3.11, TAA (jitter 32 puntos, acumulacion
  estatica y reproyeccion) y DOF (media resolucion con composicion CoC, radio
  hasta 4). Con todos los flags a
  0 la imagen y el coste son los del camino directo original.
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
65536), transparencias, GLB con PBR (también instanciado en el almacén), texturas,
IBL, sombras, skinning y morph, líneas, puntos/sprites y texto SDF, redimensionado,
pérdida de dispositivo y `dispose()`, y GLB con Draco o KTX2 (las texturas KTX2
se suben en RGBA8). `bridge.adapter` dice qué adaptador dibuja.

Cubre también la cadena completa de post-proceso (destino HDR, tone mapping
neutro/ACES/AgX, MSAA 4x, bloom, SSAO, FXAA, TAA y DOF) y los materiales
`KHR_materials_*` (clearcoat, transmission, iridescence, sheen, specular y
unlit) con los mismos flags y parámetros que WebGL2. Solo vuelve a WebGL2 con
un aviso si el canvas ya tiene otro contexto o faltan los ficheros WGSL; en
ese caso mantiene el estado wasm y emite `cherry3d:fallback`. Las texturas KTX2
cargadas por esta vía quedan en RGBA8.

Pruebas píxel contra WebGL2 (Chrome headless): `test/wgpu-browser-test.mjs`,
`test/wgpu-gltf-browser-test.mjs`, `test/store-gltf-browser-test.mjs`,
`test/wgpu-prims-browser-test.mjs` y `test/wgpu-fallback-browser-test.mjs`;
paridad de cada efecto y material en `test/bench-wgpu-fx.mjs`. Bancos frente a
three.js r188: `node test/bench-wgpu.mjs --three <three@0.188.0> --repo <raíz>`
y `node test/bench-wgpu-three-fx.mjs --three <three@0.188.0> --repo <raíz>`.

## Puente

`index.js` está minificado y cabe en ≤ 5120 B brotli (hoy 5118 B; la carga de
HDR/GLB, los códecs y el despacho KTX2 viven en `dist/load.js` y `dist/ktx2.js`, bajo
demanda). Carga el
wasm, ejecuta el búfer lineal de comandos GL en una pasada (una sola llamada
JS→wasm por frame), reenvía eventos crudos a memoria wasm y gestiona
`requestAnimationFrame`. No tiene clases ni dependencias. Para medir el camino
alternativo de imports GL, `bridge.setImports(true)`. Los códecs se cargan como
hermanos de `wasmUrl`: `cherry3d-draco.wasm` y `cherry3d-ktx2.wasm`.

El `.wasm` no se versiona: se genera con `build.sh` y se incluye al empaquetar
con `npm pack`.
