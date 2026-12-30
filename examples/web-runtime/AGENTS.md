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
  un código C3D (`40..45`, `80`).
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
- `pkg/cherry3d/host.web/gl/web_pbr.blood`: shaders GLSL del PBR web.
- `prims.blood`, `font_metrics.blood`: lotes instanciados dirigidos desde Blood
  (líneas de grosor en píxeles con guiones y uniones redondas, puntos y sprites
  texturizados con tamaño en píxeles o perspectiva y orden transparente,
  texto SDF con atlas DejaVu Sans de licencia libre descargado solo si se usa,
  y extrusión de polígonos 2D). Instancias de 64 B en `db`; `OP_GPU` sub-ops
  5 (quad instanciado), 6 (textura bajo demanda) y 7 (bind de textura);
  `bridge.whenReady()` espera la descarga del atlas. Cuentas a 0 = ningún
  comando y imagen bit-exacta. Un lote solo se resube al cambiar su cuenta, al
  marcar `si[I_PRIM_DIRTY]` o al reordenarse sus transparentes; el recorrido que
  decide si hay alfa se repite solo en los dos primeros casos.
- `store.blood` / `store_frame.blood`: almacén de mallas para escenas grandes
  (hasta 65536), en el heap de wasm tras un handle `std.hot` guardado en `si`
  (`store_open` / `store_close`, sin globales mutables). Cada malla es un
  registro de 112 B (modelo, normal y color) recalculado solo al moverla (la
  matriz normal, solo si además la malla se dibuja);
  trozos de 64 mallas en orden Morton con cota propia (el frustum acepta o
  descarta el trozo y solo mira las mallas de los que corta) y subida de
  instancias únicamente cuando cambian; un draw instanciado por geometría y tramos
  atrás→delante para transparentes, intercalados con los clásicos (máx. 128
  tramos por pase; el resto se agrupa por geometría). `OP_UPLOAD_DB` (12) sube
  los registros desde `db` y `OP_BIND` con `d >= 64` enlaza el búfer de
  instancias. Picking y GLB no incluyen el almacén.
  SIMD medido y descartado (50000 mallas en movimiento, 6 rondas): el culling
  con `f32x4` da 460 µs frente a 478 µs escalar y las cajas en `f32x4` no bajan
  `set_matrix`, así que el camino es escalar con `Frustum.test_aabb`.
- `crowd.blood`: escena de estrés dirigida con `si[I_CROWD_N]` (opciones:
  mover, camino clásico por malla, transparentes); la usan
  `js/web/test/crowd-browser-test.mjs` y `bench-crowd.mjs`.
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
node js/web/test/crowd-browser-test.mjs .
node js/web/test/bench-crowd.mjs --three <three@0.188.0>
```
