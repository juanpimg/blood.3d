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
  por `instance_index`. Sin instancias de almacén, los tramos de igual geometría
  y blend se instancian y la lista va en un render bundle que solo se regraba si
  cambia.
- Capacidad, igual en los dos backends: 128 mallas en el estado clásico y hasta
  1048576 en el almacén de mallas. No hay otra vía para escenas grandes. El almacén se dibuja con `vs_inst` (registros de 112 B como atributos por
  instancia) y los tramos comparten un búfer con `first_instance`.
- Las instancias de un GLB (misma malla PBR repetida) viven en el almacén: una
  llamada instanciada por primitiva y pase, tanto en WebGL2 (`GLSL_WEB_PBR_VS`
  con `INSTANCED`) como en WebGPU (`vs_inst` / `vs_inst_shadow` de `pbr.wgsl`,
  con el índice del draw en la palabra 24 del registro). Los trazos de sombra
  y de color comparten cámara, animación, picking y material con el modelo solo.
- Al perder el dispositivo, `wgpu_invalidate` hace que Blood reenvíe geometría,
  texturas y entorno; el puente recompila los shaders.
- Líneas, puntos/sprites y texto SDF se dibujan en WebGPU con `prims.wgsl` y
  `wgpu_prims.blood` (mismos 64 B/instancia que `prims.blood`). La cadena
  completa de post-proceso (`post.wgsl`, comandos `WG_POST_*`) y los materiales
  `KHR_materials_*` (`pbr.wgsl`, `WG_MATERIAL_PHYS`, `WG_TRANS_BIND`) son
  nativos, al igual que las luces puntuales, focales y cascadas con atlas de
  sombras (`wgpu_lights.blood`) y el draw dirigido por GPU (`wgpu_gpu_draw.blood`:
  culling por compute shader, `drawIndexedIndirect` y pirámide Hi-Z temporal).
  LOD es nativa (usa `lod_index_count` en `WG_DRAW`) y las partículas corren
  por compute (`particles.wgsl`, carga diferida) y SSR (`ssr.wgsl`, con
  rugosidad por píxel en el G-buffer) y las sondas GI (`gi.wgsl`, carga
  diferida); `WG_NO_EFFECTS` ya no se emite. Solo declina un canvas con
  otro contexto o ficheros WGSL ausentes.
  **Derrota medida (50 000 objetos, RTX 4060):** GPU-driven 4,2 ms frente a
  1,1 ms de three.js r188 WebGPURenderer (~3,8× más lento; camino CPU 3,8 ms),
  con conjunto visible idéntico y sin objetos perdidos.

## Módulos

- `abi.blood`: constantes de layout, estado y helpers de escena.
- `scene.blood`: API de escena. `state_add_mesh` llena las 128 mallas
  clásicas y sigue solo en el almacén, con un único espacio de ids (`id >= 128`
  es la malla `id - 128` del almacén); `state_set_matrix` y
  `state_set_visible` sirven para los dos. Nada se pierde en silencio: una malla
  rechazada devuelve `u32.MAX` y el frame siguiente avisa en consola con
  `C3D-0083` (escena llena) o `C3D-0084` (geometría o material inexistentes).
  Para mover miles de mallas por frame, `store_open` una vez y
  `MeshStore.set_matrix`.
- `geometry.blood`: box/sphere/plane/custom (posición + normal, 24 B/vert).
- `controls.blood`: eventos crudos → `cherry3d.controls.Orbit` (puntero,
  rueda, pellizco, paneo, clic).
- `frame.blood`: cámara, culling por frustum, matriz normal inversa-transpuesta,
  opacos antes que transparentes (atrás→delante), caché de estado GL y
  emisión de comandos.
- `pick.blood`: `cherry3d.pick.PickIndex` + BVH SAH sobre un `Scene` construido
  desde el estado; `I_LAST_PICK` guarda el id de escena del último clic.
- `store_pick.blood`: picking en el almacén sin recorrerlo: el rayo cruza las
  cotas de los trozos de cerca a lejos, luego las cajas de sus mallas y por
  último los triángulos (un BVH por geometría, en espacio local). Si el
  movimiento infla las cotas (área > 3× la del último reparto), `store_sync`
  reagrupa, como mucho cada `STORE_REGROUP_FRAMES`.
- `wgpu.blood`, `wgpu_gltf.blood`, `wgpu_prims.blood`: protocolo WebGPU de
  mallas, GLB y primitivas; `wgpu_lights.blood` (luces y sombras),
  `wgpu_gpu_draw.blood` (culling compute + indirect + Hi-Z).
- `lod.blood` (`I_LOD_ENABLED`), `particles.blood` (`I_PARTICLE_ENABLED`),
  `ssr.blood` (`POST_FLAG_SSR`, `SH_SSR`), `gi.blood` (`I_GI_ENABLED`),
  `dynres.blood` (`I_DYNRES_ENABLE`, `I_DYNRES_SCALE`),
  `lights_abi.blood`/`lights_frame.blood`/`lights_shadow.blood`: efectos y
  luces del runtime web, todos desactivados por defecto excepto las luces
  básicas; con flags a 0 la imagen es bit a bit idéntica a la legacy.
- `store_gltf.blood`, `store_gltf_draw.blood`: instancias de GLB en el almacén
  (creación, sombras, pases de color, normales y picking; `I_CROWD_N` las
  levanta en `crowd_gltf`).
- `js/web/wgsl/mesh.wgsl`, `pbr.wgsl`, `prims.wgsl`: WGSL que `webgpu.js` descarga al montar
  (no pesa en el wasm; si falla la descarga se usa WebGL2). El PBR es un port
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
  comando y imagen bit-exacta. Un lote solo se resube al cambiar su cuenta, al
  marcar `si[I_PRIM_DIRTY]` o al reordenarse sus transparentes; el recorrido que
  decide si hay alfa se repite solo en los dos primeros casos.
- `store.blood` / `store_frame.blood`: almacén de mallas para escenas grandes
  (hasta 1048576), en el heap de wasm tras un handle `std.hot` guardado en `si`
  (`store_open` / `store_close`, sin globales mutables). Cada malla es un
  registro de 112 B (modelo, normal y color) recalculado solo al moverla (la
  matriz normal, solo si además la malla se dibuja);
  trozos de 64 mallas en orden Morton con cota propia (el frustum acepta o
  descarta el trozo y solo mira las mallas de los que corta) y subida de
  instancias únicamente cuando cambian; un draw instanciado por geometría y tramos
  atrás→delante para transparentes, intercalados con los clásicos (máx. 128
  tramos por pase; el resto se agrupa por geometría). `store_ties.blood`: las
  opacas de distinto color que comparten un plano de cara y se solapan se
  dibujan en el orden en que se añadieron, para que los empates de profundidad
  salgan como con un draw por malla. Hasta 256 movidas por frame se comprueban
  al momento; si se mueven más, la comprobación espera a que paren. Los empates
  en líneas de intersección (sin plano común) no se cubren. `OP_UPLOAD_DB` (12) sube
  los registros desde `db` y `OP_BIND` con `d >= 64` enlaza el búfer de
  instancias; `d >= 32768` marca las instancias de GLB (atributos 12, 14, 15).
  SIMD medido y descartado (50000 mallas en movimiento, 6 rondas): el culling
  con `f32x4` da 460 µs frente a 478 µs escalar y las cajas en `f32x4` no bajan
  `set_matrix`, así que el camino es escalar con `Frustum.test_aabb`.
- `crowd.blood`: escena de estrés dirigida con `si[I_CROWD_N]` (opciones:
  mover, añadir por la API de escena, transparentes, solapadas); la usan
  `js/web/test/crowd-browser-test.mjs` y `bench-crowd.mjs`. Reutiliza sus 2
  geometrías y 4 materiales al cambiar `n`, trunca/oculta las mallas anteriores
  y con `n=0` no deja nada dibujado. `store_api.blood` expone además
  `cherry3d_sdk_store_instances` / `store_set_matrix` / `store_set_color` /
  `store_remove_range` / `store_len` para `app.instances()` (`MeshStore` con
  color por instancia, `remove_range` y `truncate`); al quitar el rango del
  crowd se anota el desplazamiento en `si[8810..8812]` para que la API ajuste
  los tramos de instancias propias sin dejar huecos ocultos.
- `post.blood`: pipeline de post-proceso dirigido desde Blood (`si[I_POST_FLAGS]`:
  HDR/tonemap, bloom 5 niveles con downsample gaussiano/upsample progresivo,
  SSAO estilo GTAO de 8 sectores × 6 pasos con ruido IGN, integración de
  horizonte, sondas de silueta y blur bilateral 5x5 guiado por profundidad y
  normal derivada de profundidad, FXAA 3.11, TAA con jitter de 32 puntos,
  recorte de varianza YCoCg, filtro Catmull-Rom, rechazo por profundidad,
  acumulación convergente estática y mezcla reforzada en movimiento, DOF a media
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
node js/web/test/crowd-browser-test.mjs .
node js/web/test/store-gltf-browser-test.mjs .
node js/web/test/wgpu-prims-browser-test.mjs .
node js/web/test/bench-crowd.mjs --three <three@0.188.0>
node js/web/test/lod-browser-test.mjs .
node js/web/test/particles-browser-test.mjs .
node js/web/test/ssr-browser-test.mjs .
node js/web/test/gi-browser-test.mjs .
node js/web/test/wgpu-gpu-draw-browser-test.mjs .
```

`blood test examples/web-runtime` cubre además los tests unitarios de `lod`,
`particles`, `ssr`, `gi`, `dynres`, `lights`, `post`, `store` y `wgpu`.
