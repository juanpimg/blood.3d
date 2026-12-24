# AGENTS · blood3d.host.web.gl

Backend WebGL2 de blood.3d: emite comandos reales de GPU desde wasm.

## Piezas

- `Gl` (`extern service`): una función por llamada de WebGL2. Los handles son
  `u32` que acuña JavaScript; las slices son rangos de la memoria del módulo.
- `GlFrame` / `GlDraw`: la escena a dibujar como **datos**, construible sin GPU.
- `replay(session, frame)`: sube buffers, compila el programa, fija uniformes y
  emite los `drawElements`. Devuelve `GlStats { draw_calls, triangles, finished }`.
- `GlError`: códigos `B3D-0037..0039`.

## Invariantes

1. `replay` devuelve `draw_calls: 0` en cualquier fallo, así un no-op silencioso
   no puede parecer éxito.
2. `end_frame` **bloquea** (`gl.finish()` + `readPixels` de 1 píxel) para que el
   reloj mida el frame y no la sumisión.
3. Una sesión con `id == 0` es un fallo, no un contexto válido.

## Medido

`bench/browser/blood-bench.html` contra three.js en el mismo Chrome y el mismo
driver: **0,20 ms p50 frente a 1,30 ms**. Ver `bench/comparison-threejs.md`,
incluidas sus salvedades.

## Deuda

- El host JS cachea por contenido; Blood aún no le pasa los ids de
  `GpuResources`. Ese es el siguiente paso para que la gestión por frame viva en
  Blood y no en JavaScript.
- Shaders GLSL constantes; M9 los genera desde el material.
