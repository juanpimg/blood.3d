# AGENTS · web-gltf

Carga un GLB en wasm y lo dibuja instanciado en la GPU.

## Flujo

1. La página hace `fetch('grid.glb')` y copia los bytes con `blood_alloc`.
2. Llama a `blood3d_gl_gltf(ptr, len, session, w, h)` — el ABI pasa `[u8]` como
   `(ptr, len)`.
3. Blood decodifica con `blood3d.loaders.gltf`, aplana la jerarquía, arma el
   stream de instancias y emite **un** `drawElementsInstanced`.

## Códigos de retorno

> 0 = draws hechos. ≥ 90 = fallo (90 sin bytes, 91 error del cargador, 92 sin
primitivas, 93 sin instancias, 94 frame incompleto, 95 sin draws, 96 replay).
Un error nunca se lee como un frame rápido.

## Medido

p50 ≈ 3,4 ms con 1 draw, frente a three.js `GLTFLoader` con 0,5 ms y 300 draws.
**Perdemos 6×, y la causa está identificada**: el export re-decodifica el GLB y
re-llena el stream de instancias en **cada** frame. El cargador produce datos
estáticos; falta cachear su salida.

## Deuda

- Re-decodificación por frame (la causa de la derrota).
- Sin texturas: no se leen `images`/`samplers`.
- Una sola primitiva por malla.
