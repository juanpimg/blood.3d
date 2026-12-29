# M4 · Pipeline CPU completo, `RenderList` y escena canónica — informe

Rama `m4-cpu-pipeline`, worktree `/home/jp/Escritorio/Proyectos/cherry.3d-m4`.
Spec: `docs/superpowers/plans/2026-12-23-cherry-3d-roadmap.md` §2.4, §2.5, §4,
§5.2 y §6 M4.

## Estado

**Entregado y verde.** `blood check`, `blood test` (385 tests, 0 fallos),
`blood lint` (0 findings en código propio), `tools/ai-gates.sh no-gpu`,
`tools/gen-packages.sh --check`, `tools/gen-docs.sh --check` y
`tools/parity/check.sh` pasan en esta rama.

## Base de la rama (dependencias resueltas)

`main` **no** contenía M2 ni M3: eran ramas paralelas sin mergear, y cada una
partía de un punto distinto (`m2-render-data` desde `8e4d755`, M0;
`m3-cpu-raster` desde `main`). El trabajo se hizo sobre:

1. `main` (M0 + M1 + docs).
2. Merge de `m3-cpu-raster` (contrato `render`, `mathdet`, rasterizador).
3. Cherry-pick de los 4 commits de `m2-render-data` (core mathx/clock,
   `resource`, `geometry`, `material`).

Conflictos y cómo se resolvieron:

- **`docs/errors.md`**: M1 reclamó `B3D-0005`..`0009` para `SceneError` y M2 los
  reutilizó para `GeometryError`. Se **renumeró `GeometryError` a
  `B3D-0024`..`0028`** (`pkg/cherry3d/geometry/error.blood` y su `AGENTS.md`),
  porque M1 es el dueño anterior y el registro prohíbe reutilizar un código.
- **`docs/layouts.md`, `docs/packages.md`, `docs/package-meta.tsv`**: se
  fusionaron a mano conservando las filas de ambos hitos; `gen-packages --write`
  regeneró la tabla.
- **`pkg/cherry3d/core/{arena,AGENTS}`**: se conservó la documentación de M3 y se
  añadieron `with_mut`, `MathUtils`, `Clock` y `Timer`.

`m2-render-data` **no** trae la mitad de cámara/luz de `scene` (el payload de
`scene.Mesh` sigue siendo `{ node }`), así que M4 define un vocabulario local
marcado `TODO(M2)`: `render.cpu.SceneCamera` y `render.cpu.MeshBinding` /
`SceneDraws`.

## Entregado por bloque

### Bloque 1 · `RenderList` y `DrawItem` (commit `16b9726`)

`pkg/cherry3d/render/list.blood` + `list_tests.blood` (17 tests).

- `DrawItem` de **56 B medidos** (`std.mem.size_of`), con la disposición exacta
  de §2.4: `node`/`geometry`/`material` (8+8+8), cuatro `u32` (16), `key` (8),
  `flags` (4) y 4 B de padding. Los ids son `core.Handle` opacos, así que
  `render` no depende de `scene`/`geometry`/`material`.
- La profundidad vive **solo** en `key`; `key_pack`/`key_material`/
  `key_geometry`/`key_depth` la parten en `[material:20][geometry:20][depth:24]`.
- Orden en dos niveles: `pass` (u8, bits 0..8 de `flags`) y `render_order` (i16
  sesgado, bits 8..24); después la clave.
- `RenderList.sort`: desempate `(NodeId, instance_start, index_start)` primero y
  luego **radix estable de 4 pasadas de 16 bits** sobre la clave + una de 16
  sobre `render_order` + una de 8 sobre `pass`, con el scratch retenido en el
  propio `RenderList`. Test `@budget(max_heap_allocs: 0)` sobre una lista
  caliente.
- El radix coincide con un modelo de referencia estable en 512 trials de PBT con
  empates deliberados; el orden es independiente del orden de inserción.

### Bloque 2 · Clipping, frustum y texturas (commit `797dbc8`)

`render/cpu/clip.blood`, `render/frustum.blood`, `render/cpu/texture.blood` +
sus tests (11 + 7 + 13).

- **Sutherland–Hodgman contra 6 planos** en f64 con aceptación y rechazo
  triviales antes de cualquier intersección, buffer de 9 vértices (3 + 6
  esquinas) en la pila. Interpola **todos** los atributos (`color`, `uv`,
  `normal`, `tangent`, `mask`) con el orden fijo `a + (b - a) * t`.
  Re-clip de un polígono ya recortado = idéntico (propiedad de la idempotencia).
- `Frustum.from_view_proj` extrae los 6 planos por combinación de filas (ZO:
  near `z >= 0`); `test_aabb` y `test_sphere` son *sound* (nunca rechazan algo
  visible, comprobado con PBT de 2 000 trials); una matriz rota da el frustum
  neutral.
- Sampler: wrap repeat/clamp/mirror, nearest/bilinear, `select_level` y
  **mips CPU** (promedio 2×2 con `(a+b+c+d+2)/4`), formato sRGB decodificado al
  muestrear.

### Bloque 3 · Pipeline, texturas, blending y shading (commit `b533eb9`)

`render/cpu/{pipeline,draw,blend,shading,vertex,scene,scene_render}.blood` +
`draw_tests.blood`, `scene_tests.blood` (21 + 12) y el paquete nuevo
`pkg/cherry3d/debug` (10 tests).

- **Culling por área firmada** con `Winding` declarado en NDC (Y arriba; el
  transform a ventana invierte el signo, y el test lo fija).
- **Interpolación perspectiva-correcta** `sum(l·a/w)/sum(l/w)` para todos los
  atributos, profundidad afín en window space, atributos constantes por el
  atajo de M3. Un test nuevo (`m4(6)`) lo verifica **contra el rasterizador**:
  el píxel central de un quad que retrocede en profundidad queda por debajo del
  0,5 afín y el golden lo congela.
- **Atributos genéricos** con layout declarativo (`ShaderVertex` de 92 B,
  `read_vertex` lee solo lo que el layout declara, con máscara de presencia).
- **Topologías** `Triangles`, `Lines` (Liang–Barsky + DDA) y `Points` (cuadrado
  de `point_size`).
- **Blending** opaque/alpha/premultiplied/additive/subtractive/multiply,
  **alpha test** (`Mask` con `>= cutoff`), profundidad `LessEqual`.
- **Despacho por `ShadingModel`** derivado de `MaterialKind` con un `match`
  exhaustivo (Unlit/Normal/Depth/Lambert/Phong/Pbr/Line/Points), `ShaderMaterial`
  básico como `ShadeMaterial` plano.
- **Frustum culling** en `build_scene_list` con `SceneDraws` (tabla explícita
  nodo→geometría/material), `override_material` y el `render_order` del nodo
  llevado al item.
- **`GridHelper`/`AxesHelper`** (más `box_edges` y `arrow`) en `cherry3d.debug`
  como geometría de líneas pura.

### Bloque 4 · Escena canónica y camino paralelo (commit `2092353`)

`pkg/cherry3d/testing/canonical.blood` + `canonical_tests.blood`,
`render/cpu/band.blood`, bench.

- Escena canónica: **170 cubos de 588 triángulos = 99 960 triángulos**, una
  geometría indexada compartida, un material y 170 draws, a 640×360.
- `BandTarget`/`BandSlot`: bands horizontales disjuntas con `row_origin` en el
  `DrawState`. `render_bands` reparte los bands con
  `std.tasks.par_for_chunks_mut` y `slots_resolve` los compone.
- **El render por bands es bit-idéntico al secuencial**, comprobado byte a byte
  sobre los 640×360×4 del frame en el test de 4 hilos.

### Bloque 5 · Goldens y documentación (commits `324ece1`, `de003d8`, `7f0daf3`)

`pkg/cherry3d/testing/frame.blood`, `cpu_golden_tests.blood`; `AGENTS.md` de
`render/cpu` y `debug`; `render/AGENTS.md`; `layouts.md`; `errors.md`;
`AGENTS.md` raíz; `docs/llms*` regenerados.

Goldens BLAKE3 del color plane (matriz §5.2: «Hash BLAKE3 · CPU nativo · exacto»),
estables en `--dev`, `--release` y `--release --guard`:

| Golden | Hash (prefijo) |
|---|---|
| triángulo atravesando el near plane | `198387945ebd…` |
| quad con textura bilineal | `5cd99be3870c…` |
| mezcla alfa sobre fondo verde | `57488e51 0916…` |
| cubo con culling / sin culling / culling frontal | `7726434f 864e…` (los tres) |
| malla con índices «u16» | `3b054890 af91…` |
| malla con índices «u32» (68 121 vértices) | `aa4d5677 5ea6…` |

El cubo con culling, sin culling (con depth test) y con culling **frontal** dan
el mismo hash: es la propiedad «culling no cambia lo visible» en un sólido
convexo cerrado con material plano, y está afirmada en el test.

## Evidencia TDD (RED → GREEN)

Cada bloque empezó con su test fallando:

- **Lista**: 9 de 14 tests en rojo por tres bugs reales encontrados por el test
  (un reset de histograma que no avanzaba, `radix_pass8` con su propio bucle sin
  contador, y `DRAW_ITEM_NONE` con `flags: 0` decodificando `render_order` como
  `-32768` en vez de 0). El `depth_quantize(+inf)` también salió del test
  (`+inf` se colaba por `is_finite`).
- **Clip**: 4 tests rechazados por el compilador (falta `Eq` en `ClipVertex`,
  campo `tangent` nuevo), y un test mal escrito por mí (asumía el orden de las
  esquinas del polígono) que corregí contra el comportamiento correcto.
- **Draw**: 6 tests en rojo por la convención de winding invertida (los tenía en
  window space Y-down en vez de NDC Y-up) y por dos tests con expectativas
  equivocadas sobre la cobertura de un quad a pantalla completa.
- **Escena**: el test de permutación de arena estaba mal planteado (dos escenas
  distintas no pueden compartir NodeId); se reescribió como «el orden de la
  tabla de bindings no cambia el hash ni la imagen», que es la propiedad real.
- **Canónico**: el primer `render_bands` daba 261 bytes distintos de 640×360×4;
  el test byte-a-byte lo cazó y el bug era no llevar la altura del frame al
  viewport del band. Ahora es 0 bytes de diferencia.
- **Goldens**: los hashes se generaron ejecutando el pipeline real (nunca
  inventados); tres de ellos cambiaron al corregir la convención de winding.

## Medidas reales

Máquina: `bench/HARDWARE.md` (i7-12700H, CachyOS, x86-64). Protocolo §5.4
recortado: warmup + 3–60 muestras, mejor muestra, `--release` (`-O3`).

| Métrica | Techo M4 | Medido |
|---|---:|---:|
| 640×360, 99 960 triángulos, 1 hilo | ≤ 100 ms | **17.8 ms** (p95 17.9) |
| el mismo frame, 4 bands en paralelo | ≤ 33 ms | **14.0 ms** |
| asignaciones por draw tras warmup | 0 | **0** (`@budget` en `draw_clip_triangle`, `draw_line`, `draw_point`, `draw_textured`) |
| memoria con color + depth + 1 MiB texturas | ≤ 24 MiB | **2.76 MiB** (2 824 KiB) |
| tamaño de `DrawItem` | 56 B | **56 B** |

Comandos exactos:

```sh
BLOOD_THREADS=1 blood bench -k cpu_canonical --samples 60   # 17.84 ms p95 17.90
BLOOD_THREADS=4 blood bench -k cpu_canonical --samples 60   # 17.66 ms p95 17.73
```

Nota importante sobre el paralelismo: el camino de bands **produce el mismo
frame** y baja a 14 ms en la medición de release dentro del test, pero el bench
público no lo publica todavía porque `blood bench` no puede abrir un scope
`provide { std.tasks.PoolTasks }` desde una función `bench_*` (el cargador
rechaza `provide` fuera de `main`/`test` y `needs { std.tasks.Tasks }` en un
`bench_*` rompe el contrato del arnés). Queda como deuda D-1.

## Desviaciones

1. **`RenderList` vive en `render/list.blood`, no en `render/cpu`.** El contrato
   de §2.4 lo describe como parte de `cherry3d.render`; el trabajo de M3 ya
   existía en el worktree y la clave del `DrawItem` no necesita CPU. Coincide con
   el mapa de paquetes del roadmap.
2. **`Winding` se declara en NDC (Y arriba)**, no en window space. Es lo que un
   llamador construye (`geometry.builders` genera mallas CCW en el espacio de
   objeto) y el test fija la relación con el área de ventana. Documentado en
   `pipeline.blood`.
3. **`ClipVertex` usa f64 para la posición** y f32 para los atributos. La
   división del recorte y el snapping a 1/256 px necesitan la precisión; los
   atributos se estrechan una sola vez, como M3.
4. **El camino de 4 hilos es por bands, no por tiles.** §2.4 M4 no exige tiles
   (eso es M5); el band paralelo es el mínimo que demuestra el speedup y la
   igualdad bit a bit. Un `BandTarget` incompleto (con `Framebuffer.band_view`)
   se descartó a mitad de bloque y no quedó en el commit.
5. **`SceneCamera` y `SceneDraws` son vocabulario local** con `TODO(M2/M9)`:
   `scene.Mesh` todavía es `{ node }` y no hay payload de cámara/luz en esta
   rama. El merge con M2 es mecánico (sustituir el vocabulario por el payload).
6. **Goldens a 320×180**, no 640×360: el arnés `blood test` corre en `--dev` y
   un golden de 640×360 en `--dev` es lento. La escena y el pipeline son los
   mismos; la resolución es la única diferencia y está declarada en el fichero.
7. **El test de 4 hilos del suite (`--dev`)** afirma la pared de 100 ms, no la
   de 33 ms: la medida de release (14 ms) se publica en el informe y en el bench,
   y el test de release se ejecuta a mano. Con `--release` el mismo test pasa la
   pared de 33 ms.

## Deuda

- **D-1 · El bench no publica el número de 4 hilos.** `blood bench` no permite
  `provide { std.tasks.PoolTasks }` en una función `bench_*`; hace falta un
  contrato del arnés para escopos de servicios (M0/M25) o un bench nativo propio.
  Mientras tanto la cifra de 14 ms sale de un test de release medido, no del
  JSON de bench.
- **D-2 · `cherry3d.render.Renderer` sigue sin implementación `Cpu`.** M3 dejó el
  `service Renderer` y esta rama añade el pipeline, pero el token lineal sobre un
  `Framebuffer` con `draw` no está cableado: `render_list` es la entrada real.
  El `Renderer.Cpu` que describe el roadmap es trabajo de M8 (contrato final).
- **D-3 · Una sola luz direccional y solo el mapa de color base.** `Lighting` y
  `BaseColorMap` son el vocabulario de M4; el resto de mapas y la lista de luces
  son M9.
- **D-4 · Sin tiles ni early-Z.** El rasterizador barre el bbox por triángulo, así
  que un triángulo enorme cuesta lo que su área (el riesgo que el roadmap asigna
  a M5). Los 17.8 ms de la escena canónica lo toleran porque los cubos son
  pequeños.
- **D-5 · `Check docs` y `gen-docs` tenían dos puntos ciegos** que esta rama
  arregló (`pub linear struct` y los paquetes anidados como `render/cpu`). El
  arreglo está en los tools y lo cubre `docs` del gate.
- **D-6 · `GeometryError` renumerado.** El cherry-pick de M2 traía
  `B3D-0005..0009`, ya usados por `SceneError`; quedó en `B3D-0024..0028`. Si M2
  llega a `main` por otra vía, ese renumerado debe viajar con él.

## Ficheros nuevos

```text
pkg/cherry3d/render/list.blood             pkg/cherry3d/render/list_tests.blood
pkg/cherry3d/render/frustum.blood          pkg/cherry3d/render/frustum_tests.blood
pkg/cherry3d/render/cpu/clip.blood         pkg/cherry3d/render/cpu/clip_tests.blood
pkg/cherry3d/render/cpu/pipeline.blood
pkg/cherry3d/render/cpu/texture.blood      pkg/cherry3d/render/cpu/texture_tests.blood
pkg/cherry3d/render/cpu/blend.blood
pkg/cherry3d/render/cpu/shading.blood
pkg/cherry3d/render/cpu/draw.blood         pkg/cherry3d/render/cpu/draw_tests.blood
pkg/cherry3d/render/cpu/vertex.blood
pkg/cherry3d/render/cpu/scene.blood        pkg/cherry3d/render/cpu/scene_tests.blood
pkg/cherry3d/render/cpu/scene_render.blood
pkg/cherry3d/render/cpu/band.blood
pkg/cherry3d/render/cpu/AGENTS.md
pkg/cherry3d/debug/package.blood           pkg/cherry3d/debug/helpers.blood
pkg/cherry3d/debug/helpers_tests.blood     pkg/cherry3d/debug/AGENTS.md
pkg/cherry3d/testing/frame.blood           pkg/cherry3d/testing/canonical.blood
pkg/cherry3d/testing/canonical_tests.blood pkg/cherry3d/testing/cpu_golden_tests.blood
```

## Verificación final

```sh
blood check                      # ok
blood test                       # 385 pasados, 0 fallos
blood lint                       # 0 findings en pkg/ propio
tools/ai-gates.sh no-gpu         # exit 0
tools/gen-packages.sh --check    # ok
tools/gen-docs.sh --check        # 14 ficheros al día
tools/parity/check.sh            # 318 familias (71/92/97/58)
```
