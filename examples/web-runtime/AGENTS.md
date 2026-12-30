# AGENTS · web_runtime

Runtime wasm genérico del SDK web: toda la lógica de escena vive en Blood.

## ABI

Cuatro slices en memoria lineal wasm (sin globales mutables): `sf: [f32]`,
`si: [u32]`, `ev: [u32]` y `out: [u32]`. JS solo las asigna con `blood_alloc`
y las pasa en cada export; `abi.blood` fija los offset y `CMD_*` el protocolo.

- `cherry3d_sdk_init(...)`: inicializa estado, copia los shaders PBR a `db` y
  llama a `app_setup`.
- `cherry3d_sdk_load_glb(...)`: decodifica un GLB a `df`/`du`/`db` (geometría,
  materiales, imágenes codificadas, jerarquía, skins y clips); devuelve `0` o
  un código C3D (`40..45`, `80`, `81`, `82`). `70`/`71` son códigos internos
  que piden al puente descargar el sidecar Draco o KTX2 y reintentar; `72`
  pide crecer `db` al tamaño de `si[I_GLTF_NEED_BYTES]` y reintentar; las
  texturas KTX2 se transcodifican antes de la carga en `dist/ktx2.js`.
- `cherry3d_sdk_frame(...)`: **una sola llamada JS→wasm por frame**; recibe el
  reloj en segundos, consume eventos, anima, ordena y emite el búfer GL.
- `cherry3d_sdk_set_imports(...)`: activa el camino alternativo de imports para
  medir búfer frente a imports (benchmark; el default es el búfer).

## Módulos

- `abi.blood`: constantes de layout, estado y helpers de escena.
- `geometry.blood`: box/sphere/plane/custom (posición + normal, 24 B/vert).
- `controls.blood`: eventos crudos → `cherry3d.controls.Orbit` (puntero,
  rueda, pellizco, paneo, clic).
- `frame.blood`: cámara, culling por frustum, matriz normal inversa-transpuesta,
  opacos antes que transparentes (atrás→delante), caché de estado GL y
  emisión de comandos.
- `pick.blood`: `cherry3d.pick.PickIndex` + BVH SAH sobre un `Scene` construido
  desde el estado; `I_LAST_PICK` guarda el resultado del último clic.
- `imports.blood`: `ProbeGl` (`extern service`) para la medición comparativa.
- `app.blood`: aplicación Blood corta (cubo girando + esfera transparente + plano).
- `gltf_abi.blood`, `gltf_geometry.blood`, `gltf_load.blood`, `gltf_anim.blood`,
  `gltf_frame.blood`: runtime GLB (tablas en `df`/`du`, staging en `db`,
  muestreo de clips, paletas de skin, morphs y frame PBR).
- `codec.blood`: puente `Codec` (capa `Codec.Host` sobre `sdk_codec`) hacia los
  sidecars wasm on-demand; `KHR_draco_mesh_compression` y KTX2 (`C3D-0081` /
  `C3D-0082`). El wasm base no enlaza Draco ni Basis Universal.
- `db` arranca en 64 MiB (`DB_LEN`) y el puente lo duplica o crece bajo
  demanda; el búfer de comandos es de 65536 palabras (`CMD_LEN`); los records
  de la app corta siguen en `OUT_DRAWS = 8192`.
- `pkg/cherry3d/host.web/gl/web_pbr.blood`: shaders GLSL del PBR web.
- `prims.blood`, `font_metrics.blood`: lotes instanciados dirigidos desde Blood
  (líneas de grosor en píxeles con guiones y uniones redondas, puntos y sprites
  texturizados con tamaño en píxeles o perspectiva y orden transparente,
  texto SDF con atlas DejaVu Sans de licencia libre descargado solo si se usa,
  y extrusión de polígonos 2D). Instancias de 64 B en `db`; `OP_GPU` sub-ops
  5 (quad instanciado), 6 (textura bajo demanda) y 7 (bind de textura);
  `bridge.whenReady()` espera la descarga del atlas. Cuentas a 0 = ningún
  comando y imagen bit-exacta.
- `post.blood`: pipeline de post-proceso dirigido desde Blood (`si[I_POST_FLAGS]`:
  HDR/tonemap, bloom 5 niveles con downsample gaussiano/upsample progresivo,
  SSAO 96 taps hemisferio con pase de normales + blur 5x5, FXAA 3.11, TAA con
  jitter de 32 puntos, acumulación estática y reproyección, DOF a media
  resolución con composición CoC y MSAA 4x; todos
  apagados = camino directo actual, sin comandos extra). Los destinos se
  recrean en resize y pérdida de contexto; `js/web/index.js` solo interpreta
  `OP_GPU` (targets, blit, textura, triángulo a pantalla completa).

## Pruebas

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test examples/web-runtime
bash js/web/build.sh
node js/web/test/browser-test.mjs .
node js/web/test/lines-browser-test.mjs .
node js/web/test/points-browser-test.mjs .
node js/web/test/text-browser-test.mjs .
node js/web/test/extrude-browser-test.mjs .
```
