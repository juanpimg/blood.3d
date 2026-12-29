# AGENTS · web-gltf

Carga un GLB en wasm y lo dibuja instanciado en la GPU.

## Flujo

1. La página hace `fetch('grid.glb')` y copia los bytes con `blood_alloc`.
2. Llama a `cherry3d_gltf_load(ptr, len, session, w, h, vpPtr, 16, metaPtr, 4)`:
   el ABI pasa `[u8]`/`[f32]`/`[u32]` como `(ptr, len)`.
3. Blood decodifica el GLB **una sola vez**, aplana la jerarquía, sube los
   buffers, guarda el batch en el host y devuelve en `meta` `[imgOff, imgLen,
   imgCount]` (offset relativo a `ptr`, longitud y número de imágenes).
4. La página lee los bytes PNG directamente de `memory.buffer` y emite **un**
   `drawElementsInstanced` por frame con `cherry3d_gltf_draw(session, stash)`.

## Códigos de retorno

`cherry3d_gltf_load` y `cherry3d_gltf_draw` devuelven `0` en fallo; un valor
mayor que `0` es el id del stash o el número de draws emitidos.

## Medido

p50 ≈ 3,4 ms con 1 draw, frente a three.js `GLTFLoader` con 0,5 ms y 300 draws.
El decode único en carga y la ausencia de re-interleaved eliminan el coste que
antes dominaba el frame.

## Deuda

- Una sola primitiva por malla.
