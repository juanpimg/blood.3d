# @cherry3d/web

Puente mínimo entre el navegador y el runtime wasm de cherry3d. El usuario no
escribe JavaScript de aplicación: la escena, la animación, la cámara, el
picking, el culling, el orden de transparencias y la caché de estado GL viven
en `examples/web-runtime` (Blood).

## Uso

```sh
bash js/web/build.sh          # genera js/web/dist/cherry3d-web.wasm
python3 -m http.server 8000   # desde la raíz del repo
```

Abre `http://localhost:8000/js/web/examples/cube.html`. El HTML solo declara
un `<canvas data-cherry3d data-wasm="...">` y carga `../index.js`: cero líneas
de JavaScript de aplicación. `js/web/examples/gltf.html` hace lo mismo con
`data-gltf="..."` y `data-env="..."` y carga `films/showcase/assets/Fox.glb`
(CC0 1.0) con el HDR `studio_small_09_1k.hdr` (CC0 1.0). `data-aniso="4"`
solicita anisotropía (por defecto 1, como three.js).

## Qué funciona

- Cubo girando, esfera transparente y plano con luz ambiente y direccional.
- GLB 2.0 en wasm: jerarquía, mallas multi-primitiva, PBR metálico-rugoso con
  mapas, alpha OPAQUE/MASK/BLEND, doble cara, animación de nodos, skinning en
  GPU y morph targets. Samplers glTF completos (wrap, filtro, mipmaps,
  anisotropía opcional), `KHR_texture_transform` y `texCoord` por slot.
- IBL HDR real preparado en Blood (RGBE → cubo equirectangular → mips GGX
  compatibles con PMREM de three.js + BRDF LUT) con fallback hemisférico;
  sombras direccionales PCF 3×3 (también en skinning y morph).
- El navegador solo decodifica PNG/JPEG con `createImageBitmap` y ejecuta el
  búfer de comandos GL; el reloj entra como parámetro del frame
  (`frame(segundos)`).
- Órbita con ratón o un dedo, zoom con rueda o pellizco, paneo con botón derecho.
- Picking por clic (resultado en `si[I_LAST_PICK]` dentro de wasm).
- Culling por frustum, opacos antes que transparentes y transparentes de atrás
  hacia delante con `BLEND` sin escritura de profundidad.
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
escena con WebGPU; `webgpu.js` solo se descarga en ese caso. Sin adaptador se
usa WebGL2. Cubre mallas (hasta 10240), transparencias, GLB con PBR, texturas,
IBL, sombras, skinning y morph, redimensionado, pérdida de dispositivo y
`dispose()`. No cubre todavía el post-proceso ni las primitivas instanciadas.
`bridge.adapter` dice qué adaptador dibuja.

Pruebas píxel contra WebGL2 (Chrome headless): `test/wgpu-browser-test.mjs` y
`test/wgpu-gltf-browser-test.mjs`. Banco frente a three.js r188:
`node test/bench-wgpu.mjs --three <three@0.188.0> --repo <raíz>`.

## Puente

`index.js` carga el wasm, ejecuta el búfer lineal de comandos GL en una pasada
(una sola llamada JS→wasm por frame), reenvía eventos crudos a memoria wasm y
gestiona `requestAnimationFrame`. No tiene clases ni dependencias. Para medir
el camino alternativo de imports GL, `bridge.setImports(true)`.

El `.wasm` no se versiona: se genera con `build.sh` y se incluye al empaquetar
con `npm pack`.
