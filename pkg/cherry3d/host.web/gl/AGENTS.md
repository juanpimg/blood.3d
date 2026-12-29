# AGENTS · cherry3d.host.web.gl

Backend WebGL2 de cherry3d: emite comandos reales de GPU desde wasm.

## Piezas

- `Gl` (`extern service`): una función por llamada de WebGL2 (29 imports
  originales + `update_buffer` y `update_texture`). Los handles son `u32` que
  acuña JavaScript; las slices son rangos de la memoria del módulo.
- `GlFrame` / `GlDraw`: la escena a dibujar como **datos**, construible sin GPU.
- `replay(session, frame)`: sube buffers, compila el programa, fija uniformes y
  emite los `drawElements`. Devuelve `GlStats { draw_calls, triangles, finished }`.
- `VERT_ONE_MAT`, `replay_one_mat` y `replay_one_mat_draws`: camino de un
  `mat4` por draw (`model_view_proj`) y `base_color` deduplicado, bit-exacto
  frente a `VERT_SRC` para matrices de traslación; para rotación o escala se
  mantiene `replay` / `VERT_SRC`.
- `update.blood`: `GlBufferKind` (`Array=1`, `Index=2`, `Instance=3`) y los
  helpers `update_buffer`, `update_f32_buffer`, `update_u32_buffer` y
  `update_texture` sobre recursos ya residentes, con `bool` de éxito.
- `GlError`: códigos `C3D-0037..0039`.

## Actualización incremental (Lote 3)

| Import Blood | Llamada GL | Semántica |
|---|---|---|
| `update_buffer(session, kind, id, offset, data) -> u32` | `bufferSubData` | `kind` = `1 = array`, `2 = index`, `3 = instance`; `id` es el id lógico 0-based de Blood; `offset` y `data.len()` en bytes; devuelve `1` o `0`. |
| `update_texture(session, id, x, y, w, h, data) -> u32` | `texSubImage2D` | `id` lógico 0-based; `data` contiene `w * h * 4` bytes RGBA8 en orden por filas; devuelve `1` o `0`. |

Ambas operaciones solo actúan sobre recursos **ya creados y residentes**: no
crean nada si el id no está mapeado y rechazan rangos fuera de la asignación con
`0` (registrando el error en `gl_last_error`). Los handles y las VAOs no cambian.

**Coherencia de cachés por contenido:** el host conserva una copia sombra en
CPU de cada buffer y textura (`bufShadow`, `texShadow`, `texSize`). Tras una
actualización parchea la sombra, retira la clave de contenido obsoleta
(`bufferByKey` / `textureByKey`) y vuelve a registrar la clave calculada sobre
la sombra completa. Así un `create_*` posterior con el **mismo id** no puede
revertir la actualización por un hit obsoleto: si envía el contenido actual
acierta la caché sin subir nada; si envía bytes distintos, son un upload completo
explícito. La semántica es de *última escritura gana* por id lógico, con
versionado implícito por hash del contenido sombra.

## Perfilado GPU (Lote 3)

`bench/browser/gl-host-bench.js` expone `attachGpuTimer(gl)` y lo integra en
`attachBenchHelpers(host)` (`host.gpuTimer`, `host.gl_gpu_ms()`,
`host.gl_timed_frame(fn)`): usa `EXT_disjoint_timer_query_webgl2`
(`TIME_ELAPSED_EXT`, `GPU_DISJOINT_EXT`, mediana en ms de las queries
completadas) y, si la extensión falta, cae a `performance.now() + gl.finish()`.
Nunca entra en `gl-host.js` para no inflar `B-JS-GLUE`. `cherry3d-gltf.html` y
`gl-host-tests.html` publican el campo aditivo `gpu_ms` en `report`.

## Modo por lotes (`GlBatch`)

`batch.blood` + `bench/browser/gl-batch.js`: Blood escribe las instancias en su
memoria y cruza a JavaScript **una vez por frame**. El host es independiente (no
hace falta `gl-host.js`). `Batcher` parte el stream en el mínimo de draws, con
hasta 8 texturas por draw, conserva el orden (transparencias) y no reserva memoria.

Apple M1, Chrome, planos texturizados, CPU por frame (mediana de 6 pasadas):

| Objetos | `GlBatch` | three.js r188, un `Mesh` por objeto | three.js r188, instanciado a mano |
|---:|---:|---:|---:|
| 100 | 0,004 ms | 0,087 ms | 0,007 ms |
| 1 000 | 0,050 ms | 0,844 ms | 0,050 ms |
| 3 000 | 0,150 ms | 2,665 ms | 0,150 ms |

Frente a un three.js instanciado a mano el coste por objeto empata: la ventaja
que queda es de tamaño y arranque.

## Invariantes

1. `replay` devuelve `draw_calls: 0` en cualquier fallo, así un no-op silencioso
   no puede parecer éxito.
2. `end_frame` **bloquea** (`gl.finish()` + `readPixels` de 1 píxel) para que el
   reloj mida el frame y no la sumisión. Una página real no debe llamarlo: con
   `requestAnimationFrame` el navegador presenta el canvas solo.
3. Una sesión con `id == 0` es un fallo, no un contexto válido.
4. Las actualizaciones incrementales preservan handles, VAOs, unidad de textura
   activa y el enlace de textura de la unidad 0; nunca revierten por caché.

## Medido

`bench/browser/cherry3d-bench.html` contra three.js en el mismo Chrome y el mismo
driver: **0,20 ms p50 frente a 1,30 ms**. Ver `bench/comparison-threejs.md`,
incluidas sus salvedades.

## Deuda

- El host JS cachea por contenido; Blood aún no le pasa los ids de
  `GpuResources`. Ese es el siguiente paso para que la gestión por frame viva en
  Blood y no en JavaScript.
- Shaders GLSL constantes; M9 los genera desde el material.
- `GLSL_PBR_FS` toma el metálico de `orm.b * pbr_params.x` (con `orm = vec3(1.0)`
  sin mapa) y `agx` replica el polinomio de contraste/inset/outset de
  `render/post/tonemap.blood`; `ACES` de `GLSL_PBR_FS` conserva la matriz r188
  para la carta de materiales, mientras `GLSL_POST_FS` usa Narkowicz (CPU).
  El literal `GLSL_PBR_FS` de `bench/browser/gl-host-bench.js` es espejo
  byte a byte verificado por `pbr_tests.blood`.
