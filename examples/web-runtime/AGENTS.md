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

## WebGPU (opcional)

WebGL2 es el defecto y el respaldo. `canvas.dataset.backend = 'webgpu'` carga
`js/web/webgpu.js`, que pide el backend con `cherry3d_sdk_set_backend`; sin
adaptador, `mount` monta WebGL2. Blood emite su propio flujo (`WG_*` en
`wgpu.blood`, cabeceras de 5 palabras), no una traducción del de GL.

- Comparten con GL: eventos, cámara, culling, orden, picking, animación y
  frustum de la luz.
- Los registros de `OUT_DRAWS` se suben tal cual como storage buffer indexado
  por `instance_index`. Sin GLB, los tramos de igual geometría y blend se
  instancian y la lista va en un render bundle que solo se regraba si cambia.
- Capacidad: `MAX_MESHES = 10240`; las 128 primeras conservan sus offsets y el
  resto vive en `mesh_matrix_off` / `mesh_ref_off` / `mesh_visible_off`.
- Al perder el dispositivo, `wgpu_invalidate` hace que Blood reenvíe shaders,
  geometría, texturas y entorno.
- Sin post-proceso ni primitivas instanciadas: se ignora su estado.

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
- `wgpu.blood`, `wgpu_gltf.blood`: protocolo WebGPU de mallas y de GLB.
- `wgpu_mesh_wgsl.blood`, `wgpu_pbr_wgsl.blood`: WGSL; el PBR es un port
  literal de `web_pbr.blood` (las variantes son la constante `FLAGS`), así que
  un cambio en el GLSL se replica allí.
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
node js/web/test/runtime-bugs-browser-test.mjs .
node js/web/test/gltf-browser-test.mjs .
node js/web/test/post-browser-test.mjs .
node js/web/test/wgpu-browser-test.mjs .
node js/web/test/wgpu-gltf-browser-test.mjs .
```
